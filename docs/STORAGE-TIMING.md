# Battery depletion and service loss · solver 2.3.2

**Decision for [#15](https://github.com/Arhaan2/neptune-2035/issues/15).** Repair critical-load admission and keep whole-interval dispatch. All 48 runs passed the corrected checks. The [frozen plan](STORAGE-PROTOCOL.md) gives the baseline, thresholds, inputs and decision rules. The interval length affects how much energy can be used, even when every Wh balances.

For storage-dependent comparisons, use the same step for each candidate and rerun near a limit at 1, 0.5 and 0.25 s. If changing the step changes a pass, ranking or recommendation, report the decision as unresolved at these resolutions. These examples establish no universal timing bound. Temperature-dependent capacity, aging, cell dynamics and hardware validation remain outside the model.

## What changed

The old engine reused the motor status from a one-second display calculation to decide what the battery had to power. A denied motor could disappear from the next demand calculation. This made a power shortage look like spare capacity. At `4321638`, 10 of 30 coupled runs and five of six supplemental transfer runs failed. All 12 isolated electrical runs passed.

- With eight accelerators and a power limit **1 W below** the required circuit, all eight ran for the full 18 s outage on 2.3.1. The module drew 214.485 Wh from the battery bus. On 2.3.2 the module stays off, draws zero and records 144 unmet accelerator-seconds. One joule below a critical second also incorrectly bought a full second of service on 2.3.1.
- The 10 Wh half-second case served a node while budgeting only 42,897 W instead of 56,238 W. Counting service alone missed the missing pump. The fractional case had the same fault. On 2.3.2, command, eligibility and restart deadlines determine the required motors before allocating energy to compute, including the active standby during recovery. A denied circuit cannot reset its own demand or reschedule standby indefinitely.
- The engine tests the upcoming interval when a one-second estimate would falsely report a motor stop. This also applies to the first checkpoint when the grid starts with limited power. A zero-duration advance leaves the pump state and history unchanged and draws no energy. Displayed compute retains its one-second estimate. The interval totals measure actual dispatch.
- Roundoff at full recharge or reserve could place a saved state a few quadrillionths of a Wh outside strict limits. The solver now snaps only a crossing in the direction of active flow within the existing 1e-8 Wh tolerance. Larger errors still fail. Project validation stays strict.

## Measured sensitivity

The 60 s reference starts with 1,280 accelerators, 1,000 Wh and a 100 Wh reserve. Grid power fails at 2 s. Ideal full-load energy lasts 1.567020 s after the trip. Full service returns at 20 s and recovery is confirmed at 25 s at all three resolutions. This original Phase 8 case is unchanged.

| Maximum step | First below target | First critical denial | Minimum above reserve | Below target | Unmet accelerator-seconds |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 s | 3 s | 4 s | 0.445535 Wh | 17 s | 21,048 |
| 0.5 s | 3.5 s | 4 s | 0.445535 Wh | 16.5 s | 21,048 |
| 0.25 s | 3.5 s | 3.75 s | 0.170545 Wh | 16.5 s | 21,040 |

A partially served interval counts for its full duration below target. Unmet demand integrates the number of missing accelerators. A smaller step can therefore move the first loss while leaving the unmet total unchanged.

Each cell below lists **1 / 0.5 / 0.25 s** in order. Loss and denial are absolute times. A dash means the event did not occur before grid restoration. Residual is minimum stored energy minus reserve, including energy left when the grid returned early or the power cap prevented discharge. See the [input table](STORAGE-PROTOCOL.md#fixed-inputs) for capacities and trip times.

| Coupled case | First loss (s) | First critical denial (s) | Below target (s) | Unmet (accelerator-s) | Residual (Wh) |
| --- | --- | --- | --- | --- | --- |
| reference | 3 / 3.5 / 3.5 | 4 / 4 / 3.75 | 17 / 16.5 / 16.5 | 21048 / 21048 / 21040 | 0.446 / 0.446 / 0.171 |
| aligned | 4 / 4 / 4 | 4 / 4 / 4 | 16 / 16 / 16 | 20480 / 20480 / 20480 | 0 / 0 / 0 |
| between | 4 / 4 / 4.25 | 5 / 4.5 / 4.5 | 16 / 16 / 15.75 | 20024 / 20004 / 20004 | 2.442 / 0.137 / 0.137 |
| just-before | 3 / 3.5 / 3.75 | — / — / — | 1 / 0.5 / 0.25 | 168 / 164 / 164 | 1.892 / 0.137 / 0.137 |
| just-after | — / — / — | — / — / — | 0 / 0 / 0 | 0 / 0 / 0 | 71.792 / 71.792 / 71.792 |
| ample | — / — / — | — / — / — | 0 / 0 / 0 | 0 / 0 / 0 | 349661.905 / 349661.905 / 349661.905 |
| small | 2 / 2.5 / 2.5 | 2 / 2.5 / 2.5 | 18 / 17.5 / 17.5 | 144 / 140 / 140 | 9 / 0.778 / 0.778 |
| fractional | 2 / 2 / 2.25 | 2 / 2 / 2.25 | 18 / 18 / 17.75 | 144 / 144 / 142 | 6.167 / 6.167 / 2.056 |
| marginal | 2 / 2.5 / 2.75 | 2 / 2.5 / 2.75 | 18 / 17.5 / 17.25 | 144 / 140 / 138 | 12.935 / 4.713 / 0.602 |
| power | 2 / 2 / 2 | 2 / 2 / 2 | 18 / 18 / 18 | 144 / 144 / 144 | 900 / 900 / 900 |

Across the ten cases, the largest pairwise changes were **0.75 s** below target (just-before and marginal), **0.75 s** to critical denial (marginal), **20 accelerator-seconds** unmet (between) and **12.333001 Wh** above reserve (marginal). Aligned depletion agrees exactly. Restoration just before exhaustion prevents curtailment. With little energy, a shorter interval can still fit a whole node and its pumps.

The maximum differences in 60 s totals were 11.716351 Wh delivered, 12.982106 Wh taken for charging and 13.656749 Wh each for facility and grid energy (marginal, 1 vs 0.25 s). IT differed by up to 8.333333 Wh (between, 1 vs 0.5 s). Matched coolant and air temperatures differed by less than 1e-12 K with ample storage. With switching they differed by up to 0.0543392 K and 0.0019348 K respectively (marginal). Those trajectories include different motor and IT loads.

## Independent checks

The reference budgets usable bus energy as `(capacityWh − reserveWh) × 3600 × 0.95` joules. It resolves installed pump demand before the fault, reserves the full critical circuit including 18 kW auxiliaries and enumerates whole 12 kW nodes that fit both power and energy. Each positive interval is checked from cumulative differences. The largest closure and conversion discrepancies were below 1.6e-9 Wh. No reserve or capacity violations, simultaneous charge/discharge, missed events or node-count discrepancies remained.

A second reference serves full demand continuously until available energy runs out or power is inadequate, then sheds everything until restoration. With restoration as the comparison endpoint for an uninterrupted circuit, the maximum absolute differences over the ten coupled cases were as follows.

| Step | First loss (s) | Critical cutoff (s) | Unmet (accelerator-s) |
| ---: | ---: | ---: | ---: |
| 1 s | 0.875 | 0.786605 | 24 |
| 0.5 s | 0.375 | 0.432980 | 13.785312 |
| 0.25 s | 0.125 | 0.182980 | 5.785312 |

All met the predeclared per-case limits of one interval for timing and one interval times requested accelerators for unmet area. A remaining fraction can power some whole nodes or only the pumps, which explains the difference from abrupt cutoff. There is no basis here for interpolating a physical empty time or introducing a new reserve event.

### Event timing

Project events still require integer seconds. The electrical-only cases below split exactly at each outage endpoint with 2.375 s of ideal full-load energy. They do not introduce fractional commands into saved simulations.

| Outage [start, end) in seconds | First loss (s) | First critical denial (s) | Below target (s) | Unmet (accelerator-s) | Residual (Wh) |
| --- | --- | --- | --- | --- | --- |
| [2, 20) | 4 / 4 / 4.25 | 5 / 4.5 / 4.5 | 16 / 16 / 15.75 | 20024 / 20004 / 20004 | 2.442 / 0.137 / 0.137 |
| [2.125, 20.375) | 4 / 4.5 / 4.5 | 5 / 4.5 / 4.5 | 16.375 / 15.875 / 15.875 | 20336 / 20320 / 20320 | 0.550 / 0 / 0 |
| [2.375, 4.625) | — / — / — | — / — / — | 0 / 0 / 0 | 0 / 0 / 0 | 71.792 / 71.792 / 71.792 |
| [2.375, 4.875) | 4 / 4.5 / 4.75 | — / — / 4.75 | 0.875 / 0.375 / 0.125 | 168 / 165 / 160 | 1.892 / 0.576 / 0 |

Six additional Generation III runs exercise real controller deadlines. The affected module has 1.5 s of ideal storage and trips at 2 s. A 2 s delay closes the tie at 4 s, giving 1 / 0.5 / 0.5 s below target and 8 / 4 / 4 unmet accelerator-seconds. A 2.375 s delay closes it at 4.375 s, giving 1 / 0.875 / 0.875 s and 8 / 7 / 7 accelerator-seconds. The coarse run can use leftover energy for the short interval from 4 to 4.375 s after denying service at 3 s. This explains confirmation at 9 / 9.375 / 9.375 s despite identical tie closure. All six continuations from 3 s matched uninterrupted runs.

## Compatibility and reproduction

Schema 3 stays unchanged. Solver 2.3.0 and 2.3.1 projects remain available for original inspection and export. **Recalculate with current model** creates a separate project with parent identity and fresh state. Only current checkpoints can continue. Compare preserves earlier local drafts separately. A recognized 2.3.1 campaign can supply validated inputs for a new run, never current outcomes.

Run from a clean checkout after `npm ci`. Use separate output directories outside the source tree for each revision.

```sh
OUT="$(mktemp -d)"
node scripts/storage-study.mjs --out="$OUT/storage"
node scripts/phase-8/numerical.mjs --out="$OUT/numerical"
npm test -- tests/storage-admission.test.ts tests/storage-endpoint.test.ts tests/storage-transfer.test.ts tests/phase8-compatibility.test.ts tests/phase8-history-bridge.test.ts
```

`study.json` includes input values, source identity, script hashes, the independent checks, all pairs, transition records and transfer results. `intervals.json` retains the time series. For the expected failing baseline, copy only `scripts/storage-study.mjs` and `scripts/storage-transfer.mjs` to a separate checkout of `4321638` and run the same study there.

For campaign comparison, run the existing [Phase 8 workflow](../.github/workflows/phase-1.yml) historical-input and experiment commands on both checkouts using the unchanged Phase 7 source and original six archives. From the clean candidate, set `OLD` and `NEW` to the two experiment output directories and run the following command with an unused output filename.

```sh
node scripts/phase-8/compare-storage-campaigns.mjs --baseline="$OLD/historical-bridge" --current="$NEW/historical-bridge" --out="$OUT/comparison.json"
```

This verifies the original hashes, revision identities and successful historical replays. All 120 runs in the six original campaigns have no configured storage. The direct 2.3.1 to 2.3.2 comparison requires unchanged numerical results as well as matching outcomes and rankings. The earlier Phase 8 thermal correction retains its original separate tolerances.
