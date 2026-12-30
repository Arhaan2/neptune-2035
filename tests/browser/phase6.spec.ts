import { withVisibleControl } from './visible-controls';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs/promises';
import type { DecisionExport } from '../../src/twin/decision/types';

const button = (page: Page, name: string) => page.getByRole('button', { includeHidden: true, name, exact: true });
const panel = (page: Page) => page.getByRole('region', { includeHidden: true, name: 'Phase 6 decision support', exact: true });
async function setup(page: Page, fallback = true) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fallback ? './?fallback=1' : './');
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  await button(page, 'Compare').click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText('Simulated, design-stage prototype; physical validation pending.');
  await expect(button(page, 'Start decision campaign')).toBeEnabled();
}
async function download(page: Page, trigger: () => Promise<unknown>) {
  const pending = page.waitForEvent('download'); await trigger(); const file = await pending;
  expect(await file.failure()).toBeNull(); const path = await file.path();
  if (!path) throw Error('Actual native export missing.');
  return JSON.parse(await fs.readFile(path, 'utf8'));
}
async function exported(page: Page): Promise<DecisionExport> { return download(page, () => withVisibleControl(page, button(page, 'Export decision campaign'), control => control.click())); }
const metricsByRunId = (campaign: DecisionExport) => campaign.result.runs.map(run => ({ id: run.id, metrics: run.state?.experiment?.metrics })).sort((a, b) => a.id.localeCompare(b.id));
async function run(page: Page, fixture: string) {
  await withVisibleControl(page, page.getByLabel('Decision fixture', { exact: true }), control => control.selectOption(fixture));
  await withVisibleControl(page, button(page, 'Start decision campaign'), control => control.click());
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status', 'completed');
  await expect(button(page, 'Export decision campaign')).toBeEnabled();
  return exported(page);
}
function observe(page: Page) {
  const errors: string[] = [], workers: string[] = [], failedRequests: string[] = [];
  page.on('worker', worker => workers.push(worker.url()));
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) failedRequests.push(`HTTP ${response.status()}: ${response.url()}`); });
  page.on('requestfailed', request => { if (/\.(js|css|svg|png)(\?|$)/.test(request.url())) failedRequests.push(`${request.failure()?.errorText}: ${request.url()}`); });
  return { errors, workers, failedRequests };
}
async function evidence(info: TestInfo, name: string, payload: unknown, observed: ReturnType<typeof observe>) {
  expect(observed.workers.length).toBeGreaterThan(0); expect(observed.errors).toEqual([]); expect(observed.failedRequests).toEqual([]);
  await info.attach(name, { body: JSON.stringify({ browser: info.project.name, payload, observed }), contentType: 'application/json' });
}

test('PH6 A real worker recommendation exports complete evidence and explicitly loads the selected experiment', async ({ page }, info) => {
  const observed = observe(page); await setup(page);
  const before = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  const campaign = await run(page, 'transfer');
  expect(campaign).toMatchObject({ kind: 'neptune-decision-evidence', version: 'decision-campaign-1', result: { provenance: 'executed', status: 'completed', ranking: { status: 'recommended', winnerIds: ['iii-24'], scopeComplete: true }, coverage: { completed: 6, planned: 6, fullyEvaluatedCandidates: 3 } } });
  expect(campaign.result.runs).toHaveLength(6);
  const ii = campaign.result.runs.find(r => r.candidateId === 'ii-24' && r.scenarioId === 'eligible-feeder')!;
  const iii = campaign.result.runs.find(r => r.candidateId === 'iii-24' && r.scenarioId === 'eligible-feeder')!;
  expect(ii.state!.experiment!.metrics.shortfallAcceleratorS).toBe(80);
  expect(iii.state!.experiment).toMatchObject({ evaluation: { outcome: 'FAIL' }, metrics: { shortfallAcceleratorS: 19, serviceViolationS: 2.375, pendingRecovery: { onsetTimeS: 4.375, confirmationTimeS: 9.375 } } });
  const untouched = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  expect(untouched.checkpoint).toEqual(before.checkpoint);
  await withVisibleControl(page, page.getByTestId('decision-row-iii-24').getByRole('button', { includeHidden: true, name: 'Inspect candidate', exact: true }), control => control.click());
  await withVisibleControl(page, page.getByLabel('Decision scenario', { exact: true }), control => control.selectOption('nominal'));
  await withVisibleControl(page, button(page, 'Load selected candidate'), control => control.click());
  await expect(button(page, 'Run selected experiment')).toBeEnabled();
  await button(page, 'Operate').click(); await button(page, 'Compare').click();
  await expect(page.getByLabel('Decision scenario', { exact: true })).toHaveValue('nominal');
  await withVisibleControl(page, button(page, 'Run selected experiment'), control => control.click());
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-time', '12');
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  const loaded = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  const expected = campaign.result.plan.runs.find(r => r.candidateId === 'iii-24' && r.scenarioId === 'nominal')!;
  expect(loaded.checkpoint.state.experiment.definition).toEqual(expected.definition);
  expect(loaded.checkpoint.state.experiment.initialState).toEqual(expected.initialState);
  expect(loaded.checkpoint.state.experiment.metrics.shortfallAcceleratorS).toBe(0);
  expect(loaded.checkpoint.state.experiment.definition.disturbances).toEqual([]);
  await evidence(info, 'phase6-native-transfer-and-selected-nominal', { campaign, loaded }, observed);
});

