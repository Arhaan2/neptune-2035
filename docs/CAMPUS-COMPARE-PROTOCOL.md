# Campus transfer comparison · study plan for #16

Freeze before exercising the new campaign. Source baseline `85576aa9143973a7ec2ed0f0d4322726b6295aae`, tree `6b32da9c0acf768121f82a0eb1024ea5acbba09c`, solver 2.3.2, schema 3. Follow the [Phase 8 reference](phase-8/ENVELOPE.md) and preserve the [six Phase 6 campaigns](phase-6/CONTRACT.md). This is a simulated design-stage prototype. Physical validation is pending.

## Decision and matrix

How much unmet demand does adding feeder transfer avoid for the same workload, and what happens if the shared cluster core fails? Rank the feasible designs by minimum included equipment-based cost, with the existing shared-rank rule. The transfer design adds a receiving bus, isolator and tie. Bill those items under the existing assumed-price rules. Compare against native radial supply without a tie.

**Pre-execution correction to the initial plan.** Static inspection of `updateTransfer` showed that disabling the policy on installed hardware leaves the original feeder isolated after refusal. It would not model an ordinary feeder returning at 15 s. Use the original Generation III radial design before `withTransferPreset` as the no-transfer control. Keep all non-transfer equipment and all other inputs paired. The historical disabled-policy fixture stays unchanged.

- Two Gen III candidates, radial without transfer and the matching design with transfer enabled. Use the baseline default config with 5,128 requested and installed accelerators (641 nodes, five modules, two platforms), workload 0.8, 30 MW shore source, no storage energy, scalable reference network, cluster required (100 Mbit/s per energized node, 64.1 Gbit/s fully offered, 400 Gbit/s platform links and 3.2 Tbit/s shared core), external jobs off. With transfer installed the first platform donates to the last eight accelerators via the installed normally open tie. Delay 2.375 s. Both paths share the same upstream source.
- Every run starts cold. Initial coolant 303.15 K, air 298.15 K, seawater 291.15 K, fixed speed, one standby pump per module. No settling, carry-over or warm restart. One-second integration with exact controller splits. Preserve each actual initial state.
- Two assumption sets applied identically. Central idle fraction 0.30 and clean exchanger UA 350,000 W/K. Joint stress increases idle fraction to 0.40 and lowers UA to 280,000 W/K, combining increased heat input with reduced rejection capability. Both use zero fouling. This pair explores simultaneous adverse changes, with no probability or robustness claim.

| Observation | Window | Disturbance and recovery |
| --- | ---: | --- |
| Matched nominal | 60 s | No fault |
| Feeder | 60 s | Trip the recipient's original feeder at 5 s, restore at 15 s |
| Shared network | 60 s | Trip the shared cluster core at 30 s, restore at 40 s |
| Sequential | 60 s | Both events in that order, with both restorations |
| Extended thermal | 600 s | No fault. Observe cold thermal drift across ten minutes |

The short window includes 20 seconds after the last restoration, covering the five-second recovery dwell. Retain both recovery episodes in the sequential case. The long window exceeds the chart sample budget and checks sustained operation over this interval only. It can remain transient, with no equilibrium or indefinite-support inference.

## Acceptance and independent checks

Each of the 20 cells is required. Match short faults to nominal at the same horizon, assumption and candidate. Use complete accumulated service and thermal durations, recovery after continuous dwell, upstream peak across all dispatches, installed constraints and the complete included bill. The chart is reduced to at most 160 points per run. Do not infer extrema or downtime from it.

Use the existing nominal zero-loss and zero thermal-duration limits. Allow one ten-second shared outage plus the earlier study's 24 accelerator-second and 3 s feeder allowances. This gives common per-fault ceilings of 51,304 accelerator-seconds and 13 s total interruption, confirming recovery by absolute 45 s after 5 s dwell. Cap upstream at 30 MW. Use central included USD without a budget by default. Repeat with 51,280 accelerator-seconds and 10 s for an expected no-feasible outcome. These illustrative decision thresholds do not replace the raw zero-outage evaluation.

Before any further curtailment, the feeder-only arithmetic predicts 8 × 2.375 = 19 accelerator-seconds enabled versus 8 × 10 = 80 radial, with confirmation at 12.375 and 20 s. The shared network alone should cost 5,128 × 10 = 51,280 for either policy, with confirmation at 45 s. With both faults expect 51,299 versus 51,360 and 12.375 versus 20 s. Investigate any deviation. A complete study can legitimately have no feasible candidate.

Rerun exported definitions independently, including uninterrupted engine observations and the stricter decision. Compare requirements, cost, coverage and rankings using the unchanged Phase 6 tolerances. Exercise cancellation, late replies, truncated charts, imports and limited coverage. Reproduce all six original campaigns and check archived and current project behavior. Preserve earlier outputs and checks.

## Resource budget before execution

Reference host Apple M4 Pro, 14 cores, 24 GiB, macOS 26.6.2, Node 24.18.0. Use at most two concurrent cells, 10 s chunks, 16,800 nominal module steps, at most 18,000 budgeted module steps including dispatch overhead, and a 120 s campaign wall limit. Confine 600 s to this reviewed campus matrix. Retain the general 120 s horizon and all existing hard limits, including 64 MiB export admission. On this host require a single campaign export below 32 MiB and peak process RSS below 1 GiB in each isolated Node measurement including the loader. Record wall time, RSS high-water and bytes for three separate default processes. Browser process memory is not inferred from Node. Preserve incomplete coverage and withhold final recommendations on resource exhaustion.

Exclude batteries, real failure probabilities, multiple simultaneous feed paths, new topology, construction or ownership costs, and any optimization beyond these two designs. No deployment. Revisit storage comparisons using [the measured timestep guidance](STORAGE-TIMING.md) and cost scope under #20.
