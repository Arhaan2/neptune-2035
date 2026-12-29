/** Reproduce docs/STORAGE-PROTOCOL.md. No application inputs, saved projects or fixtures are written. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';
import { argument, root, sha256, sourceIdentity } from './phase-8/results.mjs';
import { storageTransfer } from './storage-transfer.mjs';

const steps = [1, 0.5, 0.25], durationS = 60, nodeW = 12_000, eta = 0.95;
const joulesPerWh = 3600 * eta, toleranceWh = 1e-6, epsilon = 1e-8;
const cases = [
  ['reference', 1280, { capacityWh: 1000 }],
  ['aligned', 1280, { fullLoadS: 2 }],
  ['between', 1280, { fullLoadS: 2.375 }],
  ['just-before', 1280, { fullLoadS: 1.875, restore: 4 }],
  ['just-after', 1280, { fullLoadS: 2.125, restore: 4 }],
  ['ample', 1280, { capacityWh: 400_000 }],
  ['small', 8, { capacityWh: 10 }],
  ['fractional', 8, { fullLoadS: 0.375 }],
  ['marginal', 8, { marginal: true }],
  ['power', 8, { capacityWh: 1000, powerCap: true }],
];
const splitCases = [[2, 20], [2.125, 20.375], [2.375, 4.625], [2.375, 4.875]];

function fixture(api, name, requested, options) {
  const config = { ...api.DEFAULT_CONFIG, requestedAccelerators: requested, workload: 1,
    requireClusterNetwork: false, requireExternalNetwork: false };
  // Capacity changes installed mass and therefore pipe length. Solve the
  // specified duration against the final design before applying any fault.
  let design = api.buildDesign(config), criticalW, fullW, capacityWh, maxW;
  for (let i = 0; i < 10; i++) {
    criticalW = api.initialize(design).modules[0].pumpPowerW + 18_000;
    fullW = criticalW + nodeW * requested / 8;
    const budgetJ = options.marginal ? criticalW - 1 : fullW * options.fullLoadS;
    capacityWh = options.capacityWh ?? budgetJ / (0.9 * joulesPerWh);
    maxW = options.powerCap ? criticalW - 1 : 2_200_000;
    if (design.config.batteryWhPerModule === capacityWh && design.config.batteryMaxWPerModule === maxW) break;
    design = api.buildDesign({ ...config, batteryWhPerModule: capacityWh, batteryMaxWPerModule: maxW });
  }
  assert.equal(api.initialize(design).modules[0].pumpPowerW + 18_000, criticalW);
  const { electrical, moduleLimitW } = api.resolveModuleEngineering(design, design.modules[0].id);
  assert.equal(electrical.nodePeakW, nodeW);
  assert.equal(electrical.batteryReserveFraction, 0.1);
  assert.equal(electrical.dischargeEfficiency, eta);
  assert.equal(electrical.chargeEfficiency, eta);
  assert.equal(design.modules.length, 1);
  const trip = options.trip ?? 2, restore = options.restore ?? 20;
  const idealS = maxW < criticalW ? 0 : capacityWh * 0.9 * joulesPerWh / fullW;
  return { design, params: { name, requested, trip, restore, idealS, maxW, capacityWh,
    criticalW, fullW, gridEfficiency: electrical.gridEfficiency, gridLimitW: moduleLimitW,
    reserveWh: capacityWh * 0.1, component: !!options.component } };
}

function events(p) {
  return [{ id: 'loss', timeS: p.trip, assetId: 'shore/grid', kind: 'trip' },
    { id: 'back', timeS: p.restore, assetId: 'shore/grid', kind: 'restore' }];
}

// Whole-run accumulators capture positive-duration dispatch BEFORE the next
// controller/boundary solve. Display powers at the endpoint do not.
function coupled(api, design, p, h) {
  const def = api.createExperimentDefinition(design, { durationS, integrationStepS: h, disturbances: events(p) });
  const start = api.initialize(design, def), series = [];
  assert.equal(start.modules[0].pumpPowerW + 18_000, p.criticalW);
  assert.equal(start.modules[0].batteryWh, p.capacityWh);
  const end = api.advanceWithStep(design, start, durationS, [], h, undefined, (t, read) => {
    const state = read(), m = state.modules[0], metrics = state.experiment.metrics;
    series.push({ t, batteryWh: m.batteryWh, gridWh: state.gridEnergyWh, facilityWh: state.facilityEnergyWh,
      itWh: state.itEnergyWh, dischargeWh: metrics.batteryDischargeWh, chargeWh: metrics.batteryChargeWh,
      shortfall: metrics.shortfallAcceleratorS, violationS: metrics.serviceViolationS,
      coolantK: m.coolantK, airK: m.airK, displayNodes: m.energizedNodes, displayPumpW: m.pumpPowerW });
  });
  assert.equal(end.experiment.status, 'completed');
  assert.deepEqual(end.appliedEventIds, ['loss', 'back']);
  assert.deepEqual(end.log.filter(e => e.kind === 'command').map(e => e.timeS), [p.trip, p.restore]);
  return { series, recovery: api.experimentRecoveryReport(end), log: end.log,
    firstLoss: end.experiment.metrics.firstServiceViolationS };
}

function component(api, p, h) {
  const clock = new Set([p.trip, p.restore]);
  for (let t = 0; t <= durationS; t += h) clock.add(t);
  const series = [{ t: 0, batteryWh: p.capacityWh, itWh: 0, gridWh: 0, facilityWh: 0,
    dischargeWh: 0, chargeWh: 0, shortfall: 0, violationS: 0 }];
  for (const t of [...clock].sort((a, b) => a - b).slice(1)) {
    const a = series.at(-1), dt = t - a.t, hours = dt / 3600;
    const e = api.solveElectrical({ desiredNodes: p.requested / 8, workload: 1, idleFraction: 0.3,
      networkAvailable: true, criticalLoadW: p.criticalW, gridAvailableW: a.t >= p.trip && a.t < p.restore ? 0 : p.gridLimitW,
      batteryWh: a.batteryWh, batteryCapacityWh: p.capacityWh, batteryMaxW: p.maxW,
      batteryAvailable: true, isolated: false, dtS: dt });
    const unmet = p.requested - 8 * e.energizedNodes;
    series.push({ t, batteryWh: e.batteryWh, itWh: a.itWh + e.itW * hours,
      gridWh: a.gridWh + e.gridW * hours, facilityWh: a.facilityWh + e.facilityW * hours,
      dischargeWh: a.dischargeWh + e.batteryDischargeW * hours, chargeWh: a.chargeWh + e.batteryChargeW * hours,
      shortfall: a.shortfall + unmet * dt, violationS: a.violationS + (unmet ? dt : 0) });
  }
  return { series };
}

// Independent bus-joule budget. Search feasible whole loads, without using
// solveElectrical, its supported-node floor, thermal state or post-trip pump draw.
function reference(p, a, b, r) {
  const dt = b.t - a.t, island = a.t >= p.trip && a.t < p.restore;
  const energyJ = (r.batteryWh - p.reserveWh) * joulesPerWh;
  let nodes = p.requested / 8;
  if (island) {
    while (nodes >= 0) {
      const demand = p.criticalW + nodes * nodeW;
      if (demand <= p.maxW && demand * dt <= energyJ + 1e-7) break;
      nodes--;
    }
  }
  const criticalW = nodes < 0 ? 0 : p.criticalW;
  const itW = Math.max(0, nodes) * nodeW, loadW = criticalW + itW;
  const deficit = p.requested - 8 * Math.max(0, nodes);
  const roomJ = (p.capacityWh - r.batteryWh) * 3600 / eta;
  const rechargeJ = island ? 0 : Math.min(roomJ, dt * p.maxW, dt * (p.gridLimitW * p.gridEfficiency - loadW));
  const drawJ = island ? loadW * dt : 0;
  r.batteryWh += (eta * rechargeJ - drawJ / eta) / 3600;
  r.gridWh += island ? 0 : (loadW * dt + rechargeJ) / (3600 * p.gridEfficiency);
  r.facilityWh = r.gridWh + p.capacityWh - r.batteryWh;
  r.itWh += itW * dt / 3600;
  r.chargeWh += rechargeJ / 3600;
  r.dischargeWh += drawJ / 3600;
  r.shortfall += deficit * dt;
  if (deficit) r.violationS += dt;
  return { itW, criticalW };
}

function assess(p, h, observation) {
  const { series, recovery, log } = observation, failures = {}, maxima = {};
  const ref = { batteryWh: p.capacityWh, itWh: 0, facilityWh: 0, gridWh: 0, dischargeWh: 0,
    chargeWh: 0, shortfall: 0, violationS: 0 };
  function check(key, t, seen, expected, tolerance) {
    assert(Number.isFinite(seen) && Number.isFinite(expected), key);
    const delta = Math.abs(seen - expected);
    maxima[key] = Math.max(maxima[key] ?? 0, delta);
    if (delta > tolerance) failures[key] ??= { t, seen, expected, tolerance };
  }
  let firstLoss = null, criticalOff = null;
  const history = [];
  for (let i = 1; i < series.length; i++) {
    const a = series[i-1], b = series[i], t = a.t, dt = b.t - t;
    assert(dt > 0 && dt <= h);
    const expected = reference(p, a, b, ref);
    const watts = key => (b[key] - a[key]) * 3600 / dt;
    const itW = watts('itWh'), dischargeW = watts('dischargeWh'), chargeW = watts('chargeWh');
    const criticalW = watts('gridWh') * p.gridEfficiency + dischargeW - chargeW - itW;
    check('criticalW', t, criticalW, expected.criticalW, 1e-6);
    check('itW', t, itW, expected.itW, 1e-6);
    check('closureWh', t, b.gridWh + p.capacityWh - b.batteryWh, b.facilityWh, toleranceWh);
    check('conversionWh', t, p.capacityWh + eta * b.chargeWh - b.dischargeWh / eta, b.batteryWh, toleranceWh);
    check('boundsWh', t, Math.max(0, p.reserveWh - b.batteryWh, b.batteryWh - p.capacityWh), 0, epsilon);
    check('exclusiveW', t, Math.min(chargeW, dischargeW), 0, 0);
    check('powerW', t, Math.max(0, dischargeW - p.maxW, chargeW - p.maxW), 0, 1e-6);
    for (const key of Object.keys(ref)) check(key, t, b[key], ref[key], key.endsWith('Wh') ? toleranceWh : epsilon);
    const nodes = Math.round(itW / nodeW);
    check('nodes', t, nodes, expected.itW / nodeW, 0);
    if (nodes * 8 < p.requested) firstLoss ??= t;
    if (criticalW < 1e-6) criticalOff ??= t;
    const prior = history.at(-1);
    if (!prior || nodes !== prior.nodes || Math.abs(prior.criticalW - criticalW) > 1e-6)
      history.push({ t, nodes, criticalW, expected });
  }
  const last = series.at(-1), minWh = Math.min(...series.map(x => x.batteryWh));
  const residualWh = minWh - p.reserveWh, idealEndS = Math.min(p.restore, p.trip + p.idealS);
  const idealLossS = p.restore - idealEndS;
  const areaError = last.shortfall - p.requested * idealLossS;
  const lossErrorS = (firstLoss ?? p.restore) - idealEndS;
  const offErrorS = (criticalOff ?? p.restore) - idealEndS;
  check('continuousLossS', durationS, lossErrorS, 0, h + epsilon);
  check('continuousCriticalS', durationS, offErrorS, 0, h + epsilon);
  check('continuousShortfall', durationS, areaError, 0, h * p.requested + epsilon);
  if (p.maxW >= p.criticalW && idealLossS > epsilon)
    check('strandedWh', durationS, residualWh, 0, p.criticalW * h / joulesPerWh + epsilon);
  if (!p.component) {
    assert.equal(observation.firstLoss, firstLoss);
    const onset = firstLoss === null ? null : p.restore;
    assert.equal(recovery.onsetTimeS, onset);
    assert.equal(recovery.confirmationTimeS, onset === null ? null : onset + 5);
  }
  const { shortfall, violationS, dischargeWh, chargeWh, gridWh, facilityWh, itWh } = last;
  const summary = { h, firstLoss, criticalOff, minWh, residualWh, shortfall, violationS, dischargeWh, chargeWh,
    gridWh, facilityWh, itWh, lossErrorS, offErrorS, areaError, recovery, history, log, maxima, failures };
  return { summary, series };
}

function compare(p, coarse, fine) {
  const a = coarse.summary, b = fine.summary;
  const deltas = {}, maxAbsolute = {};
  for (const key of ['residualWh', 'violationS', 'shortfall', 'dischargeWh', 'chargeWh', 'itWh', 'facilityWh', 'gridWh'])
    deltas[key] = a[key] - b[key];
  const finer = new Map(fine.series.map(row => [row.t, row]));
  for (const row of coarse.series) {
    const matched = finer.get(row.t);
    assert(matched);
    for (const key of ['itWh','facilityWh','gridWh','batteryWh','shortfall','violationS',
      ...(p.component ? [] : ['coolantK','airK'])]) {
      const delta = Math.abs(row[key] - matched[key]);
      if (!maxAbsolute[key] || delta > maxAbsolute[key].delta) maxAbsolute[key] = { t: row.t, delta };
    }
  }
  const smooth = p.name !== 'ample' || ['coolantK','airK'].every(k => maxAbsolute[k].delta <= 0.001);
  return { coarseS:a.h, fineS:b.h, deltas, maxAbsolute, smooth };
}

async function run(server) {
  const api = Object.assign({}, ...await Promise.all(['engine/simulation', 'assets/design', 'experiment/definition',
    'experiment/report', 'solvers/electrical', 'catalog/equipment', 'types'].map(name => server.ssrLoadModule('/src/twin/' + name + '.ts'))));
  const rows = [], details = {};
  for (const input of [...cases, ...splitCases.map(([trip, restore], i) =>
    ['split-' + i, 1280, { component: true, fullLoadS: 2.375, trip, restore }])]) {
    const { design, params: p } = fixture(api, ...input);
    for (const e of events(p)) if (!Number.isInteger(e.timeS))
      assert.throws(() => api.validateEvent(design, e), /integer/i);
    const runs = steps.map(h => assess(p, h, p.component ? component(api, p, h) : coupled(api, design, p, h)));
    const pairs = [[0,1],[0,2],[1,2]].map(([a,b]) => compare(p, runs[a], runs[b]));
    const ok = pairs.every(pair => pair.smooth) && runs.every(r => Object.keys(r.summary.failures).length === 0);
    const summaries = runs.map(r => r.summary);
    rows.push({ ...p, runs: summaries, pairs, ok });
    details[p.name] = runs.map(({ summary, series }) => ({ stepS: summary.h, series }));
    console.log(p.name, ok ? 'PASS' : 'FAIL', ...summaries.map(r =>
      [r.violationS, r.shortfall, r.residualWh.toFixed(5), Object.keys(r.failures).join(',')].join('/')));
  }
  return { solver: api.SOLVER_VERSION, rows, details };
}

const out = path.resolve(argument('out') ?? 'artifacts/storage-study');
const source = await sourceIdentity();
const server = await createServer({ root, configFile: false, server: { middlewareMode: true, ws: false },
  appType: 'custom', optimizeDeps: { noDiscovery: true } });
try {
  const { details, ...results } = await run(server);
  let transfers, transferFailures = [];
  try {
    transfers = await storageTransfer(server);
  } catch (error) {
    if (!error.rows || !error.failures) throw error;
    transfers = error.rows;
    transferFailures = error.failures;
  }
  console.log('Transfer checks:', transfers.length, 'runs,', transferFailures.length, 'discrepancies');
  const status = results.rows.every(r => r.ok) && transfers.length === 6 && !transferFailures.length ? 'PASS' : 'FAIL';
  const report = { source, status, scriptSha256: sha256(await fs.readFile(new URL(import.meta.url))),
    transferScriptSha256: sha256(await fs.readFile(new URL('./storage-transfer.mjs', import.meta.url))),
    ...results, transfers, transferFailures };
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'intervals.json'), JSON.stringify(details) + '\n');
  await fs.writeFile(path.join(out, 'study.json'), JSON.stringify(report, null, 2) + '\n');
  if (status !== 'PASS') process.exitCode = 1;
} finally {
  await server.close();
}
