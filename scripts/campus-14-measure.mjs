/** Standalone measurements of the engine behind the two browser presets in #14. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { createServer } from 'vite';

const out = process.argv[2]?.match(/^--out=(.+)$/)?.[1];
if (!out) throw Error('Use node scripts/campus-14-measure.mjs --out=/path/to/new-report.json');
const hash = data => createHash('sha256').update(data).digest('hex');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const source = {
  commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'),
  scriptSha256: hash(await readFile(new URL(import.meta.url))),
  lockSha256: hash(await readFile('package-lock.json')),
  changedEngineFiles: git('status', '--porcelain', '--', 'src/twin', 'package-lock.json'),
};
const cases = [
  { requestedAccelerators: 100_000, supplyW: 300e6, modules: 79 },
  { requestedAccelerators: 500_000, supplyW: 1.2e9, modules: 391 },
];
const report = {
  source, startedAt: new Date().toISOString(), command: ['node', 'scripts/campus-14-measure.mjs', process.argv[2]],
  host: { node: process.version, os: os.platform(), release: os.release(), arch: os.arch(),
    cpu: os.cpus()[0]?.model, logicalCPUs: os.cpus().length, totalMemoryBytes: os.totalmem() },
  scope: 'Two fresh designs per preset in one serial Node process. Cold and warm refer to physical initialization and continuation. Engine calls include validation. Browser rendering and worker transport are measured separately. RSS and heap snapshots are in bytes. Simulation only, physical validation pending.',
  samples: [], outcome: 'PASS',
};
const server = await createServer({
  configFile: false, optimizeDeps: { noDiscovery: true, entries: [] }, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
});
try {
  const { buildDesign, DEFAULT_CONFIG, reconfigureDesign, withNetworkPreset } = await server.ssrLoadModule('/src/twin/assets/design.ts');
  const { initialize, advance, summarize } = await server.ssrLoadModule('/src/twin/engine/simulation.ts');
  const { projectFile, serializeProject, parseProject, restoreProject } = await server.ssrLoadModule('/src/twin/persistence/project.ts');
  const physical = state => ({ ...state, solverMs: 0 });

  for (const { requestedAccelerators, supplyW, modules } of cases) {
    for (const repetition of [1, 2]) {
      const sample = { requestedAccelerators, supplyW, modules, repetition, timingsMs: {}, steps: [] };
      report.samples.push(sample);
      const start = performance.now();
      function measure(name, operation) {
        const before = performance.now();
        try { return operation(); }
        finally { sample.timingsMs[name] = performance.now() - before; }
      }
      try {
        sample.memoryBefore = process.memoryUsage();
        // Follow TwinApp's family III selection, then its nominal starting scenario.
        const family = measure('family', () => reconfigureDesign(buildDesign(DEFAULT_CONFIG), { generation: 3 }));
        const design = measure('preset', () => reconfigureDesign(
          withNetworkPreset(family, 'scalable-reference'), { requestedAccelerators, supplyW },
        ));
        assert.equal(design.modules.length, modules);
        assert.equal(design.provisionedAccelerators, requestedAccelerators);
        assert.equal(design.config.generation, 3);
        assert.equal(design.config.supplyW, supplyW);
        assert.equal(design.equipment.networkDesign.preset, 'scalable-reference');
        sample.config = design.config;
        sample.network = design.equipment.networkDesign.preset;
        sample.revision = design.revision;
        const initial = measure('initialize', () => initialize(design));
        sample.solverVersion = initial.solverVersion;
        sample.integrationStepS = initial.integrationStepS;
        assert.equal(initial.timeS, 0);
        assert.equal(initial.integrationStepS, 1);

        function step(label, input, target) {
          const state = measure(label + 'Advance', () => advance(design, input, 10));
          assert.equal(state.timeS, target);
          assert.equal(state.stepIndex, target);
          const project = measure(label + 'Project', () => projectFile(design, state));
          const text = measure(label + 'Serialize', () => serializeProject(project));
          const restored = measure(label + 'Restore', () => restoreProject(parseProject(text)));
          assert.deepEqual(restored.design, design);
          assert.deepEqual(restored.state, physical(state));
          sample.steps.push({
            label, fromS: input.timeS, toS: state.timeS, summary: summarize(design, state),
            checkpointBytes: Buffer.byteLength(text), checkpointSha256: hash(text),
            restoredExactly: true, memoryAfter: process.memoryUsage(),
          });
          return { state, restored };
        }
        const cold = step('cold', initial, 10);
        const warm = step('warm', cold.state, 20);
        const resumed = measure('resumedAdvance', () => advance(cold.restored.design, cold.restored.state, 10));
        const continuous = measure('continuousAdvance', () => advance(design, initial, 20));
        assert.deepEqual(physical(warm.state), physical(continuous));
        assert.deepEqual(physical(resumed), physical(continuous));
        sample.continuationExact = true;
        assert(performance.now() - start < 180_000, 'Exceeded Phase 8 standalone case budget');
      } catch (error) {
        sample.failure = String(error).slice(0, 1500);
        report.outcome = 'FAIL';
      } finally {
        sample.wallMs = performance.now() - start;
      }
    }
  }
} catch (error) {
  report.failure = String(error);
  report.outcome = 'FAIL';
} finally {
  await server.close();
  report.finishedAt = new Date().toISOString();
  report.processLifetimeMaxRssKiB = process.resourceUsage().maxRSS;
  await writeFile(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(`${report.outcome} · ${report.samples.length} samples · ${out}`);
  if (report.outcome !== 'PASS') process.exitCode = 1;
}
