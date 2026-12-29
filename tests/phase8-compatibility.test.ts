import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { initialize, advance } from '../src/twin/engine/simulation';
import { createWorkerHandler } from '../src/twin/engine/worker';
import { compatibilityFor, normalizeProject, parseProject, recalculateProject, restoreProject, serializeProject } from '../src/twin/persistence/project';
import { identity } from '../src/twin/persistence/structure';
import type { CurrentProject } from '../src/twin/persistence/types';
import type { WorkerResponse } from '../src/twin/types';
import manifest from './fixtures/phase-8/manifest.json';
import { deriveDecisionInputs } from '../src/twin/decision/contract';
import { historicalDecisionInputs, importDecisionCampaign } from '../src/twin/decision/evidence';

const source = (name: string) => readFileSync(new URL(`./fixtures/phase-8/${name}`, import.meta.url), 'utf8');
const original = (name: string) => JSON.parse(source(name)) as CurrentProject;
// Exported with projectFile/serializeProject on clean 43216382965b29fae94ff1e095e346ddbddbfaef.
// The Phase 8 storage-step fixture at h=0.25 s, t=4 s and the eligible faulted
// Generation III transferDemonstration at t=5 s both retain active experiments.
const previousProjects = [
  ['solver-2.3.1-storage.json', '8f7239f6cb18a94418420387d6f8cbfb18463de06d77e17233591afcae80eab8'],
  ['solver-2.3.1-transfer.json', '8906fa11cadb7c89fd3f1939a4a19f5d76ff9369a27632020c499c6ba0eb631e'],
];
const names = ['phase7-basic.json', 'phase7-network-experiment.json', 'phase7-transfer.json', ...previousProjects.map(([name]) => name)];

