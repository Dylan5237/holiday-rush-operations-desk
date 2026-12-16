"""Deterministic composition for the Operations Partner experience.

This module is additive. It reuses the existing dispatch, policy, supplier and
weather engines; it does not add agent tools and it never writes business data.
"""

from datetime import date, datetime, timezone

from .data import PICK_DAY, RequestError, label
from .joint import allocate_events
from .policies import compare, load_maximum_plans
from .tools import DeskTools, WEATHER_LABELS, receipt_unit


HOLD_LOT = "258f96f8-0007-4008-9ec4-00623a2778ea"
WEATHER_MODES = ("demo", "recorded", "live")
POLICY_IDS = {"promise", "smaller", "maximum", "protected"}
DECISION_IDS = {"candy-canes", "gingerbread-hold", "policy"}
ARTIFACT_KINDS = {"standup-brief", "chase-message", "hold-notice", "customer-impact", "policy-memo"}
SCENARIO_LIMIT = 6


def _rate(row):
    delivered = int(row.get("onTime") or 0) + int(row.get("late") or 0)
    return round(100 * int(row.get("onTime") or 0) / delivered, 1) if delivered else 0.0


def _pick_day(value):
    if isinstance(value, date):
        return value
    if value in (None, ""):
        return PICK_DAY
    try:
        return date.fromisoformat(str(value))
    except ValueError as error:
        raise RequestError("INVALID_DATE", "pickDay must be YYYY-MM-DD") from error


def _weather_mode(value):
    mode = str(value or "demo").strip().lower()
    if mode not in WEATHER_MODES:
        raise RequestError("INVALID_WEATHER_MODE", "weatherMode must be demo, recorded or live")
    return mode


def _day_label(pick):
    return f"{pick.strftime('%A, %B')} {pick.day}"


def _order_brief(row):
    return {
        "orderId": row["orderId"],
        "rank": row["rank"],
        "customerName": row["customerName"],
        "committedShipDate": row["committedShipDate"],
        "remainingBaskets": row["remainingBaskets"],
    }


def _dedupe(items):
    seen, result = set(), []
    for item in items:
        key = (item.get("type"), item.get("id"))
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result


def _possessive(name):
    return f"{name}'" if str(name).endswith("s") else f"{name}'s"


def _line_detail(dispatch, line):
    inbound = dispatch.inbound.get(line["shipmentLineId"])
    shipment = dispatch.shipments.get(line["shipmentId"]) if inbound else None
    carrier = dispatch.carriers.get(shipment.get("CarrierID"), {}) if shipment else {}
    return {
        **line,
        "itemName": dispatch.item_name(line["itemId"]),
        "purchaseOrderId": inbound.get("OrderId") if inbound else None,
        "committedDate": ((shipment.get("CommittedDeliveryDate") or "")[:10] or None) if shipment else None,
        "requestedDate": ((shipment.get("RequestedDeliveryDate") or "")[:10] or None) if shipment else None,
        "carrierName": label(carrier, shipment.get("CarrierID")) if shipment else None,
        "shipmentStatus": shipment.get("Status") if shipment else None,
    }


def _recommend_line(chase, rates):
    candidates = list(chase.get("priorities") or [])
    if not candidates:
        raise RequestError("NO_CHASE_CANDIDATE", "No in-transit line maps to the blocked orders", 409)
    past_eta = [row for row in candidates if row.get("etaPastSnapshot")]
    pool = past_eta or candidates
    pool.sort(key=lambda row: (
        -int(row.get("unlockableOrders") or 0),
        -float(rates.get(row.get("supplierId"), 0)),
        str(row.get("eta") or "9999"),
        int(row.get("earliestRank") or 9999),
        -int(row.get("quantity") or 0),
    ))
    return pool[0], candidates


def _receipt_tradeoff(dispatch, line, pick_day, lot, shortfall):
    target = line["targetOrderId"]
    from datetime import timedelta
    expiry = pick_day + timedelta(days=31)
    receipt = dispatch.receipt(target, line["shipmentLineId"], line["itemId"], pick_day, expiry)
    target_row = dispatch.order_row(target, dispatch.baseline, dispatch.baseline_shortages)

    def scenario(label, quantity, compare_quantity):
        result = dispatch.simulate(target, receipt, quantity, compare_quantity)
        return {
            "label": label,
            "quantity": quantity,
            "comparedWith": compare_quantity,
            "ready": result["summary"]["simulatedReady"],
            "entered": [_order_brief(row) for row in result["enteredOrders"]],
            "displaced": [_order_brief(row) for row in result["displacedOrders"]],
            "note": (
                f"{len(result['enteredOrders'])} newly covered, {len(result['displacedOrders'])} displaced. "
                f"{result['summary']['blocked']} still blocked."
            ),
        }

    one = scenario("1 unit arrives", 1, 0)
    two = scenario("2 units arrive", 2, 1)
    full = scenario(f"Full {line['quantity']}-unit line", int(line["quantity"]), 0)
    minimum = None
    # Above the total material gap the allocator sees no additional demand for this item.
    ask = min(int(line["quantity"]), shortfall)
    for quantity in range(1, ask + 1):
        ready, _ = dispatch.allocate(dispatch.supply(receipt, quantity))
        if len(ready) == len(dispatch.ids):
            minimum = quantity
            break
    recommended = minimum or ask
    preview = None
    if lot["eligibility"] == "ELIGIBLE_BACKUP":
        _, received, _, current = allocate_events(dispatch, receipt, recommended, lot)
        preview = {
            "lineId": receipt.line_id, "quantity": recommended,
            "availableDate": receipt.available.isoformat(), "expirationDate": receipt.expiry.isoformat(),
            "holdLotId": lot["lotId"], "receiptReady": len(received), "ready": len(current),
            "lost": [key for key in dispatch.ids if key in received and key not in current],
            "gained": [key for key in dispatch.ids if key in current and key not in received],
        }
    else:
        received, _ = dispatch.allocate(dispatch.supply(receipt, recommended))
    return {
        "target": _order_brief(target_row),
        "scenarios": [one, two, full],
        "minimumToClearAll": minimum,
        "recommendedQty": recommended,
        "recommendedReady": len(received),
        "withHold": preview,
        "fullReady": full["ready"],
        "blocked": len(dispatch.ids) - len(dispatch.baseline),
    }


