from collections import Counter, defaultdict

from .data import SNAPSHOT, RequestError, by_key, day, label


class SupplierPerformance:
    def __init__(self, tables):
        self.suppliers = by_key(tables["suppliers"])
        self.purchase_orders = by_key(tables["purchaseOrders"])
        self.lines = defaultdict(list)
        for line in tables["supplyShipmentLines"]:
            self.lines[line["ShipmentId"]].append(line)
        self.shipments = tables["supplyShipments"]

    def report(self, basis, supplier_id=None, *, all_shipments=False):
        if basis not in {"committed", "requested"}:
            raise RequestError("INVALID_BASIS", "Choose committed or requested")
        if supplier_id and supplier_id not in self.suppliers:
            raise RequestError("UNKNOWN_SUPPLIER", "Supplier was not found", 404)
        counters = defaultdict(Counter)
        detail = []
        for shipment in self.shipments:
            inbound_id = shipment["ID"]
            supplier = shipment["SupplierId"]
            lines = self.lines[inbound_id]
            purchase_ids = sorted({line["OrderId"] for line in lines})
            orders = [self.purchase_orders.get(purchase_id, {}) for purchase_id in purchase_ids]
            requested = {row.get("RequestedDeliveryDate", "")[:10] for row in orders}
            requested_date = next(iter(requested)) if len(requested) == 1 else ""
            promised = shipment["CommittedDeliveryDate"][:10] if basis == "committed" else requested_date
            actual = shipment["DeliveryDate"][:10]
            eta = shipment["ETA"][:10]
            count = counters[supplier]
            valid_supplier = supplier in self.suppliers and bool(orders) and all(
                row.get("SupplierId") == supplier for row in orders
            )
            late_days = None
            if valid_supplier and shipment["Status"] == "Delivered" and actual and promised and day(actual) <= SNAPSHOT:
                late_days = (day(actual) - day(promised)).days
                count["delivered"] += 1
                status = "late" if late_days > 0 else "onTime"
            elif (valid_supplier and shipment["Status"] == "Shipped" and not actual
                  and shipment["ShipDate"] and day(shipment["ShipDate"]) <= SNAPSHOT):
                status = "inTransit"
                if eta and day(eta) < SNAPSHOT:
                    count["etaPastSnapshot"] += 1
            else:
                status = "unclassified"
            count[status] += 1
            if all_shipments or supplier == supplier_id:
                entry = {
                    "shipmentId": inbound_id, "purchaseOrderIds": purchase_ids, "lineCount": len(lines),
                    "actualDate": actual or None, "committedDate": shipment["CommittedDeliveryDate"][:10] or None,
                    "requestedDate": requested_date or None, "eta": eta or None, "status": status,
                    "daysLate": late_days, "etaPastSnapshot": bool(status == "inTransit" and eta and day(eta) < SNAPSHOT),
                }
                if all_shipments:
                    entry["supplierId"] = supplier
                detail.append(entry)

        def metric(count):
            return {key: count[key] for key in ("onTime", "delivered", "late", "inTransit", "unclassified", "etaPastSnapshot")}

        overall = Counter()
        for count in counters.values():
            overall.update(count)
        return {
            "basis": basis, "snapshotDate": SNAPSHOT.isoformat(), "overall": metric(overall),
            "suppliers": [
                {"supplierId": key, "supplierName": label(row, key), **metric(counters[key])}
                for key, row in sorted(self.suppliers.items())
            ], "shipments": sorted(detail, key=lambda row: row["shipmentId"]),
        }


def warehouse_overview(dispatch, suppliers, tables):
    stock = Counter()
    for lots in dispatch.lots.values():
        for row in lots:
            stock[dispatch.lot_status(row)] += 1
    allocation = dispatch.overview()
    return {
        "context": allocation["context"], "dispatch": allocation["summary"],
        "bottlenecks": allocation["bottlenecks"],
        "blockedOrders": [row for row in allocation["orders"] if not row["ready"]],
        "supplierOtd": suppliers.report("committed")["overall"], "stock": dict(stock),
        "references": {"forecastRows": len(tables["demandPlan"]), "thresholdRows": len(tables["inventoryThresholds"])},
    }
