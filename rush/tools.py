"""Read-only business tools exposed to the desk agent.

Every tool is deterministic and wraps the existing dispatch, supplier, weather
and policy engines. The agent never sees SQL or a writable operation.
"""

from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
import re

from .data import PICK_DAY, SNAPSHOT, RequestError, label, units
from .metrics import warehouse_overview
from .policies import RECEIPT_ITEM, compare as compare_policies, load_maximum_plans
from .weather_production import production_stats


SOFT_PARTS = {
    "PART001", "PART002", "PART003", "PART004", "PART005", "PART006", "PART007",
    "PART008", "PART009", "PART010", "PART011", "PART012", "PART013", "PART014", "PART015",
}

WEATHER_LABELS = {
    "demo": "Synthetic Demo Replay",
    "recorded": "Recorded Observation",
    "live": "Live NWS Observation",
}


def _weather_context(view):
    return {
        "mode": view.get("mode"),
        "label": WEATHER_LABELS.get(view.get("mode"), view.get("mode")),
        "state": view.get("state"),
        "issueId": view.get("issueId"),
        "issueState": view.get("issueState"),
        "outdoorOnly": True,
        "observedClock": view.get("observedClock"),
        "latestOutdoorRHPct": view["observations"][-1]["humidity"] if view.get("observations") else None,
        "inspectionThresholdPct": view.get("threshold"),
    }


def _date(value, name):
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError as error:
        raise RequestError("INVALID_DATE", f"{name} must be YYYY-MM-DD") from error


MONTH_NAMES = {
    1: ("january", "jan"), 2: ("february", "feb"), 3: ("march", "mar"),
    4: ("april", "apr"), 5: ("may",), 6: ("june", "jun"), 7: ("july", "jul"),
    8: ("august", "aug"), 9: ("september", "sep", "sept"), 10: ("october", "oct"),
    11: ("november", "nov"), 12: ("december", "dec"),
}


def _parse_receipt_date(value, pick_day):
    text = str(value or "").strip()
    if not text:
        return None, False
    try:
        return date.fromisoformat(text), True
    except ValueError:
        pass
    for fmt in ("%B %d, %Y", "%b %d, %Y", "%B %d %Y", "%b %d %Y", "%m/%d/%Y", "%m-%d-%Y"):
        try:
            return datetime.strptime(text, fmt).date(), True
        except ValueError:
            continue
    for fmt in ("%B %d", "%b %d", "%m/%d", "%m-%d"):
        try:
            parsed = datetime.strptime(text, fmt)
            return parsed.date().replace(year=pick_day.year), False
        except ValueError:
            continue
    raise RequestError("INVALID_DATE", f"expirationDate or availableDate must be a date; got {text}")


def _explicit_date_year(question, month, day):
    names = "|".join(MONTH_NAMES.get(month, ()))
    patterns = (
        rf"\b(?:{names})\s+0?{day}(?:st|nd|rd|th)?,?\s+(\d{{4}})\b",
        rf"\b0?{month}/0?{day}/(\d{{4}})\b",
        rf"\b0?{month}-0?{day}-(\d{{4}})\b",
    )
    for pattern in patterns:
        match = re.search(pattern, str(question or ""), re.I)
        if match:
            return int(match.group(1))
    return None


def _yearless_date_mention(question, month, day):
    names = "|".join(MONTH_NAMES.get(month, ()))
    return bool(
        re.search(rf"\b(?:{names})\s+0?{day}(?:st|nd|rd|th)?\b", str(question or ""), re.I)
        or re.search(rf"\b0?{month}/0?{day}\b", str(question or ""), re.I)
    )


def _resolve_receipt_date(value, name, pick_day, question=""):
    """Resolve a receipt date, rolling a yearless month/day to the next occurrence."""
    parsed, has_year = _parse_receipt_date(value, pick_day)
    if parsed is None:
        return None, None
    explicit = _explicit_date_year(question, parsed.month, parsed.day)
    note = None
    if not has_year and explicit:
        parsed = parsed.replace(year=explicit)
    elif parsed < pick_day and (
        not has_year or (explicit is None and _yearless_date_mention(question, parsed.month, parsed.day))
    ):
        while parsed < pick_day:
            parsed = parsed.replace(year=parsed.year + 1)
        note = (
            f"{name} {value!s} was resolved to {parsed.isoformat()} because no year was stated "
            f"for that month/day; it is the next occurrence on or after pick day {pick_day.isoformat()}."
        )
    return parsed, note


def _int(value, name, default=None):
    if value in (None, ""):
        if default is not None:
            return default
        raise RequestError("INVALID_QUANTITY", f"{name} is required")
    if isinstance(value, bool) or not isinstance(value, (int, str)):
        raise RequestError("INVALID_QUANTITY", f"{name} must be a whole number")
    try:
        number = int(value)
    except (TypeError, ValueError) as error:
        raise RequestError("INVALID_QUANTITY", f"{name} must be a whole number") from error
    if number < 0:
        raise RequestError("INVALID_QUANTITY", f"{name} must not be negative")
    return number


