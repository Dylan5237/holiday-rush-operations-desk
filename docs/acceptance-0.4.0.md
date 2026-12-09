# Holiday Rush v0.4.0 acceptance evidence

Contract: HR-ACCEPTANCE-001 v1.0 (frozen). Date: 2026-12-09. Baseline: `v0.3.0` tag; remediation release: `v0.4.0`.

| Item | Status | Evidence |
| --- | --- | --- |
| HR-001 bounded multi-turn context | Done | Server-side SQLite sessions, 4 turns / 30 minutes, keyed by `pickDay|weatherMode`; cross-session isolation. `scripts/verify.py` asserts `contextUsed` false/true, `turn=2`, the same order and shipment line, `extraQty=2`, and a fresh session without an ID. Covered by `tests/test_agent_safety.py` and the public verifier. |
| HR-002 native SCO Analytics Cube / KPI / Dashboard | Done | `HolidayRush.Install.SetupDashboard()`, `DashboardEvidence()`, two DeepSee cubes, two Business KPIs, four-widget dashboard. Local `--native` verifier PASS; clean 0.4.0 container returned `supplierAxisSize=2`, `humidityAxisSize=1` and both KPI values. See [native-dashboard.md](native-dashboard.md). |
| HR-003 supplier duplicate counting | Done | Supplier `affectedOrders` / `unlockableOrders` are order-ID unions; `affectedOrdersSum` / `unlockableOrdersSum` retained for audit; `jointUnlockableOrders` / `jointDisplacedOrders` use a separate joint-arrival stock simulation. December 14: Harvest Hollow 46→23, Cocoa Ridge 92→23, joint 23. See [chase-priorities.md](chase-priorities.md). |
| Protected Promise Optimization | Done, included | SciPy MILP with every overdue already-ready promise fixed to 1. Monday +0: protected 120 ready / 0 overdue displaced; unprotected maximum 121 / 1. Plans precomputed in `data/policy-plans.json`; shown as `protected`. See [protected-policy.md](protected-policy.md). |
| HR-004 version and bonus alignment | Done except owner-only actions | `module.xml` 0.4.0; GitHub `v0.4.0` release with video, SRT and `holiday-rush-sco-0.4.0.tgz`; README links pinned to v0.4.0; Open Exchange 0.4.0 public and current; IPM 0.4.0 public and clean-container registry install verified; second article public with the requested architecture sentence. Remaining: Ideas Portal login/submission, survey, TLS recheck. |
| HR-005 AI business acceptance | Done | 11 regression tests plus live verification: multi-turn, cross-module tools, policy reasoning, invalid objects, prompt injection (`run_sql` rejected with a legal tool response), safe degradation (`replay`/`disabled` labelled), fact consistency and input validation. Public and local `--agent` verifier PASS. |
| Semantic grounding | Done | Numeric field index, documented derived fields, business claim checks and evidence alignment. Fixes include policy short IDs, rank evidence, signed deltas (`+3 ready`), adverb forms (`adds only 4 ready`), comma boundaries (`1, blocked`), rank-scoped blocked phrases, and current-result scoping for no-displacement. UI shows separate grounding and evidence badges. |
| Power BI Desktop | Done | Power BI Desktop `2.160.1233.0` opened `bi/Supplier Follow-up.pbip`, refreshed from `http://127.0.0.1:58174`, and filtered. Golden Oven Bakery: 63.7% (PO request) and 56.5% (supplier commitment). Ribbon & Box + Overdue in transit showed shipment `190f9f52…`, ETA 2026-12-10, no delivery. See [bi/README.md](../bi/README.md) and `docs/screenshot-powerbi.png`. |
| Public demo and TLS | Done for current certificate | Public verifier PASS through nginx on December 9. A fresh Chromium context with no cookies loaded the demo in 4.6 s with `Live AI · deepseek-chat`, full grounding/evidence and no login prompt; screenshot `.local/artifacts/first-visit.png`. Certificate renewed December 9: serial `0541651FF98334D881AF44F72D6C4F73EC85`, valid to December 15 08:05 UTC; nginx reloaded; `snap.certbot.renew.timer` next run 2026-12-09 23:54 CST with ARI retry. Short-lived IP profile requires renewal again before December 15. |
| v0.2.0 vs new efficiency | Done | Same receipt decision, three runs: deterministic 4 HTTP requests, 53.2 ms mean, 81,106 bytes; agent 1 question, 3-4 tools, 6,702 ms mean, 10,152 bytes. Both returned 117→118 ready, 1 entered, 0 displaced. No human-time claim. See [evaluation.md](evaluation.md#workflow-efficiency-deterministic-path-vs-agent). |

## Verification commands and results

```shell
python -m unittest discover -s tests -q
# 11 tests, OK

python -m scripts.verify http://127.0.0.1:58173 --source sco --native --agent
# PASS: dispatch/FEFO/OTD/humidity/warehouse
# PASS: AI status, weather briefs, tool answer, two-turn context, isolation, validation
# PASS: native KPIs, dashboard, cube queries, issue and Production counts

python -m scripts.verify http://127.0.0.1:58177 --source official-csv --agent
# PASS: same deterministic plus agent checks

python -m scripts.verify http://127.0.0.1:58180 --source sco --require-issue --agent
# Public instance through an SSH tunnel: PASS
```

IPM registry install: `zpm "install holiday-rush-sco"` in a fresh SCO container -> 0.4.0, 30,938 rows, verifier PASS, `HolidayRushSupplierOTD` raw 994 / base 1667, dashboard exists with four widgets. The 0.4.0 archive SHA256 is `0454d9e9df4802c5cf74b24f07ef32ce6f98c922a175f58e03d2471c4cfce592`.

## Residual owner actions

1. Sign in to Open Exchange and submit 0.4.0 using `.local/artifacts/oe-0.4.0-submission.md`; verify approval and registry 0.4.0.
2. Complete the contest survey as the account owner; prepared answers are in `.local/artifacts/contest-survey-entry.md`.
3. Renew/verify the short-lived TLS certificate again before December 15.
4. No SCO bug report was filed: no reproducible product defect survived review; the bug claim stays unmarked.

## 0.4.1 patch addendum (2026-12-09)

The frozen contract remains unchanged. 0.4.1 fixes the two independent blind-test defects and adds the lightweight reporting requested for the public demo.

| Change | Evidence |
| --- | --- |
| Cross-year receipt dates | A yearless month/day is resolved to the next occurrence on or after the pick day; an explicit year is preserved. With pick day 2026-12-14, “January 14” applies 2027-01-14 and the applied dates appear in `dateResolution`, the tool trace and the answer assumptions. `tests/test_date_resolution.py` covers 7 parser cases plus an agent integration case asserting `2027-01-14` in the trace. |
| Scenario-strict replay | Every recorded entry stores `pickDay` and `weatherMode`; a replay is served only for an exact match. `data/agent-replay.json` was regenerated with 5 demo and 5 recorded answers, all `quality 4/4`, using the current supplier unions, policy plans and humidity scenario. `tests/test_agent_safety.py` asserts that a wrong pick day or weather mode is refused. |
| Grounding refinements | Time-of-day tokens, item-scoped blocked counts, “unlocks N blocked orders”, multi-plan no-displacement ambiguity and “adds exactly N ready” are handled without false failures. |
| Access and AI metrics | `agent_metric` records route/mode/latency/tokens/tool calls/grounding without question text or IP; `scripts/access_report.py` separates page/agent/API/health/bot traffic, salted visitors and 30-minute sessions. The report counts only `/holiday-rush` paths and separates intentional `INVALID_*` validation errors from service errors. See [analytics.md](analytics.md). |

Verification: 19 unit tests pass; local `--source sco --native --agent` PASS; public verifier through nginx PASS; clean SCO container installed registry 0.4.1, loaded 30,938 rows and passed `--agent`; fresh-browser first visit loaded the live brief in 4.6 s. Open Exchange and the IPM registry both serve 0.4.1. No feature scope was added.

