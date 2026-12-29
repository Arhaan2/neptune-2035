/** Isolated measurements and replay for docs/CAMPUS-COMPARE-PROTOCOL.md.
 * node scripts/campus-compare.mjs --out=/absolute/new-directory */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { argument, root, sha256, sourceIdentity } from './phase-8/results.mjs';
import { auditCampus } from './campus-reference.mjs';

const out = path.resolve(argument('out') ?? 'artifacts/campus-compare');
const current = argument('case');
const limits = { wallMs: 120_000, peakRSSKiB: 1024 ** 2, exportBytes: 32 * 1024 ** 2 };
const strict = { faultUnmetAcceleratorS: 51280, totalInterruptionS: 10 };
const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const save = (file, data) => fs.writeFile(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });

async function measure(api, source, sample) {
  const campaign = api.createDecisionCampaign('campus', current === 'strict' ? { requirements: strict } : {});
  const started = performance.now();
  const result = await api.runDecisionCampaign(campaign);
  sample.runMs = performance.now() - started;
  sample.coverage = result.coverage;
  sample.campaignIdentity = result.campaignIdentity;
  sample.ranking = result.ranking;
  sample.nominalModuleSteps = result.plan.estimatedModuleSteps;
  sample.budgetedModuleSteps = api.campusModuleWork(result.plan);
  const text = api.exportDecisionCampaign(campaign, result, { sourceTree: source.tree, commit: source.commit });
  await fs.writeFile(path.join(out, 'campaign.json'), text, { flag: 'wx' });
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.coverage, { completed: 20, planned: 20, fullyEvaluatedCandidates: 2 });
  assert.equal(sample.nominalModuleSteps, 16800);
  assert.ok(sample.budgetedModuleSteps >= 16800 && sample.budgetedModuleSteps <= 18000);
}

async function audit(api, server, sample) {
  const load = async name => api.importDecisionCampaign(
    await fs.readFile(path.join(out, '..', name, 'campaign.json'), 'utf8'));
  const original = await load('sample-1');
  for (const name of ['sample-2', 'sample-3']) {
    const repeat = await load(name);
    assert.deepEqual(repeat.campaign, original.campaign);
    // Both records are imported evidence. Only the CLI compares an imported
    // archive to a new execution. Concurrent completions can arrive out of order.
    const ordered = result => ({ ...result, runs: result.runs.toSorted((a, b) => a.id.localeCompare(b.id)) });
    assert.deepEqual(ordered(repeat.result), ordered(original.result));
  }
  const tighter = await load('strict');
  assert.notEqual(original.result.campaignIdentity, tighter.result.campaignIdentity);
  assert.deepEqual(tighter.campaign, { ...original.campaign, requirements: { ...original.campaign.requirements, ...strict } });
  const engine = await server.ssrLoadModule('/src/twin/engine/simulation.ts');
  sample.cells = auditCampus(original, tighter, engine);
}

