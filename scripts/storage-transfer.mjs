import assert from 'node:assert/strict';

// Supplemental #15 protocol, fixed before the first run on 2.3.1.
// Five cold Gen III modules, 5,128 accelerators, scalable network equipment
// but no network job dependency. Each of the 641 nodes draws 10,320 W at
// 0.8 utilization. All stores start full and have the same Wh rating, set
// for 1.5 s of full service at the single-node recipient's healthy bus.
// Trip at 2 s. Compare 2 and 2.375 s tie delays at h = 1, 0.5, 0.25 s.
// Require exact switching and project continuity from 3 s, first lost service
// within h of 3.5 s and unmet area within 8h of the continuous cutoff.
// Use STORAGE-PROTOCOL.md tolerances for energy, load, time and area.
// A short interval before the tie can admit a node after a longer one failed.
const tripS = 2, fullS = 1.5, endS = 12, nodeW = 10_320, eta = 0.95;
const steps = [1, 0.5, 0.25];

export async function storageTransfer(server) {
  const load = path => server.ssrLoadModule('/src/twin/' + path + '.ts');
  const { buildDesign, DEFAULT_CONFIG, withNetworkPreset } = await load('assets/design');
  const { withTransferPreset } = await load('transfer/design');
  const { resolveModuleEngineering } = await load('catalog/equipment');
  const { initialize, advanceWithStep, advance } = await load('engine/simulation');
  const { createExperimentDefinition } = await load('experiment/definition');
  const { experimentRecoveryReport } = await load('experiment/report');
  const { projectFile, serializeProject, parseProject, restoreProject } = await load('persistence/project');
  const campus = batteryWhPerModule => withNetworkPreset(buildDesign({
    ...DEFAULT_CONFIG, generation: 3, requestedAccelerators: 5128, workload: 0.8,
    supplyW: 30e6, batteryWhPerModule, batteryMaxWPerModule: 2.2e6,
    requireExternalNetwork: false, requireClusterNetwork: false,
  }), 'scalable-reference');
  // The storage rating changes mass and draft, hence seawater pipe length
  // and pump power. Solve C(P(C)) on healthy designs before any fault.
  function healthyCriticalW(design) {
    const equipment = resolveModuleEngineering(design, design.modules[4].id);
    return initialize(design).modules[4].pumpPowerW + equipment.cdu.ratings.capacityW
      + equipment.moduleSupport.ratings.capacityW + equipment.network.ratings.capacityW;
  }
  const ratedWh = criticalW => (criticalW + nodeW) * fullS / (0.9 * eta * 3600);
  let capacityWh = 0;
  for (let i = 0; i < 6; i++) {
    const next = ratedWh(healthyCriticalW(campus(capacityWh)));
    if (capacityWh === next) break;
    capacityWh = next;
  }
  const base = campus(capacityWh), criticalW = healthyCriticalW(base);
  assert.equal(capacityWh, ratedWh(criticalW));
  assert.deepEqual(base.modules.map(m => m.nodeCount), [160, 160, 160, 160, 1]);
  const recipient = base.modules[4];
  const fullW = criticalW + nodeW;
  const reserveWh = capacityWh * 0.1;
  const rows = [], failures = [];
  for (const delayS of [2, 2.375]) {
    const design = withTransferPreset(base, { delayS });
    assert.equal(healthyCriticalW(design), criticalW);
    const tieS = tripS + delayS, [route] = design.transfer.routes;
    assert.equal(route.recipientPlatformId, recipient.platformId);
    const disturbances = [{ id: 'feeder-loss', kind: 'trip', assetId: route.originalFeederId, timeS: tripS }];
    for (const stepS of steps) {
      const definition = createExperimentDefinition(design, { durationS: endS, integrationStepS: stepS, disturbances });
      const start = initialize(design, definition);
      assert.equal(start.modules[4].batteryWh, capacityWh);
      const at = (t, label) => `delay ${delayS}, step ${stepS}, t=${t}: ${label}`;
      function near(t, label, actual, expected, tolerance = 1e-8) {
        if (!Number.isFinite(actual) || !(Math.abs(actual - expected) <= tolerance))
          failures.push(at(t, `${label} ${actual}, expected ${expected} ± ${tolerance}`));
      }
      let previous, remainingJ = fullS * fullW, minWh = capacityWh;
      let firstLossS = null, lastLossEndS = null, violationS = 0, firstCriticalOffS = null;
      const dispatch = [];
      // Only the recipient loses supply. Recover its actual positive-duration
      // dispatch from integrals, never from a zero-duration panel reading.
      const final = advanceWithStep(design, start, endS, [], stepS, undefined, (t, copy) => {
        const now = copy(), m = now.experiment.metrics, store = now.modules[4].batteryWh;
        minWh = Math.min(minWh, store);
        assert(store >= reserveWh - 1e-8 && store <= capacityWh + 1e-8, at(t, 'storage bounds'));
        for (const donor of now.modules.slice(0, 4)) near(t, 'donor Wh', donor.batteryWh, capacityWh);
        near(t, 'campus balance Wh', now.gridEnergyWh - now.facilityEnergyWh, store - capacityWh, 1e-6);
        near(t, 'battery balance Wh', m.batteryChargeWh - m.batteryDischargeWh - m.batteryLossWh, store - capacityWh, 1e-6);
        if (previous) {
          const from = previous.timeS, dt = t - from, prior = previous.experiment.metrics;
          const dischargeWh = m.batteryDischargeWh - prior.batteryDischargeWh;
          const chargeWh = m.batteryChargeWh - prior.batteryChargeWh;
          assert(dt > 0 && dt <= stepS && dischargeWh >= 0 && chargeWh >= 0 && !(dischargeWh && chargeWh),
            at(t, 'positive interval with exclusive supply'));
          const area = m.shortfallAcceleratorS - prior.shortfallAcceleratorS;
          const served = 8 - area / dt;
          assert(served === 0 || served === 8, at(t, 'whole receiving node'));
          const itWh = now.itEnergyWh - previous.itEnergyWh;
          near(t, 'IT service Wh', itWh, (640 + served / 8) * nodeW * dt / 3600, 1e-6);
          near(t, 'violation s', m.serviceViolationS - prior.serviceViolationS, served ? 0 : dt);
          if (!served) { firstLossS ??= from; lastLossEndS = t; violationS += dt; }
          if (from >= tripS && from < tieS) {
            assert(t <= tieS, at(t, 'missed transfer boundary'));
            const expected = remainingJ + 1e-8 >= fullW * dt ? fullW
              : remainingJ + 1e-8 >= criticalW * dt ? criticalW : 0;
            remainingJ -= expected * dt;
            const busW = dischargeWh * 3600 / dt;
            if (busW === 0) firstCriticalOffS ??= from;
            near(t, 'admitted bus W', busW, expected, 1e-6);
            near(t, 'served accelerators', served, expected === fullW ? 8 : 0, 0);
            near(t, 'retained Wh', store, reserveWh + remainingJ / (eta * 3600));
            dispatch.push({ from, to: t, served, busW, expectedBusW: expected, storeWh: store,
              boundaryPumpW: previous.modules[4].pumpPowerW });
          } else {
            assert(t <= tripS || from >= tieS, at(t, 'missed trip boundary'));
            near(t, 'grid-backed discharge Wh', dischargeWh, 0);
            near(t, 'grid-backed service', served, 8, 0);
          }
        }
        previous = now;
      });
      const { metrics, status } = final.experiment, recovery = experimentRecoveryReport(final);
      const transitions = final.transfer.transitions.map(({ reason, timeS }) => [reason, timeS]);
      assert.deepEqual(final.appliedEventIds, ['feeder-loss']);
      assert.deepEqual(final.log.filter(e => e.kind === 'command').map(e => e.timeS), [tripS]);
      assert.deepEqual(transitions, [['FEEDER_FAULT', tripS], ['ISOLATION_CONFIRMED', tripS],
        ['EVALUATING', tripS], ['WAITING', tripS], ['TRANSFERRED', tieS]]);
      assert.deepEqual(final.transfer.splitTimesS, delayS === 2 ? [] : [tieS]);
      assert.equal(status, 'completed');
      assert.equal(metrics.controllerEvidenceTruncated, false);
      assert.equal(metrics.thermalViolationS, 0);
      assert.equal(metrics.unavailableS, 0);
      assert.equal(recovery.status, 'recovered');
      assert.equal(recovery.referenceEventId, 'feeder-loss');
      assert.equal(recovery.referenceEventTimeS, tripS);
      near(endS, 'first loss s', firstLossS, tripS + fullS, stepS + 1e-8);
      near(endS, 'first critical denial s', firstCriticalOffS, tripS + fullS, stepS + 1e-8);
      near(endS, 'final charge Wh', final.modules[4].batteryWh, capacityWh);
      near(endS, 'violation s', metrics.serviceViolationS, violationS);
      near(endS, 'unmet accelerator-s', metrics.shortfallAcceleratorS, (delayS - fullS) * 8, stepS * 8 + 1e-8);
      near(endS, 'first violation s', metrics.firstServiceViolationS, firstLossS);
      near(endS, 'recovery s', recovery.onsetTimeS, lastLossEndS);
      near(endS, 'dwell confirmation s', recovery.confirmationTimeS, lastLossEndS + 5);
      const waiting = advance(design, start, 3);
      assert.equal(waiting.transfer.attempts[0].status, 'waiting');
      const saved = serializeProject(projectFile(design, waiting));
      const restored = restoreProject(parseProject(saved));
      const resumed = advance(restored.design, restored.state, endS - 3);
      assert.deepEqual(projectFile(restored.design, resumed), projectFile(design, final));
      rows.push({
        stepS, delayS, transferS: tieS, capacityWh, criticalW, minWh, remainingUsableWh: Math.max(0, minWh - reserveWh),
        pumpEvents: metrics.controllerTransitions.filter(e => e.assetId.startsWith(recipient.id + '/pump-')),
        transitions, dispatch, firstLossS, firstCriticalOffS, violationS, unmetAcceleratorS: metrics.shortfallAcceleratorS,
        recoveryS: recovery.onsetTimeS, confirmationS: recovery.confirmationTimeS,
        gridWh: final.gridEnergyWh, facilityWh: final.facilityEnergyWh, itWh: final.itEnergyWh,
        dischargeWh: metrics.batteryDischargeWh, chargeWh: metrics.batteryChargeWh, lossWh: metrics.batteryLossWh,
        maxCoolantK: metrics.maxCoolant.value, maxAirK: metrics.maxAir.value, checkpointAt3sExact: true,
      });
    }
  }
  if (failures.length) throw Object.assign(new Error(failures.join('\n')), { rows, failures });
  return rows;
}
