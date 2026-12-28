import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const engines = ['chromium', 'firefox', 'webkit'];

function reconcile(discovery: string[], skipped: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'neptune-campus-'));
  const input = join(dir, 'discovery.json');
  const out = join(dir, 'receipt.json');
  const spec = { file: 'prototype.spec.ts', title: 'public prototype large-campus functional Step 10s' };
  const report = (tests: object[]) => JSON.stringify({ suites: [{ specs: [{ ...spec, tests }] }] });
  try {
    writeFileSync(input, report(discovery.map(projectName => ({ projectName }))));
    writeFileSync(join(dir, 'browser.json'), report(discovery.map(projectName => ({
      projectName, status: skipped.includes(projectName) ? 'skipped' : 'expected',
      results: [{ status: skipped.includes(projectName) ? 'skipped' : 'passed', retry: 0 }],
    }))));
    const result = spawnSync(process.execPath, [
      'scripts/visual-v6/reconcile.mjs', `--discovery=${input}`, `--reports=${dir}`, `--out=${out}`,
    ]);
    return { code: result.status, ...JSON.parse(readFileSync(out, 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the campus receipt requires one pass in each engine and rejects the former exclusions', () => {
  expect(reconcile(engines)).toMatchObject({ code: 0, passed: 3, errors: [], exclusions: [] });
  expect(reconcile(engines, ['chromium', 'webkit'])).toMatchObject({
    code: 1, errors: [{ kind: 'unauthorized-exclusion' }, { kind: 'unauthorized-exclusion' }],
  });
  expect(reconcile(['chromium', 'webkit'])).toMatchObject({
    code: 1, errors: [{ kind: 'missing-campus-test' }],
  });
});
