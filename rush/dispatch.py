from collections import Counter, defaultdict, deque
from dataclasses import dataclass
from datetime import date, timedelta

from .data import DATASET_VERSION, RULE_VERSION, SNAPSHOT, WAREHOUSE, RequestError, by_key, day, each, label, units


@dataclass(frozen=True)
class Receipt:
    line_id: str
    item_id: str
    available: date
    expiry: date
    maximum: int


class Dispatch:
    def __init__(self, tables, pick_day):
        self.pick_day = pick_day
        self.cutoff = pick_day + timedelta(days=21)
        self.products = by_key(tables["products"])
        self.customers = by_key(tables["customers"])
        self.suppliers = by_key(tables["suppliers"])
        self.carriers = by_key(tables["carriers"])
        self.shipments = by_key(tables["supplyShipments"])
        self.inbound = by_key(tables["supplyShipmentLines"])
        self.lots = defaultdict(list)
        for lot in tables["productInventory"]:
            if lot["LocationId"] == WAREHOUSE:
                each(lot["UoM"])
                self.lots[lot["ProductId"]].append(lot)
        for lots in self.lots.values():
            lots.sort(key=lambda lot: (lot["ExpirationDate"] or "9999", lot["id"]))
        self.lots_by_id = by_key((lot for lots in self.lots.values() for lot in lots), key="id")

        eligible = {
            order["ID"]: order for order in tables["salesOrders"]
            if order["Status"] in {"Open", "PartialShip"}
            and day(order["PlacedDate"]) <= SNAPSHOT
            and day(order["CommittedShipDate"]) <= pick_day
        }
        recipes = defaultdict(Counter)
        for row in tables["BOM"]:
            if row["Parent Item Id"] or row["Is Alternate"].strip().upper() not in {"0", "NO", "FALSE"}:
                raise ValueError("The dispatch policy requires a flat recipe without substitutions")
            each(row["Unit of Measure"])
            recipes[row["ProductId"]][row["ItemId"]] += units(row["Quantity"])
        dispatched = {
            row["ID"] for row in tables["salesShipments"]
            if row["ShipDate"] and day(row["ShipDate"]) <= SNAPSHOT
        }
        shipped = Counter()
        for line in tables["salesShipmentLines"]:
            if line["ShipmentId"] in dispatched:
                each(line["UoM"])
                shipped[line["OrderLineId"]] += units(line["Quantity"])
        self.lines = defaultdict(list)
        self.demand = defaultdict(Counter)
        for line in tables["salesOrderLines"]:
            if line["OrderId"] not in eligible or line["Status"] != "Active":
                continue
            each(line["UoM"])
            count = units(line["Quantity"])
            fulfilled = shipped[line["ID"]]
            remainder = count - fulfilled
            if remainder < 0:
                raise ValueError(f"Sales line {line['ID']} exceeds ordered quantity")
            product = line["ProductId"]
            self.lines[line["OrderId"]].append({
                "lineId": line["ID"], "lineNumber": units(line["lineNumber"]),
                "productId": product, "productName": self.item_name(product),
                "ordered": count, "shipped": fulfilled, "remaining": remainder,
            })
            if remainder:
                if not recipes[product]:
                    raise ValueError(f"Missing recipe for {product}")
                for part, need in recipes[product].items():
                    self.demand[line["OrderId"]][part] += remainder * need
        self.orders = [eligible[key] for key in self.demand]
        self.orders.sort(key=lambda r: (r["CommittedShipDate"], r["PlacedDate"], r["ID"]))
        self.ids = [order["ID"] for order in self.orders]
        self.rank = {key: i for i, key in enumerate(self.ids, 1)}
        self.order_by_id = {order["ID"]: order for order in self.orders}
        self.stock = Counter({
            item: sum(units(lot["Quantity"]) for lot in lots if self.lot_status(lot) == "ELIGIBLE_BACKUP")
            for item, lots in self.lots.items()
        })
        self.baseline, self.baseline_shortages = self.allocate(self.stock)

    def item_name(self, key):
        return label(self.products.get(key, {}), key)

    def context(self):
        return {
            "warehouseId": WAREHOUSE, "snapshotDate": SNAPSHOT.isoformat(),
            "pickDay": self.pick_day.isoformat(), "datasetVersion": DATASET_VERSION,
            "ruleVersion": RULE_VERSION,
        }

    def lot_status(self, lot):
        if units(lot["Quantity"]) <= 0:
            return "SKIPPED_ZERO_QTY"
        if not lot["ExpirationDate"]:
            return "MISSING_EXPIRY"
        expiry = day(lot["ExpirationDate"])
        if expiry <= self.pick_day:
            return "EXCLUDED_EXPIRED"
        if expiry == self.cutoff:
            return "EXCLUDED_DAY_21"
        if expiry < self.cutoff:
            return "EXCLUDED_SHORT_SHELF_LIFE"
        return "ELIGIBLE_BACKUP"

    def fefo(self, item):
        if item not in self.products:
            raise RequestError("UNKNOWN_ITEM", "Item was not found", 404)
        selected = None
        audit = []
        for lot in self.lots.get(item, ()):
            status = self.lot_status(lot)
            row = {
                "lotId": lot["id"], "quantity": units(lot["Quantity"]),
                "expirationDate": lot["ExpirationDate"][:10] or None, "status": status,
            }
            if selected is None and status == "ELIGIBLE_BACKUP":
                row["status"] = "SELECTED"
                selected = row
            audit.append(row)
        return {
            "context": self.context(), "itemId": item, "itemName": self.item_name(item),
            "cutoffDate": self.cutoff.isoformat(), "selectedLot": selected, "auditLots": audit,
        }

    def allocate(self, stock):
        remaining = stock.copy()
        ready = set()
        shortages = {}
        for key in self.ids:
            missing = self.demand[key] - remaining
            if missing:
                shortages[key] = missing
                continue
            remaining.subtract(self.demand[key])
            ready.add(key)
        return ready, shortages

    def pick_lots(self, key, ready, receipt=None, extra=0):
        if key not in ready:
            return []
        return [
            lot for order, lot in self.assigned_lots(ready, receipt, extra, through_rank=self.rank[key])
            if order == key
        ]

    def assigned_lots(self, ready, receipt=None, extra=0, *, through_rank=None, excluded_lot=None,
                      receipts=()):
        batches = defaultdict(list)
        for item, lots in self.lots.items():
            batches[item] = [
                (lot["ExpirationDate"], lot["id"], units(lot["Quantity"]), False)
                for lot in lots
                if lot["id"] != excluded_lot and self.lot_status(lot) == "ELIGIBLE_BACKUP"
            ]
        for inbound, amount in ((receipt, extra), *receipts):
            if inbound and amount and inbound.available <= self.pick_day and inbound.expiry > self.cutoff:
                assumed = (inbound.expiry.isoformat(), f"assumed:{inbound.line_id}", amount, True)
                batches[inbound.item_id].append(assumed)
                batches[inbound.item_id].sort(key=lambda lot: lot[:2])
        queues = {item: deque(lots) for item, lots in batches.items()}
        for order in self.ids[:through_rank]:
            if order not in ready:
                continue
            for item, need in self.demand[order].items():
                queue = queues[item]
                while need:
                    expiration, lot_id, available, simulated = queue.popleft()
                    taken = min(need, available)
                    yield order, {
                        "itemId": item, "lotId": lot_id, "quantity": taken,
                        "expirationDate": expiration[:10], "simulated": simulated,
                    }
                    need -= taken
                    if available > taken:
                        queue.appendleft((expiration, lot_id, available - taken, simulated))

    def lot_details(self, lot_id):
        if not lot_id:
            raise RequestError("INVALID_LOT", "Choose a warehouse inventory lot")
        lot = self.lots_by_id.get(lot_id)
        if lot is None:
            raise RequestError("UNKNOWN_LOT", "Lot was not found in the warehouse snapshot", 404)
        return {
            "lotId": lot_id, "itemId": lot["ProductId"], "itemName": self.item_name(lot["ProductId"]),
            "quantity": units(lot["Quantity"]), "expirationDate": lot["ExpirationDate"][:10] or None,
            "eligibility": self.lot_status(lot),
        }

    def item_allocations(self, ready, item, excluded_lot=None):
        allocations = defaultdict(list)
        for order, lot in self.assigned_lots(ready, excluded_lot=excluded_lot):
            if lot["itemId"] == item:
                allocations[order].append(lot)
        return allocations

    def simulate_lot_hold(self, lot_id):
        lot = self.lot_details(lot_id)
        item = lot["itemId"]
        removed = lot["quantity"] if lot["eligibility"] == "ELIGIBLE_BACKUP" else 0
        blocked, reassigned, newly_ready = [], [], []
        stock = self.stock.copy()
        stock[item] -= removed
        ready = self.baseline
        if removed:
            ready, shortages = self.allocate(stock)
            before = self.item_allocations(self.baseline, item)
            after = self.item_allocations(ready, item, excluded_lot=lot_id)
            for order in self.ids:
                was_ready, is_ready = order in self.baseline, order in ready
                if was_ready and not is_ready:
                    group = blocked
                elif is_ready and not was_ready:
                    group = newly_ready
                elif is_ready and before[order] != after[order]:
                    group = reassigned
                else:
                    continue
                group.append({
                    **self.order_row(order, ready, shortages),
                    "baselineLots": before[order], "simulatedLots": after[order],
                })
        return {
            "context": self.context(), "readOnly": True, "lot": lot,
            "summary": {
                "baselineReady": len(self.baseline), "simulatedReady": len(ready),
                "netChange": len(ready) - len(self.baseline),
                "baselineEligibleQty": self.stock[item], "simulatedEligibleQty": stock[item],
                "eligibleQtyRemoved": removed, "blockedCount": len(blocked),
                "unallocatedEligibleQty": stock[item] - sum(self.demand[key][item] for key in ready),
                "reassignedCount": len(reassigned), "newlyReadyCount": len(newly_ready),
            },
            "blockedOrders": blocked, "reassignedOrders": reassigned, "newlyReadyOrders": newly_ready,
        }

    def supply(self, receipt, quantity):
        stock = self.stock.copy()
        if receipt.available <= self.pick_day and receipt.expiry > self.cutoff:
            stock[receipt.item_id] += quantity
        return stock

    def shortage_rows(self, missing):
        return [
            {"itemId": key, "itemName": self.item_name(key), "quantity": amount}
            for key, amount in sorted(missing.items())
        ]

    def order_row(self, key, ready, shortages):
        row = self.order_by_id[key]
        customer = row["CustomerId"]
        return {
            "orderId": key, "rank": self.rank[key], "customerId": customer,
            "customerName": label(self.customers.get(customer, {}), customer),
            "placedDate": row["PlacedDate"][:10], "committedShipDate": row["CommittedShipDate"][:10],
            "remainingBaskets": sum(line["remaining"] for line in self.lines[key]),
            "ready": key in ready, "shortages": self.shortage_rows(shortages.get(key, {})),
        }

    def summary(self, ready, prior):
        return {
            "dueOrders": len(self.ids), "totalBaskets": sum(
                line["remaining"] for rows in self.lines.values() for line in rows
            ),
            "baselineReady": len(self.baseline), "simulatedReady": len(ready),
            "blocked": len(self.ids) - len(ready), "comparisonReady": len(prior),
            "netChange": len(ready) - len(prior),
            "enteredCount": len(ready - prior), "displacedCount": len(prior - ready),
        }

    def overview(self):
        combined = Counter()
        for need in self.demand.values():
            combined.update(need)
        return {
            "context": self.context(), "summary": self.summary(self.baseline, self.baseline),
            "bottlenecks": [
                {"itemId": key, "itemName": self.item_name(key), "demand": combined[key],
                 "eligibleOnHand": self.stock[key], "shortfall": combined[key] - self.stock[key]}
                for key in sorted(combined)
                if combined[key] > self.stock[key]
            ],
            "orders": [self.order_row(key, self.baseline, self.baseline_shortages) for key in self.ids],
        }

    def checked_order(self, key):
        if key not in self.rank:
            raise RequestError("UNKNOWN_ORDER", "Order is outside the current dispatch queue", 404)

    def matching_inbound(self, key, item=None):
        parts = {item} if item else set(self.baseline_shortages.get(key, {}))
        return self.inbound_for(parts)

    def inbound_for(self, parts):
        candidates = []
        for line in self.inbound.values():
            if line["ProductId"] not in parts:
                continue
            shipment = self.shipments[line["ShipmentId"]]
            if (shipment["DestinationId"] != WAREHOUSE or shipment["Status"] != "Shipped"
                    or shipment["DeliveryDate"] or not shipment["ShipDate"]
                    or day(shipment["ShipDate"]) > SNAPSHOT):
                continue
            each(line["UoM"])
            supplier, carrier = shipment["SupplierId"], shipment["CarrierID"]
            eta = shipment["ETA"]
            candidates.append({
                "shipmentLineId": line["ID"], "shipmentId": shipment["ID"],
                "purchaseOrderId": line["OrderId"], "supplierId": supplier, "carrierId": carrier,
                "supplierName": label(self.suppliers.get(supplier, {}), supplier),
                "carrierName": label(self.carriers.get(carrier, {}), carrier),
                "itemId": line["ProductId"], "quantity": units(line["Quantity"]),
                "status": shipment["Status"], "eta": eta or None, "deliveredDate": None,
                "requestedDate": shipment["RequestedDeliveryDate"] or None,
                "committedDate": shipment["CommittedDeliveryDate"] or None,
                "coordinate": shipment["LatestCoordinate"] or None,
                "etaPastSnapshot": bool(eta and day(eta) < SNAPSHOT),
            })
        return sorted(candidates, key=lambda row: (row["eta"] or "9999", row["shipmentLineId"]))

    def order(self, key):
        self.checked_order(key)
        return {
            "context": self.context(), "order": self.order_row(key, self.baseline, self.baseline_shortages),
            "lines": sorted(self.lines[key], key=lambda row: row["lineNumber"]),
            "shortages": self.shortage_rows(self.baseline_shortages.get(key, {})),
            "inTransitLinks": self.matching_inbound(key),
            "allocations": self.pick_lots(key, self.baseline),
        }

    def receipt(self, key, line_id, item, available, expiry):
        self.checked_order(key)
        if not item or item not in self.demand[key]:
            raise RequestError("INVALID_ITEM", "Receipt item is not part of the target order")
        inbound = next((row for row in self.matching_inbound(key, item) if row["shipmentLineId"] == line_id), None)
        if not inbound:
            raise RequestError("INVALID_RECEIPT", "Choose an unreceived shipment line for this item and warehouse")
        return Receipt(line_id, item, available, expiry, inbound["quantity"])

    def target(self, key, receipt, ready, shortages, extra=0):
        minimum = 0 if key in self.baseline else None
        reason = None
        if minimum is None:
            if receipt.available > self.pick_day:
                reason = "Receipt would become available after pick day."
            elif receipt.expiry <= self.cutoff:
                reason = "Lot does not clear the 21-day shelf-life cutoff."
            else:
                demand_bound = sum(self.demand[order][receipt.item_id] for order in self.ids[:self.rank[key]])
                for step in range(1, min(receipt.maximum, demand_bound) + 1):
                    hypothetical, _ = self.allocate(self.supply(receipt, step))
                    if key in hypothetical:
                        minimum = step
                        break
                if minimum is None:
                    reason = "This receipt alone cannot make the target order ready under these assumptions."
        return {
            "orderId": key, "ready": key in ready, "minimumQualifiedQty": minimum,
            "shortages": self.shortage_rows(shortages.get(key, {})), "reason": reason,
            "allocations": self.pick_lots(key, ready, receipt, extra),
        }

    def simulate(self, key, receipt, extra, compare):
        if not 0 <= extra <= receipt.maximum or not 0 <= compare <= receipt.maximum:
            raise RequestError("INVALID_QUANTITY", "Receipt quantity exceeds the selected inbound line")
        stock = self.supply(receipt, extra)
        prior_stock = self.supply(receipt, compare)
        ready, shortages = self.allocate(stock)
        prior, _ = self.allocate(prior_stock)
        entered, displaced = ready - prior, prior - ready
        departed = []
        for order in self.ids:
            if order not in displaced:
                continue
            row = self.order_row(order, ready, shortages)
            earlier = self.ids[:self.rank[order] - 1]
            contributors = set()
            for item in shortages[order]:
                change = sum(
                    self.demand[previous][item] * (int(previous in ready) - int(previous in prior))
                    for previous in earlier
                )
                if change > stock[item] - prior_stock[item] and change > 0:
                    contributors.update(previous for previous in earlier if previous in entered and self.demand[previous][item])
            if contributors:
                row["displacedByOrderIds"] = sorted(contributors, key=self.rank.__getitem__)
                names = ", ".join(self.item_name(item) for item in shortages[order])
                row["reasonText"] = f"Earlier ready orders changed the available allocation of {names}."
            departed.append(row)
        return {
            "context": self.context(), "summary": self.summary(ready, prior),
            "scoEligibleOnHand": self.stock[receipt.item_id],
            "orders": [self.order_row(order, ready, shortages) for order in self.ids],
            "enteredOrders": [self.order_row(order, ready, shortages) for order in self.ids if order in entered],
            "displacedOrders": departed,
            "target": self.target(key, receipt, ready, shortages, extra),
        }
