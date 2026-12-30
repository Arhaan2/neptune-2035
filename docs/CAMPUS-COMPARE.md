# Compare a 5,128-accelerator campus

On `main`, open **Compare → Scenario preset → Campus · 5,128 accelerators**. Select **Start decision campaign**. The [frozen study plan](CAMPUS-COMPARE-PROTOCOL.md) defines the two designs, outages, limits and measurement budget. The public redesign still uses the earlier six presets.

## What transfer changes

The receiving platform supplies one eight-accelerator node. Its native radial feeder returns after 10 s. Installing a tie, isolator and receiving bus lets the same node take power from the first platform after 2.375 s. This saves 7.625 s of interruption for eight accelerators, or **61 accelerator-seconds of unmet demand**. Both designs depend on the same cluster core. Losing that core interrupts all 5,128 accelerators even when power is available.

| Separate observation | Radial unmet (accelerator-s) | Transfer unmet (accelerator-s) | Radial interruption (s) | Transfer interruption (s) |
| --- | ---: | ---: | ---: | ---: |
| Nominal, 60 s | 0 | 0 | 0 | 0 |
| Feeder unavailable from 5 to 15 s | 80 | 19 | 10 | 2.375 |
| Core unavailable from 30 to 40 s | 51,280 | 51,280 | 10 | 10 |
| Both outages in sequence | 51,360 | 51,299 | 20 | 12.375 |
| Unfaulted thermal observation, 600 s | 0 | 0 | 0 | 0 |

Each fault observation lasts 60 s. Recovery requires five continuous healthy seconds. The combined case confirms at 20 and 45 s with radial supply, versus 12.375 and 45 s with transfer. The observations overlap by design. Adding the rows would double count the outages.

At the default limits only **transfer** qualifies. The radial design exceeds the combined-case limits of 51,304 accelerator-seconds and 13 s of interruption. Tightening them to 51,280 and 10 s makes **neither design feasible**. Changing either field marks earlier results stale until rerun. A complete but infeasible result is distinct from missing coverage. Cancellation, a resource limit or missing required evidence prevents a final campus recommendation.

The assumed included costs are $274,987,500 radial and $275,107,500 with transfer. Additional switchgear costs $80,000 before the existing installation and contingency factors, or **$120,000** included. The [separate price and ownership study](CAMPUS-COSTS.md) shows published comparators and five-year partial costs. It leaves the original campaign, budget rules and ranking intact. Full ownership cost remains unknown.

## Operating assumptions

Both Gen III designs have two platforms, five modules and 641 whole nodes. Demand is 5,128 useful accelerators at 80% utilization. The shore source is 30 MW. Storage energy is zero. Each run starts cold. The no-transfer control is the native radial design. Disabling a controller on an installed tie would leave its original feeder isolated after refusal.

The central case uses a 30% idle fraction and clean exchanger UA of 350 kW/K. The joint stress case increases idle power to 40% and reduces heat rejection to 280 kW/K. Both give the same service outcomes and rankings. The higher draw and lower conductance change the thermal observations.

| 600 s observation, either design | Peak grid input (MW) | Peak coolant (K) | Peak air (K) | Time above thermal limits (s) |
| --- | ---: | ---: | ---: | ---: |
| Central | 7.2184 | 303.15 | 306.464 | 0 |
| Joint stress | 7.3802 | 303.15 | 306.640 | 0 |

The 600 s window is a transient observation. The model establishes neither long-term adequacy nor physical reliability. These two designs do not exhaust the design space. The [sizing menu](phase-6/CONTRACT.md) and [battery timing limits](STORAGE-TIMING.md) retain their original scope.

## Execution and reproduction

The two candidates each run five scenarios under two assumption sets. The exact matrix alone admits the longer horizon. Original campaigns retain their 120 s per-observation limit. The 20 runs use 16,800 nominal module steps, 17,080 including reserved boundaries and commands, under an 18,000-step budget. The maximum is two workers and 120 s wall time across the campaign. This wall limit is independent of simulated time.

Every run stores its resolved design, actual initial checkpoint and exact events. Whole-run metrics, thermal extrema, recovery episodes and peak grid input are collected before reducing the chart to at most 160 observations. The 600 s cells cover 600 intervals and 601 observed boundaries. Each records 1,261 upstream samples including chunk starts. The enabled feeder cases include the additional fractional interval at 7.375 s. The original experiment's zero-outage verdict remains available separately from the campaign's limits.

Run from a clean source checkout with the locked dependencies. Use a fresh output directory and run the measurement suite separately from other heavy tests.

```sh
npm ci
OUT="$(mktemp -d)"
node scripts/campus-compare.mjs --out="$OUT/campus"
npm run decision:reproduce -- --fixture=campus --out="$OUT/new"
npm run decision:reproduce -- --input="$OUT/new/campaign.json" --out="$OUT/replay"
```

**Export decision campaign** saves the portable inputs and numerical evidence. **Export decision report** adds the paired table and full evaluation in Markdown. Imported outcomes are supplied evidence until reproduced. The stricter limits have a different campaign identity. The six previous fixtures, solver 2.3.2 and project schema 3 are unchanged.

### Measured results

The [corrected protocol](https://github.com/Arhaan2/neptune-2035/commit/7572b2f4b8561606e3b8fac48e9b5b0976c28999) received independent technical review before execution. Measurements used [source 367c7c7](https://github.com/Arhaan2/neptune-2035/commit/367c7c7e3904fa87fe24ff8d478a0c9968731d8e), Apple M4 Pro with 14 cores and 24 GiB RAM, macOS 26.6.2 and Node 24.18.0.

| Default run | Campaign (s) | Whole process (s) | Peak RSS (MiB) | JSON bytes |
| --- | ---: | ---: | ---: | ---: |
| 1 | 5.484 | 6.480 | 429.05 | 1,848,529 |
| 2 | 5.481 | 6.461 | 456.92 | 1,848,529 |
| 3 | 5.451 | 6.433 | 475.47 | 1,848,529 |

All three processes passed the 1 GiB memory and 32 MiB file budgets. Whole-process measurements include the loader and export. Browser memory can differ. The strict run exported 1,848,903 bytes. Independent serial CLI replays matched both decisions, including coverage, metrics, constraints and ranks. An uninterrupted engine run for every cell also matched the chunked observations, including power peaks, both temperature maxima and recovery times.
