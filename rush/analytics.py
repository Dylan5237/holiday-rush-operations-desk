from .metrics import SupplierPerformance


def load_supplier_facts():
    import iris

    from .sco_data import load_sco

    performance = SupplierPerformance(load_sco())
    rows = []
    for supplier in performance.suppliers:
        shipments = performance.report("committed", supplier)["shipments"]
        rows.extend(
            (shipment["shipmentId"], supplier, "OnTime" if shipment["status"] == "onTime" else "Late")
            for shipment in shipments if shipment["status"] in {"onTime", "late"}
        )
    if len(rows) != 1667 or sum(row[2] == "OnTime" for row in rows) != 994:
        raise ValueError("Supplier facts did not reconcile with the pinned CrunchCo snapshot")
    existing = {tuple(row) for row in iris.sql.exec("SELECT ShipmentKey,SupplierKey,Outcome FROM HolidayRush.OtdFact")}
    if existing == set(rows):
        return len(rows)
    if existing:
        raise ValueError("The existing supplier facts do not match the pinned snapshot")
    insert = iris.sql.prepare("INSERT INTO HolidayRush.OtdFact (ShipmentKey,SupplierKey,Outcome) VALUES (?,?,?)")
    for row in rows:
        insert.execute(*row)
    return len(rows)
