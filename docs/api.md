# Holiday Rush API v1

Same-origin JSON under `/api/holiday-rush`. Default warehouse `LOC-WARE-001`, snapshot `2026-12-11`, pick day `2026-12-14`. Dates use `YYYY-MM-DD`. Quantities are numeric. Error responses use `{"error":{"code":"...","message":"..."}}`.

`GET /health` returns `status`, `source` (`sco` or `official-csv`) and `datasetVersion`.

## Joint planning in the 0.6.0 candidate

`GET /dispatch/joint?pickDay=2026-12-14` lists eligible warehouse lots, in-transit shipment lines and the current context. `POST /dispatch/joint` computes a read-only plan using one initial receipt, an optional single lot hold, a distinct additional line and an order protection rule. Both methods use the existing API prefix.

The [joint planning guide](joint-planning.md#decision-contract) includes the complete request, counterfactuals, order-level evidence, bounds, error behavior and revision checks. The joint paths in `POST /partner/ask` and `POST /partner/artifact` require both the scenario and its decision ID. The optional [HTTPS handover](handover.md#exchange-contract) uses a separate, authenticated IRIS application on a dedicated exercise instance. Neither the agent nor the ordinary desk API has a route to start or confirm an exercise.

## Today and Ask Partner in 0.5.0

The Today workspace makes the following requests under the same API prefix.

| Route | Inputs | Result |
| --- | --- | --- |
| `GET /partner/today` | Query parameters `pickDay=2026-12-14&weatherMode=demo` | Deterministic context, situation, ranked decision cards, evidence and available drafts. `situation.bottlenecks` lists every material gap. The chase card’s `receipt.recommendedQty` is a proposed amount, even when `minimumToClearAll` is null. `recommendedReady` counts complete orders at that amount. `fullReady` uses the entire line. `receipt.withHold` compares that eligible arrival with and without the specified lot, including the IDs losing and gaining coverage in promise order. It excludes policy optimization and any extra supply. |
| `POST /partner/artifact` | JSON with `kind`, `params`, `pickDay`, `weatherMode` | A generated draft with source links. Valid kinds are `standup-brief`, `chase-message`, `hold-notice`, `customer-impact` and `policy-memo`. |
| `POST /partner/ask` | JSON with `question`, `pickDay`, `weatherMode`, optional `sessionId` and `focus` | A context-aware live answer when configured. Without a live model the partner returns `mode: disabled`. The UI offers deterministic tool queries separately. |

For a partial request, use the selected option's `shipmentLineId` as `params.lineId`. The 280-pack Harvest Hollow example uses

```json
{
  "kind": "chase-message",
  "pickDay": "2026-12-14",
  "weatherMode": "demo",
  "params": {
    "lineId": "5b2b1e26-e10d-48fc-90d2-22e30e4f4551-20",
    "askQty": 2,
    "availableDate": "2026-12-14"
  }
}
```

Use a positive whole number no greater than the shipment quantity. Both the standalone brief and the chase message resolve the selected line against the current options. An unknown line yields `UNKNOWN_SHIPMENT_LINE`. The purchase order should start with `c14fb3be`. Two units are the requested partial delivery. The separate threshold for all 23 blocked orders is 50 units.

The browser composes the **Morning Review** version of the brief from reviewed snapshots and edits in this page session. The standalone artifact API has no access to that page state. The UI withholds an unresolved step's instruction and passes the same current material to Summary and Action Kit. Copy and download are local. No endpoint sends the message or executes the proposed hold.

A contextual Ask request can include `"focus": {"type":"shipment","id":"5b2b1e26-e10d-48fc-90d2-22e30e4f4551-20"}`. The server resolves the record and sends relevant context to the configured provider. A live request can incur cost. The partner path does not substitute a recorded answer. Use `GET /agent/status` to check availability.

## AI agent and compatibility endpoints

The original briefing and question endpoints remain available for direct use. The `--agent` verifier exercises these endpoints. For contextual behavior, inspect the actual Today drawer and its `/partner/ask` response.

- `GET /agent/status`: returns `mode` (`live`, `replay` or `disabled`), `model`, `replayAvailable`, `replayGeneratedAt`, `limits` (`questionChars`, `toolCalls`, `rounds`, `sessionTurns`, `sessionMinutes`) and `weatherModes`.
- `POST /agent/brief` with `{"pickDay":"2026-12-14","weatherMode":"demo|recorded|live"}`: returns the Monday brief. The model proposes the narrative when available. The server derives `toolTrace`, `grounding`, `groundingReport`, `plans`, `context`, `humidity` and `scenario` from the engine and checks the answer. `humidity.itemCount` counts distinct products. `humidity.lotCount` sums their eligible lots. `plans` contains `promise`, `smaller`, `maximum` and `protected` when the precomputed plans cover the pick day and receipt quantity. Without a key the same shape is returned with `mode: deterministic`.
- `POST /agent/ask` with `{"question":"...","pickDay":"2026-12-14","weatherMode":"demo","sessionId":"optional"}`: returns the same answer shape plus `toolTrace`, `usage`, `elapsedMs`, `sessionId`, `turn`, `contextUsed`, `scenario`, `toolCallsUsed` and `toolBudgetExceeded`. Questions are limited to 500 characters. A `sessionId` from a prior live answer keeps at most 4 prior turns for 30 minutes, keyed by the current pick day and humidity mode; it is never reused across a different context. Without a key, the original endpoint can return a matching historical answer with `mode: replay`. It preserves the recorded ranking and time. Use `/partner/ask` for the current desk. It disables live questions when no provider is available and never substitutes historical advice.

The model has a catalog of 14 read-only tools. Each answer permits at most six calls in up to four model rounds. The catalog covers dispatch overview, order detail, receipt simulation, minimum receipt, lot-hold simulation, FEFO, supplier OTD, weather, warehouse overview, policy comparison, chase ranking, humidity impact, order search and item search. It cannot run SQL or write to SCO. Each action's `evidence[]` item carries `verified: true` only when type and ID match a known tool record, allowing the short policy key as an alias for its plan. A UUID prefix or a matching label alone is insufficient. Unverified citations remain plain text. Evidence types include real SCO records plus `policy` artifacts for the computed policy plans.

## Decision checks

- `simulate_receipt` uses one finished pack per PART001 stock unit. The top-level changes compare the requested quantity with `comparison.receiptQty`. The nested comparison measures that quantity against zero. Each has its own `target.ready`, customer and order changes. Rows can be sampled. Counts come from the full allocations.
- On `main` and the public demo, when at least one quantity is positive and neither comparison changes the membership of the ready set, the tool returns `unchangedOrders`. It reads the target and up to three related orders from the current allocation. A previous trial on the same pick day, shipment line and item supplies only the IDs to recheck. Equal ready counts alone do not trigger this path.
- For that case, the server checks the model's ready and blocked ranks and proposed action. A match yields `answerSource: "receipt-review"`. The desk builds customer statuses and evidence from the simulation and shows the checked next step. A missing or conflicting review yields `answerSource: "simulation"` and withholds the recommendation. Only the displayed answer enters the conversation history. This check was added after the v0.5.0 archive.
- For a receipt comparison against a positive quantity that changes target readiness, the model reports the target rank, ready quantity and blocked quantity. The server checks this against the actual simulation. Some contradictory statements and unsupported replacement instructions also trigger a check. On a failed decision check the API keeps the live call trace, sets `answerSource` to `simulation`, shows only the engine result with a warning, and stores that replacement in the conversation. The summary pairs each listed customer gaining or losing coverage with the order's `committedShipDate`. Multiple receipt windows retain their own supplier, availability and expiry dates.
- `simulate_lot_hold` groups all reassigned orders by the complete set of lots they would use. Each order counts once. `summary.unallocatedEligibleQty` measures remaining eligible stock after the simulation. The outdoor reading and the inspection threshold are separate observables.
- `rank_chase_priorities` gives totals for all matching lines and past-ETA lines independent of row limits. Policy results include ranks and commitment dates for the reported displaced orders. Large model messages use complete JSON records and preserve totals where available.

`groundingReport` separates numeric existence from business semantics.

- `checked` / `matched`: numeric tokens in the summary, action details and metric values.
- `unmatched`: tokens that are not in a tool field or a documented derived field (`shortfall`, `netChange`, `rate`, `remainingQty`, `receivedQty`).
- `derived`: tokens matched through a documented derived field.
- `claims` / `failedClaims`: key metric phrases (`ready`, `blocked`, `entered`, `displaced`, `overdue`, `baskets`, `minimum`, `rank`, `unlock`, `affected`) checked against their tool fields.
- `evidence`: verified and unverified record citations.

`evidenceStatus` is `partial` when any cited record is unverified. A full report covers the checks above. It cannot establish that every inference in the prose is correct. Sam still reviews the affected records before acting.

The SQLite limiter checks live requests by client key. It enforces two seconds between calls and 30 per UTC hour, and checks the client's reported token use against a daily threshold of 2,000,000. Accounting happens after use. Set billing limits with the provider if a hard spend cap is required.

The metrics table records question length. A separate session table can store the question, answer and tools to support follow-ups. SQLite reads remove expired rows on access. The 30-minute window governs context reuse and does not promise deletion at a fixed instant. Treat session IDs as private. Only use contest data. Errors include `400 INVALID_QUESTION` / `QUESTION_TOO_LONG`, `429 RATE_LIMITED` / `BUDGET_EXHAUSTED`, and `502 AI_INVALID_ANSWER`. The model key is read from the `HOLIDAY_RUSH_LLM_KEY` environment variable or a server-side configuration file; it is never returned to the browser.

## Dispatch

- `GET /dispatch/overview?pickDay=2026-12-14`: returns `context`, `summary`, `bottlenecks`, and `orders`.
- `GET /dispatch/orders/{orderId}?pickDay=2026-12-14`: returns `context`, `order`, `lines`, `shortages`, and `inTransitLinks`.
- `GET /dispatch/simulate?pickDay=2026-12-14&orderId=...&shipmentLineId=...&sku=PART001&extraQty=10&availableDate=2026-12-14&expirationDate=2027-01-14&compareToExtra=0`: returns `context`, `summary`, `orders`, `enteredOrders`, `displacedOrders`, and `target`. Omit `compareToExtra` to compare against no receipt. Both quantities use the displayed date assumptions. The endpoint only computes.
- `GET /dispatch/orders/{orderId}/unlock-preview`: same inputs as simulation except `extraQty` and `compareToExtra`. Returns `context` and `target`.
- `GET /dispatch/lot-hold?lotId=...&pickDay=2026-12-14`: recalculates the queue after excluding one known warehouse lot. Accepts the dispatch context and returns it with `readOnly: true`, `lot`, `summary`, `blockedOrders`, `reassignedOrders`, and `newlyReadyOrders`. A lot already excluded by FEFO removes zero eligible units. A missing `lotId` returns `400 INVALID_LOT`, an unknown lot returns `404 UNKNOWN_LOT`, and a stale context returns `409 CONTEXT_CHANGED`.
- `GET /dispatch/challenge`: returns the inputs for the fixed Monday case with `caseId`, `seconds`, `readOnly`, `context`, and `lot`. Selecting **Run Lot Hold Demo** loads this case and immediately requests `/dispatch/lot-hold` with the returned context and lot ID. The case has its own pick day, December 14, 2026. The response retains `seconds` for API compatibility.

Lot hold fields include `lotId`, `itemId`, `itemName`, `quantity`, `expirationDate`, and `eligibility`. The hold summary reports before and after ready order counts (`baselineReady` and `simulatedReady`), their `netChange`, before and after eligible quantities (`baselineEligibleQty` and `simulatedEligibleQty`), `eligibleQtyRemoved`, and the counts of blocked, reassigned, and newly ready orders.

Blocked orders previously had all their parts. Reassigned orders still have all their parts, with a change to the lots or quantities allocated for the affected item. Newly ready orders receive parts freed by changes earlier in the queue. Each row uses the dispatch order fields and adds `baselineLots` and `simulatedLots` for the affected item. The simulation leaves warehouse inventory intact.

`context` holds `warehouseId`, `snapshotDate`, `pickDay`, `datasetVersion`, and `ruleVersion`. `summary` holds `dueOrders`, `totalBaskets`, `baselineReady`, `simulatedReady`, `blocked`, `comparisonReady`, `netChange`, `enteredCount`, and `displacedCount`. Each `order` contains `orderId`, `rank`, `customerId`, `customerName`, `placedDate`, `committedShipDate`, `remainingBaskets`, `ready`, and `shortages`. Shortage rows contain `itemId`, `itemName`, `quantity`. Bottlenecks contain `itemId`, `itemName`, `demand`, `eligibleOnHand`, and `shortfall`.

Line rows contain `lineId`, `lineNumber`, `productId`, `productName`, `ordered`, `shipped`, `remaining`. Inbound candidate rows contain `shipmentLineId`, `shipmentId`, `purchaseOrderId`, `supplierId`, `supplierName`, `carrierId`, `carrierName`, `itemId`, `quantity`, `status`, `eta`, `deliveredDate`, `requestedDate`, `committedDate`, `coordinate`, `etaPastSnapshot`. The sample candidate is shipment `190f9f52-8de6-4678-932d-a945ba701d12`, line `190f9f52-8de6-4678-932d-a945ba701d12-20`. The sample order is `de9a5575-66ce-4c5f-ba9e-02d317e45ac9`.

`target` carries `orderId`, `ready`, `minimumQualifiedQty` (nullable), `shortages`, and `reason` (nullable). Reuse entered/displaced order IDs as drill-down links. Add a causal attribution to copy only when provided by the backend; otherwise show the order's shortage.

## Other tabs

- `GET /inventory/fefo?itemId=PART004&pickDay=2026-12-14`: `context`, `itemId`, `itemName`, `cutoffDate`, `selectedLot` (nullable), `auditLots`. Lots use `lotId`, `quantity`, `expirationDate`, `status`; status values include `SELECTED`, `ELIGIBLE_BACKUP`, `EXCLUDED_DAY_21`, `EXCLUDED_SHORT_SHELF_LIFE`, `EXCLUDED_EXPIRED`, and `SKIPPED_ZERO_QTY`.
- `GET /suppliers/otd?basis=committed|requested&supplierId=SUP-0002`: `basis`, `snapshotDate`, `overall`, `suppliers`, and `shipments`. Metrics include `onTime`, `delivered`, `late`, `inTransit`, and `unclassified`. Supplier rows also have `supplierId` and `supplierName`. A selected supplier's shipment details include `shipmentId`, `purchaseOrderIds`, `lineCount`, `actualDate`, `committedDate`, `requestedDate`, `eta`, `daysLate`, `etaPastSnapshot` and `status` (`onTime`, `late`, `inTransit`, or `unclassified`).
- `GET /suppliers/otd?basis=committed|requested&detail=all`: the same report with every shipment and its `supplierId` for read-only BI refresh. Shipment IDs remain unique within a date basis. Use `supplierId` for a single supplier instead of combining it with `detail=all`.
- `GET /weather/humidity?mode=recorded|demo|live`: `mode`, `station`, `observations`, `state`, `issueId`, and `issueState`. Observations are oldest first and contain `observedAt` and `humidity`. States are `missing`, `stale`, `belowThreshold`, `awaitingSecondObservation`, or `high`. Issue states are `linked`, `eligible`, or `notTriggered`. This read does not create an issue.
  In demo mode, `replay` describes the authored shift input using `observationCount`, `timezone` and `checkpoints`. Each checkpoint gives its `checkpoint` time, `label`, `state` and recent `humidity` values. The read-only checkpoints describe rule outcomes. The native issue above them is linked to the initial demo clock at 13:00 UTC.
- `GET /weather/production`: the `HolidayRushWeatherPoll` item's native IRIS Production Event Log totals. `live` covers the past 24 hours and `replay` covers controlled test inputs. Both provide `polls`, `succeeded`, `failures`, `errors[]` by `type` and `count`, and `lastSuccessAt` in UTC. Failure types are `unavailable`, `missing`, `stale` and `processingFailed`. CSV mode returns only `source: official-csv`.
- `GET /warehouse/overview?pickDay=2026-12-14`: `context`, `dispatch`, `bottlenecks`, `blockedOrders`, `supplierOtd`, `stock`, and `references`. Shortfalls and blocked rows use the same baseline and promise order as `/dispatch/overview`. Each order’s shortage is relative to its turn in the allocation. Use `bottlenecks` for total material gaps. Stock is keyed by FEFO status and includes `activeIssues` when sourced from SCO. References give `forecastRows` and `thresholdRows` separately.
