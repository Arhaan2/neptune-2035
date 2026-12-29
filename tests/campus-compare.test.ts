import { advance, initialize } from '../src/twin/engine/simulation';
import { projectFile, parseProject, restoreProject, serializeProject } from '../src/twin/persistence/project';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  assembleDecisionResult, campusComparison, campusReport, compareReproduction, createDecisionCampaign, decisionCampaignIdentity,
  exportDecisionCampaign, importDecisionCampaign, planDecisionCampaign, runDecisionCampaign,
  validateDecisionCampaign, type DecisionCampaign, type DecisionResult,
} from '../src/twin/decision';

const campus = createDecisionCampaign('campus');
const radial = 'radial-5128';
const transfer = 'transfer-5128';
const feeder = 'platform-002/segment-feeder';
const core = 'shore/cluster-core';
const profiles = ['central', 'joint-stress'];

describe('Campus transfer study design', () => {
  it('pairs a native radial feeder with an installed transfer path for the same five modules', () => {
    const [direct, tied] = campus.candidates;
    expect(campus.id).toBe('campus-transfer-5128-v1');
    expect(campus.candidates.map(c => c.id)).toEqual([radial, transfer]);
    expect(direct.design.transfer).toBeUndefined();
    expect(direct.design.modules.at(-1)?.powerDomainId).toBe(feeder);
    expect(tied.design.transfer).toMatchObject({ enabled: true, delayS: 2.375, routes: [{
      donorPlatformId: 'platform-001', recipientPlatformId: 'platform-002', originalFeederId: feeder,
      receivingBusId: 'platform-002/receiving-bus',
    }] });
    expect(tied.design.config).toEqual(direct.design.config);
    expect(tied.physicalIdentity).not.toBe(direct.physicalIdentity);
    for (const { design } of campus.candidates) {
      expect(design.config).toMatchObject({
        generation: 3, requestedAccelerators: 5128, workload: 0.8, standbyPumps: 1, seawaterK: 291.15,
        batteryWhPerModule: 0, supplyW: 30e6, requireClusterNetwork: true, requireExternalNetwork: false,
      });
      expect(design.provisionedAccelerators).toBe(5128);
      expect(design.nodeCount).toBe(641);
      expect(design.modules.map(m => m.nodeCount)).toEqual([160, 160, 160, 160, 1]);
      expect(design.equipment?.workloadProfile.clusterBitSPerNode).toBe(100e6);
      expect(design.assets.find(a => a.id === core)?.ratings.switchingCapacityBitS).toBe(3.2e12);
      expect(design.connections.filter(c => c.from === core && c.medium === 'cluster').map(c => c.capacity))
        .toEqual([400e9, 400e9]);
    }
  });

  it('matches every fault to its own 60 s baseline and resolves the actual affected inventory', () => {
    const plan = planDecisionCampaign(campus);
    expect(plan).toMatchObject({ candidates: 2, scenarios: 5, sensitivities: 2, totalRuns: 20, sharedBaselines: 12 });
    expect(new Set(plan.runs.map(r => r.id)).size).toBe(20);
    for (const run of plan.runs) {
      const { initialState, definition, scenarioId, sensitivityId, candidateId } = run;
      expect(definition.initial.mode).toBe('cold');
      expect(definition.durationS).toBe(scenarioId === 'thermal' ? 600 : 60);
      expect(definition.workload.requiredAccelerators).toBe(5128);
      expect(initialState.timeS).toBe(0);
      for (const m of initialState.modules)
        expect(m).toMatchObject({ coolantK: 303.15, airK: 298.15, batteryWh: 0 });
      const stress = sensitivityId === 'joint-stress';
      expect(run.design.config).toMatchObject({
        idleFraction: stress ? 0.4 : 0.3, exchangerUAWPerK: stress ? 280_000 : 350_000, foulingResistanceKPerW: 0,
      });
      const events = [];
      if (scenarioId === 'eligible-feeder' || scenarioId === 'sequential')
        events.push([feeder, 5, 8], [feeder, 15, 8]);
      if (scenarioId === 'shared-core' || scenarioId === 'sequential')
        events.push([core, 30, 5128], [core, 40, 5128]);
      expect(run.footprints.map(f => [f.assetId, f.timeS, f.installedAcceleratorsInScope])).toEqual(events);
      expect(definition.disturbances.map(e => e.kind)).toEqual(events.map((_, i) => i % 2 ? 'restore' : 'trip'));
      if (!events.length) {
        expect(run.baselineId).toBeNull();
        continue;
      }
      const baseline = plan.runs.find(r => r.id === run.baselineId)!;
      expect(baseline).toMatchObject({ candidateId, sensitivityId, scenarioId: 'nominal' });
      expect(baseline.initialStateIdentity).toBe(run.initialStateIdentity);
      expect(baseline.initialState).toEqual(initialState);
    }
  });

  it.each([
    ['downgraded fixture', (c: DecisionCampaign) => { c.fixture = 'transfer'; }],
    ['disguised legacy study', (c: DecisionCampaign) => { c.fixture = 'transfer'; c.id = 'phase6-transfer'; }],
    ['borrowed identity', (c: DecisionCampaign) => { c.id = 'phase6-transfer'; }],
    ['disabled installed tie', (c: DecisionCampaign) => { c.candidates[1].design.transfer!.enabled = false; }],
    ['later core restoration', (c: DecisionCampaign) => { c.scenarios[2].disturbances![1].timeS++; }],
    ['missing sequential case', (c: DecisionCampaign) => { c.scenarios.splice(3, 1); }],
    ['shortened thermal window', (c: DecisionCampaign) => { c.scenarios[4].durationS = 120; }],
    ['lost joint stress', (c: DecisionCampaign) => { c.sensitivities.pop(); }],
    ['looser tolerances', (c: DecisionCampaign) => { c.tolerances.seconds = 1e-5; }],
  ] as const)('rejects a changed study with %s', (_label, mutate) => {
    const edited = structuredClone(campus);
    mutate(edited);
    expect(() => validateDecisionCampaign(edited)).toThrow();
  });
});

