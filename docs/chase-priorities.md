# Chase-priority counting audit

Date: 2026-12-08 · Pinned dataset `90f15b90705043aab2cd79092db925acc3604a62` · Pick day 2026-12-14

`rank_chase_priorities` originally added per-line `affectedOrders` and `unlockableOrders`. That is not a valid supplier total: one order can match several inbound lines, and the same order can be unlocked by more than one line. The audit below reproduces the overlap on the real snapshot.

| Supplier | Lines | Affected sum → union | Unlock sum → union | Joint arrival | Joint displaced |
| --- | ---: | ---: | ---: | ---: | ---: |
| SUP-0004 Harvest Hollow Nut Co. | 2 | 46 → 23 | 46 → 23 | 23 | 0 |
| SUP-0003 Cocoa Ridge Chocolatiers | 4 | 92 → 23 | 92 → 23 | 23 | 0 |
| SUP-0006 Ribbon & Box Packaging | 1 | 23 → 23 | 23 → 23 | 23 | 0 |
| SUP-0005 Prairie Crunch Snacks | 2 | 46 → 23 | 46 → 23 | 23 | 0 |
| SUP-0002 Golden Oven Bakery | 1 | 23 → 23 | 23 → 23 | 23 | 0 |

## Corrected field semantics

- `priorities[].affectedOrders` and `unlockableOrders` remain **per-line independent** simulations.
- `suppliers[].affectedOrders` and `suppliers[].unlockableOrders` are now **order-ID unions**, not sums.
- `suppliers[].affectedOrdersSum` and `suppliers[].unlockableOrdersSum` retain the old additive values for audit; they are not business totals.
- `suppliers[].jointUnlockableOrders` is a separate joint-arrival simulation: every line from that supplier is added to a stock copy, then the promise allocation is recomputed. It assumes all lines arrive on the pick day and uses stock-only allocation (no FEFO expiry simulation).
- `jointDisplacedOrders` reports orders that leave the ready queue in that joint simulation.

The 2026-12-14 result is consistent with the earlier finding that every candidate PART001 line unlocks the same 23 blocked orders: independent and joint counts both equal 23, but the naive supplier sums reach 46 or 92.

Reproduce with:

```shell
python scripts/evaluate_chase_overlap.py .local/official-template/dataset
```

Raw output is saved to `.local/artifacts/chase-overlap.json`.
