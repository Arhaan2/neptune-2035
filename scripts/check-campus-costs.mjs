/** Independent #20 audit of decision:reproduce output. Prices and rates below
 * are pinned separately from the application. No inventory, costing or
 * discounting functions from the implementation are used here. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';

// Supermicro AS-A126GS-TNBR and SYS-821GE-TNHR starting prices per system.
const servers = { 'server-10u': 46_123_942n, 'server-8u': 33_966_823n };
const cabinet = 170_000n; // RackSolutions 151SW-4566
// The JEA SWEPA009 bid prices five units. Each alternative replaces one route.
const transferPackage = { automatic: 57_290_860n / 5n, mild: 8_739_800n, stainless: 10_361_000n };
const candidates = ['radial-5128', 'transfer-5128'];
const assumptions = ['central', 'joint-stress'];
const asOf = '2026-12-30';

// All money is in integer US cents until comparison with exported USD.
const rounded = (n, d) => (2n * n + d) / (2n * d); // half up for nonnegative amounts
const dollars = cents => Number(cents) / 100;
let checks = 0;
function check(label, actual, expected) {
  if (!isDeepStrictEqual(actual, expected))
    throw Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  checks++;
}

function one(list, criteria) {
  const records = list.filter(row => Object.entries(criteria).every(([k, v]) => row[k] === v));
  check(`records matching ${JSON.stringify(criteria)}`, records.length, 1);
  return records[0];
}

function verifyInputs(costs) {
  check('price version', costs.priceVersion, 'campus-prices-1');
  check('currency', costs.currency, 'USD');
  const terms = { currency: 'USD', date: asOf, allowanceDate: '2026-09-08', years: 5,
    hoursPerYear: 8760, maintenanceRate: 0.02, replacementYear: 3, discountRate: 0.05,
    installationRate: 0.2, contingencyRate: 0.25 };
  for (const [key, value] of Object.entries(terms)) check('terms.' + key, costs.terms[key], value);
  const prices = [
    ['server-10u', 'AS-A126GS-TNBR', 'system', asOf, servers['server-10u']],
    ['server-8u', 'SYS-821GE-TNHR', 'system', asOf, servers['server-8u']],
    ['cabinet', '151SW-4566', 'cabinet', asOf, cabinet],
    ['automatic', 'S&C 56453R1-A10C19Y2Y4Y6', 'assembly', '2023-08-03', transferPackage.automatic],
    ['mild', 'ABB ESD314-TTKK-6622', 'assembly', '2023-06-22', transferPackage.mild],
    ['stainless', 'ABB ESD314-TTKK-6622', 'assembly', '2023-06-22', transferPackage.stainless],
  ];
  check('price count', costs.prices.length, prices.length);
  for (const [id, model, unit, date, cents] of prices) {
    const price = one(costs.prices, { id });
    check(id + ' price', [price.model, price.unit, price.priceDate, price.unitUSD],
      [model, unit, date, dollars(cents)]);
  }
  const power = costs.electricity;
  check('electricity price', [power.id, power.unit, power.priceDate, power.centsPerKWh],
    ['eia-va-industrial-2025', 'US cents/kWh', '2025', 9.49]);
  for (const record of [...costs.prices, power]) {
    check(record.id + ' source', [record.currency, record.version, record.checked], ['USD', costs.priceVersion, asOf]);
    for (const key of ['publisher', 'url', 'locator', 'basis', 'limitations']) {
      check(record.id + '.' + key, typeof record[key] === 'string' && record[key].trim().length > 0, true);
    }
  }

  // Require a distinct unpriced entry for each category, including the
  // one-time scopes that share units. Neither an omitted row nor zero passes.
  const missing = [
    ['freight', 'USD upfront'], ['grid interconnection', 'USD upfront'], ['mooring', 'USD upfront'],
    ['insurance', 'USD/year'], ['replacement labor', 'USD/event'],
    ['lost service', 'events/year and USD/accelerator-s'], ['financing', 'USD and %/year'],
    ['residual value', 'USD at horizon'],
  ];
  check('gap count', costs.gaps.length, missing.length);
  const matched = new Set();
  for (const [scope, unit] of missing) {
    const gaps = costs.gaps.filter(g => g.scope.toLowerCase().includes(scope));
    check(scope + ' rows', gaps.length, 1);
    const gap = gaps[0];
    check(scope + ' gap', [gap.unit, gap.date, gap.status, gap.amount], [unit, asOf, 'unknown', null]);
    matched.add(gap);
  }
  check('distinct gaps', matched.size, missing.length);
}

function reference(result, inventory, candidate) {
  const { candidateId, sensitivityId } = inventory;
  const id = `${candidateId}:${sensitivityId}:thermal`;
  const transfer = candidateId === 'transfer-5128';
  const plan = one(result.plan.runs, { id });
  const run = one(result.runs, { id });
  const { design, initialState } = plan;
  const { includedCost } = one(result.evaluations, { candidateId, sensitivityId });
  const nodes = design.modules.reduce((n, m) => n + m.nodeCount, 0);
  const racks = design.modules.reduce((n, m) => n + Math.ceil(m.nodeCount / 4), 0);
  const platforms = design.assets.filter(a => a.type === 'platform').length;
  const modules = design.modules.length;
  check(id + ' workload', [design.config.requestedAccelerators, nodes * 8], [5128, 5128]);
  check(id + ' equipment', [nodes, racks, platforms, modules, design.config.standbyPumps,
    design.config.batteryWhPerModule, design.transfer?.routes.length ?? 0],
    [641, 161, 2, 5, 1, 0, transfer ? 1 : 0]);
  check(id + ' totals', [design.nodeCount, design.rackCount], [nodes, racks]);

  // Independently reconstruct the complete original equipment list. Only the
  // rows in retained carry over at these prices. Each transfer route replaces
  // all three original switchgear items with one package.
  const retained = [
    [platforms, 8_000_000], [modules, 575_000], [modules, 25_000], [modules, 600_000],
    [0, 0], [1, 120_000], [platforms, 25_000], [modules, 20_000],
  ];
  const original = [[nodes, 250_000], [racks, 5_000], ...retained,
    ...(transfer ? [[1, 10_000], [1, 20_000], [1, 50_000]] : [])];
  check(id + ' reference bill', includedCost.rows.map(r => [r.count, r.unitUSD, r.totalUSD]),
    original.map(([count, usd]) => [count, usd, count * usd]));
  const sum = lines => lines.reduce((s, [count, usd]) => s + BigInt(count * usd) * 100n, 0n);
  check(id + ' original equipment', includedCost.equipment, dollars(sum(original)));
  check(id + ' original capital', includedCost.totalUSD, transfer ? 275_107_500 : 274_987_500);
  check(id + ' inventory source',
    [inventory.physicalIdentity, inventory.referenceIdentity, inventory.assumedDate, inventory.referenceCapitalUSD],
    [candidate.physicalIdentity, includedCost.economicIdentity, includedCost.date, includedCost.totalUSD]);
  check(id + ' resolved design', inventory.resolvedIdentity, initialState.designIdentity);
  check(id + ' retained', inventory.retained, includedCost.rows.slice(2, 2 + retained.length));
  check(id + ' replaced', inventory.replaced,
    [...includedCost.rows.slice(0, 2), ...includedCost.rows.slice(2 + retained.length)]);
  check(id + ' routes', inventory.routes, (design.transfer?.routes ?? [])
    .map(r => [r.tieId, r.isolatorId, r.receivingBusId]));

  const metrics = run.state.experiment.metrics;
  check(id + ' observation', [run.status, plan.definition.durationS, plan.definition.disturbances,
    run.state.timeS - initialState.timeS, metrics.elapsedS, metrics.unavailableS,
    metrics.shortfallAcceleratorS, initialState.gridEnergyWh], ['completed', 600, [], 600, 600, 0, 0, 0]);
  const deltaWh = run.state.gridEnergyWh - initialState.gridEnergyWh;
  if (!Number.isFinite(deltaWh) || deltaWh <= 0) throw Error(id + ' invalid grid metering');
  const facility = run.state.facilityEnergyWh - initialState.facilityEnergyWh;
  const it = run.state.itEnergyWh - initialState.itEnergyWh;
  check(id + ' no-storage energy balance', Math.abs(deltaWh - facility) <= 1e-6 &&
    it > 0 && it <= deltaWh + 1e-6 && deltaWh * 6 <= run.peakSupply.value + 1e-5, true);
  // Six 600 s intervals per hour, 8,760 hours per year, 1,000 Wh per kWh.
  // Read the JSON decimal as a rational for billing at 949/100 cents per kWh.
  const [whole, fraction = ''] = String(deltaWh).split('.');
  const kWhNumerator = BigInt(whole + fraction) * 6n * 8_760n;
  const kWhDenominator = 10n ** BigInt(fraction.length) * 1_000n;
  return {
    id, deltaWh, nodes, racks, transfer, retained: sum(retained),
    kWh: deltaWh * 6 * 8_760 / 1_000,
    energy: rounded(kWhNumerator * 949n, kWhDenominator * 100n),
    // Two cents per original dollar of base cooling and electrical equipment.
    maintenance: BigInt(modules) * (575_000n + 600_000n) * 2n,
    replacement: BigInt(modules) * 25_000n * 100n,
  };
}

function verifyCase(row, basis) {
  const { serverId, switchgearId, candidateId, sensitivityId } = row;
  const label = [serverId, switchgearId, candidateId, sensitivityId].join('/');
  const money = (key, cents) => check(`${label} ${key}`, row[key], dollars(cents));
  check(label + ' metering', [row.energyRunId, row.elapsedS, row.gridWh], [basis.id, 600, basis.deltaWh]);
  check(label + ' line count', row.lines.length, 3);
  for (const [recordId, count, unit, cents] of [
    [serverId, basis.nodes, 'system', servers[serverId]],
    ['cabinet', basis.racks, 'cabinet', cabinet],
    [switchgearId, basis.transfer ? 1 : 0, 'assembly', transferPackage[switchgearId]],
  ]) {
    const line = one(row.lines, { recordId });
    check(label + ' line ' + recordId, [line.count, line.unit, line.unitUSD, line.totalUSD],
      [count, unit, dollars(cents), dollars(BigInt(count) * cents)]);
  }
  const equipment = basis.retained + BigInt(basis.nodes) * servers[serverId]
    + BigInt(basis.racks) * cabinet + (basis.transfer ? transferPackage[switchgearId] : 0n);
  const installation = rounded(equipment, 5n);
  const contingency = rounded(equipment + installation, 4n);
  const capital = equipment + installation + contingency;
  money('equipmentUSD', equipment);
  money('installationUSD', installation);
  money('contingencyUSD', contingency);
  money('capitalUSD', capital);
  if (!Number.isFinite(row.gridKWhPerYear) || Math.abs(row.gridKWhPerYear - basis.kWh) > 1e-7)
    throw Error(`${label} gridKWhPerYear expected ${basis.kWh}, got ${row.gridKWhPerYear}`);
  checks++;
  money('energyUSDPerYear', basis.energy);
  money('maintenanceUSDPerYear', basis.maintenance);
  money('replacementUSD', basis.replacement);

  check(label + ' flow count', row.flows.length, 6);
  let total = 0n, present = 0n;
  for (let year = 0; year <= 5; year++) {
    const amount = year === 0 ? capital
      : basis.energy + basis.maintenance + (year === 3 ? basis.replacement : 0n);
    const pv = rounded(amount * 20n ** BigInt(year), 21n ** BigInt(year));
    const flow = one(row.flows, { year });
    check(`${label} year ${year} amountUSD`, flow.amountUSD, dollars(amount));
    check(`${label} year ${year} presentValueUSD`, flow.presentValueUSD, dollars(pv));
    total += amount;
    present += pv;
  }
  money('undiscountedUSD', total);
  money('presentValueUSD', present);
}

async function main() {
  const { values: { dir } } = parseArgs({ options: { dir: { type: 'string' } } });
  if (!dir) throw Error('Usage: node scripts/check-campus-costs.mjs --dir=<decision reproduction directory>');
  const read = async name => JSON.parse(await readFile(join(dir, name), 'utf8'));
  const { campaign, result } = await read('campaign.json');
  const costs = await read('campus-costs.json');
  check('campaign', campaign.id, 'campus-transfer-5128-v1');
  check('execution', result.status, 'completed');
  check('coverage', result.coverage, { completed: 20, planned: 20, fullyEvaluatedCandidates: 2 });
  check('cost version', costs.version, 'campus-costs-1');
  if (!result.campaignIdentity) throw Error('Missing source campaign identity');
  check('campaign identity', costs.campaignIdentity, result.campaignIdentity);
  check('ownership total', costs.ownershipTotalUSD, null);
  check('ownership budget', costs.ownershipBudgetStatus, 'unresolved');
  check('ownership winner', costs.ownershipWinner, null);
  verifyInputs(costs);
  check('inventory count', costs.inventory.length, 4);
  check('case count', costs.cases.length, 24);
  check('pair count', costs.pairs.length, 12);
  for (const candidateId of candidates) for (const sensitivityId of assumptions) {
    const inventory = one(costs.inventory, { candidateId, sensitivityId });
    const basis = reference(result, inventory, one(campaign.candidates, { id: candidateId }));
    for (const serverId of Object.keys(servers)) for (const switchgearId of Object.keys(transferPackage)) {
      const key = { sensitivityId, serverId, switchgearId };
      const row = one(costs.cases, { candidateId, ...key });
      verifyCase(row, basis);
      if (candidateId === 'transfer-5128') {
        const radial = one(costs.cases, { candidateId: 'radial-5128', ...key });
        const premium = Math.round(row.capitalUSD * 100) - Math.round(radial.capitalUSD * 100);
        check([sensitivityId, serverId, switchgearId, 'premium'].join('/'),
          one(costs.pairs, key).transferPremiumUSD, premium / 100);
      }
    }
  }
  console.log(JSON.stringify({ status: 'PASS', campaignIdentity: result.campaignIdentity,
    cases: costs.cases.length, cashFlows: costs.cases.length * 6, checks }));
}

main().catch(error => {
  console.error(`Campus cost check failed: ${error.message}`);
  process.exitCode = 1;
});
