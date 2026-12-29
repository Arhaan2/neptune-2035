import { withVisibleControl } from './visible-controls';
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import { buildDesign, DEFAULT_CONFIG } from '../../src/twin/assets/design';
import type { WorkerRequest, WorkerResponse } from '../../src/twin/types';

async function nativeJSON(page: Page, action: () => Promise<unknown>) {
  const pending = page.waitForEvent('download');
  await action();
  const downloaded = await pending;
  expect(await downloaded.failure()).toBeNull();
  const file = await downloaded.path();
  if (!file) throw Error('Native export has no artifact path.');
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

test('P8-S02 old active project requires explicit recalculation and old campaign rejection preserves the active session', async ({ page }, info) => {
  const errors: string[] = [], workerURLs: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('worker', worker => workerURLs.push(worker.url()));
  const oldText = await fs.readFile(new URL('../fixtures/phase-8/phase7-network-experiment.json', import.meta.url), 'utf8');
  const oldProject = JSON.parse(oldText);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?fallback=1');
  const step = page.getByRole('button', { includeHidden: true, name: 'Step 10s', exact: true });
  await expect(step).toBeEnabled(); await withVisibleControl(page, step, control => control.click());
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-time', '10');
  await expect(step).toBeEnabled();
  const exportProject = () => nativeJSON(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  const before = await exportProject();
  const url = workerURLs.find(url => /(?:\/assets\/worker-|\/engine\/worker\.ts)/.test(url));
  expect(url).toBeDefined();
  const rejected = await page.evaluate(async ({ url, project }) => {
    const worker = new Worker(url, { type: 'module' });
    try {
      return await new Promise<WorkerResponse>((resolve, reject) => {
        worker.onerror = event => reject(Error(event.message));
        worker.onmessage = (event: MessageEvent<WorkerResponse>) => { if (event.data.status !== 'progress') resolve(event.data); };
        worker.postMessage({ version: 2, epoch: 1, requestId: 1, kind: 'advance', design: project.designSnapshot, state: project.checkpoint.state, durationS: 1 });
      });
    } finally { worker.terminate(); }
  }, { url: url!, project: oldProject });
  expect(rejected.status).toBe('failed'); expect(rejected.state).toBeUndefined();
  await withVisibleControl(page, page.getByLabel('Import project', { exact: true }), control => control.setInputFiles({ name: 'old-active-project.json', mimeType: 'application/json', buffer: Buffer.from(oldText) }));
  await expect(page.getByTestId('project-compatibility')).toContainText('Exact continuation is unavailable');
  expect(await nativeJSON(page, () => withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Export original project', exact: true }), control => control.click()))).toEqual(oldProject);
  expect(await exportProject()).toEqual(before);
  await withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Recalculate with current model', exact: true }), control => control.click());
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-time', '5');
  await expect(step).toBeEnabled();
  const derived = await exportProject();
  expect(derived.solverVersion).toBe('2.3.2');
  expect(derived.provenance.parent).toMatchObject({ solverVersion: '2.3.0', action: 'recalculate-current-model' });
  expect(derived.checkpoint.state.experiment.definition.solverVersion).toBe('2.3.2');
  expect(derived.checkpoint.state.experiment.definition.durationS).toBe(12);
  expect(derived.events).toEqual(oldProject.events);
  expect(derived.checkpoint.state.events).toEqual(oldProject.checkpoint.state.events);
  expect(derived.checkpoint.state.experiment.inputs).toEqual(oldProject.checkpoint.state.experiment.inputs);
  expect(derived.checkpoint.state.appliedEventIds).toEqual(['network-fault']);
  expect(derived.checkpoint.state.modules[0].availableAccelerators).toBe(0);
  await withVisibleControl(page, step, control => control.click());
  await expect(page.locator('main.twin-app')).toHaveAttribute('data-time', '12');
  await expect(step).toBeEnabled();
  const continued = await exportProject();
  expect(continued.checkpoint.state.appliedEventIds).toEqual(['network-fault', 'network-recovery']);
  expect(continued.checkpoint.state.failedAssetIds).not.toContain('shore/cluster-core');
  expect(continued.checkpoint.state.modules[0].availableAccelerators).toBe(8);
  expect(continued.checkpoint.state.experiment.status).toBe('completed');
  expect(continued.checkpoint.state.experiment.metrics.elapsedS).toBe(12);
  expect(continued.provenance.parent).toEqual(derived.provenance.parent);
  expect(await nativeJSON(page, () => withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Export original project', exact: true }), control => control.click()))).toEqual(oldProject);
  await withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Compare', exact: true }), control => control.click());
  await withVisibleControl(page, page.getByLabel('Decision fixture', { exact: true }), control => control.selectOption('nominal'));
  await withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Start decision campaign', exact: true }), control => control.click());
  await expect(page.getByTestId('decision-coverage')).toHaveAttribute('data-status', 'completed');
  const exportCampaign = () => nativeJSON(page, () => withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Export decision campaign', exact: true }), control => control.click()));
  const currentCampaign = await exportCampaign();
  const oldCampaign = await fs.readFile(new URL('../fixtures/phase-8/phase7-decision-nominal.json', import.meta.url), 'utf8');
  await withVisibleControl(page, page.getByLabel('Import decision campaign', { exact: true }), control => control.setInputFiles({ name: 'old-campaign.json', mimeType: 'application/json', buffer: Buffer.from(oldCampaign) }));
  await expect(page.getByRole('region', { includeHidden: true, name: 'Phase 6 decision support', exact: true })).toContainText('Import rejected; current campaign retained.');
  expect(await exportCampaign()).toEqual(currentCampaign);
  expect((await exportProject()).checkpoint).toEqual(continued.checkpoint);
  expect(errors).toEqual([]);
  await info.attach('P8-S02-native-version-boundaries', { body: JSON.stringify({ rejected, oldSolver: oldProject.solverVersion, derivedSolver: derived.solverVersion, parent: derived.provenance.parent, oldCampaignSolver: JSON.parse(oldCampaign).campaign.versions.solver, currentCampaignSolver: currentCampaign.campaign.versions.solver, derivedTimeS: derived.checkpoint.state.timeS, continuedTimeS: continued.checkpoint.state.timeS, appliedFutureEvents: continued.checkpoint.state.appliedEventIds, exactActiveCampaignPreservation: true, exactOriginalProjectPreservation: true }), contentType: 'application/json' });
});

test('#15 a 2.3.1 battery checkpoint stays exportable while a separate recomputation restores the grid', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const fixture = await fs.readFile(new URL('../fixtures/phase-8/solver-2.3.1-storage.json', import.meta.url));
  const original = JSON.parse(fixture.toString('utf8'));
  const button = (name: string) => page.getByRole('button', { includeHidden: true, name, exact: true });
  const click = (name: string) => withVisibleControl(page, button(name), control => control.click());
  const save = () => nativeJSON(page, () => withVisibleControl(page, page.getByLabel('Export artifact', { exact: true }), control => control.selectOption('project')));
  const open = (buffer: Buffer) => withVisibleControl(page, page.getByLabel('Import project', { exact: true }), control =>
    control.setInputFiles({ name: 'storage.json', mimeType: 'application/json', buffer }));
  const readyAt = async (seconds: number) => {
    await expect(page.locator('main.twin-app')).toHaveAttribute('data-time', String(seconds));
    await expect(button('Step 10s')).toBeEnabled();
  };

  await page.goto('./?fallback=1');
  await readyAt(0);
  const active = await save();
  await open(fixture);
  await expect(page.getByTestId('project-compatibility')).toContainText('Exact continuation is unavailable');
  expect(await save()).toEqual(active);
  await click('Recalculate with current model');
  await readyAt(4);
  const derived = await save();
  expect(derived).toMatchObject({
    solverVersion: '2.3.2', schemaVersion: 3, events: original.events,
    provenance: { parent: { solverVersion: '2.3.1', action: 'recalculate-current-model' } },
    checkpoint: { state: { solverVersion: '2.3.2', integrationStepS: 0.25, appliedEventIds: ['storage-source-trip'] } },
  });
  expect(await nativeJSON(page, () => click('Export original project'))).toEqual(original);

  // Reload the new checkpoint and verify that the future restore event survives.
  await page.reload();
  await readyAt(0);
  await open(Buffer.from(JSON.stringify(derived)));
  await readyAt(4);
  // The UI pauses restored experiments. Every physical value and metric must survive.
  const paused = structuredClone(derived);
  const reason = 'Restored a complete physical and metric checkpoint; resume explicitly.';
  paused.checkpoint.state.experiment.status = 'paused';
  paused.checkpoint.state.experiment.reason = reason;
  paused.checkpoint.state.experiment.evaluation.reasons = [reason];
  expect(await save()).toEqual(paused);
  await click('Step 10s');
  await readyAt(14);
  await click('Step 10s');
  await readyAt(24);
  const continued = await save();
  expect(continued.provenance).toEqual(derived.provenance);
  expect(continued.checkpoint.state.appliedEventIds).toEqual(['storage-source-trip', 'storage-source-restore']);
  expect(continued.checkpoint.state.failedAssetIds).not.toContain('shore/grid');
  expect(errors).toEqual([]);
});

test('P8-S02 legacy query and generated hash routes retain the saved aggregate scenario', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?legacy=1');
  await expect(page.locator('main')).toHaveAttribute('data-ready', 'true');
  const accelerators = page.getByRole('spinbutton', { includeHidden: true, name: 'Accelerators', exact: true });
  await withVisibleControl(page, accelerators, control => control.fill('2561'));
  await withVisibleControl(page, accelerators, control => control.press('Enter'));
  await expect(page.getByTestId('gpu-total')).toHaveText('2,568');
  await withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Share scenario', exact: true }), control => control.click());
  const link = await page.getByRole('textbox', { includeHidden: true, name: 'Shareable scenario URL', exact: true }).inputValue();
  expect(link).toContain('#s=');
  const legacyURL = new URL(link);
  legacyURL.searchParams.delete('legacy');
  await page.goto(legacyURL.href);
  await expect(page.locator('main')).toHaveAttribute('data-ready', 'true');
  await expect(accelerators).toHaveValue('2561');
  await expect(page.getByTestId('gpu-total')).toHaveText('2,568');
  await expect(page.locator('main.twin-app')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('P8-ENV largest enabled campus completes native-worker one-second boundaries and rejects an oversized atomic event batch', async ({ page }, info) => {
  // Fixed before execution: 1,000,000 requested accelerators; 1 s cold + 1 s continuation.
  // This adds compatibility coverage, not a universal speed or 10 s campus claim.
  const workerURLs: string[] = [];
  const errors: string[] = [];
  page.on('worker', worker => workerURLs.push(worker.url()));
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?fallback=1');
  await expect(page.getByRole('button', { includeHidden: true, name: 'Step 10s', exact: true })).toBeEnabled();
  const nativeWorkerURL = workerURLs.find(url => /(?:\/assets\/worker-|\/engine\/worker\.ts)/.test(url));
  expect(nativeWorkerURL, 'The actual application must load its worker before the protocol exercise.').toBeDefined();
  const design = buildDesign({ ...DEFAULT_CONFIG, generation: 3, requestedAccelerators: 1_000_000, supplyW: 3e9 });
  const observations = await page.evaluate(async ({ url, design }) => {
    const worker = new Worker(url, { type: 'module' });
    const replies: WorkerResponse[] = [];
    const request = (message: WorkerRequest) => new Promise<WorkerResponse>((resolve, reject) => {
      const onError = (error: ErrorEvent) => { cleanup(); reject(new Error(error.message)); };
      const onMessage = (event: MessageEvent<WorkerResponse>) => {
        if (event.data.requestId !== message.requestId || event.data.epoch !== message.epoch) return;
        replies.push(event.data);
        if (event.data.status === 'progress') return;
        cleanup(); resolve(event.data);
      };
      const cleanup = () => { worker.removeEventListener('error', onError); worker.removeEventListener('message', onMessage); };
      worker.addEventListener('error', onError); worker.addEventListener('message', onMessage);
      worker.postMessage(message);
    });
    try {
      const started = performance.now();
      const initial = await request({ version: 2, requestId: 1, epoch: 1, kind: 'initialize', design });
      if (initial.status !== 'complete' || !initial.state) throw Error(JSON.stringify(initial));
      const first = await request({ version: 2, requestId: 2, epoch: 1, kind: 'advance', design, state: initial.state, durationS: 1 });
      if (first.status !== 'complete' || !first.state) throw Error(JSON.stringify(first));
      const second = await request({ version: 2, requestId: 3, epoch: 1, kind: 'advance', design, state: first.state, durationS: 1 });
      if (second.status !== 'complete' || !second.state) throw Error(JSON.stringify(second));
      const rejected = await request({ version: 2, requestId: 4, epoch: 1, kind: 'advance', design, state: second.state, durationS: 0, events: Array.from({ length: 11 }, (_, i) => ({ id: `atomic-${i}`, kind: 'workload', assetId: 'shore/grid', timeS: 2, value: 0.8 })) });
      const restored = await request({ version: 2, requestId: 5, epoch: 2, kind: 'restore', design, state: second.state, durationS: 0 });
      return { initial, first, second, rejected, restored, wallMs: performance.now() - started, responseStatuses: replies.map(reply => reply.status) };
    } finally { worker.terminate(); }
  }, { url: nativeWorkerURL!, design });
  expect(design.modules).toHaveLength(782);
  expect(observations.first.state!.timeS).toBe(1);
  expect(observations.second.state!.timeS).toBe(2);
  expect(observations.second.state!.facilityEnergyWh).toBeGreaterThan(observations.first.state!.facilityEnergyWh);
  expect(observations.second.state!.modules).toHaveLength(782);
  expect(observations.second.state!.modules.every(module => Number.isFinite(module.coolantK) && Number.isFinite(module.batteryWh))).toBe(true);
  expect(observations.rejected).toMatchObject({ status: 'resource-limited', diagnostic: { kind: 'resource-limit', code: 'EVENT_CHUNK_BUDGET' } });
  expect(observations.rejected.state).toBeUndefined();
  expect(observations.restored.status).toBe('complete');
  expect(observations.restored.state).toEqual(observations.second.state);
  expect(errors).toEqual([]);
  await info.attach('P8-ENV-native-worker-observations', { body: JSON.stringify({ browser: info.project.name, designConfig: design.config, moduleCount: design.modules.length, sourceWorkerURL: nativeWorkerURL, initialTimeS: observations.initial.state!.timeS, firstTimeS: observations.first.state!.timeS, secondTimeS: observations.second.state!.timeS, firstEnergyWh: observations.first.state!.facilityEnergyWh, secondEnergyWh: observations.second.state!.facilityEnergyWh, rejected: observations.rejected, exactRestoration: true, wallMs: observations.wallMs, responseStatuses: observations.responseStatuses }), contentType: 'application/json' });
});