def _order_stub(row):
    return {
        "orderId": row["orderId"], "rank": row["rank"], "customerName": row["customerName"],
        "committedShipDate": row["committedShipDate"], "remainingBaskets": row["remainingBaskets"],
        "ready": row["ready"], "shortages": row.get("shortages", []),
    }


def receipt_unit(item):
    # Candy Canes (12 ct) is stocked by the finished pack. A line contains many packs.
    return "pack" if item == RECEIPT_ITEM else "unit"


def _receipt_target(dispatch, result):
    target = result["target"]
    row = result["orders"][dispatch.rank[target["orderId"]] - 1]
    return {**_order_stub(row), "minimumQualifiedQty": target["minimumQualifiedQty"],
            "reason": target["reason"]}


def _reassignment_groups(orders):
    """Count each order once, including orders filled from several lots."""
    counts = Counter(tuple(sorted({(lot["lotId"], lot["expirationDate"]) for lot in row["simulatedLots"]}))
                     for row in orders)
    return [{"orderCount": count,
             "lots": [{"lotId": lot, "expirationDate": expiry} for lot, expiry in group]}
            for group, count in counts.items()]


def _dedupe_evidence(items):
    seen = set()
    result = []
    for item in items:
        key = (item.get("type"), item.get("id"))
        if key in seen:
            continue
        seen.add(key)
        result.append(item)
    return result


def _evidence(kind, identifier, label):
    return {"type": kind, "id": identifier, "label": label}


