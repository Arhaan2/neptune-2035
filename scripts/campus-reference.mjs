/** Independent #16 reference. No decision scheduler, chart reduction, scoring,
 * ranking or cost implementation is used to compute the expected results. */
import assert from 'node:assert/strict';

const profiles = ['central', 'joint-stress'];
const candidates = ['radial-5128', 'transfer-5128'];
const scenarios = ['nominal', 'eligible-feeder', 'shared-core', 'sequential', 'thermal'];

function reference(scenario, transfer) {
  const outages = [];
  if (scenario === 'eligible-feeder' || scenario === 'sequential')
    outages.push({ asset: 'platform-002/segment-feeder', start: 5, restore: 15, resumed: transfer ? 7.375 : 15, lost: 8 });
  if (scenario === 'shared-core' || scenario === 'sequential')
    outages.push({ asset: 'shore/cluster-core', start: 30, restore: 40, resumed: 40, lost: 5128 });
  const spans = outages.map(o => o.resumed - o.start);
  return {
    outages, duration: scenario === 'thermal' ? 600 : 60,
    unmet: spans.reduce((total, dt, i) => total + dt * outages[i].lost, 0),
    interrupted: spans.reduce((total, dt) => total + dt, 0), longest: Math.max(0, ...spans),
    confirmations: outages.map(o => [o.start, o.resumed, o.resumed + 5]),
  };
}

// Compare a fresh cold simulation in one call with the scheduled 10 s chunks.
// Reconstruct extrema from all module states and observe both sides of each
// controller transition. The plotted series never enters these calculations.
function uninterrupted(engine, plan, evidence, expected) {
  const { design, definition, initialState, sensitivityId, candidateId } = plan;
  const stress = sensitivityId === 'joint-stress';
  const { config } = design;
  assert.deepEqual([design.nodeCount, design.modules.length, config.generation, config.requestedAccelerators,
    config.workload, config.supplyW, config.batteryWhPerModule, config.requireClusterNetwork,
    config.requireExternalNetwork, config.idleFraction, config.exchangerUAWPerK, config.foulingResistanceKPerW],
  [641, 5, 3, 5128, 0.8, 30e6, 0, true, false, stress ? 0.4 : 0.3, stress ? 280000 : 350000, 0]);
  assert.equal(design.transfer?.enabled ? design.transfer.delayS : null, candidateId === 'transfer-5128' ? 2.375 : null);
  assert.deepEqual([definition.durationS, definition.integrationStepS, definition.initial.mode,
    definition.workload.requiredAccelerators, definition.recovery.dwellS], [expected.duration, 1, 'cold', 5128, 5]);
  assert.deepEqual(definition.disturbances.map(e => [e.kind, e.assetId, e.timeS]),
    expected.outages.flatMap(o => [['trip', o.asset, o.start], ['restore', o.asset, o.restore]]));
  const start = engine.initialize(design, definition);
  assert.deepEqual(start.experiment.initialState, initialState);
  let peakW = -Infinity, peakTimeS = null, samples = 0, intervals = 0;
  let coolantK = -Infinity, airK = -Infinity, thermalS = 0, serviceS = 0, unmet = 0, missing = 0;
  let maxCoolantK = -Infinity, maxAirK = -Infinity;
  const final = engine.advanceWithStep(design, start, expected.duration, [], 1, point => {
    samples++;
    if (point.gridW > peakW) { peakW = point.gridW; peakTimeS = point.timeS; }
    if (point.phase !== 'interval') return;
    intervals++;
    const dt = point.endTimeS - point.timeS;
    if (coolantK >= 318.15 || airK >= 313.15) thermalS += dt;
    if (missing > 0) serviceS += dt;
    unmet += missing * dt;
  }, (time, read) => {
    const { modules } = read();
    coolantK = Math.max(...modules.map(m => m.coolantK));
    airK = Math.max(...modules.map(m => m.airK));
    maxCoolantK = Math.max(maxCoolantK, coolantK);
    maxAirK = Math.max(maxAirK, airK);
    missing = 5128 - modules.reduce((total, m) => total + m.availableAccelerators, 0);
    assert.equal(missing, expected.outages.find(o => time >= o.start && time < o.resumed)?.lost ?? 0);
  });
  const saved = evidence.state.experiment.metrics;
  const metrics = final.experiment.metrics;
  // Each chunk repeats its boundary observation, with one initial reading
  // before the first chunk. The uninterrupted observer visits that time once.
  assert.deepEqual(evidence.peakSupply, { value: peakW, timeS: peakTimeS, assetId: 'shore/grid',
    samples: samples + Math.ceil(expected.duration / 10) });
  assert.equal(intervals, metrics.committedIntervals);
  assert.equal(metrics.thermalViolationS, thermalS);
  assert.deepEqual([metrics.maxCoolant.value, metrics.maxAir.value], [maxCoolantK, maxAirK]);
  assert.deepEqual([unmet, serviceS], [expected.unmet, expected.interrupted]);
  assert.deepEqual([metrics.elapsedS, metrics.shortfallAcceleratorS, metrics.serviceViolationS, metrics.longestInterruptionS],
    [expected.duration, expected.unmet, expected.interrupted, expected.longest]);
  assert.deepEqual(metrics.recoveryEpisodes.map(e => [e.referenceTimeS, e.onsetTimeS, e.confirmationTimeS]), expected.confirmations);
  assert.equal(evidence.recovery.confirmationTimeS, expected.confirmations.at(-1)?.[2] ?? null);
  assert.equal(evidence.incrementalShortfallAcceleratorS, expected.outages.length ? expected.unmet : null);
  assert.equal(metrics.unavailableS, 0);
  assert.equal(saved.trace.length, Math.min(160, metrics.trace.length));
  assert.equal(saved.traceTruncated, expected.duration === 600);
  assert.equal(saved.traceSamplesSeen, intervals + 1);
  // Only the chart is reduced. Compare the whole physical state, controller logs,
  // aggregate extrema, episode records and all non-chart evidence exactly.
  for (const point of saved.trace) assert.deepEqual(point, metrics.trace.find(p => p.timeS === point.timeS));
  metrics.trace = saved.trace;
  metrics.traceTruncated = saved.traceTruncated;
  assert.deepEqual(final, evidence.state);
  return { id: plan.id, unmet: expected.unmet, interrupted: expected.interrupted, thermalS,
    confirmationTimesS: expected.confirmations.map(e => e[2]), peakW, peakTimeS, intervals,
    maxCoolantK: metrics.maxCoolant.value, maxAirK: metrics.maxAir.value, traceLength: saved.trace.length };
}

