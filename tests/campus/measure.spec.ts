import { spawnSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { campusStep } from '../browser/step-diagnostics';
import { withVisibleControl } from '../browser/visible-controls';

// Sample only descendants of this serial Playwright worker. RSS can double count
// shared pages and excludes OS-managed processes outside the browser tree.
function descendantRssKiB() {
  const ps = spawnSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' });
  if (ps.status !== 0) return null;
  const rows = ps.stdout.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number));
  const family = new Set([process.pid]);
  let total = 0;
  for (const parent of family) {
    for (const [pid, ppid, rss] of rows) {
      if (ppid !== parent || pid === ps.pid || family.has(pid)) continue;
      family.add(pid);
      total += rss;
    }
  }
  return total || null;
}

async function snapshot(page: Page) {
  const sample = await page.evaluate(() => {
    const scene = window.__NEPTUNE_TWIN_SCENE__!;
    const { renderedModules, simulationTimeS, drawCalls, triangles } = scene;
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    return {
      renderedModules, simulationTimeS, drawCalls, triangles, heapBytes: heap?.usedJSHeapSize ?? null,
      metrics: Array.from(document.querySelectorAll('.twin-metrics strong'), el => el.textContent),
    };
  });
  return { ...sample, descendantRssKiB: descendantRssKiB() };
}

for (const [count, modules] of [[100_000, 79], [500_000, 391]]) {
  test(`Generation III ${count} cold and continued campus steps`, async ({ page, browser }, info) => {
    test.setTimeout(180_000);
    const events: unknown[] = [], errors: string[] = [], samples: unknown[] = [];
    page.on('console', message => {
      const prefix = '[neptune-step] ';
      if (message.text().startsWith(prefix)) events.push(JSON.parse(message.text().slice(prefix.length)));
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`);
    });
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('./?phase1Diagnostics=1');
      const main = page.locator('main.twin-app');
      await expect(main).toHaveAttribute('data-ready', 'true');
      await withVisibleControl(page, page.getByRole('button', { includeHidden: true, name: 'Design family III', exact: true }), control => control.click());
      const start = performance.now();
      await withVisibleControl(page, page.getByLabel('Starting scenario', { exact: true }), control => control.selectOption(String(count)));
      await expect.poll(() => page.evaluate(() => window.__NEPTUNE_TWIN_SCENE__?.totalModules), { timeout: 60_000 }).toBe(modules);
      await expect(main).toHaveAttribute('data-time', '0');
      await expect(page.getByRole('button', { name: 'Step 10s', exact: true })).toBeEnabled({ timeout: 60_000 });
      const setupMs = performance.now() - start;
      samples.push({ setupMs, ...await snapshot(page) });
      for (const timeS of [10, 20]) {
        // Measure the first observed scene update separately from the unchanged
        // functional deadline. Frame gaps include main-thread scheduling.
        const frames = await page.evaluateHandle(target => {
          const started = performance.now();
          const result = { maxFrameGapMs: 0, sceneMs: 0 };
          let previous = started;
          function frame() {
            const now = performance.now();
            result.maxFrameGapMs = Math.max(result.maxFrameGapMs, now - previous);
            previous = now;
            if (window.__NEPTUNE_TWIN_SCENE__?.simulationTimeS === target) result.sceneMs = now - started;
            else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
          return result;
        }, timeS);
        await campusStep(page, info);
        await expect(main).toHaveAttribute('data-time', String(timeS));
        await expect.poll(() => frames.evaluate(result => result.sceneMs)).toBeGreaterThan(0);
        samples.push({ ...await frames.jsonValue(), ...await snapshot(page) });
        await frames.dispose();
      }
      expect(errors).toEqual([]);
    } finally {
      await info.attach('campus-profile', {
        body: JSON.stringify({ browser: browser.version(), count, modules, samples, events, errors }),
        contentType: 'application/json',
      });
    }
  });
}
