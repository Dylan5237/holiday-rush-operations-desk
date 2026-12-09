# Holiday Rush API v1

Same-origin JSON under `/api/holiday-rush`. Default warehouse `LOC-WARE-001`, snapshot `2026-12-11`, pick day `2026-12-14`. Dates use `YYYY-MM-DD`. Quantities are numeric. Error responses use `{"error":{"code":"...","message":"..."}}`.

`GET /health` returns `status`, `source` (`sco` or `official-csv`) and `datasetVersion`.

## AI agent

- `GET /agent/status`: returns `mode` (`live`, `replay` or `disabled`), `model`, `replayAvailable`, `replayGeneratedAt`, `limits` (`questionChars`, `toolCalls`, `rounds`, `sessionTurns`, `sessionMinutes`) and `weatherModes`.
- `POST /agent/brief` with `{"pickDay":"2026-12-14","weatherMode":"demo|recorded|live"}`: returns the Monday brief. `headline`, `summary`, `actions`, `metrics`, `assumptions`, `caveats`, `confidence`, `mode`, `toolTrace`, `grounding` and `groundingReport` come from the model when live AI is configured; `plans`, `context`, `humidity` and `scenario` are deterministic facts attached by the server. `plans` contains `promise`, `smaller`, `maximum` and `protected` when the precomputed plans cover the pick day and receipt quantity. Without a key the same shape is returned with `mode: deterministic`.
- `POST /agent/ask` with `{"question":"...","pickDay":"2026-12-14","weatherMode":"demo","sessionId":"optional"}`: returns the same answer shape plus `toolTrace`, `usage`, `elapsedMs`, `sessionId`, `turn`, `contextUsed`, `scenario`, `toolCallsUsed` and `toolBudgetExceeded`. Questions are limited to 500 characters. A `sessionId` from a prior live answer keeps at most 4 prior turns for 30 minutes, keyed by the current pick day and humidity mode; it is never reused across a different context. Without a key, a matching recorded question returns `mode: replay`; otherwise the response explains that live AI is not configured.

The model can call 14 read-only tools: dispatch overview, order detail, receipt simulation, minimum receipt, lot-hold simulation, FEFO, supplier OTD, weather, warehouse overview, policy comparison, chase ranking, humidity impact, order search and item search. It cannot run SQL or write to SCO. Each action's `evidence[]` item carries `verified: true` only when the record ID matches a tool result; unverified citations are shown as plain text, not navigation links. Evidence types include real SCO records plus `policy` artifacts for the computed policy plans.

`groundingReport` separates numeric existence from business semantics:

- `checked` / `matched`: numeric tokens in the answer.
- `unmatched`: tokens that are not in a tool field or a documented derived field (`shortfall`, `netChange`, `rate`, `remainingQty`, `receivedQty`).
- `derived`: tokens matched through a documented derived field.
- `claims` / `failedClaims`: key metric phrases (`ready`, `blocked`, `entered`, `displaced`, `overdue`, `baskets`, `minimum`, `rank`, `unlock`, `affected`) checked against their tool fields.
- `evidence`: verified and unverified record citations.

`evidenceStatus` is `partial` when any cited record is unverified; it is reported separately from numeric grounding.

Limits are enforced server-side: 2 seconds between requests and 30 requests per hour per client IP, plus a 2,000,000-token daily budget. Errors include `400 INVALID_QUESTION` / `QUESTION_TOO_LONG`, `429 RATE_LIMITED` / `BUDGET_EXHAUSTED`, and `502 AI_INVALID_ANSWER`. The model key is read from the `HOLIDAY_RUSH_LLM_KEY` environment variable or a server-side configuration file; it is never returned to the browser.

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
- `GET /warehouse/overview?pickDay=2026-12-14`: `context`, `dispatch`, `supplierOtd`, `stock`, and `references`. Stock is keyed by FEFO status and includes `activeIssues` when sourced from SCO. References give `forecastRows` and `thresholdRows` separately.