class DeskTools:
    def __init__(self, api):
        self.api = api
        self.max_plans = load_maximum_plans()
        self._dispatch = {}
        self.question = ""
        self.focus_lot_id = None
        self._receipt_orders = {}

    def remember_receipt(self, args, evidence):
        """Carry IDs, never a previous allocation, into a new trial on the same line."""
        key = (args.get("pickDay") or PICK_DAY.isoformat(), args.get("shipmentLineId"), args.get("sku"))
        self._receipt_orders[key] = [e["id"] for e in evidence if e["type"] == "order"]

    def dispatch(self, pick_day=None):
        key = pick_day or None
        if key not in self._dispatch:
            query = {"pickDay": pick_day.isoformat()} if pick_day else {}
            self._dispatch[key] = self.api.dispatch_for(query)
        return self._dispatch[key]

    def execute(self, name, args):
        method = getattr(self, "tool_" + name, None)
        if method is None:
            return {"ok": False, "error": {"code": "UNKNOWN_TOOL", "message": f"Unknown tool {name}"}}
        if args is None:
            args = {}
        if not isinstance(args, dict):
            return {"ok": False, "error": {"code": "INVALID_ARGUMENTS", "message": "Tool arguments must be an object"}}
        try:
            return method(**args)
        except RequestError as error:
            return {"ok": False, "error": {"code": error.code, "message": str(error)}}
        except (TypeError, ValueError, KeyError) as error:
            return {"ok": False, "error": {"code": "INVALID_ARGUMENTS", "message": str(error)}}
        except Exception as error:
            return {"ok": False, "error": {"code": "TOOL_ERROR", "message": str(error)[:300]}}

    # ── Existing business capabilities ─────────────────────────
    def tool_get_dispatch_overview(self, pickDay=None):
        d = self.dispatch(_date(pickDay, "pickDay"))
        report = d.overview()
        blocked = [row for row in report["orders"] if not row["ready"]][:10]
        summary = report["summary"]
        text = (
            f"{summary['dueOrders']} orders due, {summary['baselineReady']} ready, "
            f"{summary['blocked']} blocked, {summary['totalBaskets']} baskets remaining. "
            f"Bottlenecks: " + "; ".join(
                f"{row['itemName']} {row['eligibleOnHand']}/{row['demand']}" for row in report["bottlenecks"]
            )
        )
        return {
            "ok": True, "context": report["context"], "summary": summary,
            "bottlenecks": report["bottlenecks"], "blockedOrders": [_order_stub(row) for row in blocked],
            "_summary": text,
            "evidence": [
                _evidence("item", row["itemId"], row["itemName"])
                for row in report["bottlenecks"][:5]
            ] + [
                _evidence("order", row["orderId"], f"Order rank {row['rank']}")
                for row in blocked[:5]
            ],
        }

    def tool_get_order(self, orderId, pickDay=None):
        d = self.dispatch(_date(pickDay, "pickDay"))
        report = d.order(orderId)
        return {
            "ok": True, "context": report["context"], "order": _order_stub(report["order"]),
            "lines": report["lines"], "shortages": report["shortages"],
            "inTransitLinks": report["inTransitLinks"][:5],
            "allocations": report["allocations"],
            "_summary": (
                f"Order {orderId} rank {report['order']['rank']}, "
                f"{report['order']['remainingBaskets']} baskets, "
                f"{'ready' if report['order']['ready'] else 'blocked'}; shortages: "
                + "; ".join(f"{row['itemName']} {row['quantity']}" for row in report["shortages"])
            ),
            "evidence": [_evidence("order", orderId, f"Order rank {report['order']['rank']}")],
        }

    def tool_simulate_receipt(self, orderId, shipmentLineId, sku, extraQty, availableDate, expirationDate,
                              compareToExtra=0, pickDay=None):
        pick = _date(pickDay, "pickDay")
        d = self.dispatch(pick)
        available, available_note = _resolve_receipt_date(
            availableDate, "availableDate", pick or date.today(), self.question
        )
        expiration, expiration_note = _resolve_receipt_date(
            expirationDate, "expirationDate", pick or date.today(), self.question
        )
        receipt = d.receipt(orderId, shipmentLineId, sku, available, expiration)
        date_resolution = [note for note in (available_note, expiration_note) if note]
        quantity = _int(extraQty, "extraQty")
        comparison_quantity = _int(compareToExtra, "compareToExtra", 0)
        result = d.simulate(orderId, receipt, quantity, comparison_quantity)
        prior_result = d.simulate(orderId, receipt, comparison_quantity, 0)
        summary = dict(result["summary"])
        summary["deltaReady"] = summary["simulatedReady"] - len(d.baseline)
        target = _receipt_target(d, result)
        prior_target = _receipt_target(d, prior_result)
        line = d.inbound.get(shipmentLineId)
        line_quantity = units(line["Quantity"]) if line else None
        supplier_id = d.shipments[line["ShipmentId"]]["SupplierId"]
        unit = receipt_unit(sku)
        changed = [row for view in (result, prior_result) for key in ("enteredOrders", "displacedOrders")
                   for row in view[key][:8]]
        # Equal totals can hide a swap. Require identical membership at zero,
        # the comparison quantity and the requested quantity before using one status.
        unchanged = []
        if not changed and (quantity or comparison_quantity):
            previous = self._receipt_orders.get((d.pick_day.isoformat(), shipmentLineId, sku), [])
            rows = {row["orderId"]: row for row in result["orders"]}
            # Keep the target first. Bound the follow-up to three other records
            # so the full comparison and linked orders fit in the tool message.
            ids = [orderId, *previous] if orderId in previous else [orderId]
            for key in dict.fromkeys(ids):
                if key in rows:
                    unchanged.append({k: rows[key][k] for k in
                                      ("orderId", "rank", "customerName", "committedShipDate", "ready")})
                if len(unchanged) == 4:
                    break
        answer = {
            "ok": True, "context": result["context"], "summary": summary,
            "basis": ("Changes at the requested quantity are relative to comparison.receiptQty. "
                      "Changes inside comparison are relative to zero receipt. Check target.ready separately."),
            "comparison": {
                "receiptQty": comparison_quantity,
                "ready": prior_result["summary"]["simulatedReady"],
                "target": prior_target,
                "enteredOrders": [_order_stub(row) for row in prior_result["enteredOrders"][:8]],
                "displacedOrders": [_order_stub(row) for row in prior_result["displacedOrders"][:8]],
                "comparisonEnteredCount": prior_result["summary"]["enteredCount"],
                "comparisonDisplacedCount": prior_result["summary"]["displacedCount"],
                "comparisonNetChange": prior_result["summary"]["netChange"],
                "comparisonDeltaReady": prior_result["summary"]["simulatedReady"] - len(d.baseline),
            },
            "receiptLine": {
                "shipmentLineId": shipmentLineId,
                "itemId": line["ProductId"] if line else sku,
                "unit": unit, "supplierName": label(d.suppliers.get(supplier_id, {}), supplier_id),
                "quantity": line_quantity,
                "receivedQty": quantity,
                "remainingQty": max(line_quantity - quantity, 0) if line_quantity is not None else None,
                "availableDate": available.isoformat() if available else None,
                "expirationDate": expiration.isoformat() if expiration else None,
            },
            "dateResolution": date_resolution,
            "resolvedArguments": {
                "availableDate": available.isoformat() if available else None,
                "expirationDate": expiration.isoformat() if expiration else None,
            },
            "enteredOrders": [_order_stub(row) for row in result["enteredOrders"][:8]],
            "displacedOrders": [
                {**_order_stub(row), "displacedByOrderIds": row.get("displacedByOrderIds", []),
                 "reasonText": row.get("reasonText")}
                for row in result["displacedOrders"][:8]
            ],
            "target": target,
            "_summary": (
                f"{sku} ({unit}), target rank {target['rank']} {target['customerName']}. "
                f"At {comparison_quantity}: {summary['comparisonReady']} ready, target ready={prior_target['ready']}. "
                f"At {quantity}: {summary['simulatedReady']} ready, target ready={target['ready']}. "
                f"Entered {summary['enteredCount']}, displaced {summary['displacedCount']}, "
                f"minimum qualified={target['minimumQualifiedQty']}."
                + (f" Date resolution: {'; '.join(date_resolution)}" if date_resolution else "")
            ),
            "evidence": _dedupe_evidence([
                _evidence("order", orderId, f"Target rank {target['rank']} · {target['customerName']}"),
                _evidence("shipment", shipmentLineId, "Inbound shipment line"),
                *[_evidence("order", row["orderId"], f"Order rank {row['rank']} · {row['customerName']}")
                  for row in unchanged + changed],
            ]),
        }
        if unchanged:
            answer["unchangedOrders"] = unchanged
            answer["basis"] = ("The ready set equals the zero-receipt baseline at both quantities. "
                               "Each listed order's ready flag applies at both quantities.")
            answer["_summary"] += " Both quantities: " + ", ".join(
                f"#{row['rank']} {'ready' if row['ready'] else 'blocked'}" for row in unchanged)
        return answer

    def tool_minimum_receipt(self, orderId, shipmentLineId, sku, availableDate, expirationDate, pickDay=None):
        pick = _date(pickDay, "pickDay")
        d = self.dispatch(pick)
        available, available_note = _resolve_receipt_date(
            availableDate, "availableDate", pick or date.today(), self.question
        )
        expiration, expiration_note = _resolve_receipt_date(
            expirationDate, "expirationDate", pick or date.today(), self.question
        )
        receipt = d.receipt(orderId, shipmentLineId, sku, available, expiration)
        date_resolution = [note for note in (available_note, expiration_note) if note]
        target = d.target(orderId, receipt, d.baseline, d.baseline_shortages)
        return {
            "ok": True, "context": d.context(), "target": {
                "orderId": target["orderId"], "ready": target["ready"],
                "minimumQualifiedQty": target["minimumQualifiedQty"],
                "shortages": target["shortages"], "reason": target["reason"],
            },
            "_summary": (
                f"Minimum qualified receipt for order {orderId}: {target['minimumQualifiedQty']} "
                f"({target['reason'] or 'found by increasing the receipt quantity'})."
                + (f" Date resolution: {date_resolution[0]}" if date_resolution else "")
            ),
            "dateResolution": date_resolution,
            "resolvedArguments": {
                "availableDate": available.isoformat() if available else None,
                "expirationDate": expiration.isoformat() if expiration else None,
            },
            "evidence": [_evidence("order", orderId, f"Target order {orderId[:8]}")],
        }

    def tool_simulate_lot_hold(self, lotId, pickDay=None):
        d = self.dispatch(_date(pickDay, "pickDay"))
        result = d.simulate_lot_hold(lotId)
        summary = result["summary"]
        groups = _reassignment_groups(result["reassignedOrders"])
        return {
            "ok": True, "context": result["context"], "readOnly": True, "lot": result["lot"],
            "summary": summary,
            "blockedCount": summary["blockedCount"],
            "reassignedCount": summary["reassignedCount"],
            "newlyReadyCount": summary["newlyReadyCount"],
            "readyDelta": summary["netChange"],
            "readyDrop": max(0, -summary["netChange"]),
            "reassignmentGroups": groups,
            "availability": ("All remaining eligible units of this item are allocated. No replacement lot "
                             "can also fill a blocked order without a new supply or allocation decision."
                             if summary["unallocatedEligibleQty"] == 0 else
                             "Unallocated units alone do not prove an order can be filled."),
            "sample": {
                "note": "Examples only. Use reassignmentGroups for all post-hold lot combinations.",
                "blockedOrders": [_order_stub(row) for row in result["blockedOrders"][:8]],
                "reassignedOrders": [
                    {**_order_stub(row), "baselineLots": row["baselineLots"], "simulatedLots": row["simulatedLots"]}
                    for row in result["reassignedOrders"][:8]
                ],
                "newlyReadyOrders": [_order_stub(row) for row in result["newlyReadyOrders"][:8]],
            },
            "_summary": (
                f"Hold {result['lot']['quantity']} units of {result['lot']['itemName']}: ready "
                f"{summary['baselineReady']} -> {summary['simulatedReady']}; blockedCount "
                f"{summary['blockedCount']} orders, reassignedCount {summary['reassignedCount']} orders, "
                f"newlyReadyCount {summary['newlyReadyCount']} orders; readyDelta {summary['netChange']}. "
                f"Unallocated eligible units after picking: {summary['unallocatedEligibleQty']}. "
                "Native stock unchanged. For samples, use the count fields for totals. "
                "Reassigned orders by post-hold lot expiry: "
                + (", ".join(f"{group['orderCount']} to " + " + ".join(lot['expirationDate'] or "unknown"
                             for lot in group["lots"]) for group in groups) or "none")
            ),
            "evidence": _dedupe_evidence([
                _evidence("lot", lotId, result["lot"]["itemName"]),
                *[_evidence("order", row["orderId"], f"Blocked rank {row['rank']}")
                   for row in result["blockedOrders"][:3]],
                *[
                    _evidence("lot", lot["lotId"], f"Replacement lot {lot['lotId'][:8]} for a reassigned order")
                    for group in groups
                    for lot in group["lots"]
                ],
            ]),
        }

    def tool_get_fefo(self, itemId, pickDay=None):
        d = self.dispatch(_date(pickDay, "pickDay"))
        report = d.fefo(itemId)
        return {
            "ok": True, "context": report["context"], "itemId": report["itemId"],
            "itemName": report["itemName"], "cutoffDate": report["cutoffDate"],
            "selectedLot": report["selectedLot"], "auditLots": report["auditLots"],
            "_summary": (
                f"FEFO {report['itemName']}: selected "
                + (f"{report['selectedLot']['quantity']} units from {report['selectedLot']['lotId']}, "
                   f"expires {report['selectedLot']['expirationDate']}" if report["selectedLot"] else "no eligible lot")
                + f"; {len(report['auditLots'])} lots audited."
            ),
            "evidence": [_evidence("item", itemId, report["itemName"])],
        }

    def tool_get_supplier_otd(self, basis="committed", supplierId=None):
        report = self.api.suppliers.report(basis, supplierId)
        overall = dict(report["overall"])
        total = overall["onTime"] + overall["late"]
        overall["rate"] = round(100 * overall["onTime"] / total, 1) if total else 0
        suppliers = [
            {**row, "rate": round(100 * row["onTime"] / max(row["onTime"] + row["late"], 1), 1)}
            for row in report["suppliers"]
        ]
        lowest = min(suppliers, key=lambda row: row["rate"])
        return {
            "ok": True, "basis": report["basis"], "snapshotDate": report["snapshotDate"],
            "overall": overall, "suppliers": suppliers,
            "shipments": report["shipments"][:8],
            "_summary": (
                f"Supplier OTD ({basis}): {overall['onTime']}/{total} delivered shipments on time "
                f"({overall['rate']}%), {overall['late']} late, {overall['inTransit']} in transit, "
                f"{overall['unclassified']} unclassified; lowest {lowest['supplierName']} "
                f"{lowest['onTime']}/{lowest['onTime'] + lowest['late']}."
            ),
            "evidence": [_evidence("supplier", row["supplierId"], row["supplierName"])
                         for row in suppliers[:5]],
        }

    def tool_get_weather(self, mode="demo"):
        view = self.api.weather.view(mode)
        production = production_stats() if self.api.source == "sco" else {"source": self.api.source}
        return {
            "ok": True, "mode": view["mode"], "station": view["station"], "state": view["state"],
            "observations": view["observations"][-3:], "issueId": view["issueId"],
            "issueState": view["issueState"], "outdoorOnly": view["outdoorOnly"],
            "weatherContext": _weather_context(view), "production": production,
            "_summary": (
                f"Weather {mode}: state={view['state']}, latest "
                + (f"{view['observations'][-1]['humidity']}% RH" if view["observations"] else "no reading")
                + f", issue={view['issueId'] or 'none'}, production={production}."
            ),
            "evidence": [_evidence("issue", view["issueId"], "SCO inspection issue")]
            if view["issueId"] else [],
        }

    def tool_get_warehouse_overview(self, pickDay=None):
        d = self.dispatch(_date(pickDay, "pickDay"))
        report = warehouse_overview(d, self.api.suppliers, self.api.tables)
        if self.api.count_issues:
            report["stock"]["activeIssues"] = self.api.count_issues()
        return {
            "ok": True, "context": report["context"], "dispatch": report["dispatch"],
            "supplierOtd": report["supplierOtd"], "stock": report["stock"],
            "references": report["references"],
            "_summary": (
                f"Warehouse: {report['dispatch']['dueOrders']} due, "
                f"{report['dispatch']['baselineReady']} ready, {report['dispatch']['blocked']} blocked; "
                f"stock {report['stock']}; OTD {report['supplierOtd']}."
            ),
            "evidence": [],
        }

    # ── Decision tools ─────────────────────────────────────────
    def tool_compare_plans(self, pickDay=None, receiptQty=0):
        d = self.dispatch(_date(pickDay, "pickDay"))
        report = compare_policies(d, _int(receiptQty, "receiptQty", 0), self.max_plans)
        plans = report["plans"]
        smaller = plans["smaller"]
        maximum = plans.get("maximum")
        text = (
            f"Promise-date {plans['promise']['ready']} ready; smaller-first {smaller['ready']} "
            f"(+{smaller['entered']}/-{smaller['displaced']}); "
            f"maximum {maximum['ready'] if maximum else 'n/a'}."
        )
        if smaller["earliestDisplaced"]:
            text += (
                f" Earliest displaced rank {smaller['earliestDisplaced']['rank']}, "
                f"committed {smaller['earliestDisplaced']['committedShipDate']}; "
                f"overdue promises displaced {smaller['overdueDisplaced']}."
            )
        protected = plans.get("protected")
        if protected:
            text += (
                f" Protected promise plan {protected['ready']} ready, "
                f"{protected['overdueDisplaced']} overdue displaced."
            )
        evidence = []
        for plan_key, plan in plans.items():
            evidence.append(_evidence("policy", f"policy-{plan_key}", f"{plan_key} plan"))
            plan["displacedOrders"] = [
                {"orderId": key, "rank": d.rank[key],
                 "committedShipDate": d.order_by_id[key]["CommittedShipDate"][:10]}
                for key in plan["displacedOrderIds"]
            ]
            for order_id in plan["displacedOrderIds"]:
                if not any(item["id"] == order_id for item in evidence):
                    rank = d.rank.get(order_id)
                    evidence.append(_evidence("order", order_id, f"Rank {rank} displaced by {plan_key} policy"))
        return {
            "ok": True, **report,
            "_summary": text,
            "evidence": evidence,
        }

    def tool_rank_chase_priorities(self, pickDay=None, limit=6):
        d = self.dispatch(_date(pickDay, "pickDay"))
        pick = d.pick_day
        expiry = pick + timedelta(days=31)
        lines = {}
        for order_id in d.ids:
            for shortage in d.baseline_shortages.get(order_id, {}):
                for inbound in d.matching_inbound(order_id, shortage):
                    line_id = inbound["shipmentLineId"]
                    entry = lines.setdefault(line_id, {**inbound, "affected": []})
                    if order_id not in [row["orderId"] for row in entry["affected"]]:
                        entry["affected"].append({"orderId": order_id, "rank": d.rank[order_id]})
        priorities = []
        for line_id, row in lines.items():
            affected = sorted(row["affected"], key=lambda item: item["rank"])
            target = affected[0]["orderId"]
            receipt = d.receipt(target, line_id, row["itemId"], pick, expiry)
            simulation = d.simulate(target, receipt, row["quantity"], 0)
            priorities.append({
                "shipmentLineId": line_id, "shipmentId": row["shipmentId"],
                "supplierId": row["supplierId"], "supplierName": row["supplierName"],
                "itemId": row["itemId"], "quantity": row["quantity"], "eta": row["eta"],
                "etaPastSnapshot": row["etaPastSnapshot"], "affectedOrders": len(affected),
                "affectedOrderIds": [item["orderId"] for item in affected],
                "earliestRank": affected[0]["rank"], "targetOrderId": target,
                "unlockableOrders": len(simulation["enteredOrders"]),
                "enteredOrderIds": [order["orderId"] for order in simulation["enteredOrders"]],
                "displacedOrders": len(simulation["displacedOrders"]),
                "displacedOrderIds": [order["orderId"] for order in simulation["displacedOrders"]],
                "minimumQualifiedQty": simulation["target"]["minimumQualifiedQty"],
                "targetReady": simulation["target"]["ready"],
            })
        report = self.api.suppliers.report("committed")
        rates = {}
        for supplier_row in report["suppliers"]:
            delivered = int(supplier_row.get("onTime") or 0) + int(supplier_row.get("late") or 0)
            rates[supplier_row["supplierId"]] = (
                round(100 * int(supplier_row.get("onTime") or 0) / delivered, 1) if delivered else 0.0
            )
        for row in priorities:
            row["otdRate"] = rates.get(row["supplierId"], 0.0)
        priorities.sort(key=lambda row: (
            0 if row["etaPastSnapshot"] else 1,
            -row["unlockableOrders"],
            -row["otdRate"],
            row["eta"] or "9999",
            row["earliestRank"],
            -row["quantity"],
        ))
        recommended_line_id = priorities[0]["shipmentLineId"] if priorities else ""
        past_count = sum(1 for row in priorities if row["etaPastSnapshot"])
        if priorities:
            recommended = priorities[0]
            past_lines = [row for row in priorities if row["etaPastSnapshot"]]
            same_unlock = bool(past_lines) and all(
                row["enteredOrderIds"] == recommended["enteredOrderIds"] for row in past_lines
            )
            if same_unlock:
                deciding = (
                    f"All {len(past_lines)} past-ETA lines share {recommended['unlockableOrders']} unlockable orders, "
                    f"so supplier OTD is the first differentiator: {recommended['supplierName']} at "
                    f"{recommended['otdRate']}% leads the past-ETA pool. Its {recommended['quantity']}-unit line is its "
                    f"only past-ETA line; quantity is the final tie-break, not the deciding factor."
                )
            else:
                deciding = (
                    f"The recommended line has {recommended['unlockableOrders']} unlockable orders, ahead of the other "
                    f"past-ETA lines; supplier OTD, ETA, order rank and quantity are the remaining tie-breakers."
                )
            recommendation_basis = (
                f"The deterministic rule prefers lines already past ETA, then unlockable orders, supplier OTD, "
                f"ETA, order rank and quantity. {past_count} of {len(priorities)} lines are past ETA. {deciding}"
            )
        else:
            recommendation_basis = "No in-transit line maps to a blocked order."
        for row in priorities:
            row["recommended"] = row["shipmentLineId"] == recommended_line_id
        suppliers = {}
        for row in priorities:
            supplier = suppliers.setdefault(row["supplierId"], {
                "supplierId": row["supplierId"], "supplierName": row["supplierName"],
                "shipmentLines": 0, "quantity": 0,
                "affectedOrdersSum": 0, "unlockableOrdersSum": 0,
                "affectedOrderIds": set(), "enteredOrderIds": set(), "lines": [],
                "earliestRank": row["earliestRank"],
            })
            supplier["shipmentLines"] += 1
            supplier["pastEtaLines"] = supplier.get("pastEtaLines", 0) + int(row["etaPastSnapshot"])
            supplier["quantity"] += row["quantity"]
            supplier["affectedOrdersSum"] += row["affectedOrders"]
            supplier["unlockableOrdersSum"] += row["unlockableOrders"]
            supplier["affectedOrderIds"].update(row["affectedOrderIds"])
            supplier["enteredOrderIds"].update(row["enteredOrderIds"])
            supplier["lines"].append(row)
            supplier["earliestRank"] = min(supplier["earliestRank"], row["earliestRank"])
        for supplier in suppliers.values():
            affected_ids = supplier.pop("affectedOrderIds")
            entered_ids = supplier.pop("enteredOrderIds")
            supplier["affectedOrders"] = len(affected_ids)
            supplier["unlockableOrders"] = len(entered_ids)
            supplier["unlockableOrdersIndependent"] = len(entered_ids)
            stock = d.stock.copy()
            for row in supplier.pop("lines"):
                stock[row["itemId"]] += row["quantity"]
            ready, _ = d.allocate(stock)
            supplier["jointUnlockableOrders"] = len(ready - d.baseline)
            supplier["jointDisplacedOrders"] = len(d.baseline - ready)
        for supplier in suppliers.values():
            supplier["otdRate"] = rates.get(supplier["supplierId"], 0.0)
            supplier["recommended"] = supplier["supplierId"] == (
                priorities[0]["supplierId"] if priorities else ""
            )
        supplier_rows = sorted(suppliers.values(), key=lambda row: (
            not row["recommended"],
            -row["unlockableOrders"],
            -row["otdRate"],
            row["earliestRank"],
        ))
        assumptions = [
            "Read-only simulation. The inbound line is assumed receivable on the pick day; "
            "its shelf life is assumed to clear the 21-day cutoff (pick day + 31 days).",
            "Supplier affectedOrders and unlockableOrders are order-ID unions, not sums of line counts. "
            "jointUnlockableOrders assumes every line from that supplier arrives together on the pick day.",
        ]
        total_quantity = sum(row["quantity"] for row in priorities)
        return {
            "ok": True, "context": d.context(),
            "ready": len(d.baseline), "blocked": len(d.ids) - len(d.baseline),
            "lineCount": len(priorities), "pastEtaCount": past_count,
            "totalQuantity": total_quantity,
            "counting": "Supplier rows use order-ID unions; line counts are not additive. jointUnlockableOrders is a separate joint-arrival simulation.",
            "recommendedLineId": recommended_line_id,
            "recommendationBasis": recommendation_basis,
            "priorities": priorities[:max(1, min(int(limit), 10))],
            "suppliers": supplier_rows[:5], "assumptions": assumptions,
            "_summary": (
                f"Partner recommendation: {priorities[0]['supplierName']} line "
                f"{recommended_line_id[:8]} ({priorities[0]['quantity']} units, ETA "
                f"{(priorities[0].get('eta') or '')[:10]}). {recommendation_basis} "
                "Chase rows: "
                + "; ".join(
                    f"{row['supplierName']} line {row['shipmentLineId'][:8]} unlocks "
                    f"{row['unlockableOrders']} orders, earliest rank {row['earliestRank']}"
                    for row in priorities[:3]
                )
                + f" Total line quantity {total_quantity}; supplier rows are order-union and joint-arrival counts."
                if priorities else "No in-transit line maps to a blocked order."
            ),
            "evidence": [
                _evidence("shipment", row["shipmentLineId"], f"{row['supplierName']} line")
                for row in priorities[:5]
            ] + [
                _evidence("supplier", row["supplierId"], row["supplierName"])
                for row in priorities[:5]
            ] + [
                _evidence("order", row["targetOrderId"], f"Target rank {row['earliestRank']}")
                for row in priorities[:3]
            ],
        }

    def tool_assess_humidity_impact(self, mode="demo", pickDay=None):
        d = self.dispatch(_date(pickDay, "pickDay"))
        view = self.api.weather.view(mode)
        state = view["state"]
        items = []
        affected_orders = set()
        lots = []
        for item in sorted(SOFT_PARTS):
            if item not in d.lots:
                continue
            eligible = [lot for lot in d.lots[item] if d.lot_status(lot) == "ELIGIBLE_BACKUP"]
            if not eligible:
                continue
            name = d.item_name(item)
            orders = [order for order in d.ids if d.demand[order].get(item)]
            ready = sum(1 for order in orders if order in d.baseline)
            blocked = sum(1 for order in orders if order not in d.baseline)
            lots.append({
                "itemId": item, "itemName": name, "eligibleLots": len(eligible),
                "eligibleQty": sum(units(lot["Quantity"]) for lot in eligible),
                "earliestExpiry": min(lot["ExpirationDate"][:10] for lot in eligible),
            })
            items.append({"itemId": item, "itemName": name, "eligibleLots": len(eligible),
                          "readyOrders": ready, "blockedOrders": blocked})
            affected_orders.update(orders)
        confirmed = state == "high"
        lot_count = sum(row["eligibleLots"] for row in lots)
        focused = d.lot_details(self.focus_lot_id) if self.focus_lot_id else None
        return {
            "ok": True, "mode": view["mode"], "state": state, "outdoorOnly": view["outdoorOnly"],
            "issueId": view["issueId"], "weatherContext": _weather_context(view),
            "items": items, "lots": lots,
            "itemCount": len(items), "lotCount": lot_count,
            "focusedLot": focused,
            "affectedOrders": len(affected_orders),
            "assumptions": [
                "Read latestOutdoorRHPct for the observation. The threshold in the issue ID is not a reading.",
                "Outdoor humidity is only an inspection trigger; it is not measured indoor exposure.",
                "The candidate scope lists soft-goods lots and the orders that consume them.",
            ],
            "_summary": (
                f"Humidity {state}: {lot_count} eligible lots across {len(items)} soft-goods items. "
                f"{len(affected_orders)} orders use those items. Inspection triggered={confirmed}, "
                f"issue={view['issueId'] or 'none'}."
            ),
            "evidence": (
                ([_evidence("issue", view["issueId"], "SCO inspection issue")] if view["issueId"] else [])
                + ([_evidence("lot", focused["lotId"], focused["itemName"])] if focused else [])
                + [_evidence("item", item["itemId"], item["itemName"]) for item in items]
            ),
        }

    # ── Search helpers ─────────────────────────────────────────
    def tool_search_orders(self, query):
        query = str(query or "").strip().casefold()
        if not query:
            raise RequestError("INVALID_QUERY", "Search text is required")
        d = self.dispatch(None)
        matches = []
        for order_id in d.ids:
            row = d.order_by_id[order_id]
            customer = d.customers.get(row["CustomerId"], {})
            haystack = " ".join([
                order_id, row["CustomerId"], customer.get("Name", ""), customer.get("DisplayName", ""),
            ]).casefold()
            if query in haystack:
                matches.append(d.order_row(order_id, d.baseline, d.baseline_shortages))
        matches = sorted(matches, key=lambda row: row["rank"])[:8]
        return {
            "ok": True, "matches": [_order_stub(row) for row in matches],
            "_summary": f"Found {len(matches)} matching orders for {query}.",
            "evidence": [_evidence("order", row["orderId"], f"Rank {row['rank']}") for row in matches[:5]],
        }

    def tool_search_items(self, query):
        query = str(query or "").strip().casefold()
        if not query:
            raise RequestError("INVALID_QUERY", "Search text is required")
        d = self.dispatch(None)
        matches = [
            {"itemId": key, "itemName": d.item_name(key), "type": row.get("Type", "Part")}
            for key, row in d.products.items()
            if query in f"{key} {row.get('Name', '')} {row.get('DisplayName', '')}".casefold()
        ]
        matches = sorted(matches, key=lambda row: row["itemId"])[:10]
        return {
            "ok": True, "matches": matches,
            "_summary": f"Found {len(matches)} matching items for {query}.",
            "evidence": [_evidence("item", row["itemId"], row["itemName"]) for row in matches[:5]],
        }
