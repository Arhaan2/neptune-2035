import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDecisionCampaign } from '../src/twin/decision/candidates';
import { exportDecisionCampaign, importDecisionCampaign, validateDecisionResult } from '../src/twin/decision/evidence';
import {
  assembleDecisionResult, campusModuleWork, executeDecisionRun, planDecisionCampaign, runDecisionCampaign,
} from '../src/twin/decision/runner';
import type { DecisionResult, DecisionRunEvidence, DecisionRunExecutor } from '../src/twin/decision/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function expectUnresolved(result: DecisionResult) {
  for (const row of [result.ranking, ...result.sensitivityRankings]) {
    expect(row.scopeComplete).toBe(false);
    expect(row.status).toBe('evaluation-incomplete');
    expect(row.winnerIds).toEqual([]);
  }
}

describe('Campus decision execution budgets', () => {
  it('reserves initial boundaries, commands and split deadlines before dispatch', async () => {
    const campaign = createDecisionCampaign('campus');
    const plan = planDecisionCampaign(campaign);
    expect(plan).toMatchObject({ totalRuns: 20, estimatedModuleSteps: 16_800 });
    expect(campusModuleWork(plan)).toBe(16_800 + 5 * (20 + 32 + 4));
    expect(campaign.execution.maxModuleSteps).toBe(18_000);
    const execute = vi.fn<DecisionRunExecutor>();
    for (const maxModuleSteps of [16_799, 17_079, 18_001]) {
      campaign.execution.maxModuleSteps = maxModuleSteps;
      await expect(runDecisionCampaign(campaign, { executor: execute })).rejects.toThrow();
    }
    expect(execute).not.toHaveBeenCalled();
  });

  it('preserves a bounded checkpoint and unresolved coverage when one cell runs out of work', async () => {
    const campaign = createDecisionCampaign('campus');
    const plan = planDecisionCampaign(campaign);
    const run = plan.runs.find(r => r.scenarioId === 'thermal')!;
    const cell = await executeDecisionRun(run, { ...campaign.execution, maxModuleSteps: 50, traceSamples: 2 });
    expect(cell).toMatchObject({
      status: 'resource-limited',
      state: { timeS: 10, experiment: { status: 'resource-limited', metrics: { elapsedS: 10, traceTruncated: true } } },
      peakSupply: { samples: 22 },
    });
    expect(cell.state!.experiment!.metrics.trace).toHaveLength(2);
    const partial = assembleDecisionResult(campaign, plan, [cell]);
    expect(partial.status).toBe('incomplete');
    expectUnresolved(partial);
    expect(partial.coverage).toEqual({ planned: 20, completed: 0, fullyEvaluatedCandidates: 0 });
    expect(partial.evaluations.find(e => e.candidateId === cell.candidateId && e.sensitivityId === cell.sensitivityId))
      .toMatchObject({ execution: 'resource-limited', feasibility: 'unresolved' });
  });

  it('checks every dispatch including the extra transfer split, independently of chart thinning', async () => {
    const campaign = createDecisionCampaign('campus');
    campaign.execution.traceSamples = 8;
    const plan = planDecisionCampaign(campaign);
    const run = plan.runs.find(r => r.candidateId === 'transfer-5128' &&
      r.scenarioId === 'sequential' && r.sensitivityId === 'central')!;
    const cell = await executeDecisionRun(run, campaign.execution);
    expect(cell.status).toBe('completed');
    expect(cell.state?.transfer?.splitTimesS).toEqual([7.375]);
    const partial = assembleDecisionResult(campaign, plan, [cell]);
    const imported = importDecisionCampaign(exportDecisionCampaign(campaign, partial)).result;
    const metrics = imported.runs[0].state!.experiment!.metrics;
    const peak = imported.runs[0].peakSupply!;
    expect(peak.samples).toBe(129);
    expect(metrics).toMatchObject({ elapsedS: 60, committedIntervals: 61, traceSamplesSeen: 62, traceTruncated: true });
    expect(metrics.trace).toHaveLength(8);
    peak.samples--;
    expect(() => validateDecisionResult(campaign, imported)).toThrow(/every interval and boundary/);
    peak.samples++;
    metrics.traceSamplesSeen--;
    expect(() => validateDecisionResult(campaign, imported)).toThrow(/chart coverage/);
    metrics.traceSamplesSeen++;
    metrics.trace.splice(1, 0, { ...metrics.trace[0], timeS: 1 });
    expect(() => validateDecisionResult(campaign, imported)).toThrow(/trace exceeds/);
  });

  it('enforces one clock across both lanes and exports explicit gaps even if workers never reply', async () => {
    const campaign = createDecisionCampaign('campus');
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const pending = runDecisionCampaign(campaign, {
      executor: async (_run, _settings, signal) => {
        signals.push(signal!);
        return new Promise<DecisionRunEvidence>(() => {});
      },
    });
    expect(signals).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(119_999);
    expect(signals.every(s => !s.aborted)).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;
    expect(signals.every(s => s.aborted)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    expect(result.runs).toHaveLength(20);
    expect(result.runs.every(r => r.status === 'resource-limited' && r.state === null)).toBe(true);
    expect(result.status).toBe('incomplete');
    expect(result.coverage.completed).toBe(0);
    expectUnresolved(result);
    const imported = importDecisionCampaign(exportDecisionCampaign(campaign, result));
    expect(imported.result.runs).toEqual(result.runs);
    expect(imported.result.ranking).toEqual(result.ranking);
  });

  it('rejects a late reply even when the timer task has not run yet', async () => {
    const campaign = createDecisionCampaign('campus');
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const executor = vi.fn<DecisionRunExecutor>(async () => {
      now.mockReturnValue(120_001);
      throw Error('Late worker failure');
    });
    const result = await runDecisionCampaign(campaign, { executor });
    expect(executor).toHaveBeenCalledTimes(1);
    expect(result.runs.every(r => r.status === 'resource-limited')).toBe(true);
    expect(result.coverage.completed).toBe(0);
    expectUnresolved(result);
  });

  it('keeps the last accepted cell and ignores a matching late completion after cancellation', async () => {
    const campaign = createDecisionCampaign('campus');
    const plan = planDecisionCampaign(campaign);
    const first = await executeDecisionRun(plan.runs[0], campaign.execution);
    const next = await executeDecisionRun(plan.runs[1], campaign.execution);
    expect([first.status, next.status]).toEqual(['completed', 'completed']);
    const controller = new AbortController();
    const updates: DecisionResult[] = [];
    let reply!: (result: DecisionRunEvidence) => void;
    const held = new Promise<DecisionRunEvidence>(resolve => { reply = resolve; });
    const pending = runDecisionCampaign(campaign, {
      signal: controller.signal,
      executor: async run => run.id === first.id ? first : held,
      onProgress: result => {
        updates.push(result);
        if (result.coverage.completed === 1) controller.abort();
      },
    });
    const cancelled = await pending;
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.coverage).toEqual({ planned: 20, completed: 1, fullyEvaluatedCandidates: 0 });
    expect(cancelled.runs.find(r => r.id === next.id)?.status).toBe('cancelled');
    expectUnresolved(cancelled);
    const count = updates.length;
    reply(next);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(updates).toHaveLength(count);
    expect(cancelled.coverage.completed).toBe(1);
  });
});
