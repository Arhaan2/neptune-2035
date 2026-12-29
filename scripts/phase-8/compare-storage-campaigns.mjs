/** #15. Compare completed Phase 8 bridge outputs on both sides of the storage repair. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';
import { compareCampaignVersions, ORIGINAL_HASHES } from './recalculate-historical.mjs';
import { argument, root, sha256, sourceIdentity } from './results.mjs';

const baseline = argument('baseline'), current = argument('current'), out = argument('out');
if (!baseline || !current || !out) throw Error('Pass --baseline=OLD_BRIDGE_DIR --current=NEW_BRIDGE_DIR --out=NEW_REPORT.json');
const start = await sourceIdentity();
assert.equal(start.trackedClean, true, 'Compare against a clean candidate checkout.');
const report = { status: 'FAIL', sourceIdentity: start, campaigns: [] };

async function verifiedExports(directory, solver, commit, tree) {
  const receipt = JSON.parse(await fs.readFile(path.join(directory, 'historical-recalculation.json'), 'utf8'));
  assert.equal(receipt.status, 'PASS');
  for (const flag of ['originalInputsUnchanged', 'legacyUnchanged', 'currentUnchanged']) assert.equal(receipt[flag], true, flag);
  assert.equal(receipt.sourceIdentity.commit, commit);
  assert.equal(receipt.sourceIdentity.tree, tree);
  assert.equal(receipt.sourceIdentity.lockSha256, start.lockSha256);
  assert.equal(receipt.sourceIdentity.trackedClean, true);
  assert.deepEqual(receipt.campaigns.map(row => row.family).sort(), Object.keys(ORIGINAL_HASHES).sort());
  const files = new Map();
  for (const row of receipt.campaigns) {
    const { family, artifacts } = row;
    assert.equal(row.parentOriginalSha256, ORIGINAL_HASHES[family]);
    assert.equal(row.originalSolver, '2.3.0');
    assert.equal(row.currentSolver, solver);
    assert.equal(row.legacyReplay.comparison.matches, true);
    assert.equal(row.comparison.matches, true);
    assert.equal(artifacts.currentExport, `current/reproduce-${family}/campaign.json`);
    const bytes = await fs.readFile(path.join(directory, artifacts.currentExport));
    assert.equal(sha256(bytes), artifacts.currentSha256);
    const data = JSON.parse(bytes);
    assert.deepEqual(data.sourceIdentity, { commit, sourceTree: tree });
    assert.equal(data.campaign.fixture, family);
    assert.equal(data.campaign.versions.solver, solver);
    assert.equal(data.result.status, 'completed');
    assert.equal(data.result.coverage.completed, data.result.coverage.planned);
    files.set(family, { data, sha256: artifacts.currentSha256 });
  }
  return files;
}

let server;
try {
  report.baselineCommit = '43216382965b29fae94ff1e095e346ddbddbfaef';
  const old = await verifiedExports(baseline, '2.3.1', report.baselineCommit, '35b410fe9ec1d7376c2d1c5987ba6141607f937b');
  const next = await verifiedExports(current, '2.3.2', start.commit, start.tree);
  server = await createServer({ root, configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  const [decision, equipment, structure, types] = await Promise.all(['decision/index', 'catalog/equipment', 'persistence/structure', 'types'].map(name => server.ssrLoadModule(`/src/twin/${name}.ts`)));
  for (const [family, before] of old) {
    const after = next.get(family);
    const oldText = JSON.stringify(before.data);
    assert.throws(() => decision.importDecisionCampaign(oldText), /unsupported.*version/i);
    assert.deepEqual(decision.historicalDecisionInputs(oldText), { solver: '2.3.1', inputs: after.data.campaign });
    decision.importDecisionCampaign(JSON.stringify(after.data));
    const comparison = compareCampaignVersions(before.data, after.data, {
      solver: types.SOLVER_VERSION, identity: structure.identity,
      engineeringIdentity: equipment.engineeringIdentity, historicalEngineeringIdentity: equipment.historicalEngineeringIdentity,
    });
    report.campaigns.push({ family, baselineSha256: before.sha256, currentSha256: after.sha256,
      runs: after.data.result.coverage.completed, ranking: after.data.result.ranking, comparison });
  }
  assert.equal(report.campaigns.reduce((sum, row) => sum + row.runs, 0), 120);
  assert.deepEqual(await sourceIdentity(), start);
  // These six campaigns have no storage. Require identical numerical results
  // in addition to the ordinary cross-version unit tolerances.
  if (report.campaigns.every(({ comparison }) => comparison.matches && comparison.numericalChanges.length === 0)) report.status = 'PASS';
} catch (error) { report.error = String(error); }
finally {
  if (server) await server.close();
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
console.log('2.3.1 vs 2.3.2 campaigns:', report.status, report.error ?? '');
if (report.status !== 'PASS') process.exitCode = 1;
