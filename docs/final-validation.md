# What to verify in 0.6.0

Use the [local installation](../README.md#run-locally-with-sco) with the pinned CrunchCo dataset. Keep the December 11 snapshot, Monday December 14 pick and **Synthetic replay**. The [IPM guide](ipm.md) is a separate backend installation path. Use a new SCO instance for each path.

| Check | Expected evidence |
| --- | --- |
| Source and IPM archive | Import and read back 30,938 rows in the SC namespace. Confirm the backend version with IPM when using the archive. Check `/api/holiday-rush/health` for `sco` and dataset revision `90f15b90705043aab2cd79092db925acc3604a62`. |
| Native review | The [verifier](../scripts/verify.py) checks both KPIs, four dashboard widgets, MDX axes 2 and 1, the same inspection issue on replay and 50 gingerbread units after simulation. See [native evidence](native-dashboard.md). |
| Monday | Warehouse Overview shows 117 ready, 23 blocked. Receiving 50 eligible units before the pick covers 140. Holding the gingerbread lot as well leaves 131. |
| Minimum extra supply | Protect the covered overdue orders. Zero extra covers at most 134. One extra reaches 135, retaining 130, adding five and displacing #113. Keep the current list instead to require four. Covering 140 requires 19. |
| A different pick day | On December 15 the same exercise with a 62-unit first receipt leaves 134 after the hold. Keeping all 134 and reaching 151 requires 38 additional units. On December 18 the proposed 104-unit first receipt still leaves 12 blocked. |
| Changed inputs | Switch a supplier, pick day, weather basis, hold or protection rule. Check the current assumptions and affected customer lists. Superseded drafts and approvals must stay out of current instructions. |

## Reproduce the checks

Run the three commands in the [quick start](../README.md#run-locally-with-sco). The [joint verifier](../scripts/verify_joint.py) varies quantities from zero through 50 and compares customer lists. For an independent mixed-integer cross-check, install SciPy with HiGHS in the testing environment and run

```shell
python -m scripts.verify_joint --oracle --origin http://127.0.0.1:58174
```

The independent comparison covers 102 plans. Different optimal lists are possible. Check feasibility, objective and protection before comparing the deterministic tie-break. [Planning contract and bounds](joint-planning.md#decision-contract).

Use the [isolated HTTPS tests](handover.md#verify-and-revert) for native exercises, owner and reader access, withdrawal and concurrent requests. They consume exercise slots. Keep them off the public site. The normal install and the browser checks require no paid model calls. Live answers depend on the configured provider. A status check alone cannot verify a generated answer.

## Public deployment check

The December 12, 2026 [v0.5.0 checks](validation-0.5.0.md#public-deployment-check) document the delayed-receipt correction in that release line. Version 0.6.0 includes this correction. Use the matching 0.6.0 source and verifier for new installations.
