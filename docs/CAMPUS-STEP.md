# Campus Step 10s in three browsers

December 28, 2026 · [Issue #14](https://github.com/Arhaan2/neptune-2035/issues/14) · [Acceptance test](../tests/browser/prototype.spec.ts) · [Shared step deadline](../tests/browser/step-diagnostics.ts)

In **Design**, choose **Design family III**, then **500,000 archipelago** under **Starting scenario**. From a fresh design at 0 s, click **Step 10s**. The expected result is 391 modules, exactly 10 s on the clock, a ready app and an enabled Step button. This is a short functional check of a simulated design. Physical validation remains pending.

## What caused the exclusions

[PR #1](https://github.com/Arhaan2/neptune-2035/pull/1) narrowed the release to one fresh Firefox check after a previous Firefox timeout. At [the introducing commit](https://github.com/Arhaan2/neptune-2035/commit/a90c4456950439dff0e968ee66f60ba6d46a231d), the test skipped the other two browsers before navigation. [Phase 8](phase-8/ORIGINAL-REGRESSIONS.md) carried that scope forward. The [historical investigation](phase-1/CAMPUS-STEP.md) describes duplicate terminal processing that was already repaired, an old WebKit acknowledgement deadline and a Chromium camera reference problem. None establishes a failure of today's 60 s operation.

Removing the browser guard alone let both positions run. The test retains real clicks, reduced motion, the full scene, clock and readiness assertions, and error checks. It still has 180 s total, 60 s to see the 391-module scene, 60 s to enable Step, and **one shared 60 s deadline** from the click attempt through completion. No retry, fallback rendering, new waits or budget changes were added to acceptance. The [report checker](../scripts/visual-v6/reconcile.mjs) now requires all three positions and rejects skips, missing results, duplicates and retries. Historical release receipts retain their original counts.

## Measurements

The plan fixed the following rows and repetitions before running. Each pair lists the two independent runs in seconds. The UI column measures the shared step deadline. Worker wall time includes initialization, both advances, deliberate rejection of an oversized atomic event batch and exact restore. It excludes test harness setup.

| Playwright engine | 500,000 UI, 0 → 10 s | 1,000,000 worker, 0 → 1 → 2 s |
| --- | --- | --- |
| Chromium 153.0.8010.12 | 2.483 / 2.511 | 8.333 / 8.265 |
| Firefox 155.0 | 3.956 / 3.969 | 10.666 / 10.777 |
| WebKit 26.6 | 2.857 / 2.979 | 8.281 / 8.260 |

All 12 positions passed without retries or skips. The [million-accelerator check](../tests/browser/phase8.spec.ts) uses 782 modules, 3 GW, the legacy network and a separate 60 s test deadline. That network is inadequate at this scale. Execution can succeed while modeled service falls short. This check makes no claim about the 10 GW UI preset, a 10 s step at one million, sustained operation, design reliability or other hardware.

### Diagnostic runs

An independent [profile](../tests/campus/measure.spec.ts) enabled the existing scalar diagnostics. Two fresh contexts per size and engine each ran a cold step and a warm continuation on the same page. Cold means newly initialized simulation state. Browser and OS caches may be warm. Both family III presets used the scalable reference network and 1 s integration. At 100,000 the design has 79 modules and 300 MW. At 500,000 it has 391 modules and 1.2 GW.

| Engine | Accelerators | Preset to ready (ms) | Cold step (ms) | Warm step (ms) | Sampled RSS (MiB) | JS heap (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium | 100,000 | 1209 / 1216 | 466 / 456 | 451 / 427 | 697–836 | 54–69 |
| Chromium | 500,000 | 4630 / 4593 | 2623 / 2498 | 2467 / 2450 | 1153–1764 | 202–307 |
| Firefox | 100,000 | 1743 / 1762 | 758 / 810 | 804 / 798 | 1568–1702 | unavailable |
| Firefox | 500,000 | 7111 / 7309 | 3901 / 4167 | 3925 / 3786 | 1822–2094 | unavailable |
| WebKit | 100,000 | 1334 / 1308 | 515 / 525 | 514 / 496 | 149–330 | unavailable |
| WebKit | 500,000 | 5010 / 4881 | 3483 / 2813 | 2993 / 2981 | 108–165 | unavailable |

Preset time includes the visible selection, initialization, scene observation and Step readiness. Memory ranges are snapshots at 0, 10 and 20 s, rounded to MiB. RSS sums browser descendants of the test worker. It can double count shared pages and misses independently managed processes, especially WebKit content and GPU processes on macOS. Chromium exposes a coarse, sometimes cached JS heap estimate. Do not compare these as peaks or total browser memory. No per-process memory was collected in the uninstrumented acceptance or million-accelerator runs.

All 24 diagnostic steps reached the requested clock with matching revisions, one complete publication, one successful save and no console or page errors. Each 10 s advance fits one worker chunk (790 or 3,910 module steps within the 8,000 limit). No intermediate progress message is expected. The UI reported the requested workload available at each sampled boundary.

| Observed stage across all three engines (ms) | 100,000 | 500,000 |
| --- | ---: | ---: |
| UI dispatch through return from postMessage | 0–1 | 1.4–4 |
| Worker receipt through publication, including validation | 138–270 | 863–1440 |
| Advance inside that worker interval | 68–135 | 415–699 |
| Publication to UI response | 0–2 | 1–3 |
| UI project construction | 13–24 | 85–107 |
| Persistence including clone and storage | 8–14 | 52–75 |
| Largest animation frame gap per step | 202–418 | 1249–2332 |
| First frame observing the target scene clock | 672–1061 | 2648–4369 |

These intervals overlap. Transport includes scheduling and timer precision can round short intervals to zero. The scene measure starts just before the functional helper and includes its readiness check and scene reporting cadence. The scene reported 65 draw calls at both sizes, with 36,618 and 162,042 triangles respectively. Frame gaps include main-thread work and scheduling. They cannot isolate GPU cost. **A step can complete correctly while the page pauses visibly.** This run establishes functional completion only.

### Engine and checkpoint controls

The [Node measurement](../scripts/campus-14-measure.mjs) built the same revisions twice per size. Separating the engine from the browser gives these ranges in milliseconds, rounded to the nearest millisecond.

| Accelerators | Construct preset | Initialize | Advance 10 s | Serialize project | Parse and restore |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100,000 | 34–44 | 84–120 | 106–128 | 11–12 | 40–46 |
| 500,000 | 173–176 | 540–577 | 575–689 | 67–72 | 262–285 |

All eight checkpoints restored exactly. Two successive steps, a continuation from the restored 10 s checkpoint and a continuous 20 s run produced identical full states after normalizing only execution timing (`solverMs`). The four runs completed within 4.6 s each against a 180 s per-case limit. Node process high-water RSS was 986 MiB including module loading. Post-step heap snapshots spanned 45–532 MiB. The application, solver and worker budgets are unchanged.

## Reproduction

Tested on Apple M4 Pro, 14 logical CPUs, 24 GiB RAM, macOS 26.6.2 arm64, Node 24.18.0, npm 11.16.0 and Playwright 1.63.0. One local heavy test at a time on a shared desktop, headless 1600 × 1050 with reduced motion. These observations are specific to this setup. They do not establish device-wide speed or memory guarantees.

The frozen input was the [CI build](https://github.com/Arhaan2/neptune-2035/actions/runs/52394504643) for the tree merged as [`ead67df`](https://github.com/Arhaan2/neptune-2035/commit/ead67dff3ecb328ad35e758b62ca66de57caaf76). Build manifest SHA-256 `b279ef530797a1a5eaf172a2dc189134b90d760d9165d77d0f078af449d28f1e`. Archive SHA-256 `6162b7a1b8baf5ddd78239738c6c0b736fb5e01ba942d17dfa9e619d78887ff9`. The [issue](https://github.com/Arhaan2/neptune-2035/issues/14) records verification on the subsequent PR candidate.

Use the locked dependencies (`npm ci`) and Playwright browsers (`npx playwright install`). From the repository root set `MEASURE` to a fresh absolute output directory. Unpack the verified CI `tested-build.tar` into `$MEASURE/frozen/dist`. For a new local build, use `npm run build` and point the preview at `dist` instead. Keep the server running in a separate terminal.

```sh
npm run start -- --port 4294 --strictPort --base=/neptune-2035/ --outDir "$MEASURE/frozen/dist"
```

```sh
export NEPTUNE_BASE_URL=http://127.0.0.1:4294/neptune-2035/
NEPTUNE_BROWSER_REPORT="$MEASURE/initial.json" npm run test:browser -- \
  tests/browser/prototype.spec.ts tests/browser/phase8.spec.ts -g 'large-campus functional|P8-ENV' \
  --workers=1 --retries=0 --output="$MEASURE/initial" --repeat-each=2
node scripts/campus-14-measure.mjs --out="$MEASURE/node-smoke.json"
NEPTUNE_BROWSER_REPORT="$MEASURE/profile.json" npm run test:browser -- \
  --config=tests/campus/playwright.config.ts --workers=1 --retries=0 \
  --output="$MEASURE/profile" --repeat-each=2
```

Read the JSON attachments `campus-functional-duration`, `P8-ENV-native-worker-observations` and `campus-profile`. Keep the repeated diagnostic reports separate from the single-execution release inventory.
