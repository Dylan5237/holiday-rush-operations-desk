import csv
from datetime import date
from decimal import Decimal
from pathlib import Path


DATASET_VERSION = "90f15b90705043aab2cd79092db925acc3604a62"
RULE_VERSION = "promise-fefo-v1"
SNAPSHOT = date(2026, 12, 11)
PICK_DAY = date(2026, 12, 14)
WAREHOUSE = "LOC-WARE-001"

ROW_COUNTS = {
    "locations": 17, "customers": 10, "suppliers": 6, "carriers": 3,
    "products": 24, "BOM": 39, "productInventory": 120, "inventoryThresholds": 24,
    "salesOrders": 3620, "salesOrderLines": 7161, "salesShipments": 4204,
    "salesShipmentLines": 6625, "purchaseOrders": 1510, "purchaseOrderLines": 2974,
    "supplyShipments": 1777, "supplyShipmentLines": 2786, "demandPlan": 38,
}


class RequestError(Exception):
    def __init__(self, code, message, status=400):
        super().__init__(message)
        self.code = code
        self.status = status


def load_csv(folder):
    folder = Path(folder)
    tables = {}
    for table, expected in ROW_COUNTS.items():
        with (folder / f"{table}.csv").open(encoding="utf-8-sig", newline="") as stream:
            rows = list(csv.DictReader(stream))
        if len(rows) != expected:
            raise ValueError(f"{table}: expected {expected} rows, read {len(rows)}")
        tables[table] = rows
    return tables


def by_key(rows, key="ID"):
    result = {}
    for row in rows:
        value = row[key]
        if not value or value in result:
            raise ValueError(f"Empty or duplicate {key}: {value}")
        result[value] = row
    return result


def day(value):
    return date.fromisoformat(value[:10])


def units(value):
    quantity = Decimal(str(value))
    if not quantity.is_finite() or quantity != quantity.to_integral_value():
        raise ValueError(f"Expected whole units, received {value!r}")
    return int(quantity)


def each(value):
    if value.strip().casefold() != "each":
        raise ValueError(f"Unsupported unit {value!r}")


def label(row, fallback):
    return row.get("Name") or row.get("DisplayName") or fallback
