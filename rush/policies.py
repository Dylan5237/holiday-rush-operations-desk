"""Read-only allocation policy comparison for the pinned snapshot."""

import json
from collections import Counter
from datetime import date
from pathlib import Path

from .data import SNAPSHOT


PLAN_PATH = Path(__file__).resolve().parent.parent / "data" / "policy-plans.json"
RECEIPT_ITEM = "PART001"


def load_maximum_plans(path=PLAN_PATH):
    try:
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {(row["pickDay"], int(row["receiptQty"])): row for row in payload.get("plans", [])}


def smaller_orders_first(dispatch, stock):
    def share(order):
        return sum(quantity / max(stock[item], 1) for item, quantity in dispatch.demand[order].items())

    remaining = stock.copy()
    ready = set()
    for order in sorted(dispatch.ids, key=share):
        need = dispatch.demand[order]
        if not need - remaining:
            remaining.subtract(need)
            ready.add(order)
    return ready


def _metrics(dispatch, ready, baseline):
    displaced = baseline - ready
    entered = ready - baseline
    overdue = {
        order for order in dispatch.ids
        if date.fromisoformat(dispatch.order_by_id[order]["CommittedShipDate"][:10]) < SNAPSHOT
    }
    overdue_ready = ready & overdue
    overdue_displaced = displaced & overdue
    earliest = min(displaced, key=dispatch.rank.__getitem__) if displaced else None
    return {
        "ready": len(ready),
        "deltaReady": len(ready) - len(baseline),
        "entered": len(entered),
        "displaced": len(displaced),
        "overdueReady": len(overdue_ready),
        "overdueDisplaced": len(overdue_displaced),
        "earliestDisplaced": None if earliest is None else {
            "orderId": earliest,
            "rank": dispatch.rank[earliest],
            "committedShipDate": dispatch.order_by_id[earliest]["CommittedShipDate"][:10],
        },
        "enteredOrderIds": sorted(entered, key=dispatch.rank.__getitem__)[:12],
        "displacedOrderIds": sorted(displaced, key=dispatch.rank.__getitem__)[:12],
    }


def compare(dispatch, receipt_qty=0, maximum_plans=None):
    maximum_plans = maximum_plans if maximum_plans is not None else load_maximum_plans()
    stock = dispatch.stock.copy()
    if receipt_qty:
        stock[RECEIPT_ITEM] += int(receipt_qty)
    promise, _ = dispatch.allocate(stock)
    smaller = smaller_orders_first(dispatch, stock)
    maximum = maximum_plans.get((dispatch.pick_day.isoformat(), int(receipt_qty)))
    plans = {
        "promise": _metrics(dispatch, promise, promise),
        "smaller": _metrics(dispatch, smaller, promise),
    }
    if maximum:
        plans["maximum"] = _metrics(dispatch, set(maximum["ready"]), promise)
        plans["maximum"]["method"] = maximum.get("method", "precomputed")
        if maximum.get("protectedReady"):
            plans["protected"] = _metrics(dispatch, set(maximum["protectedReady"]), promise)
            plans["protected"]["method"] = "precomputed-protected"
    recommendation = {
        "keep": "promise",
        "reason": "The promise-date policy protects orders whose committed ship date has already passed; "
                  "switching to a count-first policy moves those promises out of the ready queue.",
    }
    if plans.get("protected") and plans.get("maximum"):
        protected, top = plans["protected"], plans["maximum"]
        recommendation["alternative"] = "protected"
        recommendation["reason"] = (
            f"Promise-date remains the safe default. If a count-first policy is required, Protected Promise "
            f"Optimization reaches {protected['ready']} ready orders with {protected['overdueDisplaced']} overdue "
            f"promises displaced; the unprotected maximum reaches {top['ready']} with "
            f"{top['overdueDisplaced']} overdue displaced."
        )
    return {
        "context": dispatch.context(),
        "scenario": {
            "receiptItem": RECEIPT_ITEM,
            "receiptQty": int(receipt_qty),
            "eligibleOnHand": dispatch.stock[RECEIPT_ITEM],
        },
        "plans": plans,
        "recommendation": recommendation,
    }
