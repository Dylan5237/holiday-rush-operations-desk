# Protected Promise Optimization

Date: 2026-12-08 · Pinned dataset `90f15b90705043aab2cd79092db925acc3604a62`

## Definition

The [offline builder](../scripts/build_policy_plans.py) uses SciPy's `milp` with HiGHS to solve the pinned scenarios. It stores the selected order IDs in [policy-plans.json](../data/policy-plans.json). The [runtime](../rush/policies.py) looks up each stored plan by pick day and receipt quantity. It does not need SciPy or run a fresh optimization per question.

Protected Promise adds a hard constraint. Every order that

1. was already overdue at the snapshot (`CommittedShipDate < 2026-12-11`), and
2. is ready in the promise-date baseline,

must remain ready. The objective is still maximum ready-order count, then minimum rank sum.

This is deliberately narrower than "protect every order": only promises that were already at risk and already fulfillable are locked. Blocked overdue orders are not magically made ready.

## Real results

| Pick day | Receipt | Promise | Maximum | Protected | Maximum overdue displaced | Protected overdue displaced |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-12-11 | +0 | 94 | 95 | 95 | 0 | 0 |
| 2026-12-11 | +10/25/50 | 97 | 97 | 97 | 0 | 0 |
| 2026-12-14 | +0 | 117 | 121 | 120 | 1 | 0 |
| 2026-12-14 | +10 | 122 | 126 | 125 | 1 | 0 |
| 2026-12-14 | +25 | 130 | 132 | 132 | 0 | 0 |
| 2026-12-14 | +50 | 140 | 140 | 140 | 0 | 0 |
| 2026-12-15 | +0 | 123 | 127 | 126 | 1 | 0 |
| 2026-12-15 | +10 | 128 | 132 | 131 | 1 | 0 |
| 2026-12-15 | +25/+50 | 136/146 | 139/148 | 139/148 | 0 | 0 |
| 2026-12-18 | +0 | 130 | 137 | 137 | 1 | 0 |
| 2026-12-18 | +10 | 135 | 142 | 142 | 1 | 0 |
| 2026-12-18 | +25 | 143 | 150 | 149 | 1 | 0 |
| 2026-12-18 | +50 | 153 | 162 | 162 | 1 | 0 |

In the evaluated scenarios above, the protected plan gives up at most one ready order when the unconstrained maximum would displace an overdue promise, and gives up nothing when the maximum already protects them.

## Decision

The desk shows **Protected promise** as an alternative and keeps **Promise-date** as the default. At +0 on December 14 the protected plan still displaces two other orders. These scenarios compare stock allocation only. They do not forecast supplier arrival or simulate FEFO expiry.

To reproduce the offline comparison, install SciPy and NumPy in a separate development environment. From the project root run

```shell
python scripts/evaluate_protected_policy.py .local/official-template/dataset
```

Raw output is written under `.local/` (ignored by Git).