def _supplier_context(api):
    report = api.suppliers.report("committed")
    rates = {row["supplierId"]: _rate(row) for row in report["suppliers"]}
    return report, rates


def _candy_decision(dispatch, chase, rates, receipt, shortfall):
    line, candidates = _recommend_line(chase, rates)
    line = _line_detail(dispatch, line)
    options = []
    for row in sorted(candidates, key=lambda item: (-int(item.get("unlockableOrders") or 0), str(item.get("eta") or "9999"))):
        detail = _line_detail(dispatch, row)
        options.append({
            "supplierId": detail["supplierId"],
            "supplierName": detail["supplierName"],
            "shipmentLineId": detail["shipmentLineId"],
            "shipmentId": detail["shipmentId"],
            "purchaseOrderId": detail["purchaseOrderId"],
            "quantity": detail["quantity"],
            "eta": (detail.get("eta") or "")[:10] or None,
            "etaPastSnapshot": detail["etaPastSnapshot"],
            "committedDate": detail["committedDate"],
            "requestedDate": detail["requestedDate"],
            "carrierName": detail["carrierName"],
            "unlockableOrders": detail["unlockableOrders"],
            "displacedOrders": detail["displacedOrders"],
            "minimumQualifiedQty": detail["minimumQualifiedQty"],
            "itemId": detail["itemId"],
            "itemName": detail["itemName"],
            "targetOrderId": detail["targetOrderId"],
            "otdRate": rates.get(detail["supplierId"], 0.0),
            "recommended": detail["shipmentLineId"] == line["shipmentLineId"],
        })
    options.sort(key=lambda row: (not row["recommended"], -row["otdRate"], row["eta"] or "9999", -row["quantity"]))
    past_pool = [row for row in options if row["etaPastSnapshot"]]
    same_supplier_future = [
        row for row in options
        if row["supplierId"] == line["supplierId"]
        and row["shipmentLineId"] != line["shipmentLineId"]
        and not row["etaPastSnapshot"]
    ]
    blocked = len(dispatch.ids) - len(dispatch.baseline)
    same_supplier_text = ""
    if same_supplier_future:
        specs = ", ".join(f"{row['quantity']} units ETA {row['eta']}" for row in same_supplier_future)
        same_supplier_text = (
            f" The other {line['supplierName']} lines ({specs}) share the same OTD "
            f"but are future-dated, so they sit outside the first pool."
        )
    full = receipt["scenarios"][-1]
    remaining = len(dispatch.ids) - full["ready"]
    effect = (
        f"With the full line, {len(full['entered'])} orders gain coverage, "
        f"{len(full['displaced'])} lose it and {remaining} remain blocked."
        if remaining else f"A full delivery covers all {blocked} blocked orders."
    )
    line_basis = (
        f"{len(past_pool)} of {len(options)} in-transit lines are already past ETA. "
        f"{effect} Within the past-ETA pool, rank by newly covered orders, supplier OTD, ETA, "
        f"order rank and quantity. {line['supplierName']} at "
        f"{rates.get(line['supplierId'], 0.0)}% OTD leads that pool; the {line['quantity']}-unit line is its only past-ETA line."
        + same_supplier_text
    )
    line_basis_short = (
        f"{len(past_pool)} of {len(options)} lines are past ETA; the {line['quantity']}-unit line is "
        f"the only past-ETA line from {line['supplierName']}. Other {line['supplierName']} lines share its OTD but are future-dated."
    )
    why = [
        f"{shortfall['itemName']}: {shortfall['demand']} demanded, "
        f"{shortfall['eligibleOnHand']} eligible, {shortfall['shortfall']} units short."
        if shortfall else f"{blocked} orders are blocked by {line['itemName']}.",
        effect,
        (
            f"The engine prefers lines already past ETA, then supplier OTD, ETA, order rank and quantity. "
            f"{line['supplierName']} at {rates.get(line['supplierId'], 0.0)}% OTD leads the past-ETA pool; "
            f"its {line['quantity']}-unit line is its only past-ETA line." + same_supplier_text
        ),
        f"The line is already past its ETA ({line.get('eta', '')[:10]}), so the question is not whether to chase, but what to ask for.",
    ]
    evidence = _dedupe([
        {"type": "shipment", "id": line["shipmentLineId"], "label": f"{line['supplierName']} line · {line['quantity']} units"},
        {"type": "supplier", "id": line["supplierId"], "label": line["supplierName"]},
        {"type": "item", "id": line["itemId"], "label": line["itemName"]},
        *[
            {"type": "order", "id": row["orderId"], "label": f"Rank {row['rank']} · {row['customerName']}"}
            for row in receipt["scenarios"][1]["entered"][:1] + receipt["scenarios"][1]["displaced"][:1]
        ],
    ])
    return {
        "id": "candy-canes",
        "priority": "now",
        "eyebrow": "Now",
        "title": "Chase the Candy Canes delivery" if remaining else "Clear the Candy Canes blockage",
        "subtitle": f"{blocked} orders · {shortfall['shortfall'] if shortfall else 0} units short · {len(candidates)} candidate lines",
        "recommendation": f"Chase {line['supplierName']} first.",
        "recommendationDetail": (
            f"The {line['quantity']}-unit line (ETA {line.get('eta', '')[:10]}) is the only "
            f"{line['supplierName']} line already past the snapshot ETA; its other lines are future-dated. "
            f"Ask for {receipt['recommendedQty']} eligible units by {dispatch.pick_day.isoformat()}. {effect}"
        ),
        "lineBasis": line_basis,
        "lineBasisShort": line_basis_short,
        "impact": [
            {"label": "Ready now", "value": len(dispatch.baseline)},
            {"label": "Blocked", "value": blocked},
            {"label": "Units short", "value": shortfall["shortfall"] if shortfall else 0},
            {"label": "Net ready gain", "value": full["ready"] - len(dispatch.baseline)},
        ],
        "why": why,
        "assumptions": chase.get("assumptions") or [],
        "options": options,
        "receipt": {
            **receipt,
            "recommendedLine": {
                "supplierName": line["supplierName"],
                "shipmentLineId": line["shipmentLineId"],
                "purchaseOrderId": line["purchaseOrderId"],
                "quantity": line["quantity"],
                "eta": (line.get("eta") or "")[:10] or None,
            },
        },
        "line": line,
        "focus": {
            "type": "shipment",
            "id": line["shipmentLineId"],
            "label": f"{line['supplierName']} · {line['quantity']} units · ETA {line.get('eta', '')[:10]}",
        },
        "evidence": evidence,
        "artifacts": ["chase-message", "customer-impact"],
        "ask": [
            "Which supplier should we chase first, and which orders does it unlock?",
            "Can a 25-unit receipt clear our earliest blocked order?",
            "What happens if only 2 units arrive?",
        ],
    }


