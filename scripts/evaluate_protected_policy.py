"""Evaluate Protected Promise Optimization against the pinned snapshot.

Hard constraint: every overdue order that is ready in the promise-date baseline
must stay ready. Objective: maximize the number of ready orders, then minimize
the rank sum. Results are written for review; nothing is applied to SCO.
"""

import argparse
import json
import sys
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from rush.data import DATASET_VERSION, SNAPSHOT, load_csv
from rush.dispatch import Dispatch


PICK_DAYS = ("2026-12-11", "2026-12-14", "2026-12-15", "2026-12-18")
RECEIPTS = (0, 10, 25, 50)
RECEIPT_ITEM = "PART001"


def solve(dispatch, stock, protected=()):
    parts = sorted({item for order in dispatch.ids for item in dispatch.demand[order]})
    size = len(dispatch.ids)
    matrix = [[float(dispatch.demand[order][item]) for order in dispatch.ids] for item in parts]
    lower = np.zeros(size)
    upper = np.ones(size)
    protected = set(protected)
    for index, order in enumerate(dispatch.ids):
        if order in protected:
            lower[index] = 1
            upper[index] = 1
    result = milp(
        c=np.arange(size, dtype=float) - (size * size + 1),
        integrality=np.ones(size, dtype=int),
        bounds=Bounds(lower, upper),
        constraints=LinearConstraint(matrix, 0, [float(stock[item]) for item in parts]),
        options={"mip_rel_gap": 0.0, "time_limit": 20.0},
    )
    if result.status != 0 or result.x is None:
        raise RuntimeError(f"Optimality was not established: {result.message}")
    return {order for order, selected in zip(dispatch.ids, result.x, strict=True) if selected > 0.5}


def outcome(dispatch, ready):
    baseline = dispatch.baseline
    overdue = {
        order for order in dispatch.ids
        if date.fromisoformat(dispatch.order_by_id[order]["CommittedShipDate"][:10]) < SNAPSHOT
    }
    return {
        "ready": len(ready),
        "entered": len(ready - baseline),
        "displaced": len(baseline - ready),
        "overdueDisplaced": len((baseline - ready) & overdue),
        "overdueReady": len(ready & overdue),
    }


def main(dataset, output):
    tables = load_csv(dataset)
    rows = []
    for pick_day in PICK_DAYS:
        dispatch = Dispatch(tables, date.fromisoformat(pick_day))
        for quantity in RECEIPTS:
            stock = dispatch.stock.copy()
            stock[RECEIPT_ITEM] += quantity
            promise, _ = dispatch.allocate(stock)
            overdue_promise = {
                order for order in promise
                if date.fromisoformat(dispatch.order_by_id[order]["CommittedShipDate"][:10]) < SNAPSHOT
            }
            maximum = solve(dispatch, stock)
            protected = solve(dispatch, stock, overdue_promise)
            check = Counter()
            for order in protected:
                check.update(dispatch.demand[order])
            assert not check - stock, check - stock
            row = {
                "pickDay": pick_day,
                "receiptQty": quantity,
                "promise": outcome(dispatch, promise),
                "maximum": outcome(dispatch, maximum),
                "protected": outcome(dispatch, protected),
                "protectedChanged": sorted(protected - maximum, key=dispatch.rank.__getitem__),
                "protectedMissing": sorted(maximum - protected, key=dispatch.rank.__getitem__),
                "protectedReady": sorted(protected, key=dispatch.rank.__getitem__),
            }
            rows.append(row)
            print(
                f"{pick_day} +{quantity}: promise={row['promise']['ready']} "
                f"maximum={row['maximum']['ready']} (overdue displaced {row['maximum']['overdueDisplaced']}) "
                f"protected={row['protected']['ready']} (overdue displaced {row['protected']['overdueDisplaced']})"
            )
    payload = {
        "datasetVersion": DATASET_VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "policy": "Protected Promise Optimization",
        "constraint": "Every overdue order ready in the promise-date baseline remains ready.",
        "objective": "Maximize ready-order count, then minimize rank sum.",
        "rows": rows,
    }
    Path(output).write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="pinned CrunchCo dataset folder")
    parser.add_argument("--output", type=Path, default=Path(".local/artifacts/protected-policy.json"))
    args = parser.parse_args()
    main(args.dataset, args.output)
