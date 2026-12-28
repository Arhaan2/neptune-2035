# NEPTUNE

[Open NEPTUNE](https://arhaan2.github.io/neptune-2035/) · [Visual V6 release](https://github.com/Arhaan2/neptune-2035/releases/tag/visual-v6-2026-10-15) · [Phase 8 verification](https://github.com/Arhaan2/neptune-2035/releases/tag/phase-8-2026-09-11) · [Project tracker #9](https://github.com/Arhaan2/neptune-2035/issues/9)

NEPTUNE simulates a modular offshore AI data center. Explore a 3D campus, trip a pump or power feeder, and compare how different designs keep compute available during a failure.

**Simulated, design-stage prototype. Physical validation is pending.**

## Current release

[Visual V6](docs/visuals/V6-VALIDATION.md) went live on October 15, 2026 UTC. The [V7 showcase](https://github.com/Arhaan2/neptune-2035/releases/tag/showcase-v7-2026-10-15) contains recordings of that same build. Check the [live release record](https://arhaan2.github.io/neptune-2035/release.json) for the exact deployment.

| Identifier | What it describes |
| --- | --- |
| [`main`](https://github.com/Arhaan2/neptune-2035/tree/main) | Current development source and default branch. The deployed V6 source is [`98cb64c`](https://github.com/Arhaan2/neptune-2035/commit/98cb64c5eb6f8e38a6a553e6515a189ee4e0f828). |
| `codex/pages` | GitHub Pages publishes the static files from this branch's root. [`83567fe`](https://github.com/Arhaan2/neptune-2035/commit/83567feec2d00eed24a71852650b43e67afd4435) includes the [preserved v2 preview](https://arhaan2.github.io/neptune-2035/v2-preview/). |
| `codex/neptune` | Historical source baseline, retained for reference. |
| [Package](package.json) `2.0.0-rc.1` | Application version. The browser title still uses “NEPTUNE v2”. |
| [Solver](src/twin/types.ts) `2.3.1` | Numerical model version. [Phase 8](docs/phase-8/CONTRACT.md) verified software behavior and corrected the heat exchanger calculation. |
| [Build manifest](https://arhaan2.github.io/neptune-2035/build-manifest.json) | Deployed manifest SHA-256 `b279ef530797a1a5eaf172a2dc189134b90d760d9165d77d0f078af449d28f1e` |

A merge into `main` leaves the live site unchanged. The [release and rollback procedure](docs/phase-8/RELEASE.md) promotes the tested build or restores a verified prior build in a new commit on `codex/pages`, preserving the preview and unrelated files.

<details>
<summary>Release safeguards and recovery</summary>

- [Source rules](https://github.com/Arhaan2/neptune-2035/rules/30742253) require an up-to-date pull request, resolved review conversations and the GitHub Actions check **Phase 8 numerical, whole-experiment and browser acceptance**. The [workflow](.github/workflows/phase-1.yml) requires the core job and all twelve browser jobs to succeed. With one maintainer, the minimum approval count is zero.
- [Pages rules](https://github.com/Arhaan2/neptune-2035/rules/30742259) allow the authorized publisher to push a normal successor commit. Both branches block deletion and force pushes. No actor has a configured bypass.
- Before publishing, save the current Pages tree and a verified recovery archive. Promote only the accepted artifact. For rollback, start from the latest Pages tip, reconcile concurrent changes and restore the verified prior payload in a new commit. Preserve `v2-preview/`, both `.nojekyll` markers and unrelated files. Run the [public byte check](scripts/phase-2/verify-public.mjs) and hosted acceptance after either operation.
- [Tag rules](https://github.com/Arhaan2/neptune-2035/rules/30742260) block edits and deletion of version, phase, visual and showcase release tags. Release assets remain editable so post-publication verification receipts can be attached. Retain independent copies and verify their checksums. Download CI artifacts within the workflow's 14-day retention period.

If an expected check stops reporting, inspect the workflow and check name before attempting another merge. Record any necessary policy change, its reason and the effective rules before and after in the [safeguards record](https://github.com/Arhaan2/neptune-2035/issues/12). Repeat the affected checks before release.

</details>

## Try a failure scenario

1. In **Explore**, select equipment and open **Cooling close-up** to inspect the module's pump, plate heat exchanger and coolant distribution unit.
2. In **Operate**, trip an asset, advance the simulation and inspect the event history.
3. In **Compare**, choose **A · Eligible feeder fault** and select **Start decision campaign**. After all six runs finish, select **Start result walkthrough** to load the evaluated design.
4. Select **Play presentation**. **Presentation focus** hides surrounding controls while keeping Pause, Resume, Restart and Exit available.

In this [24-accelerator example](docs/phase-6/DEMONSTRATIONS.md), Generation III power transfer reduces the interruption from 10 to 2.375 seconds. It meets the campaign's three-second limit. The walkthrough still shows **FAIL** for the stricter zero-outage test. Other scenarios can leave every candidate infeasible.

## Capabilities and limits

- **Implemented.** The simulation connects installed equipment to power, cooling and network behavior. It supports fault recovery, whole-run metrics, read-only observations, replay and reproducible exports. See the [model cards](docs/v2/MODELS.md) and [data contract](docs/v2/DATA.md).
- **Bounded.** [Compare](docs/phase-6/CONTRACT.md) ranks only the tested designs by included cost for a fixed workload or by passing workload under a supply ceiling. The sizing menu tests six workloads from 8 to 48 accelerators. Each campaign run covers at most 120 simulated seconds. See [campaign scale #16](https://github.com/Arhaan2/neptune-2035/issues/16) and [cost assumptions #20](https://github.com/Arhaan2/neptune-2035/issues/20).
- **Campus scale.** Chromium, Firefox and WebKit exercise **Step 10s** on the 500,000-accelerator design (391 modules). The separate million-accelerator check runs the worker for one second plus a one-second continuation. See the [measured operating limits](docs/CAMPUS-STEP.md) for timing, memory and scope.
- **Pending.** [Storage timing #15](https://github.com/Arhaan2/neptune-2035/issues/15) and [physical validation #19](https://github.com/Arhaan2/neptune-2035/issues/19) remain open. Broader equipment authoring and full accessibility certification are outside the accepted scope.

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

For a read-only test stream, run the command in **Data & replay**. It includes the current design mapping version. The local publisher runs independently of GitHub Pages and generates sample observations. Use `npm run evidence:twin` only when intentionally regenerating [experiment files](public/experiments/index.json).

## Compatibility and evidence

- **Saved projects.** Inspect or export solver `2.3.0` projects in their original form. Choose **Recalculate with current model** to create a separate `2.3.1` result with its parent recorded. Exact continuation from an older solver checkpoint is unavailable. See the [Phase 8 requirements](docs/phase-8/REQUIREMENT-MATRIX.md).
- **Legacy links.** Open `?legacy=1` for the original model. Existing `#s=` scenarios open in Legacy mode and retain their assumed PUE. Use `?fallback=1` for the schematic view.
- **Browser coverage.** The [V6 acceptance report and recordings](https://github.com/Arhaan2/neptune-2035/releases/tag/visual-v6-2026-10-15) document the October run. Installed Chrome 155.0.8059.40 and Safari 26.6.2 observations apply to the tested M4 Pro. Physical phones were outside that test.
- **Historical Phase 7.** The [recording and evidence](https://github.com/Arhaan2/neptune-2035/releases/tag/phase-7-2026-09-11), [walkthrough](docs/phase-7/WALKTHROUGH.md) and [acceptance matrix](docs/phase-7/REQUIREMENT-MATRIX.md) document the earlier fault-and-recovery experience.
- **Visual development.** [V1 Blue Hour](docs/visuals/V1-BLUE-HOUR.md), [V2 pumps and exchanger](docs/visuals/V2-SYSTEMS-REVEAL.md), [V3 CDU cabinet](docs/visuals/V3-CDU-AND-CLARITY.md), [V4 interface](docs/visuals/V4-SCENE-FIRST-INTERFACE.md) and [V5 presentation and recording](docs/visuals/V5-CINEMATIC-WALKTHROUGH.md).
- **Engineering references.** [Baseline audit](docs/v2/BASELINE.md), [architecture](docs/v2/ARCHITECTURE.md), [reference design](docs/v2/REFERENCE-DESIGN.md), [requirements](docs/v2/REQUIREMENTS.md), [scene and export fidelity](docs/v2/SCENE.md), [equation harness](reference/benchmarks.py) and [earlier release candidate](docs/v2/RELEASE-CANDIDATE.md).

<details>
<summary>Historical v0.1.0 documentation, commands and test counts</summary>

**Design the AI Data Center of 2035** — an interactive 3D offshore AI infrastructure concept by **Arhaan Aggarwal**.

[Open NEPTUNE](https://arhaan2.github.io/neptune-2035/) · [Source repository](https://github.com/Arhaan2/neptune-2035) · [Release record](docs/RELEASE.md)

What would AI infrastructure look like if we designed it around energy, cooling, and modularity from the beginning?

Explore a procedural sunset campus, open X-ray, trace separate cooling circuits and external power, explode six system groups, enter a representative rack aisle, and compare three scenario generations. Controls and geometry share a deterministic TypeScript engineering model. Links reconstruct all scenario inputs. A 30-second real-app storyboard supports presentation and recording.

![NEPTUNE running on the public release URL](docs/images/hero.png)

**Concept simulator · Not an engineering design.** No live telemetry, future GPU product claims, naval certification, or implied free electricity. Read [the model](docs/MODEL.md) for assumptions and omissions.

## Run locally

Node 22.13+ and npm:

```sh
npm ci
npm run dev
```

Open the Local URL printed by Vite (normally http://127.0.0.1:5173/). Drag/touch to orbit, scroll/pinch to zoom, or focus the canvas and use arrow keys and +/−. Reset restores the exterior frame. Escape exits the interior or cancels the demo. The labeled HTML system and scene controls provide equivalent selection.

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