def _hold_decision(hold):
    lot = hold["lot"]
    summary = hold["summary"]
    blocked = hold["blockedOrders"][0] if hold["blockedOrders"] else None
    why = [
        f"If inspection holds {lot['quantity']} units of {lot['itemName']}, {summary['eligibleQtyRemoved']} eligible units would leave allocation.",
        f"{summary['reassignedCount']} orders would move to other eligible lots; {summary['blockedCount']} order would become blocked.",
        f"The lot expires {lot['expirationDate']}; a quality hold would be a decision, not a stock write. No confirmed defect is recorded.",
    ]
    if blocked:
        why.append(f"Rank {blocked['rank']} ({blocked['customerName']}) is the order that would lose coverage if a hold is confirmed.")
    return {
        "id": "gingerbread-hold",
        "priority": "next",
        "eyebrow": "Next",
        "title": "Inspect the gingerbread lot",
        "subtitle": (
            f"{lot['quantity']} units · if held: {summary['reassignedCount']} orders would reassign · "
            f"{summary['blockedCount']} would be blocked"
        ),
        "recommendation": "Complete the quality inspection; prepare a conditional hold plan.",
        "recommendationDetail": (
            f"No quality defect is confirmed. Outdoor humidity is an advisory trigger only. "
            f"If inspection decides to hold, the read-only simulation would move {summary['reassignedCount']} orders "
            f"to other eligible lots and leave rank {blocked['rank']} ({blocked['customerName']}) without coverage; "
            f"prepare the customer-service follow-up. No hold is executed."
            if blocked else
            f"No quality defect is confirmed. Outdoor humidity is an advisory trigger only. "
            f"If inspection decides to hold, the read-only simulation would reassign {summary['reassignedCount']} orders. "
            f"No hold is executed."
        ),
        "impact": [
            {"label": "Ready before", "value": summary["baselineReady"]},
            {"label": "Ready after", "value": summary["simulatedReady"]},
            {"label": "Reassigned", "value": summary["reassignedCount"]},
            {"label": "Blocked", "value": summary["blockedCount"]},
        ],
        "why": why,
        "lot": lot,
        "summary": summary,
        "focus": {
            "type": "lot",
            "id": lot["lotId"],
            "label": f"{lot['itemName']} · {lot['quantity']} units · expires {lot['expirationDate']}",
        },
        "evidence": _dedupe([
            {"type": "lot", "id": lot["lotId"], "label": f"{lot['itemName']} · {lot['quantity']} units"},
            *([
                {"type": "order", "id": blocked["orderId"], "label": f"Rank {blocked['rank']} · {blocked['customerName']}"}
            ] if blocked else []),
        ]),
        "artifacts": ["hold-notice"],
        "ask": [
            "Which orders are affected if we hold this lot?",
            "What is the single most important action for Monday?",
        ],
    }


def _order_ref(dispatch, order_id):
    row = dispatch.order_by_id[order_id]
    customer = row["CustomerId"]
    return {
        "orderId": order_id,
        "rank": dispatch.rank[order_id],
        "customerName": label(dispatch.customers.get(customer, {}), customer),
        "committedShipDate": row["CommittedShipDate"][:10],
    }


def _order_refs(dispatch, order_ids):
    return [_order_ref(dispatch, order_id) for order_id in order_ids]


