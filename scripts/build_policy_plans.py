"""Precompute the maximum-count allocation plans for the pinned snapshot.

The runtime application does not depend on SciPy. This script runs offline,
uses HiGHS through scipy.optimize.milp, verifies each plan is feasible, and
writes the ready-order sets to data/policy-plans.json.
"""

import argparse
import json
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from rush.data import DATASET_VERSION, SNAPSHOT, load_csv
from rush.dispatch import Dispatch
from rush.policies import smaller_orders_first


PICK_DAYS = ("2026-12-11", "2026-12-14", "2026-12-15", "2026-12-18")
RECEIPTS = (0, 10, 25, 50)
MONDAY_EXPECTED = (121, 126, 132, 140)
RECEIPT_ITEM = "PART001"


def maximum_count(dispatch, stock):
    parts = sorted({item for order in dispatch.ids for item in dispatch.demand[order]})
    size = len(dispatch.ids)
    matrix = [[float(dispatch.demand[order][item]) for order in dispatch.ids] for item in parts]
    result = milp(
        c=np.arange(size, dtype=float) - (size * size + 1),
        integrality=np.ones(size, dtype=int),
        bounds=Bounds(0, 1),
        constraints=LinearConstraint(matrix, 0, [float(stock[item]) for item in parts]),
        options={"mip_rel_gap": 0.0, "time_limit": 20.0},
    )
    if result.status != 0 or result.x is None:
        raise RuntimeError(f"Optimality was not established: {result.message}")
    return {order for order, selected in zip(dispatch.ids, result.x, strict=True) if selected > 0.5}


def protected_count(dispatch, stock):
    baseline = dispatch.baseline
    protected = {
        order for order in baseline
        if date.fromisoformat(dispatch.order_by_id[order]["CommittedShipDate"][:10]) < SNAPSHOT
    }
    parts = sorted({item for order in dispatch.ids for item in dispatch.demand[order]})
    size = len(dispatch.ids)
    matrix = [[float(dispatch.demand[order][item]) for order in dispatch.ids] for item in parts]
    lower = np.zeros(size)
    upper = np.ones(size)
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


def check_feasible(ready, dispatch, stock):
    used = Counter()
    for order in ready:
        used.update(dispatch.demand[order])
    assert not used - stock, used - stock


def main(dataset, output):
    tables = load_csv(dataset)
    plans = []
    monday = []
    for pick_day in PICK_DAYS:
        dispatch = Dispatch(tables, date.fromisoformat(pick_day))
        for quantity in RECEIPTS:
            stock = dispatch.stock.copy()
            stock[RECEIPT_ITEM] += quantity
            promise, _ = dispatch.allocate(stock)
            smaller = smaller_orders_first(dispatch, stock)
            maximum = maximum_count(dispatch, stock)
            protected = protected_count(dispatch, stock)
            check_feasible(maximum, dispatch, stock)
            check_feasible(protected, dispatch, stock)
            assert len(maximum) >= max(len(promise), len(smaller))
            assert len(protected) >= len(promise)
            if pick_day == "2026-12-14":
                monday.append(len(maximum))
            plans.append({
                "pickDay": pick_day,
                "receiptQty": quantity,
                "count": len(maximum),
                "promiseCount": len(promise),
                "smallerCount": len(smaller),
                "protectedCount": len(protected),
                "ready": sorted(maximum, key=dispatch.rank.__getitem__),
                "protectedReady": sorted(protected, key=dispatch.rank.__getitem__),
            })
            print(
                f"{pick_day} +{quantity}: promise={len(promise)} smaller={len(smaller)} "
                f"maximum={len(maximum)} protected={len(protected)}"
            )
    assert tuple(monday) == MONDAY_EXPECTED, monday
    payload = {
        "datasetVersion": DATASET_VERSION,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "method": "scipy.optimize.milp / HiGHS; maximum count and Protected Promise Optimization",
        "plans": plans,
    }
    Path(output).write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="pinned CrunchCo dataset folder")
    parser.add_argument("--output", type=Path, default=Path("data/policy-plans.json"))
    args = parser.parse_args()
    main(args.dataset, args.output)
