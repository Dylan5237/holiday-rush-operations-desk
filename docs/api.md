# Holiday Rush API v1

Same-origin JSON under `/api/holiday-rush`. Default warehouse `LOC-WARE-001`, snapshot `2026-12-11`, pick day `2026-12-14`. Dates use `YYYY-MM-DD`. Quantities are numeric. Error responses use `{"error":{"code":"...","message":"..."}}`.

## Dispatch

- `GET /dispatch/overview?pickDay=2026-12-14`: returns `context`, `summary`, `bottlenecks`, and `orders`.
- `GET /dispatch/orders/{orderId}?pickDay=2026-12-14`: returns `context`, `order`, `lines`, `shortages`, and `inTransitLinks`.
- `GET /dispatch/simulate?pickDay=2026-12-14&orderId=...&shipmentLineId=...&sku=PART001&extraQty=10&availableDate=2026-12-14&expirationDate=2027-01-14&compareToExtra=0`: returns `context`, `summary`, `orders`, `enteredOrders`, `displacedOrders`, and `target`. Omit `compareToExtra` to compare against no receipt. Both quantities use the displayed date assumptions. The endpoint only computes.
- `GET /dispatch/orders/{orderId}/unlock-preview`: same inputs as simulation except `extraQty` and `compareToExtra`. Returns `context` and `target`.

`context` holds `warehouseId`, `snapshotDate`, `pickDay`, `datasetVersion`, and `ruleVersion`. `summary` holds `dueOrders`, `totalBaskets`, `baselineReady`, `simulatedReady`, `blocked`, `comparisonReady`, `netChange`, `enteredCount`, and `displacedCount`. Each `order` contains `orderId`, `rank`, `customerId`, `customerName`, `placedDate`, `committedShipDate`, `remainingBaskets`, `ready`, and `shortages`. Shortage rows contain `itemId`, `itemName`, `quantity`. Bottlenecks contain `itemId`, `itemName`, `demand`, `eligibleOnHand`.

Line rows contain `lineId`, `lineNumber`, `productId`, `productName`, `ordered`, `shipped`, `remaining`. Inbound candidate rows contain `shipmentLineId`, `shipmentId`, `purchaseOrderId`, `supplierId`, `supplierName`, `carrierId`, `carrierName`, `itemId`, `quantity`, `status`, `eta`, `deliveredDate`, `requestedDate`, `committedDate`, `coordinate`, `etaPastSnapshot`. The sample candidate is shipment `190f9f52-8de6-4678-932d-a945ba701d12`, line `190f9f52-8de6-4678-932d-a945ba701d12-20`. The sample order is `de9a5575-66ce-4c5f-ba9e-02d317e45ac9`.

`target` carries `orderId`, `ready`, `minimumQualifiedQty` (nullable), `shortages`, and `reason` (nullable). Reuse entered/displaced order IDs as drill-down links. Add a causal attribution to copy only when provided by the backend; otherwise show the order's shortage.

## Other tabs

- `GET /inventory/fefo?itemId=PART004&pickDay=2026-12-14`: `context`, `itemId`, `itemName`, `cutoffDate`, `selectedLot` (nullable), `auditLots`. Lots use `lotId`, `quantity`, `expirationDate`, `status`; status values include `SELECTED`, `ELIGIBLE_BACKUP`, `EXCLUDED_DAY_21`, `EXCLUDED_SHORT_SHELF_LIFE`, `EXCLUDED_EXPIRED`, and `SKIPPED_ZERO_QTY`.
- `GET /suppliers/otd?basis=committed|requested&supplierId=SUP-0002`: `basis`, `snapshotDate`, `overall`, `suppliers`, and `shipments`. Metrics include `onTime`, `delivered`, `late`, `inTransit`, and `unclassified`. Supplier rows also have `supplierId` and `supplierName`. A selected supplier's shipment details include `shipmentId`, `purchaseOrderIds`, `lineCount`, `actualDate`, `committedDate`, `requestedDate`, `eta`, `daysLate`, `etaPastSnapshot` and `status` (`onTime`, `late`, `inTransit`, or `unclassified`).
- `GET /weather/humidity?mode=recorded|demo|live`: `mode`, `station`, `observations`, `state`, `issueId`, and `issueState`. Observations are oldest first and contain `observedAt` and `humidity`. States are `missing`, `stale`, `belowThreshold`, `awaitingSecondObservation`, or `high`. Issue states are `linked`, `eligible`, or `notTriggered`. This read does not create an issue.
- `GET /warehouse/overview?pickDay=2026-12-14`: `context`, `dispatch`, `supplierOtd`, `stock`, and `references`. Stock is keyed by FEFO status and includes `activeIssues` when sourced from SCO. References give `forecastRows` and `thresholdRows` separately.
