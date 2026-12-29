# Storage timing study · frozen plan for #15

Baseline `43216382965b29fae94ff1e095e346ddbddbfaef` (solver 2.3.1, schema 3).
Tree `35b410fe9ec1d7376c2d1c5987ba6141607f937b`. Lock SHA-256
`80fc006748e398063b5cfdf6d8567f355259badb7f9a1e536510835555b2aea8`.
Commit this plan before running new cases. The Phase 8 1,000 Wh result and
the existing fractional 10 Wh unit test are known beforehand. Keep failed
observations. Compare any candidate against the same plan.

## Fixed inputs

Run **all pairs** of 1, 0.5 and 0.25 s. Use the production engine for 60 s
from cold, one Generation I module, full demand and utilization, no network
requirements, no transfer, otherwise baseline DEFAULT_CONFIG. Initial storage
is full, reserve 10%, charge and discharge efficiencies each 95%, grid 30 MW,
storage limit 2.2 MW unless stated. Both pumps healthy at fixed command,
coolant 303.15 K, air 298.15 K, sea 291.15 K. No new faults during recovery.
Trip shore/grid at 2 s, restore at 20 s unless stated. Use the default
experiment thresholds including continuous 5 s recovery confirmation.

K is the initial healthy pump draw plus 18,000 W of controls and support.
Each 8-accelerator node draws 12,000 W. Specify some capacities by ideal
full-load duration H. With P = K + node count × 12,000 W, use
C = H × P / (0.9 × 0.95 × 3600) Wh. Resolve K before the outage. Never
redefine it from post-trip observations.

| Case | Accelerators | Capacity or constraint | Purpose |
| --- | ---: | --- | --- |
| reference | 1,280 | 1,000 Wh | Reproduce Phase 8 |
| aligned | 1,280 | H = 2 s | Exhaust exactly on every grid |
| between | 1,280 | H = 2.375 s | Exhaust between steps |
| just-before | 1,280 | H = 1.875 s, restore at 4 s | Lose service near restoration |
| just-after | 1,280 | H = 2.125 s, restore at 4 s | Recover before depletion |
| ample | 1,280 | 400,000 Wh | Smooth control with no curtailment |
| small | 8 | 10 Wh | Existing half-step dispatch challenge |
| fractional | 8 | H = 0.375 s | Distinguish one-second display from short intervals |
| marginal | 8 | usable bus energy K − 1 joules | Just below one critical second |
| power | 8 | 1,000 Wh, power limit K − 1 W | Insufficient power despite ample energy |

External event times are integer seconds in saved projects. Check that
fractional times are rejected. In a **separate component study**, split the
real electrical solver's intervals exactly at both event times. Use the
same fixed loads and initially full storage with H = 2.375 s, 1,280
accelerators, full grid supply outside the outage. Test [2,20),
[2.125,20.375), [2.375,4.625), [2.375,4.875) s. Stop at 60 s.
Compare these to a separately calculated reference. Do not round commands,
inject unsupported events into projects or describe component runs as
coupled simulations.

## Decision rules and measurements

- Check every positive interval, using differences of cumulative energy and
  metrics for the coupled runs. Retain boundary indications separately.
  Keep event times, controller changes, first lost service, first denied
  critical supply, restoration, dwell confirmation, battery minima, remaining
  usable energy, charge/discharge, IT, facility and grid energy, service
  deficit and temperature. Compare at common times and at the endpoints.
- Independently budget usable bus joules first to the complete critical
  circuit, then whole nodes for the entire interval. Enumerate affordable
  nodes independently of production rounding. With insufficient power or
  energy for K expect **zero** load. Check the actual supplied critical
  watts and admitted count, including when the one-second boundary display
  says off. No spontaneous loss of a healthy commanded pump may reduce K.
  A display is not an integration interval.
- Require exact event order, whole-node decisions and mutually exclusive
  charging and discharging. Allow 1e-6 W in inferred load, 1e-8 Wh for
  reserve/capacity, 1e-6 Wh for cumulative energy and closure, 1e-8 s
  or accelerator-seconds for integrated metrics and recovery timing.
  Compare matched temperatures in the smooth control within 0.001 K.
  Report temperatures in switched cases separately from smooth error.
- Also compare with an ideal continuous full-load cutoff at
  min(H, outage duration), zero service thereafter until restoration.
  A power cap below K implies immediate loss. This is a timing reference,
  not a physical battery model. In these fixed-load cases, loss of full
  service and critical cutoff may differ from the reference by at most one
  step h. Unmet area may differ by at most requested accelerators × h.
  If energy runs out, stranded energy must be at most K × h / (3600 × 0.95)
  Wh above reserve. Use the tolerances above for endpoint arithmetic.
  Report differences in service, residual energy and cumulative energy,
  including the worst pair and case. No smooth convergence order is assumed.
- Retain whole-interval admission if these tests hold. A breach of energy,
  admission or timing rules requires investigation and a regression before a
  repair. A changed numerical interpretation requires a new solver identity,
  preserved historical inspection/export and explicit recalculation. Do not
  silently continue older checkpoints. Re-run existing numerical, project
  compatibility and all six original campaign checks. Preserve the original
  fixtures, expected results and tolerances. Keep numerical resolution
  separate from real battery temperature, aging and validation uncertainty.