def _policy_decision(plans, dispatch):
    rows = []
    names = {"promise": "Promise-date", "smaller": "Smaller-first", "maximum": "Maximum", "protected": "Protected promise"}
    for key in ("promise", "smaller", "maximum", "protected"):
        plan = plans["plans"].get(key)
        if not plan:
            continue
        rows.append({
            "id": key,
            "name": names[key],
            "ready": plan["ready"],
            "deltaReady": plan["deltaReady"],
            "entered": plan["entered"],
            "displaced": plan["displaced"],
            "overdueDisplaced": plan["overdueDisplaced"],
            "enteredOrders": _order_refs(dispatch, plan.get("enteredOrderIds") or []),
            "displacedOrders": _order_refs(dispatch, plan.get("displacedOrderIds") or []),
            "recommended": key == plans["recommendation"]["keep"],
        })
    recommended = plans["plans"][plans["recommendation"]["keep"]]
    protected = plans["plans"].get("protected")
    why = [
        f"Promise-date keeps {recommended['ready']} ready with {recommended['overdueDisplaced']} overdue promises displaced.",
        f"Smaller-first reaches {plans['plans']['smaller']['ready']} but enters {plans['plans']['smaller']['entered']} and displaces {plans['plans']['smaller']['displaced']} orders.",
    ]
    if protected:
        why.append(
            f"Protected promise reaches {protected['ready']} with {protected['overdueDisplaced']} overdue displaced; "
            f"the unprotected maximum reaches {plans['plans']['maximum']['ready']} with {plans['plans']['maximum']['overdueDisplaced']}."
        )
    return {
        "id": "policy",
        "priority": "watch",
        "eyebrow": "Watch",
        "title": "Keep the promise-date policy",
        "subtitle": f"{recommended['ready']} ready · {recommended['overdueDisplaced']} overdue displaced",
        "recommendation": "Keep promise-date. Use Protected Promise only if a count-first push is required.",
        "recommendationDetail": plans["recommendation"]["reason"],
        "impact": [
            {"label": "Promise-date", "value": recommended["ready"]},
            {"label": "Protected", "value": protected["ready"] if protected else "n/a"},
            {"label": "Maximum", "value": plans["plans"]["maximum"]["ready"]},
            {"label": "Overdue displaced", "value": recommended["overdueDisplaced"]},
        ],
        "why": why,
        "options": rows,
        "focus": {"type": "policy", "id": "promise", "label": "Promise-date policy"},
        "evidence": [
            {"type": "policy", "id": "policy-promise", "label": "Promise-date plan"},
            *([
                {"type": "policy", "id": "policy-protected", "label": "Protected promise plan"}
            ] if protected else []),
        ],
        "artifacts": ["policy-memo", "standup-brief"],
        "ask": [
            "Would smaller-orders-first improve fulfillment without hurting overdue promises?",
            "What is the single most important action for Monday?",
        ],
    }


def _humidity_watch(weather):
    state_text = {
        "high": "Two consecutive readings at or above 85% RH within the freshness window.",
        "awaitingSecondObservation": "One high reading; the rule is waiting for a second observation.",
        "belowThreshold": "Readings are below the 85% RH threshold.",
        "stale": "The source has fallen outside the freshness window.",
        "missing": "No fresh observation is available.",
    }.get(weather.get("state"), f"State: {weather.get('state')}.")
    state_label = {
        "high": "High signal",
        "awaitingSecondObservation": "Awaiting second",
        "belowThreshold": "Below threshold",
        "stale": "Stale source",
        "missing": "Missing reading",
    }.get(weather.get("state"), weather.get("state") or "Watch")
    mode_label = WEATHER_LABELS.get(weather.get("mode")) or weather.get("mode") or "Weather"
    latest = (weather.get("observations") or [{}])[-1]
    detail = f"{mode_label}: {state_text}"
    if latest.get("humidity") is not None:
        detail += f" Latest reading: {latest['humidity']}% RH at {latest.get('observedAt')}."
    if weather.get("issueId"):
        detail += f" Linked SCO inspection issue: {weather['issueId']}."
    else:
        detail += " No native SCO issue is linked in this environment; the signal remains an advisory inspection trigger."
    return {
        "id": "humidity",
        "title": "Outdoor humidity signal",
        "status": weather.get("state"),
        "statusLabel": state_label,
        "modeLabel": mode_label,
        "summary": (
            f"{latest['humidity']}% RH · {state_label}" if latest.get("humidity") is not None else state_label
        ),
        "detail": detail,
        "outdoorOnly": True,
        "evidence": ([{"type": "issue", "id": weather["issueId"], "label": "SCO inspection issue"}]
                     if weather.get("issueId") else []),
    }


def _inbound_watch(otd_report):
    overall = otd_report["overall"]
    detail = (
        f"{overall['etaPastSnapshot']} in-transit shipments are already past their ETA at the snapshot. "
        f"Supplier OTD is {_rate(overall)}% against committed dates "
        f"({overall['onTime']} of {overall['onTime'] + overall['late']} delivered shipments on time)."
    )
    return {
        "id": "inbound-reliability",
        "title": "Inbound reliability",
        "status": "watch",
        "statusLabel": "Supplier OTD",
        "summary": f"{overall['etaPastSnapshot']} shipments past ETA · {_rate(overall)}% OTD",
        "detail": detail,
        "evidence": [],
    }


def _policy_sensitivity(dispatch, maximum_plans):
    rows = []
    for quantity in (0, 25, 50):
        plans = compare(dispatch, quantity, maximum_plans)
        promise = plans["plans"]["promise"]
        smaller = plans["plans"]["smaller"]
        rows.append({
            "extraUnits": quantity,
            "promiseReady": promise["ready"],
            "smallerReady": smaller["ready"],
            "smallerEntered": smaller["entered"],
            "smallerDisplaced": smaller["displaced"],
            "smallerOverdueDisplaced": smaller["overdueDisplaced"],
            "protectedReady": plans["plans"].get("protected", {}).get("ready"),
            "maximumReady": plans["plans"].get("maximum", {}).get("ready"),
            "precomputed": "protected" in plans["plans"] and "maximum" in plans["plans"],
        })
    return rows


