"""Exact, read-only joint receipt / inspection planning for the frozen warehouse."""

import json
import re
from collections import Counter, defaultdict
from datetime import date
from hashlib import sha256

from .data import SNAPSHOT, RequestError, units
from .dispatch import Receipt

VERSION = "joint-v1"
# Each optional order visits at most one copy of the capped shortage grid.
MAX_CELLS = 12_000
MAX_TRANSITIONS = 1_500_000
MAX_ORDERS = 400
PROTECTIONS = ("overdue", "current", "maximum", "original", "receipt")


def require(ok, message, code="INVALID_JOINT", status=400):
    if not ok:
        raise RequestError(code, message, status)


def digest(data):
    return sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def choices(d):
    """Offer actual in-transit lines and lots. Do not count them as received."""
    parts = {k for need in d.demand.values() for k in need}
    lines = [
        {
            key: row[key]
            for key in (
                "shipmentLineId",
                "shipmentId",
                "itemId",
                "supplierName",
                "supplierId",
                "purchaseOrderId",
                "requestedDate",
                "quantity",
                "eta",
                "committedDate",
            )
        }
        for row in d.inbound_for(parts)
        if row["quantity"] > 0
    ]
    for row in lines:
        row["itemName"] = d.item_name(row["itemId"])
    lots = [
        d.lot_details(lot["id"])
        for part in sorted(parts)
        for lot in d.lots.get(part, ())
        if d.lot_status(lot) == "ELIGIBLE_BACKUP"
    ]
    return {"context": d.context(), "lines": lines, "lots": lots}


def _validate_line(values, field):
    require(
        isinstance(values, dict)
        and set(values) == {"lineId", "itemId", "availableDate", "expirationDate", field}
        and all(isinstance(v, str) and v for k, v in values.items() if k != field)
        and type(values[field]) is int
        and values[field] >= 0,
        "Specify one real shipment line, item, amount and dates.",
    )


def _line(d, values, field, catalog):
    from .api import date_param

    line_id = values["lineId"]
    require(line_id in catalog, "Choose an unreceived inbound line.")
    row = catalog[line_id]
    require(values["itemId"] == row["itemId"], "The material must match the shipment line.")
    q = values[field]
    require(q <= row["quantity"], "Quantity is outside this inbound line.")
    available = date_param(values, "availableDate")
    expiry = date_param(values, "expirationDate")
    require(available >= SNAPSHOT, "An assumed receipt cannot predate the snapshot.")
    receipt = Receipt(line_id, row["itemId"], available, expiry, row["quantity"])
    reason = "late" if available > d.pick_day else "shelf-life" if expiry <= d.cutoff else None
    committed = row["committedDate"]
    advance = max(0, (date.fromisoformat(committed[:10]) - available).days) if committed else None
    return receipt, {
        **row,
        **values,
        "capacity": row["quantity"],
        "eligible": not reason,
        "exclusion": reason,
        "usable": 0 if reason else q,
        "advanceDays": advance,
    }