describe('Complete 5,128-accelerator campus comparison', () => {
  let result: DecisionResult;
  beforeAll(async () => { result = await runDecisionCampaign(campus); }, 120_000);

  it('preserves the benefit for eight accelerators and counts the shared outage against both designs', () => {
    expect(result.status).toBe('completed');
    expect(result.coverage).toEqual({ completed: 20, planned: 20, fullyEvaluatedCandidates: 2 });
    for (const sensitivityId of profiles) for (const candidateId of [radial, transfer]) {
      const scenario = (id: string) => result.runs.find(r => r.candidateId === candidateId &&
        r.sensitivityId === sensitivityId && r.scenarioId === id)!;
      const withTie = candidateId === transfer;
      const feederTime = withTie ? 2.375 : 10;
      const feederRecovery = withTie ? [5, 7.375, 12.375] : [5, 15, 20];
      const coreRecovery = [30, 40, 45];
      for (const [id, lost, seconds, recoveries] of [
        ['nominal', 0, 0, []],
        ['eligible-feeder', 8 * feederTime, feederTime, [feederRecovery]],
        ['shared-core', 51_280, 10, [coreRecovery]],
        ['sequential', 51_280 + 8 * feederTime, 10 + feederTime, [feederRecovery, coreRecovery]],
        ['thermal', 0, 0, []],
      ] as const) {
        const run = scenario(id);
        const { metrics, evaluation } = run.state!.experiment!;
        expect(metrics).toMatchObject({
          shortfallAcceleratorS: lost, serviceViolationS: seconds, interruptionCount: recoveries.length,
          thermalViolationS: 0, unavailableS: 0, batteryDischargeWh: 0, recoveryEvidenceTruncated: false,
        });
        expect(metrics.recoveryEpisodes.map(e => [e.referenceTimeS, e.onsetTimeS, e.confirmationTimeS])).toEqual(recoveries);
        expect(run.recovery?.confirmationTimeS).toBe(recoveries.at(-1)?.[2] ?? null);
        expect(run.incrementalShortfallAcceleratorS).toBe(recoveries.length ? lost : null);
        expect(evaluation.outcome).toBe(lost ? 'FAIL' : 'PASS');
      }
      const sustained = scenario('thermal');
      const metrics = sustained.state!.experiment!.metrics;
      expect(metrics).toMatchObject({ elapsedS: 600, committedIntervals: 600, traceSamplesSeen: 601, traceTruncated: true });
      expect(metrics.trace).toHaveLength(160);
      expect(metrics.maxCoolant!.value).toBeLessThan(318.15);
      expect(metrics.maxAir!.value).toBeLessThan(313.15);
      expect(sustained.peakSupply?.samples).toBe(1261);
      expect(sustained.peakSupply!.value).toBeLessThan(30e6);
      const row = result.evaluations.find(e => e.sensitivityId === sensitivityId && e.candidateId === candidateId)!;
      expect(row.worst).toMatchObject({ shortfallAcceleratorS: 51_280 + 8 * feederTime,
        totalInterruptionS: 10 + feederTime, longestInterruptionS: 10, recoveryConfirmationS: 45, thermalViolationS: 0 });
      expect(row.requirements.find(r => r.id === 'upstream-supply-peak' && r.scenarioId === 'thermal'))
        .toMatchObject({ actual: sustained.peakSupply!.value, threshold: 30e6, status: 'satisfied' });
      expect(row.feasibility).toBe(withTie ? 'feasible' : 'infeasible');
    }
  });

  it('includes the added switchgear cost and requires both assumptions before recommending', () => {
    for (const ranking of result.sensitivityRankings) {
      expect(ranking).toMatchObject({ scopeComplete: true, status: 'recommended', winnerIds: [transfer] });
      const cost = (id: string) => result.evaluations.find(r =>
        r.sensitivityId === ranking.sensitivityId && r.candidateId === id)!.includedCost;
      expect(cost(transfer).equipment - cost(radial).equipment).toBe(80_000);
      expect(cost(transfer).totalUSD - cost(radial).totalUSD).toBe(120_000);
    }
    const central = result.runs.filter(r => r.sensitivityId === 'central');
    const partial = assembleDecisionResult(campus, result.plan, central);
    expect(partial.coverage).toMatchObject({ completed: 10, planned: 20 });
    const missing = campusComparison(campus, partial, 'joint-stress');
    expect(missing.rows.every(row => row.avoidedAcceleratorS === null)).toBe(true);
    for (const r of [partial.ranking, ...partial.sensitivityRankings])
      expect(r).toMatchObject({ status: 'evaluation-incomplete', scopeComplete: false, winnerIds: [] });
  });

  it('finds no feasible design under stricter service limits using the same physical runs', () => {
    const strict = createDecisionCampaign('campus', { requirements: {
      faultUnmetAcceleratorS: 51_280, totalInterruptionS: 10,
    } });
    const plan = planDecisionCampaign(strict);
    expect(plan.campaignIdentity).not.toBe(decisionCampaignIdentity(campus));
    expect(plan.runs.map(r => r.definition)).toEqual(result.plan.runs.map(r => r.definition));
    const tighter = assembleDecisionResult(strict, plan, result.runs);
    expect(tighter.status).toBe('completed');
    for (const r of [tighter.ranking, ...tighter.sensitivityRankings])
      expect(r).toMatchObject({ status: 'no-feasible-evaluated-candidate', scopeComplete: true, winnerIds: [] });
  });

  it('continues through a pending tie, feeder restoration and both shared-core events after a project round trip', () => {
    for (const run of result.plan.runs.filter(r => r.scenarioId === 'sequential')) {
      const snapshot = advance(run.design, initialize(run.design, run.definition), 7);
      if (run.candidateId === transfer) expect(snapshot.transfer?.attempts[0].status).toBe('waiting');
      const file = serializeProject(projectFile(run.design, snapshot));
      const restored = restoreProject(parseProject(file));
      expect(advance(restored.design, restored.state, 53)).toEqual(result.runs.find(r => r.id === run.id)!.state);
    }
  }, 30_000);

  it('round-trips all evaluated limits, physical inputs and outcomes as supplied evidence', () => {
    const text = exportDecisionCampaign(campus, result);
    expect(Buffer.byteLength(text)).toBeLessThan(32 * 1024 * 1024);
    const imported = importDecisionCampaign(text);
    expect(imported.campaign).toEqual(campus);
    expect(imported.result.provenance).toBe('imported-supplied-evidence');
    expect(imported.result.ranking).toMatchObject({ status: 'recommended', winnerIds: [transfer] });
    expect(compareReproduction(imported, result)).toEqual({ matches: true, differences: [] });
    for (const profile of profiles) {
      const { rows, additionalIncludedUSD } = campusComparison(imported.campaign, imported.result, profile);
      expect(additionalIncludedUSD).toBe(120_000);
      expect(rows.map(r => [r.scenario.id, r.avoidedAcceleratorS])).toEqual([
        ['nominal', 0], ['eligible-feeder', 61], ['shared-core', 0], ['sequential', 61], ['thermal', 0],
      ]);
      expect(rows.find(r => r.scenario.id === 'sequential')).toMatchObject({
        without: { confirmationsS: [20, 45] }, withTransfer: { confirmationsS: [12.375, 45] },
      });
    }
    const report = campusReport(imported.campaign, imported.result);
    expect(report).toContain('600 s');
    expect(report).toContain('51360 | 51299 | 61');
  }, 30_000);
});
