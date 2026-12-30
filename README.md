# NEPTUNE

[Open NEPTUNE](https://arhaan2.github.io/neptune-2035/) · [Screenshots](#screenshots) · [Current release](#current-release) · [Rollback](#rollback) · [Run locally](#run-locally) · [Project tracker](https://github.com/Arhaan2/neptune-2035/issues/9)

NEPTUNE simulates a modular offshore AI data center. Explore the 3D campus, trip a pump or power feeder, and compare how much compute each design keeps available during a failure.

**Simulated, design-stage prototype. Physical validation is pending.**

![Explore shows the eight-module offshore campus, the selected duty pump, the simulation clock and campus metrics.](docs/visuals/workspace-redesign/explore-1440.png)

## Try a failure scenario

1. In **Explore**, open **Cooling close-up** (**Cooling** on phones) to see the pump, plate heat exchanger and coolant distribution unit. The inspector shows the selected asset and its operating state.
2. In **Operate**, choose **Trip selected asset**, then **Step 10s**. Inspect the event history, return to the current state and choose **Restore selected asset**. On smaller screens, choose **Expand inspector** to reach the asset and boundary controls and **Collapse inspector** to reach the clock.
3. In **Compare**, select **A · Eligible feeder fault** and keep the default settings. Choose **Start decision campaign** to evaluate three designs under two scenarios. This comparison uses its own inputs, independent of the pump fault.
4. When all six runs finish, choose **Start result walkthrough**, then **Play presentation**. **Presentation focus** keeps the playback controls visible while hiding the surrounding panels.

In this [24-accelerator example](docs/phase-6/DEMONSTRATIONS.md), Generation III power transfer reduces the interruption from 10 to 2.375 seconds. That meets the campaign’s three-second limit. The walkthrough still shows **FAIL** for the stricter zero-outage test.

## Screenshots

These captures show the live workspace redesign on December 29, 2026. Select a phone image to enlarge it or use the links for each viewport. Sizes are in CSS pixels.

<p>
  <a href="docs/visuals/workspace-redesign/explore-390.png"><img src="docs/visuals/workspace-redesign/explore-390.png" width="31%" alt="Explore on a phone with camera controls and Step 10s above the collapsed inspector."></a>
  <a href="docs/visuals/workspace-redesign/operate-390.png"><img src="docs/visuals/workspace-redesign/operate-390.png" width="31%" alt="Operate on a phone with the duty pump’s trip and restore actions above boundary commands."></a>
  <a href="docs/visuals/workspace-redesign/compare-390.png"><img src="docs/visuals/workspace-redesign/compare-390.png" width="31%" alt="Compare on a phone with the feeder fault preset, cost objective and six planned runs."></a>
</p>

| Viewport | Full-size screenshots |
| --- | --- |
| Desktop · 1440 × 900 | [Explore](docs/visuals/workspace-redesign/explore-1440.png) · [Operate](docs/visuals/workspace-redesign/operate-1440.png) · [Compare](docs/visuals/workspace-redesign/compare-1440.png) |
| Tablet · 768 × 1024 | [Explore](docs/visuals/workspace-redesign/explore-768.png) · [Operate](docs/visuals/workspace-redesign/operate-768.png) · [Compare](docs/visuals/workspace-redesign/compare-768.png) |
| Phone · 390 × 844 | [Explore](docs/visuals/workspace-redesign/explore-390.png) · [Operate](docs/visuals/workspace-redesign/operate-390.png) · [Compare](docs/visuals/workspace-redesign/compare-390.png) |

## Current release

The [workspace redesign](https://github.com/Arhaan2/neptune-2035/pull/32) went live on **December 29, 2026 at 03:00 UTC**. The [live release record](https://arhaan2.github.io/neptune-2035/release.json) identifies the build as `workspace-redesign`.

| Identifier | What it describes |
| --- | --- |
| [`main`](https://github.com/Arhaan2/neptune-2035/tree/main) | Default development branch. The deployed source is [`af1a7d1`](https://github.com/Arhaan2/neptune-2035/commit/af1a7d106c8d3c4ca36a2e4b99bd4bc9fa194ae9). |
| `codex/pages` | GitHub Pages serves [`7cfdf6d`](https://github.com/Arhaan2/neptune-2035/commit/7cfdf6de1a68adfa143e9952a5c49baff193c156) from the branch root. It preserves the [separate v2 preview](https://arhaan2.github.io/neptune-2035/v2-preview/). Merging into `main` does not publish the site. |
| [`codex/neptune`](https://github.com/Arhaan2/neptune-2035/tree/codex/neptune) | Historical source baseline, retained for reference. |
| [Package](package.json) `2.0.0-rc.1` | Application version. The browser title uses “NEPTUNE v2”. |
| [Live solver](https://github.com/Arhaan2/neptune-2035/blob/af1a7d106c8d3c4ca36a2e4b99bd4bc9fa194ae9/src/twin/types.ts) `2.3.1` | The public redesign uses project schema 3 and the [Phase 8](docs/phase-8/CONTRACT.md) heat exchanger correction. |
| [Solver on main](src/twin/types.ts) `2.3.2` | Corrects [battery dispatch and pump demand](docs/STORAGE-TIMING.md) with the same project schema. This change has not been deployed. |

### Verification results

[GitHub Actions](https://github.com/Arhaan2/neptune-2035/actions/runs/52415972476) passed all 14 jobs, including 994 unit and telemetry tests, numerical and historical checks, and 285 browser cases. The deployment used that tested build. All 51 compiled and static files and the [build manifest](https://arhaan2.github.io/neptune-2035/build-manifest.json) matched the CI archive byte for byte. Only the production release metadata changed.

**The live site passed all 285 Playwright cases** with one worker, no retries and no skips. Each browser also ran **Step 10s** on the 500,000-accelerator campus as part of that suite.

| Engine | Tests | Step 10s |
| --- | ---: | ---: |
| Chromium 153.0.8010.12 | 95/95 | 2.498 s |
| Firefox 155.0 | 95/95 | 4.033 s |
| WebKit 26.6 | 95/95 | 2.656 s |

Each time is one wall-clock observation from pressing **Step 10s** until the 391-module simulation advanced ten seconds and was ready again. Performance varies by device. The tests used desktop, tablet and phone viewports. Native Safari and physical phones were outside this run.

Before and after the live suite, all 108 public files matched the staged bytes. Both `.nojekyll` markers were verified in Git. The deployment preserved all 45 preview files and 12 unrelated assets. The v2 preview also completed **Step 10s** in all three engines.

<details>
<summary>Build identity and saved-project compatibility</summary>

An update to the test environment interrupted the first live run after 196 passes. The results above come from the complete run, with separate reports for all three engines.

The [deployed manifest](https://github.com/Arhaan2/neptune-2035/blob/7cfdf6de1a68adfa143e9952a5c49baff193c156/build-manifest.json) has SHA-256 `a40f2091e4bc81593301d3b0482527f0087693580a7241f5db034fb17f5dbdfd`. It lists the static payload. The [production release record](https://github.com/Arhaan2/neptune-2035/blob/7cfdf6de1a68adfa143e9952a5c49baff193c156/release.json) and the manifest itself are checked separately.

In all three engines, a restored Visual V6 copy exported a project at 10 simulated seconds. The live redesign imported it, advanced to 20 seconds and exported it back to V6. V6 continued to 30 seconds. Re-exporting at each handoff produced identical project bytes, including the design, event history and checkpoint.

</details>

### Rollback

The recovery target is **Visual V6**, Pages commit [`83567fe`](https://github.com/Arhaan2/neptune-2035/commit/83567feec2d00eed24a71852650b43e67afd4435) from source [`98cb64c`](https://github.com/Arhaan2/neptune-2035/commit/98cb64c5eb6f8e38a6a553e6515a189ee4e0f828). It is the direct parent of the redesign deployment. The local recovery rehearsal restored V6 independently from a Git bundle and a tar archive. Reverting the deployment in a disposable clone reproduced all 110 files exactly. The restored site passed smoke tests in all three engines. No rollback was published.

<details>
<summary>How to restore V6 safely</summary>

The recovery kit stays outside Git. Verify any copy of `NEPTUNE-recovery.zip` against SHA-256 `1e7e80f0367d3f6c855455b84e7edc2aa832ab8818bb8972c078dedf531dea19` before using it. The previous Pages commit also contains the full V6 site.

1. Start from a fresh checkout of the latest `codex/pages` branch. Save its inventory, Git bundle and tar archive outside the repository. Verify the backups before proceeding.
2. **If the tip is still `7cfdf6d`**, run `git revert --no-commit 7cfdf6d` in the Pages checkout. Verify that `git write-tree` returns the V6 tree `4e009f82beebebf46d69ad210e7067d1c9c5af12`. **If Pages has advanced**, stop and reconcile later changes before restoring the prior payload. Preserve `v2-preview/`, both `.nojekyll` markers and unrelated files.
3. Fetch again and confirm the remote tip is unchanged. Publish the verified restoration as a new commit on `codex/pages`. Never reset shared history or force-push. Leave `main` unchanged.
4. Wait for Pages to build the new commit. Check that [release.json](https://arhaan2.github.io/neptune-2035/release.json) identifies V6 source `98cb64c`. Run the [public byte check](scripts/phase-2/verify-public.mjs) before and after hosted acceptance. The [pre-redesign tests](https://github.com/Arhaan2/neptune-2035/tree/2337a2efa35814654521a436a4854c4c1cd2ade3/tests/browser) use V6 application inputs and include the large-campus case in all three browsers.

See the [release and rollback procedure](docs/phase-8/RELEASE.md) for the verification commands and independent review requirements.

</details>

<details>
<summary>Release safeguards</summary>

- [Source rules](https://github.com/Arhaan2/neptune-2035/rules/30742253) require an up-to-date pull request, resolved review conversations and the GitHub Actions check **Phase 8 numerical, whole-experiment and browser acceptance**. The [workflow](.github/workflows/phase-1.yml) requires the core job and all twelve browser jobs to succeed. With one maintainer, the minimum approval count is zero.
- [Pages rules](https://github.com/Arhaan2/neptune-2035/rules/30742259) allow the authorized publisher to push a normal successor commit. Both branches block deletion and force pushes. No actor has a configured bypass.
- Promote only the accepted artifact. Retain the current Pages tree and verified recovery archives outside the source checkout. Check the public files and run hosted acceptance after deployment or [rollback](#rollback).
- [Tag rules](https://github.com/Arhaan2/neptune-2035/rules/30742260) block edits and deletion of version, phase, visual and showcase release tags. Release assets remain editable so post-publication verification receipts can be attached. Retain independent copies and verify their checksums. Download CI artifacts within the workflow's 14-day retention period.

If an expected check stops reporting, inspect the workflow and check name before attempting another merge. Record any necessary policy change, its reason and the effective rules before and after in the [safeguards record](https://github.com/Arhaan2/neptune-2035/issues/12). Repeat the affected checks before release.

</details>

## Capabilities and limits

- **Implemented.** The simulation connects installed equipment to power, cooling and network behavior. It supports fault recovery, whole-run metrics, read-only observations, replay and reproducible exports. See the [model cards](docs/v2/MODELS.md) and [data contract](docs/v2/DATA.md).
- **Bounded.** [Compare](docs/phase-6/CONTRACT.md) ranks only the tested designs by included cost for a fixed workload or by passing workload under a supply ceiling. The six original presets retain their 120 s observation limit. The sizing menu tests six workloads from 8 to 48 accelerators.
- **Campus comparison on `main`.** The [5,128-accelerator preset](docs/CAMPUS-COMPARE.md) pairs radial supply with feeder transfer across four 60 s cases and a 600 s cold thermal observation under two sets of assumptions. Transfer saves 61 accelerator-seconds during the feeder trip. Both designs lose 51,280 accelerator-seconds during the shared core outage. The public site still has the original presets.
- **Campus costs on `main`.** Compare retains the $120,000 assumed transfer premium for ranking. The separate [five-year cost study](docs/CAMPUS-COSTS.md) adds published server, cabinet, switchgear and electricity prices. The automatic transfer bid implies a $171,872.58 capital premium with assumed installation and contingency. Equipment qualification and full ownership cost remain unknown.
- **Campus scale.** Chromium, Firefox and WebKit exercise **Step 10s** on the 500,000-accelerator design (391 modules). The separate million-accelerator check runs the worker for one second plus a one-second continuation. See the [measured operating limits](docs/CAMPUS-STEP.md) for timing, memory and scope.
- **Storage timing.** In the [1 kWh test](docs/STORAGE-TIMING.md), time below required service varied by 0.5 s across 1, 0.5 and 0.25 s steps. Rerun close comparisons at finer steps. The model gives no guaranteed battery runtime.
- **Pending.** [Physical validation #19](https://github.com/Arhaan2/neptune-2035/issues/19) remains open. Broader equipment authoring and full accessibility certification are outside the accepted scope.

## Run locally

Use Node.js 22.13 or later and npm. These commands start the app from a fresh checkout.

```sh
git clone --branch main https://github.com/Arhaan2/neptune-2035.git
cd neptune-2035
npm ci
npm run dev
```

Open the local URL printed by Vite. For an existing checkout, use `git switch main` before installing dependencies.

### Check the application

In another terminal in the project directory, install any missing Playwright browsers with `npx playwright install chromium firefox webkit`. Keep the dev server running on `127.0.0.1:5173` for the telemetry tests.

```sh
npm run typecheck
npm run lint
npm test
npm run test:telemetry
npm run test:browser
npm run build
```

For a read-only test stream, open **Data** and run the command in **Data & replay**. It includes the current design mapping version. The local publisher runs independently of GitHub Pages and generates sample observations. Use `npm run evidence:twin` only when intentionally regenerating [experiment files](public/experiments/index.json).

## Compatibility and evidence

- **Saved projects.** The public build can inspect or export original `2.3.0` projects. On `main`, the same protection covers both `2.3.0` and `2.3.1`. Choose **Recalculate with current model** to create a separate project with its parent recorded. Only a matching solver can resume a checkpoint. Compare on `main` keeps old drafts separate and lets you reuse validated `2.3.1` inputs for a new campaign. See the [Phase 8 requirements](docs/phase-8/REQUIREMENT-MATRIX.md) and [verification release](https://github.com/Arhaan2/neptune-2035/releases/tag/phase-8-2026-09-11).
- **Legacy links.** Open `?legacy=1` for the original model. Existing `#s=` scenarios open in Legacy mode and retain their assumed PUE. Use `?fallback=1` for the schematic view.
- **Earlier releases.** [Visual V6](docs/visuals/V6-VALIDATION.md) went live on October 15, 2026. The [V6 acceptance report](https://github.com/Arhaan2/neptune-2035/releases/tag/visual-v6-2026-10-15) covers installed Chrome 155.0.8059.40 and Safari 26.6.2 on the tested M4 Pro. The [V7 showcase](https://github.com/Arhaan2/neptune-2035/releases/tag/showcase-v7-2026-10-15) shows that same October build.
- **Historical Phase 7.** The [recording and evidence](https://github.com/Arhaan2/neptune-2035/releases/tag/phase-7-2026-09-11), [walkthrough](docs/phase-7/WALKTHROUGH.md) and [acceptance matrix](docs/phase-7/REQUIREMENT-MATRIX.md) document the earlier fault-and-recovery experience.
- **Visual development.** [V1 Blue Hour](docs/visuals/V1-BLUE-HOUR.md), [V2 pumps and exchanger](docs/visuals/V2-SYSTEMS-REVEAL.md), [V3 CDU cabinet](docs/visuals/V3-CDU-AND-CLARITY.md), [V4 interface](docs/visuals/V4-SCENE-FIRST-INTERFACE.md) and [V5 presentation and recording](docs/visuals/V5-CINEMATIC-WALKTHROUGH.md).
- **Engineering references.** [Baseline audit](docs/v2/BASELINE.md), [architecture](docs/v2/ARCHITECTURE.md), [reference design](docs/v2/REFERENCE-DESIGN.md), [requirements](docs/v2/REQUIREMENTS.md), [scene and export fidelity](docs/v2/SCENE.md), [equation harness](reference/benchmarks.py) and [earlier release candidate](docs/v2/RELEASE-CANDIDATE.md).

<details>
<summary>Historical v0.1.0 documentation, commands and test counts</summary>

**Design the AI Data Center of 2035** — an interactive 3D offshore AI infrastructure concept by **Arhaan Aggarwal**.

[Open NEPTUNE](https://arhaan2.github.io/neptune-2035/) · [Source repository](https://github.com/Arhaan2/neptune-2035) · [Release record](docs/RELEASE.md)

What would AI infrastructure look like if we designed it around energy, cooling, and modularity from the beginning?

Explore a procedural sunset campus, open X-ray, trace separate cooling circuits and external power, explode six system groups, enter a representative rack aisle, and compare three scenario generations. Controls and geometry share a deterministic TypeScript engineering model. Links reconstruct all scenario inputs. A 30-second real-app storyboard supports presentation and recording.

![Historical v0.1.0 screenshot of the original sunset campus](docs/images/hero.png)

**Concept simulator · Not an engineering design.** No live telemetry, future GPU product claims, naval certification, or implied free electricity. Read [the model](docs/MODEL.md) for assumptions and omissions.

## Run locally

Node 22.13+ and npm:

```sh
npm ci
npm run dev
```

Open the Local URL printed by Vite (normally `http://127.0.0.1:5173/`). Drag/touch to orbit, scroll/pinch to zoom, or focus the canvas and use arrow keys and +/−. Reset restores the exterior frame. Escape exits the interior or cancels the demo. The labeled HTML system and scene controls provide equivalent selection.

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:browser
```

Browser tests need Playwright's Chromium, Firefox and WebKit installations. Install missing browsers with `npx playwright install`. The browser suite starts or reuses the local dev server. Use `NEPTUNE_BASE_URL` for a hosted or production-preview URL.

## Architecture

- `src/domain`: pure simulation, validated inputs, declared capacity, presets and primary sources.
- `src/state`: bounded schema-v1 scenario URLs.
- `src/scene`: canonical layout, shared instanced geometry, six reversible exploded groups, linked flow anchors, ocean, camera and WebGL fallback.
- `src/ui`: scenario controls, real model outputs, inspectors, assumptions, sharing and demo state.
- `tests`: 53 model/sharing tests and actual-browser acceptance with screenshot comparisons.
- `docs`: model explanation, build log, QA, launch drafts and recording instructions.

Static Vite/React 19 application with Three.js, React Three Fiber 9 and Drei. No backend, database, login, telemetry, live data, paid APIs or essential remote assets. Geometry and the ocean/sky are procedural. A local source registry is bundled. Fonts use the system stack. Icons use the installed Lucide library and controls compose the Sites starter's Shadcn/Base UI primitives.

WebGL2 initialization failure or context loss produces an accessible schematic with working model controls. Use `?fallback=1` to inspect it deliberately. Reduced motion stops visual interpolation and flow/ocean animation. Low effects disables shadows and limits resolution. Hidden tabs pause rendering and cancel scripted demos.

## Release and evidence

See [QA](docs/QA.md), [launch drafts](docs/LINKEDIN_LAUNCH.md), and [recording notes](docs/DEMO.md). Generated recordings and full browser traces stay out of Git. Selected screenshots and the social card come from the actual app.

## Scope

The budget builder, free-roaming controls, additional cooling architectures, glTF/Blender/Unreal exports and WebGPU are deferred. Costs, training speed and model capability are intentionally not inferred from accelerator count.

</details>