function checkDecision(result, cells, tight) {
  const maxShortfall = tight ? 51280 : 51304, maxInterruption = tight ? 10 : 13;
  assert.equal(result.status, 'completed');
  assert.equal(result.evaluations.length, 4);
  for (const row of result.evaluations) {
    const transfer = row.candidateId === 'transfer-5128';
    const equipment = 641 * 250000 + 161 * 5000 + 2 * 8e6 + 5 * (575000 + 25000 + 600000)
      + 120000 + 2 * 25000 + 5 * 20000 + (transfer ? 80000 : 0);
    assert.deepEqual([row.includedCost.equipment, row.includedCost.totalUSD, row.rankingCostUSD],
      [equipment, equipment * 1.2 * 1.25, equipment * 1.2 * 1.25]);
    let feasible = true;
    for (const scenario of scenarios) {
      const r = reference(scenario, transfer);
      const cell = cells.find(c => c.candidateId === row.candidateId && c.sensitivityId === row.sensitivityId && c.scenarioId === scenario);
      const checks = [
        ['unmet-demand', r.unmet, r.outages.length ? maxShortfall : 0],
        ['total-interruption', r.interrupted, r.outages.length ? maxInterruption : 0],
        ['thermal-duration', cell.thermalS, 0], ['upstream-supply-peak', cell.peakW, 30e6],
        ['EL-01', 0, 0], ['NW-03', 0, 0], ['GE-01', 0, 0],
      ];
      if (r.outages.length) checks.push(['confirmed-recovery', r.confirmations.at(-1)[2], 45]);
      for (const [id, actual, threshold] of checks) {
        const q = row.requirements.find(v => v.id === id && v.scenarioId === scenario);
        const tol = id === 'upstream-supply-peak' ? 1e-6 : ['EL-01','NW-03','GE-01'].includes(id) ? 0 : 1e-8;
        assert.deepEqual([q.actual, q.threshold, q.margin, q.tolerance], [actual, threshold, threshold - actual, tol]);
        assert.equal(q.status, actual > threshold + tol ? 'violated' :
          threshold - actual <= Math.max(tol, threshold * 0.01) ? 'binding' : 'satisfied');
        if (actual > threshold + tol) feasible = false;
      }
    }
    assert.equal(row.feasibility, feasible ? 'feasible' : 'infeasible');
  }
  assert.equal(result.sensitivityRankings.length, 2);
  for (const ranking of [result.ranking, ...result.sensitivityRankings]) {
    assert.equal(ranking.scopeComplete, true);
    assert.equal(ranking.status, tight ? 'no-feasible-evaluated-candidate' : 'recommended');
    assert.deepEqual(ranking.winnerIds, tight ? [] : ['transfer-5128']);
  }
}

export function auditCampus(original, tighter, engine) {
  assert.equal(original.campaign.id, 'campus-transfer-5128-v1');
  const primary = original.result, strict = tighter.result;
  assert.equal(primary.plan.runs.length, 20);
  assert.deepEqual(primary.plan.runs, strict.plan.runs);
  const cells = [];
  for (const candidateId of candidates) for (const sensitivityId of profiles) for (const scenarioId of scenarios) {
    const plan = primary.plan.runs.find(r => r.candidateId === candidateId && r.scenarioId === scenarioId && r.sensitivityId === sensitivityId);
    const run = primary.runs.find(r => r.id === plan.id);
    assert.deepEqual(run, strict.runs.find(r => r.id === plan.id));
    const check = uninterrupted(engine, plan, run, reference(scenarioId, candidateId === 'transfer-5128'));
    cells.push({ candidateId, sensitivityId, scenarioId, ...check });
  }
  checkDecision(primary, cells, false);
  checkDecision(strict, cells, true);
  return cells;
}