def _artifact_catalog(receipt, line, shortfall_units):
    ask_qty = receipt.get("minimumToClearAll") or shortfall_units
    return [
        {
            "kind": "standup-brief",
            "title": "Standup brief",
            "description": "Three sentences for the floor huddle, with the decisions you need back.",
        },
        {
            "kind": "chase-message",
            "title": "Supplier chase message",
            "description": f"Draft to {line['supplierName']} with the PO, quantity, ETA and the {ask_qty}-unit ask.",
        },
        {
            "kind": "hold-notice",
            "title": "Conditional hold notice",
            "description": "Inspection checklist and prepared hold/reassignment plan; not executed.",
        },
        {
            "kind": "customer-impact",
            "title": "Customer-impact list",
            "description": "The blocked orders, ranked by promise date, for customer service.",
        },
        {
            "kind": "policy-memo",
            "title": "Policy memo",
            "description": "Promise-date versus count-first plans, with entered and displaced orders.",
        },
    ]


def build_today(api, pick_day=None, weather_mode="demo"):
    pick = _pick_day(pick_day)
    mode = _weather_mode(weather_mode)
    dispatch = api.dispatch_for({"pickDay": pick.isoformat()})
    overview = dispatch.overview()
    tools = DeskTools(api)
    chase = tools.tool_rank_chase_priorities(pickDay=pick.isoformat(), limit=10)
    otd_report, rates = _supplier_context(api)
    plans = compare(dispatch, 0, load_maximum_plans())
    policy = _policy_decision(plans, dispatch)
    policy["sensitivity"] = _policy_sensitivity(dispatch, load_maximum_plans())
    hold = dispatch.simulate_lot_hold(HOLD_LOT)
    weather = api.weather.view(mode)
    line, candidates = _recommend_line(chase, rates)
    bottleneck = next(row for row in overview["bottlenecks"] if row["itemId"] == line["itemId"])
    receipt = _receipt_tradeoff(dispatch, line, pick, hold["lot"], bottleneck["shortfall"])
    candy = _candy_decision(dispatch, chase, rates, receipt, bottleneck)
    summary = overview["summary"]
    past_eta = len([row for row in candidates if row.get("etaPastSnapshot")])
    situation = {
        "due": summary["dueOrders"],
        "ready": summary["baselineReady"],
        "blocked": summary["blocked"],
        "baskets": summary["totalBaskets"],
        "bottleneck": bottleneck,
        "bottlenecks": overview["bottlenecks"],
        "pastEtaLines": past_eta,
        "headline": (
            f"{summary['blocked']} of {summary['dueOrders']} orders are blocked across "
            f"{len(overview['bottlenecks'])} shortages. {summary['dueOrders'] - receipt['fullReady']} "
            f"remain blocked even if the full {candy['line']['itemName']} line arrives."
            if receipt["minimumToClearAll"] is None else
            f"{summary['blocked']} of {summary['dueOrders']} orders are blocked by "
            f"{bottleneck['itemName'] if bottleneck else 'one item'}. "
            f"{past_eta} lines are past ETA. Any one could clear the shortage if it arrives in time."
            if bottleneck and past_eta else
            f"{summary['baselineReady']} of {summary['dueOrders']} orders are ready; "
            f"{summary['blocked']} are blocked."
        ),
        "stats": [
            {"label": "Ready", "value": summary["baselineReady"], "tone": "ready"},
            {"label": "Blocked", "value": summary["blocked"], "tone": "risk"},
            {"label": "Units short", "value": bottleneck["shortfall"] if bottleneck else 0, "tone": "warn"},
            {"label": "Inbound OTD", "value": f"{_rate(otd_report['overall'])}%", "tone": "neutral"},
        ],
    }
    decisions = [candy, _hold_decision(hold), policy]
    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "readOnly": True,
        "context": dispatch.context(),
        "scenario": {
            "pickDay": pick.isoformat(),
            "weatherMode": mode,
            "humidityLabel": WEATHER_LABELS.get(mode, mode),
        },
        "greeting": {"name": "Sam", "dayLabel": _day_label(pick)},
        "situation": situation,
        "decisions": decisions,
        "watch": [_humidity_watch(weather), _inbound_watch(otd_report)],
        "artifacts": _artifact_catalog(receipt, line, bottleneck["shortfall"] if bottleneck else 0),
        "partner": {
            "suggestions": [
                "Which supplier should we chase first, and which orders does it unlock?",
                "Can a 25-unit receipt clear our earliest blocked order?",
                "Would smaller-orders-first improve fulfillment without hurting overdue promises?",
                "Which soft-goods lots are exposed if humidity stays high?",
                "What is the single most important action for Monday?",
            ],
        },
    }


def _markdown(title, sections):
    lines = [f"# {title}", ""]
    for section in sections:
        lines += [f"## {section['heading']}", ""]
        for block in section["blocks"]:
            kind = block["type"]
            if kind == "p":
                lines += [block["text"], ""]
            elif kind == "ul":
                lines += [f"- {item}" for item in block["items"]] + [""]
            elif kind == "ol":
                lines += [f"{index}. {item}" for index, item in enumerate(block["items"], 1)] + [""]
            elif kind == "table":
                lines.append("| " + " | ".join(block["headers"]) + " |")
                lines.append("| " + " | ".join("---" for _ in block["headers"]) + " |")
                for row in block["rows"]:
                    cells = [str(cell).replace("|", "\\|") for cell in row]
                    lines.append("| " + " | ".join(cells) + " |")
                lines.append("")
            elif kind == "note":
                lines += [f"> {block['text']}", ""]
    return "\n".join(lines).strip() + "\n"