def exact_frontier(d, stock, locks, relief_item, limit):
    """Map each useful relief quantity to its exact maximum feasible order set.

    Compute whole orders to *remove* to cover both deficits. At equal removed
    count, prefer a larger sum of removed ranks, then keep the first differing
    promise in (commitment, placement, order ID) order. Capping released units
    cannot change a later feasibility test. Never prune by customer name.
    """
    needed = Counter()
    for k in d.ids:
        needed.update(d.demand[k])
    gap = needed - stock
    require(
        len(gap) <= 2,
        "Exact planning supports at most two short materials. Narrow this scenario.",
        "JOINT_DIMENSIONS",
        422,
    )
    # Relief need not be a scarce resource. Always place it last when scarce.
    cols = sorted(gap, key=lambda p: (p == relief_item, p))
    a, b = ([gap[p] for p in cols] + [0, 0])[:2]
    size = len(d.ids)
    cells = (a + 1) * (b + 1)
    require(
        size <= MAX_ORDERS and cells <= MAX_CELLS and size * cells <= MAX_TRANSITIONS,
        "Exact comparison exceeds the planning limit. Choose a closer pick day or a smaller hold.",
        "JOINT_LIMIT",
        422,
    )
    states = {(0, 0): (0, 0, 0)}
    for k in d.ids:
        if k in locks:
            continue
        x, y = ([d.demand[k][p] for p in cols] + [0, 0])[:2]
        if not (x or y):
            continue
        rank = d.rank[k]
        flag = 1 << (size - rank)
        for (i, j), (count, cost, mask) in list(states.items()):
            cell = min(a, i + x), min(b, j + y)
            candidate = count + 1, cost - rank, mask | flag
            if cell not in states or candidate < states[cell]:
                states[cell] = candidate

    # An order set clearing the other shortage is feasible from this many
    # extra units onwards. A prefix minimum gives the entire exact frontier.
    by_qty = {}
    for (i, j), value in states.items():
        deficits = {p: gap[p] - n for p, n in zip(cols, (i, j))}
        qty = deficits.pop(relief_item, 0)
        if any(deficits.values()) or qty > limit:
            continue
        if qty not in by_qty or value < by_qty[qty]:
            by_qty[qty] = value
    result, best = [], None
    for qty in range(min(limit, gap[relief_item]) + 1):
        if qty in by_qty and (best is None or by_qty[qty] < best):
            best = by_qty[qty]
        result.append(None if best is None else best[2])
    return result


def _selected(d, mask):
    if mask is None:
        return None
    return {k for k in d.ids if not mask & (1 << (len(d.ids) - d.rank[k]))}


def _audit_lots(d, ready, receipts, held):
    """Use the same FEFO passes as the dispatch desk. Return lot-level evidence."""
    filled = defaultdict(Counter)
    used = Counter()
    for order, row in d.assigned_lots(ready, receipts=receipts, excluded_lot=held):
        lot = row["lotId"]
        if lot == held:
            raise ValueError("Held lot in plan")
        filled[order][row["itemId"]] += row["quantity"]
        used[lot] += row["quantity"]
    if set(filled) != ready or any(filled[k] != d.demand[k] for k in ready):
        raise ValueError("Incomplete order allocation")
    caps = {"assumed:" + r.line_id: n for r, n in receipts}
    for lot, q in used.items():
        if lot in caps:
            if q > caps[lot]:
                raise ValueError("Assumed receipt overdrawn")
        else:
            source = d.lot_details(lot)
            if q > source["quantity"] or source["eligibility"] != "ELIGIBLE_BACKUP":
                raise ValueError("Lot overdrawn or ineligible")
    return dict(used)


def _ordered(d, keys):
    return sorted(keys, key=d.rank.__getitem__)


def _plan(d, ready, current, overdue):
    if ready is None:
        return None
    return {
        "ready": len(ready),
        "retained": _ordered(d, ready & current),
        "entered": _ordered(d, ready - current),
        "displaced": _ordered(d, current - ready),
        "lostOverdue": _ordered(d, overdue - ready),
    }


def validate_scenario(scenario):
    """Check input shape before opening a native review or reading warehouse data."""
    require(
        isinstance(scenario, dict)
        and set(scenario)
        == {
            "context",
            "receipt",
            "relief",
            "holdLotId",
            "policy",
            "protectOrderIds",
            "target",
            "weatherMode",
        },
        "Provide the complete joint scenario.",
    )
    context = scenario["context"]
    require(isinstance(context, dict) and isinstance(context.get("pickDay"), str), "Select a pick day.")
    _validate_line(scenario["receipt"], "quantity")
    _validate_line(scenario["relief"], "limit")
    hold_id = scenario["holdLotId"]
    require(hold_id is None or isinstance(hold_id, str) and hold_id, "Select a single held lot or none.")
    require(scenario["weatherMode"] in ("demo", "recorded", "live"), "Unknown weather source.")
    require(scenario["policy"] in PROTECTIONS, "Unknown promise protection rule.")
    require(type(scenario["target"]) is int and scenario["target"] > 0, "Choose a positive order target.")
    pins = scenario["protectOrderIds"]
    require(
        isinstance(pins, list)
        and len(pins) <= MAX_ORDERS
        and all(isinstance(k, str) and k for k in pins)
        and len(set(pins)) == len(pins),
        "Choose unique order IDs from this pick day.",
    )