describe('P8-S02 and #15 archived solver projects after numerical repairs', () => {
  it.each(previousProjects)('%s retains the actual 2.3.1 checkpoint bytes', (name, digest) => {
    expect(createHash('sha256').update(source(name)).digest('hex')).toBe(digest);
    expect(original(name).solverVersion).toBe('2.3.1');
  });

  it('binds the actual old-project fixtures to their unchanged accepted-source generator and hashes', () => {
    expect(manifest).toMatchObject({ sourceCommit: 'c22964d48ddca0e7f7db18ede972125f79dad2df', sourceTree: 'ce6cd0c2009a7eb78e7b41230a8ab6a94cfe0226', sourceUnchanged: true });
    for (const file of manifest.files) {
      expect(Buffer.byteLength(source(file.path))).toBe(file.bytes);
      expect(createHash('sha256').update(source(file.path)).digest('hex')).toBe(file.sha256);
      expect(original(file.path).solverVersion).toBe('2.3.0');
    }
    expect(createHash('sha256').update(source(manifest.decisionFile.path)).digest('hex')).toBe(manifest.decisionFile.sha256);
  });

  it.each(names)('%s preserves full original export semantics and explicitly forbids direct or worker continuation', async name => {
    const text = source(name), imported = parseProject(text) as CurrentProject;
    expect(imported).toEqual(original(name));
    expect(serializeProject(imported)).toBe(text);
    expect(compatibilityFor(imported)).toMatchObject({ mode: 'inspection-only', canResume: false, canRecalculate: true });
    expect(() => restoreProject(imported)).toThrow();
    expect(() => advance(imported.designSnapshot, imported.checkpoint!.state, 1)).toThrow();
    for (const kind of ['restore', 'advance', 'replay'] as const) {
      const replies: WorkerResponse[] = [];
      await createWorkerHandler(response => replies.push(response), async () => {}, () => 0)({ version: 2, requestId: 1, epoch: 1, kind, design: imported.designSnapshot, state: imported.checkpoint!.state, durationS: kind === 'restore' ? 0 : 1 });
      expect(replies.at(-1)?.status).toBe('failed');
      expect(replies.at(-1)?.state).toBeUndefined();
    }
    expect(serializeProject(imported)).toBe(text);
  });

  it.each(names)('%s recalculates only as separate current-solver inputs with parent identity and fresh physical state', name => {
    const imported = parseProject(source(name));
    const derived = recalculateProject(imported);
    expect(derived.solverVersion).toBe('2.3.2');
    expect(derived.checkpoint).toBeNull();
    expect(derived.design).toEqual(imported.design);
    expect(derived.events).toEqual(imported.events);
    expect(derived.provenance.parent).toMatchObject({ identity: identity(normalizeProject(imported)), solverVersion: imported.solverVersion, schemaVersion: 3, action: 'recalculate-current-model' });
    const cold = initialize(derived.designSnapshot);
    expect(cold).toMatchObject({ solverVersion: '2.3.2', timeS: 0, facilityEnergyWh: 0, itEnergyWh: 0, gridEnergyWh: 0, appliedEventIds: [], failedAssetIds: [] });
    expect(cold.experiment).toBeUndefined();
    expect(cold.modules.every(module => module.batteryWh === derived.design.batteryWhPerModule)).toBe(true);
    expect(serializeProject(imported)).toBe(source(name));
  });

  it.each(names.filter(name => name !== 'phase7-basic.json'))('%s rejects forged binding, mixed nested versions and unsupported historical validation contexts', name => {
    const other = original(name).solverVersion === '2.3.0' ? '2.3.1' : '2.3.0';
    const mutations: ((project: CurrentProject) => void)[] = [
      project => { project.checkpoint!.configIdentity = 'forged'; },
      project => { project.checkpoint!.state.designIdentity = 'forged'; },
      project => { project.solverVersion = other; },
      project => { project.checkpoint!.state.solverVersion = '2.3.2'; },
      project => {
        const run = project.checkpoint!.state.experiment!;
        run.definition.solverVersion = other;
        run.definitionIdentity = identity(run.definition);
      },
      project => {
        const run = project.checkpoint!.state.experiment!;
        run.initialState!.solverVersion = other;
        run.initialStateIdentity = identity(run.initialState);
      },
      project => { project.solverVersion = project.checkpoint!.state.solverVersion = project.checkpoint!.state.experiment!.definition.solverVersion = project.checkpoint!.state.experiment!.initialState!.solverVersion = 'unknown-historical-99'; },
      project => { project.checkpoint!.state.experiment!.metrics.shortfallAcceleratorS = -1; },
      project => { project.timeS++; project.checkpoint!.state.timeS++; },
    ];
    if (original(name).checkpoint!.state.transfer) {
      mutations.push(project => { project.checkpoint!.state.transfer!.designIdentity = 'forged'; });
    }
    for (const mutate of mutations) {
      const altered = original(name); mutate(altered);
      expect(() => parseProject(JSON.stringify(altered))).toThrow();
    }
    expect(parseProject(source(name))).toEqual(original(name));
  });

  it('retains actual legacy schema 2 and earlier schema 3 inspection/recalculation behavior', () => {
    for (const file of ['phase-2/phase0-schema2-project.json', 'phase-3/phase2-schema3-network-checkpoint.json']) {
      const text = readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8');
      const imported = parseProject(text);
      expect(compatibilityFor(imported).canResume).toBe(false);
      expect(JSON.parse(serializeProject(imported))).toEqual(JSON.parse(text));
      const derived = recalculateProject(imported);
      expect(derived.solverVersion).toBe('2.3.2');
      expect(derived.checkpoint).toBeNull();
      expect(derived.provenance.parent?.solverVersion).toBe(imported.solverVersion);
    }
  });

  it('only prepares validated 2.3.1 inputs and refuses altered evidence or design fingerprints', () => {
    const text = source('solver-2.3.1-nominal.json');
    expect(createHash('sha256').update(text).digest('hex')).toBe('70f37f8dd6c53fbd641755b7421e02902afa387b3f8a329a2c824fba753366cb');
    const archive = JSON.parse(text);
    expect(() => importDecisionCampaign(text)).toThrow(/version/i);
    expect(historicalDecisionInputs(text)).toEqual({ solver: '2.3.1', inputs: deriveDecisionInputs(archive.campaign) });
    archive.result.coverage.completed = -1;
    expect(() => historicalDecisionInputs(JSON.stringify(archive))).toThrow(/identity mismatch/i);
    archive.campaign.candidates[0].physicalIdentity = 'altered';
    expect(() => deriveDecisionInputs(archive.campaign)).toThrow(/fingerprint/i);
  });

  it('rejects the old actual decision campaign numerical version without silently deriving a new campaign', () => {
    const text = source('phase7-decision-nominal.json');
    expect(JSON.parse(text).campaign.versions.solver).toBe('2.3.0');
    expect(() => importDecisionCampaign(text)).toThrow(/version|solver/i);
    expect(createHash('sha256').update(text).digest('hex')).toBe(manifest.decisionFile.sha256);
  });
});
