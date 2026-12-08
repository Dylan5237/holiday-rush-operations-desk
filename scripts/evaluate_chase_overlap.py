"""Reproduce supplier-level chase overlap in the pinned snapshot.

Line-level affected/unlock counts are not additive: the same order can match
multiple lines. This script prints the naive sum, the order-ID union and the
joint-arrival simulation for each supplier.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from rush.api import csv_api
from rush.tools import DeskTools


def main(dataset, output):
    api = csv_api(dataset, Path(__file__).resolve().parents[1] / ".local" / "weather.sqlite3")
    report = DeskTools(api).tool_rank_chase_priorities(pickDay="2026-12-14", limit=10)
    rows = []
    for supplier in report["suppliers"]:
        row = {
            "supplierId": supplier["supplierId"],
            "supplierName": supplier["supplierName"],
            "shipmentLines": supplier["shipmentLines"],
            "quantity": supplier["quantity"],
            "affectedOrdersSum": supplier["affectedOrdersSum"],
            "affectedOrdersUnion": supplier["affectedOrders"],
            "unlockableOrdersSum": supplier["unlockableOrdersSum"],
            "unlockableOrdersUnion": supplier["unlockableOrders"],
            "jointUnlockableOrders": supplier["jointUnlockableOrders"],
            "jointDisplacedOrders": supplier["jointDisplacedOrders"],
        }
        assert row["affectedOrdersUnion"] <= row["affectedOrdersSum"], row
        assert row["unlockableOrdersUnion"] <= row["unlockableOrdersSum"], row
        rows.append(row)
        print(
            f"{row['supplierId']} {row['supplierName']}: lines={row['shipmentLines']} "
            f"affected {row['affectedOrdersSum']}->{row['affectedOrdersUnion']} "
            f"unlock {row['unlockableOrdersSum']}->{row['unlockableOrdersUnion']} "
            f"joint={row['jointUnlockableOrders']}"
        )
    payload = {
        "pickDay": "2026-12-14",
        "counting": report["counting"],
        "totalQuantity": report["totalQuantity"],
        "suppliers": rows,
    }
    Path(output).parent.mkdir(parents=True, exist_ok=True)
    Path(output).write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="pinned CrunchCo dataset folder")
    parser.add_argument("--output", type=Path, default=Path(".local/artifacts/chase-overlap.json"))
    args = parser.parse_args()
    main(args.dataset, args.output)