test('PH6 B no-benefit suites remain infeasible while C nominal-only selects lower included-cost II', async ({ page }, info) => {
  const observed = observe(page); await setup(page);
  const campaigns: DecisionExport[] = [];
  for (const fixture of ['no-benefit-bus', 'no-benefit-source']) {
    const campaign = await run(page, fixture); campaigns.push(campaign);
    expect(campaign.result.ranking).toMatchObject({ status: 'no-feasible-evaluated-candidate', winnerIds: [], scopeComplete: true });
    expect(campaign.result.coverage.completed).toBe(campaign.result.coverage.planned);
    expect(campaign.result.evaluations.every(row => row.feasibility === 'infeasible')).toBe(true);
  }
  const nominal = await run(page, 'nominal'); campaigns.push(nominal);
  expect(nominal.result.ranking.winnerIds).toEqual(['ii-24']);
  expect(nominal.result.ranking.feasibleCandidateIds).toHaveLength(3);
  await expect(page.getByTestId('decision-recommendation')).toContainText('Nominal-only coverage');
  await evidence(info, 'phase6-native-honest-no-feasible-and-nominal', campaigns, observed);
});

test('PH6 F native import marks supplied evidence and recomputes through new workers after refresh', async ({ page }, info) => {
  const observed = observe(page); await setup(page);
  const source = await run(page, 'transfer');
  await withVisibleControl(page, page.getByLabel('Import decision campaign', { exact: true }), control => control.setInputFiles({ name: 'phase6-export.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(source)) }));
  await expect(page.getByTestId('decision-recommendation')).toContainText('Imported supplied evidence');
  expect((await exported(page)).result.provenance).toBe('imported-supplied-evidence');
  await expect(panel(page)).toContainText('Decision draft and bounded evidence stored on this device.');
  await page.reload(); await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  await button(page, 'Compare').click();
  await expect(button(page, 'Recompute imported campaign')).toBeEnabled();
  const priorWorkers = observed.workers.length;
  await withVisibleControl(page, button(page, 'Recompute imported campaign'), control => control.click());
  await expect(page.getByTestId('decision-reproduction')).toContainText('Reproduction matched');
  const reproduced = await exported(page);
  expect(reproduced.result.provenance).toBe('executed');
  expect(reproduced.result.ranking).toEqual(source.result.ranking);
  expect(metricsByRunId(reproduced)).toEqual(metricsByRunId(source));
  expect(observed.workers.length).toBeGreaterThan(priorWorkers);
  await evidence(info, 'phase6-native-import-refresh-reproduction', { source, reproduced }, observed);
});

test('PH6 cancellation remains incomplete and edits stale prior results on keyboard mobile fallback', async ({ page }, info) => {
  const observed = observe(page); await setup(page); await expect(page.locator('canvas')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await withVisibleControl(page, page.getByLabel('Decision fixture', { exact: true }), control => control.selectOption('sensitivity'));
  await withVisibleControl(page, button(page, 'Start decision campaign'), control => control.focus()); await page.keyboard.press('Enter');
  await withVisibleControl(page, button(page, 'Cancel decision campaign'), control => control.click());
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status', 'cancelled');
  const cancelled = await exported(page);
  expect(cancelled.result.status).toBe('cancelled'); expect(cancelled.result.ranking.scopeComplete).toBe(false);
  expect(cancelled.result.ranking.status).not.toBe('recommended');
  expect(cancelled.result.coverage.completed).toBeLessThan(cancelled.result.coverage.planned);
  const completed = await run(page, 'transfer'); expect(completed.result.ranking.winnerIds).toEqual(['iii-24']);
  await withVisibleControl(page, page.getByLabel('Decision interruption seconds', { exact: true }), control => control.fill('2'));
  await expect(page.getByTestId('decision-stale')).toBeVisible();
  await expect(page.getByTestId('decision-recommendation')).toContainText('Historical result');
  await withVisibleControl(page, button(page, 'Start decision campaign'), control => control.click());
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status', 'completed');
  const tightened = await exported(page); expect(tightened.result.ranking.winnerIds).toEqual([]);
  expect(tightened.result.ranking.status).toBe('no-feasible-evaluated-candidate');
  await expect.poll(() => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
  await page.screenshot({ path: info.outputPath('phase6-mobile-fallback.png'), fullPage: true });
  await evidence(info, 'phase6-native-cancel-restart-staleness', { cancelled, completed, tightened }, observed);
});

test('PH6 D actual whole-run supply ceiling chooses the largest passing discrete requested workload', async ({ page }, info) => {
  const observed = observe(page); await setup(page, false);
  const campaign = await run(page, 'sizing');
  expect(campaign.result.ranking.winnerIds).toEqual(['ii-40']);
  expect(campaign.result.coverage).toMatchObject({ completed: 12, planned: 12, fullyEvaluatedCandidates: 6 });
  const passing = campaign.result.evaluations.find(row => row.candidateId === 'ii-40')!, larger = campaign.result.evaluations.find(row => row.candidateId === 'ii-48')!;
  expect(passing.feasibility).toBe('feasible'); expect(passing.worst.peakSupplyW).toBeCloseTo(113505.311811, 5);
  expect(larger.feasibility).toBe('infeasible'); expect(larger.worst.peakSupplyW).toBeCloseTo(124361.611487, 5);
  expect(larger.requirements.some(item => item.unit === 'W' && item.status === 'violated' && item.threshold === 120000)).toBe(true);
  expect(campaign.campaign.scenarios.find(s => s.kind === 'thermal')).toMatchObject({ durationS: 120, settling: 'not-requested' });
  await evidence(info, 'phase6-native-integer-sizing', campaign, observed);
});

test('PH6 E all81 paired assumption cells execute through the bounded native workers', async ({ page }, info) => {
  const observed = observe(page); await setup(page);
  await withVisibleControl(page, page.getByLabel('Decision fixture', { exact: true }), control => control.selectOption('sensitivity'));
  await withVisibleControl(page, button(page, 'Start decision campaign'), control => control.click());
  // Condition-based worker completion within the unchanged 60-second browser test budget.
  await page.waitForFunction(() => document.querySelector('[data-testid="decision-coverage"]')?.getAttribute('data-status') === 'completed');
  const campaign = await exported(page);
  expect(campaign.result.coverage).toEqual({ completed: 81, planned: 81, fullyEvaluatedCandidates: 3 });
  expect(campaign.result.status).toBe('completed'); expect(campaign.result.ranking.winnerIds).toEqual(['iii-24']);
  expect(campaign.result.sensitivityRankings).toHaveLength(9);
  for (const ranking of campaign.result.sensitivityRankings) {
    expect(ranking.scopeComplete).toBe(true); expect(ranking.winnerIds).toEqual(['iii-24']);
  }
  expect(campaign.campaign.sensitivityNote).toContain('Joint combinations are untested');
  expect(campaign.result.sensitivityConclusion).toContain('unchanged winner set');
  for (const thermal of campaign.result.runs.filter(run => run.scenarioId === 'thermal')) expect(thermal.state!.experiment).toMatchObject({ warmup: { status: 'not-requested' }, metrics: { elapsedS: 120 } });
  for (const candidate of campaign.campaign.candidates) for (const scenario of campaign.campaign.scenarios) {
    const central = campaign.result.runs.find(run => run.candidateId === candidate.id && run.scenarioId === scenario.id && run.sensitivityId === 'central')!;
    for (const cost of campaign.result.runs.filter(run => run.candidateId === candidate.id && run.scenarioId === scenario.id && run.sensitivityId.startsWith('cost-'))) expect(cost.state!.experiment!.metrics).toEqual(central.state!.experiment!.metrics);
  }
  await evidence(info, 'phase6-native-complete-paired-sensitivity', campaign, observed);
});

test('PH6 nominal assessed limits keep the evaluated allowance when the draft changes', async ({ page }) => {
  await setup(page);
  await page.getByLabel('Decision fixture', { exact: true }).selectOption('nominal');
  const thermal = page.getByLabel('Decision thermal violation seconds', { exact: true });
  await thermal.fill('5');
  await button(page, 'Start decision campaign').click();
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status', 'completed');
  const limits = page.getByTestId('decision-recommendation').locator('.decision-assessed-limits');
  await limits.locator('summary').click();
  const nominal = limits.getByRole('listitem').filter({ hasText: 'nominal · thermal-duration' });
  await expect(nominal).toContainText('0 ≤ 5 s');
  await thermal.fill('7');
  await expect(page.getByTestId('decision-stale')).toBeVisible();
  await expect(nominal).toContainText('0 ≤ 5 s');
});

test('PH6 E frozen50millionUSD budget passes central and rejects the upper included-cost bound in the UI', async ({ page }, info) => {
  const observed = observe(page); await setup(page);
  await withVisibleControl(page, page.getByLabel('Decision fixture', { exact: true }), control => control.selectOption('nominal'));
  await withVisibleControl(page, page.getByLabel('Decision budget USD', { exact: true }), control => control.fill('50000000'));
  await withVisibleControl(page, button(page, 'Start decision campaign'), control => control.click());
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status', 'completed');
  const central = await exported(page); expect(central.result.ranking.winnerIds).toEqual(['ii-24']);
  await withVisibleControl(page, page.getByLabel('Decision budget basis', { exact: true }), control => control.selectOption('upper-bound'));
  await expect(page.getByTestId('decision-stale')).toBeVisible();
  await withVisibleControl(page, button(page, 'Start decision campaign'), control => control.click());
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status', 'completed');
  const upper = await exported(page);
  expect(upper.result.ranking).toMatchObject({ status: 'no-feasible-evaluated-candidate', winnerIds: [], scopeComplete: true });
  for (const row of upper.result.evaluations) {
    const original = central.result.evaluations.find(item => item.candidateId === row.candidateId)!;
    expect(original.feasibility).toBe('feasible'); expect(row.budgetCostUSD).toBe(original.includedCost.totalUSD * 1.5);
    expect(row.requirements.find(item => item.id === 'included-cost-budget')).toMatchObject({ status: 'violated', threshold: 50000000, unit: 'USD' });
  }
  expect(metricsByRunId(upper)).toEqual(metricsByRunId(central));
  await evidence(info, 'phase6-native-central-upper-budget-consequence', { central, upper }, observed);
});

test('PH6 selected experiment binding requires explicit reload after recovery policy changes', async ({ page }, info) => {
  const observed = observe(page); await setup(page);
  await withVisibleControl(page, button(page, 'Inspect candidate · Generation III enabled · 24 accelerators'), control => control.click());
  await expect(page.getByLabel('Decision scenario', { exact: true })).toHaveValue('eligible-feeder');
  await withVisibleControl(page, button(page, 'Load selected candidate'), control => control.click());
  await expect(button(page, 'Run selected experiment')).toBeEnabled();
  await withVisibleControl(page, page.getByLabel('Decision recovery dwell seconds', { exact: true }), control => control.fill('8'));
  await expect(button(page, 'Run selected experiment')).toBeDisabled();
  await withVisibleControl(page, button(page, 'Load selected candidate'), control => control.click());
  await expect(button(page, 'Run selected experiment')).toBeEnabled();
  await withVisibleControl(page, button(page, 'Run selected experiment'), control => control.click());
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-time', '12');
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  const project = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  expect(project.checkpoint.state.experiment.definition.recovery.dwellS).toBe(8);
  expect(project.checkpoint.state.experiment.metrics).toMatchObject({ shortfallAcceleratorS: 19, pendingRecovery: { onsetTimeS: 4.375, confirmationTimeS: null } });
  await evidence(info, 'phase6-native-exact-loaded-recovery-binding', project, observed);
});

test('PH6 selected run isolates prior interactive inputs while generic Replay and previous project recovery remain available', async ({ page }, info) => {
  const observed = observe(page); await setup(page);
  const before = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  const campaign = await run(page, 'transfer');
  await withVisibleControl(page, page.getByTestId('decision-row-iii-24').getByRole('button', { includeHidden: true, name: 'Inspect candidate', exact: true }), control => control.click());
  await withVisibleControl(page, button(page, 'Load selected candidate'), control => control.click()); await expect(button(page, 'Run selected experiment')).toBeEnabled();
  await button(page, 'Operate').click();
  await withVisibleControl(page, button(page, 'Seawater 32°C'), control => control.click()); await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  await button(page, 'Step 10s').click(); await expect(page.locator('main.twin-app')).toHaveAttribute('data-time', '10');
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  const interactive = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  expect(interactive.checkpoint.state.events.some((event: { kind: string; value?: number }) => event.kind === 'seawater' && event.value === 305.15)).toBe(true);
  await withVisibleControl(page, button(page, 'Replay'), control => control.click()); await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  const replayed = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  expect(replayed.checkpoint.state.events).toEqual(interactive.checkpoint.state.events);
  expect(replayed.checkpoint.state.experiment.metrics).toEqual(interactive.checkpoint.state.experiment.metrics);
  await button(page, 'Compare').click(); await withVisibleControl(page, button(page, 'Load selected candidate'), control => control.click());
  await expect(button(page, 'Run selected experiment')).toBeEnabled();
  await button(page, 'Operate').click(); await withVisibleControl(page, button(page, 'Seawater 32°C'), control => control.click());
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  await button(page, 'Compare').click(); await withVisibleControl(page, button(page, 'Run selected experiment'), control => control.click());
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-time', '12');
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  const selected = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  const planned = campaign.result.plan.runs.find(run => run.candidateId === 'iii-24' && run.scenarioId === 'eligible-feeder')!;
  expect(selected.checkpoint.state.experiment.definition).toEqual(planned.definition);
  expect(selected.checkpoint.state.experiment.initialState).toEqual(planned.initialState);
  expect(selected.checkpoint.state.events).toEqual(planned.definition.disturbances);
  expect(selected.checkpoint.state.seawaterK).toBe(291.15);
  expect(selected.checkpoint.state.experiment.metrics.shortfallAcceleratorS).toBe(19);
  await button(page, 'Compare').click();
  await withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Before Phase 6 candidate · 0s', exact: true }).first(), control => control.click());
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-ready', 'true');
  const recovered = await download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  expect(recovered.checkpoint).toEqual(before.checkpoint);
  await evidence(info, 'phase6-native-selected-history-isolation-and-recovery', { interactive, replayed, selected, recovered }, observed);
});

test('#15 compare preserves earlier drafts and loads only their inputs on request', async ({ page }) => {
  const text = await fs.readFile(new URL('../fixtures/phase-8/solver-2.3.1-nominal.json', import.meta.url), 'utf8');
  const old: DecisionExport = JSON.parse(text);
  const record = JSON.stringify({version: 1, campaign: old.campaign, evidence: text});
  await setup(page);
  const legacySlot = (write?: string) => page.evaluate(data => new Promise<string>((resolve, reject) => {
    const db = indexedDB.open('neptune-decision-1', 1);
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const tx = db.result.transaction('campaign', 'readwrite');
      const store = tx.objectStore('campaign');
      if (data) store.put(data, 'current');
      const read = store.get('current');
      tx.oncomplete = () => {db.result.close(); resolve(read.result);};
      tx.onabort = () => reject(tx.error);
    };
  }), write);
  await legacySlot(record);
  await page.reload();
  await button(page,'Compare').click();
  const prepare = button(page,'Prepare earlier inputs');
  await expect(prepare).toBeEnabled();
  await expect(page.getByLabel('Decision fixture', {exact:true})).toHaveValue('transfer');
  const original = await download(page, () => button(page, 'Download original campaign').click());
  expect(original).toEqual(old);
  await prepare.click();
  await expect(page.getByLabel('Decision fixture', {exact:true})).toHaveValue('nominal');
  await expect(button(page, 'Export decision campaign')).toBeDisabled();
  await button(page, 'Start decision campaign').click();
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status','completed');
  const current = await exported(page);
  expect(current.campaign.versions.solver).toBe('2.3.2');
  expect(current.result.ranking).toEqual(old.result.ranking);
  expect(metricsByRunId(current)).toEqual(metricsByRunId(old));
  await expect(panel(page)).toContainText('Decision draft and bounded evidence stored on this device.');
  expect(await legacySlot()).toBe(record);
  await page.getByLabel('Import decision campaign', {exact:true}).setInputFiles({
    name:'earlier.json', mimeType:'application/json', buffer:Buffer.from(text),
  });
  await expect(panel(page)).toContainText('Solver 2.3.1');
  expect(await exported(page)).toEqual(current);
});

test('#16 compares both campus designs in real workers and reopens the evaluated matrix', async ({page}, info) => {
  // The campus worker pool has its own 120 s campaign deadline.
  test.setTimeout(165_000);
  const observed = observe(page);
  await setup(page);
  const project = () => download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', {exact:true}), control => control.selectOption('project')));
  const before = await project();
  await page.getByLabel('Decision fixture', {exact:true}).selectOption('campus');
  const coverage = page.getByTestId('decision-coverage');
  await expect(coverage).toHaveAttribute('data-planned','20');
  await expect(panel(page)).toContainText('5,128 accelerators');
  await expect(panel(page)).toContainText('600 s cold thermal observation');
  await expect(page.getByLabel('Decision assumption cases')).toBeDisabled();
  await withVisibleControl(page,button(page,'Start decision campaign'), control => control.click());
  await expect(coverage).toHaveAttribute('data-status','completed',{timeout:125_000});
  const result = await exported(page);
  expect(result.campaign.id).toBe('campus-transfer-5128-v1');
  expect(result.result.coverage).toEqual({planned:20,completed:20,fullyEvaluatedCandidates:2});
  expect(result.result.ranking.winnerIds).toEqual(['transfer-5128']);
  expect(await project()).toEqual(before);
  const summary = page.getByRole('region',{name:'Campus transfer comparison'});
  await expect(summary).toContainText('$120,000');
  await expect(summary).toContainText('12.375 s and 45 s');
  for (const [scenario, values] of [
    ['eligible-feeder', ['80','19','61']],
    ['shared-core', ['51,280','51,280','0']],
    ['sequential', ['51,360','51,299','61']],
  ] as const) await expect(page.getByTestId('campus-'+scenario).locator('td')).toHaveText([...values]);
  await summary.getByText('Peak power and temperatures over 600 s').click();
  await expect(summary).toContainText('7,218,401.354 W upstream');
  await summary.getByRole('button',{name:'Joint stress'}).click();
  await expect(summary).toContainText('7,380,235.985 W upstream');
  await expect(summary).toContainText('40% idle power');
  await expect(page.getByTestId('campus-sequential').locator('td')).toHaveText(['51,360','51,299','61']);

  await withVisibleControl(page,page.getByTestId('decision-row-transfer-5128').getByRole('button',{name:'Inspect candidate'}), control => control.click());
  await withVisibleControl(page,page.getByLabel('Decision scenario',{exact:true}), control => control.selectOption('sequential'));
  await expect(page.getByTestId('decision-run-explanation')).toContainText('51,299');
  await expect(button(page,'Load selected candidate')).toBeEnabled();
  await page.getByLabel('Decision fixture',{exact:true}).selectOption('nominal');
  await expect(page.getByTestId('decision-stale')).toContainText('inputs changed');
  expect((await exported(page)).result).toEqual(result.result);
  await withVisibleControl(page,page.getByLabel('Import decision campaign',{exact:true}),control=>control.setInputFiles({
    name:'campus.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(result)),
  }));
  await expect(page.getByTestId('decision-reproduction')).toContainText('Imported supplied evidence');
  await expect(page.getByLabel('Decision fixture',{exact:true})).toHaveValue('campus');
  await expect(page.getByTestId('decision-stale')).toHaveCount(0);
  await expect(page.getByTestId('campus-eligible-feeder').locator('td')).toHaveText(['80','19','61']);
  await expect(button(page,'Recompute imported campaign')).toBeEnabled();
  await evidence(info,'campus-paired-results',{coverage:result.result.coverage,ranking:result.result.ranking},observed);
});

test('#16 cancellation and tighter limits show no campus winner on a phone', async ({page},info) => {
  test.setTimeout(165_000);
  const observed = observe(page);
  await page.setViewportSize({width:390,height:844});
  await setup(page);
  await page.getByLabel('Decision fixture',{exact:true}).selectOption('campus');
  const coverage = page.getByTestId('decision-coverage');
  const start = () => withVisibleControl(page,button(page,'Start decision campaign'),control => control.click());
  await start();
  await withVisibleControl(page,button(page,'Cancel decision campaign'),control => control.click());
  await expect(coverage).toHaveAttribute('data-status','cancelled');
  const cancelled = await exported(page);
  await expect(button(page, 'Export cost study')).toHaveCount(0);
  expect(cancelled.result.ranking).toMatchObject({scopeComplete:false,winnerIds:[]});
  await withVisibleControl(page,page.getByLabel('Decision fault unmet accelerator seconds'),control => control.fill('51280'));
  await withVisibleControl(page,page.getByLabel('Decision interruption seconds'),control => control.fill('10'));
  await start();
  await expect(coverage).toHaveAttribute('data-status','completed',{timeout:125_000});
  await expect(page.getByTestId('decision-recommendation')).toHaveAttribute('data-ranking-status','no-feasible-evaluated-candidate');
  const summary=page.getByRole('region',{name:'Campus transfer comparison'});
  await expect(summary).toContainText('51,299');
  expect(await summary.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  const strict=await exported(page);
  expect(strict.result.coverage.completed).toBe(20);
  expect(strict.result.ranking.winnerIds).toEqual([]);
  await evidence(info,'campus-limits',{cancelled:cancelled.result.coverage,strict:strict.result.ranking},observed);
});

test('#20 compares published price cases without changing the saved project or campaign', async ({ page }, info) => {
  test.setTimeout(165_000);
  const observed = observe(page);
  await setup(page);
  const project = () => download(page, () => withVisibleControl(page, page.getByLabel('Export artifact', {exact:true}), control => control.selectOption('project')));
  const original = await project();
  const costs = page.getByRole('region', { name: 'Campus ownership costs' });
  await expect(costs).toHaveCount(0);
  await page.getByLabel('Decision fixture', {exact:true}).selectOption('campus');
  await withVisibleControl(page, button(page, 'Start decision campaign'), control => control.click());
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status', 'completed', {timeout:125_000});
  const before = await exported(page);
  await expect(costs).toContainText('Full ownership cost is unknown');
  await expect(costs).toContainText('$171,872.58');
  await expect(costs).toContainText('$477,469,124.91');
  await expect(costs).toContainText('$6,000,830.29');
  await costs.getByText('Inventory and price sources', { exact:true }).click();
  await expect(costs.getByRole('link', { name:'S&C 56453R1-A10C19Y2Y4Y6' })).toHaveAttribute('href', /jea\.com.+page=25/);
  await expect(costs).toContainText('flood-prone');
  await page.setViewportSize({width:390, height:844});
  await costs.getByLabel('Server starting price').selectOption('server-8u');
  await costs.getByLabel('Switchgear bid').selectOption('mild');
  await expect(costs).toContainText('$131,097.00');
  await expect(costs).toContainText('$360,537,650.15');
  await expect(costs.getByRole('link',{name:'SYS-821GE-TNHR'})).toBeVisible();
  await costs.getByLabel('Switchgear bid').selectOption('stainless');
  await expect(costs).toContainText('$155,415.00');
  await costs.getByText('Energy, recurring costs and exclusions', {exact:true}).click();
  await expect(costs.getByText(/mooring/)).toBeVisible();
  await expect(costs.getByRole('link',{name:/Electric Power Annual/})).toBeVisible();
  await page.getByRole('button', {name:'Joint stress',exact:true}).click();
  await expect(costs).toContainText('$6,135,367.30');
  expect(await costs.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const study = await download(page, () => withVisibleControl(page, button(page,'Export cost study'), control => control.click()));
  expect(study).toMatchObject({ version:'campus-costs-1', campaignIdentity:before.result.campaignIdentity,
    ownershipBudgetStatus:'unresolved', ownershipWinner:null, ownershipTotalUSD:null });
  expect(study.cases).toHaveLength(24);
  expect(study.prices).toHaveLength(6);
  expect(await exported(page)).toEqual(before);
  expect(await project()).toEqual(original);
  await evidence(info, 'campus-ownership', { study:study.studyIdentity, cases:study.cases.length }, observed);
});