// Each measurement uses a fresh Vite loader and an independent process. Importing
// the real CLI as the final step of a replay keeps its normal arguments, output
// files and exit code while allowing identical process memory accounting.
async function isolated() {
  const sample = { name: current, startedAt: new Date().toISOString(), status: 'FAIL' };
  try {
    const source = await sourceIdentity();
    if (argument('input')) {
      await import('./phase-6/reproduce.mjs');
      const receipt = await json(path.join(out, 'reproduction.json'));
      assert.equal(receipt.inputKind, 'imported-supplied-evidence');
      assert.equal(receipt.status, 'completed');
      assert.equal(receipt.comparison.matches, true);
      assert.equal(receipt.coverage.completed, 20);
      sample.ranking = receipt.ranking;
      sample.reproduction = receipt.comparison;
    } else {
      const server = await createServer({ root, configFile: false, appType: 'custom',
        server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true } });
      try {
        const api = await server.ssrLoadModule('/src/twin/decision/index.ts');
        if (current === 'audit') await audit(api, server, sample);
        else await measure(api, source, sample);
      } finally { await server.close(); }
    }
    if (current !== 'audit') {
      const bytes = await fs.readFile(path.join(out, 'campaign.json'));
      sample.exportBytes = bytes.length;
      sample.sha256 = sha256(bytes);
      assert.ok(bytes.length < limits.exportBytes, 'Campaign export reached 32 MiB.');
    }
    assert.deepEqual(await sourceIdentity(), source);
    sample.peakRSSKiB = process.resourceUsage().maxRSS;
    sample.finalHeapBytes = process.memoryUsage().heapUsed;
    assert.ok(sample.peakRSSKiB > 0 && sample.peakRSSKiB < limits.peakRSSKiB, 'Process peak RSS must be below 1 GiB.');
    sample.status = 'PASS';
  } catch (error) {
    sample.error = String(error).slice(0, 2000);
    console.error(error);
    process.exitCode = 1;
  } finally {
    sample.peakRSSKiB ??= process.resourceUsage().maxRSS;
    await save(path.join(out, 'measurement.json'), sample);
  }
}

async function verify() {
  const source = await sourceIdentity();
  assert.ok(source.trackedClean, 'Freeze tracked source before measurement.');
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.mkdir(out);
  const summary = {
    source, startedAt: new Date().toISOString(), limits, status: 'FAIL', samples: [],
    host: { cpu: os.cpus()[0]?.model, logicalCPUs: os.cpus().length, memoryBytes: os.totalmem(),
      platform: os.platform(), arch: os.arch(), kernel: os.release(),
      macOS: os.platform() === 'darwin' ? execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim() : null },
    protocolSha256: sha256(await fs.readFile(path.join(root, 'docs/CAMPUS-COMPARE-PROTOCOL.md'))),
    scope: 'Simulated cold starts. Node process RSS includes loader and serialization. Browser memory unmeasured. Physical validation pending.',
  };
  try {
    const cases = [['sample-1'], ['sample-2'], ['sample-3'], ['strict'],
      ['replay-default', 'sample-1'], ['replay-strict', 'strict'], ['audit']];
    for (const [name, prior] of cases) {
      const directory = path.join(out, name);
      await fs.mkdir(directory);
      const args = [fileURLToPath(import.meta.url), '--case=' + name, '--out=' + directory];
      if (prior) args.push('--input=' + path.join(out, prior, 'campaign.json'));
      const started = performance.now();
      const child = spawnSync(process.execPath, args, { cwd: root, timeout: limits.wallMs, killSignal: 'SIGKILL' });
      const sample = { name, wallMs: performance.now() - started, exitCode: child.status,
        signal: child.signal, error: child.error?.message, status: 'FAIL' };
      summary.samples.push(sample);
      await fs.writeFile(path.join(directory, 'process.log'), Buffer.concat([child.stdout ?? Buffer.alloc(0), child.stderr ?? Buffer.alloc(0)]));
      if (child.error) throw child.error;
      const measurement = await json(path.join(directory, 'measurement.json'));
      Object.assign(sample, measurement);
      assert.equal(child.status, 0, name + ' failed. See process.log and measurement.json.');
      assert.equal(sample.status, 'PASS');
      assert.ok(sample.wallMs < limits.wallMs, 'Process reached 120 seconds.');
      console.log(name, 'PASS', Math.round(sample.wallMs), 'ms,', sample.peakRSSKiB, 'KiB peak RSS', sample.exportBytes ?? '', sample.exportBytes ? 'bytes' : '');
    }
    assert.deepEqual(await sourceIdentity(), source);
    summary.status = 'PASS';
  } catch (error) {
    summary.error = String(error);
    console.error(summary.error);
    process.exitCode = 1;
  } finally {
    summary.completedAt = new Date().toISOString();
    await save(path.join(out, 'summary.json'), summary);
  }
}
if (current) await isolated();
else await verify();