def _artifact(kind, title, filename, sections, sources, context, scenario=None, params=None):
    return {
        "kind": kind,
        "title": title,
        "filename": filename,
        "format": "markdown",
        "body": _markdown(title, sections),
        "sections": sections,
        "sources": _dedupe(sources),
        "readOnly": True,
        "context": context,
        "scenario": scenario or {},
        "params": params or {},
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def build_artifact(api, kind, params=None, pick_day=None, weather_mode="demo"):
    if kind == "joint-plan":
        from .joint_explain import artifact
        return artifact(api, params, _pick_day(pick_day).isoformat(), _weather_mode(weather_mode))
    kind = str(kind or "").strip()
    if kind not in ARTIFACT_KINDS:
        raise RequestError("INVALID_ARTIFACT", "Choose a supported artifact kind")
    params = params if isinstance(params, dict) else {}
    today = build_today(api, pick_day, weather_mode)
    context = today["context"]
    pick = context["pickDay"]
    candy = today["decisions"][0]
    hold = today["decisions"][1]
    policy = today["decisions"][2]
    line = dict(candy["line"])
    requested_line = params.get("lineId")
    line_sources = candy["evidence"]
    if requested_line:
        match = next((row for row in candy["options"] if row["shipmentLineId"] == requested_line), None)
        if match is None:
            raise RequestError("UNKNOWN_SHIPMENT_LINE", "The selected line is not a chase candidate", 404)
        line = {**line, **match}
        line_sources = _dedupe([
            {"type": "shipment", "id": line["shipmentLineId"], "label": f"{line['supplierName']} line · {line['quantity']} units"},
            {"type": "supplier", "id": line["supplierId"], "label": line["supplierName"]},
            {"type": "item", "id": line["itemId"], "label": line["itemName"]},
            *[item for item in candy["evidence"] if item["type"] == "order"],
        ])
    if kind in ("standup-brief", "chase-message"):
        po = line.get("purchaseOrderId") or line["shipmentId"]
        eta = (line.get("eta") or "")[:10] or "the recorded ETA"
        committed = line.get("committedDate") or "the committed date"
        shortfall_units = today["situation"]["bottleneck"]["shortfall"] if today["situation"]["bottleneck"] else 0
        default_qty = min(shortfall_units or int(line["quantity"]), int(line["quantity"]))
        raw_qty = params.get("askQty")
        if raw_qty in (None, ""):
            ask_qty = default_qty
        else:
            if isinstance(raw_qty, bool) or (isinstance(raw_qty, float) and not raw_qty.is_integer()):
                raise RequestError("INVALID_QUANTITY", "askQty must be a whole number")
            try:
                ask_qty = int(raw_qty)
            except (TypeError, ValueError) as error:
                raise RequestError("INVALID_QUANTITY", "askQty must be a whole number") from error
            if ask_qty <= 0 or ask_qty > int(line["quantity"]):
                raise RequestError("INVALID_QUANTITY", f"askQty must be between 1 and {int(line['quantity'])}")
        raw_available = params.get("availableDate")
        if raw_available in (None, ""):
            available_date = date.fromisoformat(pick)
        else:
            try:
                available_date = date.fromisoformat(str(raw_available))
            except ValueError as error:
                raise RequestError("INVALID_DATE", "availableDate must be YYYY-MM-DD") from error
        timing = f"on {available_date.isoformat()}"
        requested = f"{ask_qty} unit" if ask_qty == 1 else f"{ask_qty} units"
        params = {"lineId": line["shipmentLineId"], "askQty": ask_qty, "availableDate": available_date.isoformat()}
        threshold = candy["receipt"]["minimumToClearAll"]
        coverage = (
            f"Clearing all {today['situation']['blocked']} blocked orders requires {threshold} eligible units by {pick}."
            if threshold is not None else
            f"Even the full line by {pick} would leave "
            f"{today['situation']['due'] - candy['receipt']['fullReady']} orders blocked."
        )

    if kind == "standup-brief":
        hold_blocked = hold["evidence"][1] if len(hold["evidence"]) > 1 else None
        sections = [
            {"heading": "The situation", "blocks": [{"type": "ul", "items": [
                f"{today['situation']['due']} orders due; {today['situation']['ready']} ready; {today['situation']['blocked']} blocked.",
                *[f"{gap['itemName']}: {gap['eligibleOnHand']} eligible vs {gap['demand']} demanded "
                  f"({gap['shortfall']} short)." for gap in today["situation"]["bottlenecks"]],
                f"Supplier OTD: {today['situation']['stats'][3]['value']} against committed dates.",
            ]}]},
            {"heading": "What I am doing", "blocks": [{"type": "ol", "items": [
                f"Follow up with {line['supplierName']} on the {line['quantity']}-unit line. "
                f"Request {requested} for {available_date.isoformat()}. {coverage}",
                hold["recommendationDetail"],
                policy["recommendationDetail"],
            ]}]},
            {"heading": "What I need back", "blocks": [{"type": "ul", "items": [
                f"Procurement: confirm {_possessive(line['supplierName'])} delivery time for PO {line.get('purchaseOrderId') or line['shipmentId']}.",
                "Quality: complete the gingerbread lot inspection by 08:30; if a defect is confirmed, use the prepared conditional hold and reassignment plan.",
                f"Customer service: follow up on {hold_blocked['label'] if hold_blocked else 'the order that loses coverage'} if the hold proceeds.",
            ]}]},
            {"heading": "Boundary", "blocks": [{"type": "note", "text": (
                "Generated from the pinned December 11 snapshot and read-only simulations. "
                "No business data was changed and nothing was sent."
            )}]},
        ]
        return _artifact(kind, f"Standup brief — {today['greeting']['dayLabel']}",
                         f"holiday-rush-standup-{pick}.md", sections,
                         line_sources + hold["evidence"] + policy["evidence"], context,
                         today["scenario"], params)

    if kind == "chase-message":
        balance = int(line["quantity"]) - ask_qty
        remaining = "the last unit" if balance == 1 else f"the remaining {balance} units"
        remainder = f" When can we expect {remaining}?" if balance else ""
        sections = [
            {"heading": "Message", "blocks": [
                {"type": "p", "text": f"To: {line['supplierName']}"},
                {"type": "p", "text": f"Subject: Delivery follow-up for PO {po} — {requested} of {line['itemName']} needed {timing}"},
                {"type": "p", "text": (
                    f"Hello {line['supplierName']} team, I am following up on PO {po} / shipment {line['shipmentId']}, "
                    f"committed for {committed}. The line is still showing in transit with ETA {eta}."
                )},
                {"type": "p", "text": (
                    f"Can you deliver {requested} of {line['itemName']} {timing}? "
                    f"Please confirm the arrival time and lot expiry date.{remainder}"
                )},
                {"type": "p", "text": (
                    "If you can only make a partial delivery, please let us know how many units can arrive and when."
                )},
            ]},
            {"heading": "Line facts", "blocks": [{"type": "table", "headers": ["Field", "Value"], "rows": [
                ["Supplier", line["supplierName"]],
                ["PO", po],
                ["Shipment", line["shipmentId"]],
                ["Shipment line", line["shipmentLineId"]],
                ["Line quantity", f"{line['quantity']} units"],
                ["Ask quantity", requested],
                ["Requested arrival", available_date.isoformat()],
                ["ETA", eta],
                ["Committed", committed],
                ["Carrier", line.get("carrierName") or "not recorded"],
                ["Internal coverage check", coverage],
                ["Full line potential", f"{line['unlockableOrders']} newly covered, {line['displacedOrders']} displaced"],
            ]}]},
            {"heading": "Boundary", "blocks": [{"type": "note", "text": (
                "Draft generated from the pinned December 11 snapshot. Read-only simulation; "
                "the receipt is not recorded and the message was not sent."
            )}]},
        ]
        return _artifact(kind, f"Supplier chase — {line['supplierName']}",
                         f"holiday-rush-chase-{pick}.md", sections, line_sources, context,
                         today["scenario"], params)

    if kind == "hold-notice":
        lot = hold["lot"]
        blocked = hold["evidence"][1] if len(hold["evidence"]) > 1 else None
        sections = [
            {"heading": "Conditional instruction", "blocks": [{"type": "p", "text": (
                f"Inspect the lot first. If a quality defect is confirmed, place a quality hold on "
                f"{lot['quantity']} units of {lot['itemName']} (lot {lot['lotId']}, expires {lot['expirationDate']}). "
                f"Do not pick from this lot until quality releases it. This draft does not execute a hold."
            )}]},
            {"heading": "Impact if held", "blocks": [{"type": "ul", "items": [
                f"Ready orders would move from {hold['impact'][0]['value']} to {hold['impact'][1]['value']}.",
                f"{hold['impact'][2]['value']} orders would reassign to other eligible lots.",
                f"{hold['impact'][3]['value']} order would become blocked: {blocked['label'] if blocked else 'see the workbench'}.",
            ]}]},
            {"heading": "What to do", "blocks": [{"type": "ol", "items": [
                "Complete the physical quality inspection and record the result.",
                "Only if a defect is confirmed, hold the physical lot and mark it unavailable to picking.",
                "Use the read-only reassignment plan for affected orders; notify customer service about the order that would lose coverage.",
            ]}]},
            {"heading": "Boundary", "blocks": [{"type": "note", "text": (
                "Prepared from the pinned December 11 snapshot. Prepared draft only. No confirmed lot defect is recorded; "
                "outdoor humidity is advisory. Native SCO stock is unchanged and no hold has been executed."
            )}]},
        ]
        return _artifact(kind, "Conditional gingerbread lot hold notice (draft)",
                         f"holiday-rush-hold-{pick}.md", sections, hold["evidence"], context,
                         today["scenario"], params)

    if kind == "customer-impact":
        dispatch = api.dispatch_for({"pickDay": pick})
        rows = []
        for order in dispatch.overview()["orders"]:
            if order["ready"]:
                continue
            shortage = "; ".join(f"{row['itemName']} {row['quantity']}" for row in order["shortages"])
            rows.append([order["rank"], order["orderId"], order["customerName"], order["committedShipDate"],
                         order["remainingBaskets"], shortage])
        sections = [
            {"heading": "Blocked orders", "blocks": [{"type": "table",
                "headers": ["Rank", "Order", "Customer", "Commit", "Baskets", "Shortage"],
                "rows": rows}]},
            {"heading": "How to use this", "blocks": [{"type": "ul", "items": [
                "Call the earliest promise dates first; rank is the allocation order, not a value judgment.",
                "Use the order ID when checking the workbench or the WMS.",
                "If a receipt is confirmed, re-run the receipt scenario before promising a new date.",
            ]}]},
            {"heading": "Boundary", "blocks": [{"type": "note", "text": (
                "Generated from the pinned December 11 snapshot. Read-only; no order or customer record was changed."
            )}]},
        ]
        return _artifact(kind, "Customer-impact list — blocked orders",
                         f"holiday-rush-customer-impact-{pick}.md", sections,
                         [{"type": "order", "id": row[1], "label": f"Rank {row[0]} · {row[2]}"} for row in rows], context,
                         today["scenario"], params)

    sections = [
        {"heading": "Recommendation", "blocks": [{"type": "p", "text": policy["recommendationDetail"]}]},
        {"heading": "Plan comparison", "blocks": [{"type": "table",
            "headers": ["Plan", "Ready", "Net ready", "Entered", "Displaced", "Overdue displaced"],
            "rows": [[row["name"], row["ready"], row["deltaReady"], row["entered"], row["displaced"],
                      row["overdueDisplaced"]] for row in policy["options"]]}]},
        {"heading": "Why it matters", "blocks": [{"type": "ul", "items": policy["why"]}]},
        {"heading": "Boundary", "blocks": [{"type": "note", "text": (
            "Policy plans are precomputed read-only comparisons over the same pinned snapshot; "
            "the application never switches the plan automatically."
        )}]},
    ]
    return _artifact(kind, "Policy memo — promise-date vs count-first",
                     f"holiday-rush-policy-{pick}.md", sections, policy["evidence"], context,
                     today["scenario"], params)


def focus_context(api, focus, pick_day=None):
    if not isinstance(focus, dict):
        return None
    focus_type = str(focus.get("type") or "").strip()
    identifier = str(focus.get("id") or "").strip()
    if not focus_type or not identifier:
        return None
    pick = _pick_day(pick_day)
    dispatch = api.dispatch_for({"pickDay": pick.isoformat()})
    if focus_type == "order":
        report = dispatch.order(identifier)
        row = report["order"]
        label_text = f"orderId {identifier}, rank {row['rank']} ({row['customerName']}, commit {row['committedShipDate']})"
    elif focus_type == "shipment":
        inbound = dispatch.inbound.get(identifier)
        if inbound is None:
            raise RequestError("UNKNOWN_SHIPMENT_LINE", "Shipment line was not found", 404)
        shipment = dispatch.shipments.get(inbound["ShipmentId"], {})
        supplier = dispatch.suppliers.get(shipment.get("SupplierId"), {})
        item = inbound["ProductId"]
        label_text = (
            f"shipment line {identifier} ({label(supplier, shipment.get('SupplierId'))}, "
            f"{item}, {inbound.get('Quantity')} {receipt_unit(item)}s on the entire line, "
            f"ETA {(shipment.get('ETA') or '')[:10]})"
        )
    elif focus_type == "lot":
        lot = dispatch.lot_details(identifier)
        label_text = f"lot {identifier} ({lot['itemId']} {lot['itemName']}, {lot['quantity']} units, expires {lot['expirationDate']})"
    elif focus_type == "policy":
        if identifier not in POLICY_IDS:
            raise RequestError("UNKNOWN_POLICY", "Policy plan was not found", 404)
        label_text = f"the {identifier} policy plan"
    elif focus_type == "supplier":
        supplier = dispatch.suppliers.get(identifier)
        if supplier is None:
            raise RequestError("UNKNOWN_SUPPLIER", "Supplier was not found", 404)
        label_text = f"supplier {label(supplier, identifier)}"
    elif focus_type == "decision":
        if identifier not in DECISION_IDS:
            raise RequestError("UNKNOWN_DECISION", "Decision was not found", 404)
        label_text = f"the {identifier} decision"
    else:
        raise RequestError("INVALID_FOCUS", "focus.type must be order, shipment, lot, supplier, policy or decision")
    scenario = focus.get("scenario")
    scenario_text = ""
    if isinstance(scenario, str) and scenario.strip():
        if len(scenario) > 300:
            raise RequestError("INVALID_FOCUS", "focus.scenario must be 300 characters or fewer")
        scenario_text = " " + scenario.strip()
    return {
        "type": focus_type,
        "id": identifier,
        "label": label_text,
        "contextLine": (
            f"Selected {label_text}."
            + scenario_text
        ),
    }


def partner_ask(api, question, pick_day=None, weather_mode="demo", session_id=None, focus=None, client=None):
    pick = _pick_day(pick_day)
    mode = _weather_mode(weather_mode)
    if isinstance(focus, dict) and focus.get("type") == "joint":
        from .joint_explain import answer
        return answer(api, question, pick.isoformat(), mode, focus, client)
    focus_info = focus_context(api, focus, pick)
    service = api.agent_service()
    from .agent import live_available
    if not live_available():
        return {
            "headline": "Live AI is not configured",
            "summary": (
                "The deterministic workspace is fully available. Configure a server-side model key "
                "to enable free-form contextual questions in this workspace."
            ),
            "actions": [],
            "metrics": [],
            "assumptions": [],
            "caveats": [
                "Recorded answers are not reused in this workspace; the decision, artifacts and simulations "
                "are computed by the deterministic engine."
            ],
            "confidence": "low",
            "mode": "disabled",
            "sessionId": None,
            "contextUsed": False,
            "scenario": {
                "pickDay": pick.isoformat(),
                "weatherMode": mode,
                "humidityLabel": WEATHER_LABELS.get(mode, mode),
            },
        }
    context_line = focus_info["contextLine"] if focus_info else None
    today = build_today(api, pick, mode)
    line = today["decisions"][0]["line"]
    candy = today["decisions"][0]
    prepared_line = (
        f"Prepared partner context: {today['situation']['headline']} "
        f"{candy['receipt']['scenarios'][-1]['note']} "
        f"Recommended: {line['supplierName']} {line['quantity']} (ETA {(line.get('eta') or '')[:10]}), the only "
        f"past-ETA {line['supplierName']} line; its other lines are future-dated. Rule: past-ETA first, then "
        f"unlockable orders, highest supplier OTD, ETA, rank, quantity. OTD is the first differentiator; "
        f"quantity is only the final tie-break. Treat this as prepared context, not as a tool result."
    )
    if focus_info and focus_info["type"] == "shipment":
        target = candy["receipt"]["target"]
        if any(opt["shipmentLineId"] == focus_info["id"] and opt["targetOrderId"] == target["orderId"]
               for opt in candy["options"]):
            context_line = (f"Earliest blocked orderId {target['orderId']} "
                            f"({target['customerName']}, rank {target['rank']}, commit {target['committedShipDate']}). "
                            + context_line)
    if not context_line:
        context_line = prepared_line
    return service.ask(
        question, pick.isoformat(), client,
        session_id=session_id, weather_mode=mode,
        focus=context_line,
        focus_lot_id=focus_info["id"] if focus_info and focus_info["type"] == "lot" else None,
    )