def allocate_events(d, inbound, quantity, lot):
    """Allocate all three cases in promise order before any policy optimization."""
    stock = d.supply(inbound, quantity)
    received, _ = d.allocate(stock)
    held_stock = d.stock.copy()
    if lot:
        stock[lot["itemId"]] -= lot["quantity"]
        held_stock[lot["itemId"]] -= lot["quantity"]
    held_only, _ = d.allocate(held_stock)
    current, _ = d.allocate(stock)
    return stock, received, held_only, current


def decide(api, scenario, expected=None):
    validate_scenario(scenario)
    context = scenario["context"]
    d = api.dispatch_for(context)
    require(context == d.context(), "Refresh the snapshot and warehouse rules.", "CONTEXT_CHANGED", 409)
    require(len(d.ids) <= MAX_ORDERS, "Too many orders for exact joint planning.", "JOINT_LIMIT", 422)
    catalog = {r["shipmentLineId"]: r for r in choices(d)["lines"]}
    inbound, first = _line(d, scenario["receipt"], "quantity", catalog)
    extra, relief = _line(d, scenario["relief"], "limit", catalog)
    require(inbound.line_id != extra.line_id, "The additional resource needs a separate shipment line.")
    hold_id = scenario["holdLotId"]
    lot = d.lot_details(hold_id) if hold_id else None
    require(not lot or lot["eligibility"] == "ELIGIBLE_BACKUP", "This lot is not eligible on that day.")
    target = scenario["target"]
    require(target <= len(d.ids), "Target must be within the due order count.")
    policy = scenario["policy"]
    pins = scenario["protectOrderIds"]
    require(all(k in d.rank for k in pins), "Choose unique order IDs from this pick day.")

    stock, received, held_only, current = allocate_events(d, inbound, first["quantity"], lot)
    # Diagnostic counterfactual only. Never use this estimate to allocate a lot.
    naive = (received - (d.baseline - held_only)) | (held_only - d.baseline)
    overdue = {
        k for k in d.baseline if date.fromisoformat(d.order_by_id[k]["CommittedShipDate"][:10]) < SNAPSHOT
    }
    bases = {
        "original": d.baseline,
        "receipt": received,
        "current": current,
        "overdue": overdue,
        "maximum": set(),
    }
    locked = bases[policy] | set(pins)
    cache = {}

    def frontier(keys):
        key = frozenset(keys)
        if key not in cache:
            cache[key] = exact_frontier(d, stock, keys, extra.item_id, relief["usable"])
        return cache[key]

    def first_meeting_target(options):
        return next(
            (
                i
                for i, mask in enumerate(options)
                if mask is not None and len(d.ids) - mask.bit_count() >= target
            ),
            None,
        )

    # Same receipt, held lot, line limit, target and explicit pins in every row.
    tradeoffs = {}
    for rule in PROTECTIONS:
        keys = bases[rule] | set(pins)
        options = frontier(keys)
        cost = first_meeting_target(options)
        mask = options[cost] if cost is not None else None
        candidate = _selected(d, mask)
        tradeoffs[rule] = {
            "locks": len(keys),
            "quantity": cost,
            "ready": None if candidate is None else len(candidate),
            "displaced": None if candidate is None else _ordered(d, current - candidate),
            "lostOverdue": None if candidate is None else _ordered(d, overdue - candidate),
        }
    masks = frontier(locked)
    # Show the first quantity at which each better service level becomes feasible.
    # An equal count at a higher quantity never lowers the requested minimum.
    steps = []
    for qty, mask in enumerate(masks):
        if mask is None:
            continue
        count = len(d.ids) - mask.bit_count()
        if not steps or steps[-1]["ready"] < count:
            steps.append({"quantity": qty, "ready": count})
    solution = tradeoffs[policy]["quantity"]
    selected = _selected(d, masks[solution]) if solution is not None else None
    ceiling = _selected(d, masks[-1])
    lower = _selected(d, masks[solution - 1]) if solution else None
    proposed = _plan(d, selected, current, overdue)
    if selected is not None:
        if not locked <= selected or len(selected) < target:
            raise ValueError("Invalid protected solution")
        proposed["lotUse"] = _audit_lots(
            d, selected, [(inbound, first["usable"]), (extra, solution)], hold_id
        )
    orders = {}
    demand = Counter()
    for k in d.ids:
        row = d.order_row(k, current, {})
        orders[k] = {p: row[p] for p in ("rank", "customerName", "customerId", "committedShipDate")}
        demand.update(d.demand[k])
    items = {inbound.item_id, extra.item_id, *(demand - stock)}
    if lot:
        items.add(lot["itemId"])
    facts = {
        "version": VERSION,
        "scenario": {**scenario, "protectOrderIds": _ordered(d, pins)},
        "source": api.source,
        "due": len(d.ids),
        "cutoff": d.cutoff.isoformat(),
        "inputDigest": digest(
            {
                "requirements": {k: dict(d.demand[k]) for k in d.ids},
                "lots": {
                    k: [v["ProductId"], units(v["Quantity"]), v["ExpirationDate"][:10]]
                    for k, v in d.lots_by_id.items()
                },
            }
        ),
        "orders": orders,
        "receipt": first,
        "relief": relief,
        "hold": lot,
        "materials": [
            {
                "itemId": p,
                "name": d.item_name(p),
                "demand": demand[p],
                "onHand": d.stock[p],
                "eligible": stock[p],
                "short": max(0, demand[p] - stock[p]),
            }
            for p in sorted(items)
        ],
        "basis": {k: _ordered(d, v) for k, v in bases.items() if k != "maximum"},
        "locked": _ordered(d, locked),
        "tradeoffs": tradeoffs,
        "frontier": steps,
        "interaction": {
            "holdOnly": _ordered(d, held_only),
            "lostAlone": _ordered(d, d.baseline - held_only),
            "gainedAlone": _ordered(d, held_only - d.baseline),
            "additiveCount": len(received) + len(held_only) - len(d.baseline),
            "wronglyIncluded": _ordered(d, naive - current),
            "wronglyExcluded": _ordered(d, current - naive),
        },
        "holdImpact": {"lost": _ordered(d, received - current), "gained": _ordered(d, current - received)},
        "now": {
            name: _plan(d, _selected(d, frontier(keys)[0]), current, overdue)
            for name, keys in (("overdue", overdue), ("maximum", set()), ("selected", locked))
        },
        "minimum": {
            "feasible": solution is not None,
            "quantity": solution,
            "plan": proposed,
            "atOneLess": None
            if not solution
            else {
                "quantity": solution - 1,
                "bestReady": None if lower is None else len(lower),
                "locksFeasible": lower is not None,
            },
            "maxAtLimit": None if ceiling is None else len(ceiling),
            "atLimit": _plan(d, ceiling, current, overdue),
            "reason": None
            if selected is not None
            else (relief["exclusion"] or ("locked" if ceiling is None else "capacity")),
        },
    }
    revision = digest(facts)
    if expected is not None:
        require(
            revision == expected, "This decision changed. Recompute before using it.", "STALE_DECISION", 409
        )
    return {**facts, "decisionId": revision, "readOnly": True}


def decision_id(payload):
    revision = payload.get("decisionId")
    require(
        isinstance(revision, str) and re.fullmatch("[0-9a-f]{64}", revision),
        "A current decision is required.",
    )
    return revision


def recheck(api, payload):
    return decide(api, payload.get("scenario"), decision_id(payload))
