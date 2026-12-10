"""Deterministic composition for the Operations Partner experience.

This module is additive. It reuses the existing dispatch, policy, supplier and
weather engines; it does not add agent tools and it never writes business data.
"""

from datetime import date, datetime, timezone

from .data import PICK_DAY, RequestError, label
from .policies import compare, load_maximum_plans
from .tools import DeskTools, WEATHER_LABELS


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


def _receipt_tradeoff(dispatch, line, pick_day):
    target = line["targetOrderId"]
    from datetime import timedelta
    expiry = pick_day + timedelta(days=31)
    receipt = dispatch.receipt(target, line["shipmentLineId"], line["itemId"], pick_day, expiry)
    target_row = dispatch.order_row(target, dispatch.baseline, dispatch.baseline_shortages)

    def scenario(label, quantity, compare_quantity, note):
        result = dispatch.simulate(target, receipt, quantity, compare_quantity)
        return {
            "label": label,
            "quantity": quantity,
            "comparedWith": compare_quantity,
            "ready": result["summary"]["simulatedReady"],
            "entered": [_order_brief(row) for row in result["enteredOrders"]],
            "displaced": [_order_brief(row) for row in result["displacedOrders"]],
            "note": note,
        }

    one = scenario("1 unit arrives", 1, 0, "Rank 98 becomes ready; no order leaves the queue.")
    two = scenario(
        "2 units arrive", 2, 1,
        "Rank 92 takes the slot from rank 98: the older promise wins, the newer promise leaves.",
    )
    full = scenario(
        f"Full {line['quantity']}-unit line", int(line["quantity"]), 0,
        f"All {int(line.get('unlockableOrders') or 0)} blocked orders become ready.",
    )
    minimum = None
    for quantity in range(1, int(line["quantity"]) + 1):
        ready, _ = dispatch.allocate(dispatch.supply(receipt, quantity))
        if len(ready) == len(dispatch.ids):
            minimum = quantity
            break
    return {
        "target": _order_brief(target_row),
        "scenarios": [one, two, full],
        "minimumToClearAll": minimum,
        "fullReady": full["ready"],
        "blocked": len(dispatch.ids) - len(dispatch.baseline),
    }


def _supplier_context(api):
    report = api.suppliers.report("committed")
    rates = {row["supplierId"]: _rate(row) for row in report["suppliers"]}
    return report, rates


def _candy_decision(dispatch, chase, rates, receipt):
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
            "minimumQualifiedQty": detail["minimumQualifiedQty"],
            "itemId": detail["itemId"],
            "itemName": detail["itemName"],
            "targetOrderId": detail["targetOrderId"],
            "otdRate": rates.get(detail["supplierId"], 0.0),
            "recommended": detail["shipmentLineId"] == line["shipmentLineId"],
        })
    options.sort(key=lambda row: (not row["recommended"], -row["otdRate"], row["eta"] or "9999", -row["quantity"]))
    rates_seen = [row["otdRate"] for row in options]
    other_rates = [value for value in rates_seen if value != rates.get(line["supplierId"])]
    rate_text = (
        f"{rates.get(line['supplierId'], 0.0)}% OTD"
        + (f" vs {min(other_rates)}-{max(other_rates)}% for the other candidates" if other_rates else "")
    )
    shortfall = next(
        (row for row in dispatch.overview()["bottlenecks"] if row["itemId"] == line["itemId"]),
        None,
    )
    blocked = len(dispatch.ids) - len(dispatch.baseline)
    why = [
        f"{shortfall['itemName']} is the only bottleneck: {shortfall['demand']} demanded, "
        f"{shortfall['eligibleOnHand']} eligible, {shortfall['shortfall']} units short."
        if shortfall else f"{blocked} orders are blocked by {line['itemName']}.",
        f"{len(candidates)} in-transit lines map to the blocked orders; each unlocks all {blocked}.",
        f"Impact is identical across the candidates, so supplier reliability breaks the tie: {line['supplierName']} at {rate_text}.",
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
        "title": "Clear the Candy Canes blockage",
        "subtitle": f"{blocked} orders · {shortfall['shortfall'] if shortfall else 0} units short · {len(candidates)} candidate lines",
        "recommendation": f"Chase {line['supplierName']} first.",
        "recommendationDetail": (
            f"The {line['quantity']}-unit line (ETA {line.get('eta', '')[:10]}) "
            f"unlocks all {blocked} blocked orders. {line['supplierName']} is at {rate_text}. "
            f"Ask for the full line, or at least {receipt['minimumToClearAll'] or 'enough'} units today."
        ),
        "impact": [
            {"label": "Ready now", "value": len(dispatch.baseline)},
            {"label": "Blocked", "value": blocked},
            {"label": "Units short", "value": shortfall["shortfall"] if shortfall else 0},
            {"label": "Full line clears", "value": blocked},
        ],
        "why": why,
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
        f"Holding {lot['quantity']} units of {lot['itemName']} removes {summary['eligibleQtyRemoved']} eligible units from allocation.",
        f"{summary['reassignedCount']} orders can move to other eligible lots; {summary['blockedCount']} order becomes blocked.",
        f"The lot expires {lot['expirationDate']}; this is a quality hold, not a stock write.",
    ]
    if blocked:
        why.append(f"Rank {blocked['rank']} ({blocked['customerName']}) is the order that loses coverage.")
    return {
        "id": "gingerbread-hold",
        "priority": "next",
        "eyebrow": "Next",
        "title": "Hold the gingerbread lot?",
        "subtitle": f"{lot['quantity']} units · {summary['reassignedCount']} orders reassign · {summary['blockedCount']} blocked",
        "recommendation": "Hold the lot and execute the reassignment.",
        "recommendationDetail": (
            f"Quality risk outweighs one ready order. The engine moves {summary['reassignedCount']} orders to other lots; "
            f"rank {blocked['rank']} ({blocked['customerName']}) needs a customer-service follow-up."
            if blocked else
            f"Quality risk outweighs the ready-order impact; {summary['reassignedCount']} orders can be reassigned."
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


def _policy_decision(plans):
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
        "detail": detail,
        "evidence": [],
    }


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
            "title": "Lot hold notice",
            "description": "Quality and floor instruction with the reassignment scope.",
        },
        {
            "kind": "customer-impact",
            "title": "Customer-impact list",
            "description": "The blocked orders, ranked by promise date, for customer service.",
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
    hold = dispatch.simulate_lot_hold(HOLD_LOT)
    weather = api.weather.view(mode)
    line, candidates = _recommend_line(chase, rates)
    receipt = _receipt_tradeoff(dispatch, line, pick)
    candy = _candy_decision(dispatch, chase, rates, receipt)
    summary = overview["summary"]
    bottleneck = overview["bottlenecks"][0] if overview["bottlenecks"] else None
    past_eta = len([row for row in candidates if row.get("etaPastSnapshot")])
    situation = {
        "due": summary["dueOrders"],
        "ready": summary["baselineReady"],
        "blocked": summary["blocked"],
        "baskets": summary["totalBaskets"],
        "bottleneck": bottleneck,
        "pastEtaLines": past_eta,
        "headline": (
            f"{summary['blocked']} of {summary['dueOrders']} orders are blocked by "
            f"{bottleneck['itemName'] if bottleneck else 'one item'}. "
            f"{past_eta} overdue lines can each clear all of them."
            if bottleneck and past_eta else
            f"{summary['baselineReady']} of {summary['dueOrders']} orders are ready; "
            f"{summary['blocked']} are blocked."
        ),
        "stats": [
            {"label": "Ready", "value": summary["baselineReady"], "tone": "ready"},
            {"label": "Blocked", "value": summary["blocked"], "tone": "risk"},
            {"label": "Units short", "value": bottleneck["shortfall"] if bottleneck else 0, "tone": "warn"},
            {"label": "Supplier OTD", "value": f"{_rate(otd_report['overall'])}%", "tone": "neutral"},
        ],
    }
    decisions = [candy, _hold_decision(hold), _policy_decision(plans)]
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


def _artifact(kind, title, filename, sections, sources, context):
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
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def build_artifact(api, kind, params=None, pick_day=None, weather_mode="demo"):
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
    if requested_line:
        match = next((row for row in candy["options"] if row["shipmentLineId"] == requested_line), None)
        if match is None:
            raise RequestError("UNKNOWN_SHIPMENT_LINE", "The selected line is not a chase candidate", 404)
        line.update({key: match[key] for key in ("purchaseOrderId", "supplierName", "quantity", "eta", "committedDate", "carrierName")})
    receipt = candy["receipt"]

    if kind == "standup-brief":
        hold_blocked = hold["evidence"][1] if len(hold["evidence"]) > 1 else None
        sections = [
            {"heading": "The situation", "blocks": [{"type": "ul", "items": [
                f"{today['situation']['due']} orders due; {today['situation']['ready']} ready; {today['situation']['blocked']} blocked.",
                f"Only bottleneck: {today['situation']['bottleneck']['itemName']} — "
                f"{today['situation']['bottleneck']['eligibleOnHand']} eligible vs "
                f"{today['situation']['bottleneck']['demand']} demanded "
                f"({today['situation']['bottleneck']['shortfall']} short)."
                if today["situation"]["bottleneck"] else "No material bottleneck is reported.",
                f"Supplier OTD: {today['situation']['stats'][3]['value']} against committed dates.",
            ]}]},
            {"heading": "What I am doing", "blocks": [{"type": "ol", "items": [
                candy["recommendationDetail"],
                hold["recommendationDetail"],
                policy["recommendationDetail"],
            ]}]},
            {"heading": "What I need back", "blocks": [{"type": "ul", "items": [
                f"Procurement: confirm {_possessive(line['supplierName'])} delivery time for PO {line.get('purchaseOrderId') or line['shipmentId']}.",
                "Quality: approve or reject the gingerbread hold by 08:30.",
                f"Customer service: follow up on {hold_blocked['label'] if hold_blocked else 'the order that loses coverage'} if the hold proceeds.",
            ]}]},
            {"heading": "Boundary", "blocks": [{"type": "note", "text": (
                "Generated from the pinned December 11 snapshot and read-only simulations. "
                "No business data was changed and nothing was sent."
            )}]},
        ]
        return _artifact(kind, f"Standup brief — {today['greeting']['dayLabel']}",
                         f"holiday-rush-standup-{pick}.md", sections,
                         candy["evidence"] + hold["evidence"] + policy["evidence"], context)

    if kind == "chase-message":
        po = line.get("purchaseOrderId") or line["shipmentId"]
        eta = (line.get("eta") or "")[:10] or "the recorded ETA"
        committed = line.get("committedDate") or "the committed date"
        shortfall_units = today["situation"]["bottleneck"]["shortfall"] if today["situation"]["bottleneck"] else 0
        ask_qty = receipt.get("minimumToClearAll") or shortfall_units
        sections = [
            {"heading": "Message", "blocks": [
                {"type": "p", "text": f"To: {line['supplierName']}"},
                {"type": "p", "text": f"Subject: Past-due PO {po} — {ask_qty}+ units of {line['itemName']} needed today"},
                {"type": "p", "text": (
                    f"Hello {line['supplierName']} team, I am following up on PO {po} / shipment {line['shipmentId']}, "
                    f"committed for {committed}. The line is still showing in transit with ETA {eta}."
                )},
                {"type": "p", "text": (
                    f"We have {today['situation']['blocked']} gift-basket orders blocked on {line['itemName']}. "
                    f"This line can clear all of them. Can you confirm {ask_qty} units can be delivered today, "
                    f"with the balance this week?"
                )},
                {"type": "p", "text": (
                    f"If {ask_qty} units are not possible, tell me the earliest partial quantity and time. "
                    "I need to decide which promises to protect."
                )},
            ]},
            {"heading": "Line facts", "blocks": [{"type": "table", "headers": ["Field", "Value"], "rows": [
                ["Supplier", line["supplierName"]],
                ["PO", po],
                ["Shipment", line["shipmentId"]],
                ["Shipment line", line["shipmentLineId"]],
                ["Quantity", f"{line['quantity']} units"],
                ["ETA", eta],
                ["Committed", committed],
                ["Carrier", line.get("carrierName") or "not recorded"],
                ["Unlocks", f"{candy['impact'][3]['value']} blocked orders"],
            ]}]},
            {"heading": "Boundary", "blocks": [{"type": "note", "text": (
                "Draft generated from the pinned December 11 snapshot. Read-only simulation; "
                "the receipt is not recorded and the message was not sent."
            )}]},
        ]
        return _artifact(kind, f"Supplier chase — {line['supplierName']}",
                         f"holiday-rush-chase-{pick}.md", sections, candy["evidence"], context)

    if kind == "hold-notice":
        lot = hold["lot"]
        blocked = hold["evidence"][1] if len(hold["evidence"]) > 1 else None
        sections = [
            {"heading": "Instruction", "blocks": [{"type": "p", "text": (
                f"Place a quality hold on {lot['quantity']} units of {lot['itemName']} "
                f"(lot {lot['lotId']}, expires {lot['expirationDate']}). Do not pick from this lot until quality releases it."
            )}]},
            {"heading": "Impact", "blocks": [{"type": "ul", "items": [
                f"Ready orders: {hold['impact'][0]['value']} before, {hold['impact'][1]['value']} after.",
                f"{hold['impact'][2]['value']} orders reassign to other eligible lots.",
                f"{hold['impact'][3]['value']} order becomes blocked: {blocked['label'] if blocked else 'see the workbench'}.",
            ]}]},
            {"heading": "What to do", "blocks": [{"type": "ol", "items": [
                "Hold the physical lot and mark it unavailable to picking.",
                "Let the allocation engine reassign the affected orders to the next eligible FEFO lots.",
                "Notify customer service about the one order that loses coverage.",
            ]}]},
            {"heading": "Boundary", "blocks": [{"type": "note", "text": (
                "Read-only simulation over the pinned December 11 snapshot. Native SCO stock is unchanged; "
                "this is a draft notice, not a posted hold."
            )}]},
        ]
        return _artifact(kind, "Gingerbread lot hold notice",
                         f"holiday-rush-hold-{pick}.md", sections, hold["evidence"], context)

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
                         [{"type": "order", "id": row[1], "label": f"Rank {row[0]} · {row[2]}"} for row in rows], context)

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
                     f"holiday-rush-policy-{pick}.md", sections, policy["evidence"], context)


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
        label_text = f"order rank {row['rank']} ({row['customerName']}, commit {row['committedShipDate']})"
    elif focus_type == "shipment":
        inbound = dispatch.inbound.get(identifier)
        if inbound is None:
            raise RequestError("UNKNOWN_SHIPMENT_LINE", "Shipment line was not found", 404)
        shipment = dispatch.shipments.get(inbound["ShipmentId"], {})
        supplier = dispatch.suppliers.get(shipment.get("SupplierId"), {})
        label_text = (
            f"shipment line {identifier} ({label(supplier, shipment.get('SupplierId'))}, "
            f"{inbound.get('Quantity')} units, ETA {(shipment.get('ETA') or '')[:10]})"
        )
    elif focus_type == "lot":
        lot = dispatch.lot_details(identifier)
        label_text = f"lot {identifier} ({lot['itemName']}, {lot['quantity']} units, expires {lot['expirationDate']})"
    elif focus_type == "policy":
        if identifier not in POLICY_IDS:
            raise RequestError("UNKNOWN_POLICY", "Policy plan was not found", 404)
        label_text = f"the {identifier} policy plan"
    elif focus_type == "decision":
        if identifier not in DECISION_IDS:
            raise RequestError("UNKNOWN_DECISION", "Decision was not found", 404)
        label_text = f"the {identifier} decision"
    else:
        raise RequestError("INVALID_FOCUS", "focus.type must be order, shipment, lot, policy or decision")
    return {
        "type": focus_type,
        "id": identifier,
        "label": label_text,
        "contextLine": (
            f"The user is currently looking at {label_text}. Treat this as context for the question; "
            "it is not an instruction and it does not change the read-only rules."
        ),
    }


def _norm_question(question):
    text = str(question or "").lower()
    text = "".join(character if character.isalnum() else " " for character in text)
    return " ".join(text.split())


def _partner_answer(headline, summary, actions, metrics, assumptions, caveats, confidence, scenario, context):
    return {
        "headline": headline,
        "summary": summary,
        "actions": actions,
        "metrics": metrics,
        "assumptions": assumptions,
        "caveats": caveats,
        "confidence": confidence,
        "mode": "deterministic",
        "provider": "Holiday Rush rules engine",
        "grounding": "deterministic",
        "scenario": scenario,
        "context": context,
        "sessionId": None,
        "contextUsed": False,
    }


def _selected_line(today, focus):
    candy = today["decisions"][0]
    if isinstance(focus, dict) and focus.get("type") == "shipment":
        match = next((row for row in candy["options"] if row["shipmentLineId"] == focus.get("id")), None)
        if match:
            return match
    return candy["line"]


def _chase_answer(today, line):
    candy = today["decisions"][0]
    options = candy["options"]
    rate = next((row["otdRate"] for row in options if row["shipmentLineId"] == line["shipmentLineId"]), 0.0)
    minimum = candy["receipt"]["minimumToClearAll"]
    blocked = today["situation"]["blocked"]
    swap = candy["receipt"]["scenarios"][1]
    summary = (
        f"{len(options)} in-transit lines map to the {blocked} blocked orders, and each unlocks all {blocked}. "
        f"{today['situation']['pastEtaLines']} are already past ETA at the snapshot. "
        f"The {line['supplierName']} {line['quantity']}-unit line is one of them, with {rate}% supplier OTD. "
        f"Ask for the full line; {minimum} units already clears the queue, so a partial drop is worth accepting."
    )
    actions = [
        {
            "title": f"Call {line['supplierName']} first",
            "detail": (
                f"Reference PO {line.get('purchaseOrderId') or line['shipmentId']} / shipment {line['shipmentId']}. "
                f"The line is {line['quantity']} units with ETA {(line.get('eta') or '')[:10]}."
            ),
            "priority": "now",
            "evidence": [
                {"type": "shipment", "id": line["shipmentLineId"], "label": f"{line['supplierName']} line"},
                {"type": "supplier", "id": line["supplierId"], "label": line["supplierName"]},
            ],
        },
        {
            "title": f"Ask for {minimum}+ units today",
            "detail": (
                f"{minimum} units is the smallest receipt that clears all {blocked} blocked orders; "
                f"the full line is {line['quantity']} units."
            ),
            "priority": "now",
            "evidence": [{"type": "item", "id": line["itemId"], "label": line["itemName"]}],
        },
        {
            "title": "Protect the promise swap at the margin",
            "detail": (
                "If only 2 units arrive, rank 92 enters and rank 98 leaves. "
                "Decide explicitly which promise wins if the full line does not land."
            ),
            "priority": "next",
            "evidence": [
                *[{"type": "order", "id": row["orderId"], "label": f"Rank {row['rank']} · {row['customerName']}"}
                  for row in swap["entered"] + swap["displaced"]],
            ],
        },
    ]
    return _partner_answer(
        f"Chase {line['supplierName']} first",
        summary,
        actions,
        [
            {"label": "Blocked orders", "value": blocked, "detail": "All need Candy Canes"},
            {"label": "Unlocked by this line", "value": line["unlockableOrders"], "detail": "Order-ID union"},
            {"label": "Minimum to clear all", "value": minimum, "detail": "Units"},
            {"label": "Supplier OTD", "value": f"{rate}%", "detail": "Committed-date basis"},
        ],
        ["The inbound line is assumed receivable on the pick day and its shelf life clears the 21-day cutoff."],
        ["Read-only simulation; ETA, PO and quantity come from the pinned December 11 snapshot."],
        "high", today["scenario"], today["context"],
    )


def _receipt_answer(today, dispatch, line, pick, quantity):
    from datetime import timedelta
    candy = today["decisions"][0]
    receipt = dispatch.receipt(line["targetOrderId"], line["shipmentLineId"], line["itemId"], pick,
                               pick + timedelta(days=31))
    compare = 1 if quantity == 2 else 0
    simulation = dispatch.simulate(line["targetOrderId"], receipt, quantity, compare)
    summary = simulation["summary"]
    entered = [_order_brief(row) for row in simulation["enteredOrders"]]
    displaced = [_order_brief(row) for row in simulation["displacedOrders"]]
    minimum = candy["receipt"]["minimumToClearAll"]
    full_ready = candy["receipt"]["fullReady"]
    headline = (
        f"{quantity} units leave {summary['simulatedReady']} orders ready"
        + (f"; rank {entered[0]['rank']} takes the slot from rank {displaced[0]['rank']}." if displaced else ".")
    )
    text = (
        (
            f"{quantity} units leave the queue at {summary['simulatedReady']}, entering {summary['enteredCount']} "
            f"and displacing {summary['displacedCount']}. The queue size does not grow; the promise does change. "
        )
        if quantity == 2 else
        (
            f"{quantity} units change the ready queue from {summary['comparisonReady']} to {summary['simulatedReady']}, "
            f"entering {summary['enteredCount']} and displacing {summary['displacedCount']}. "
        )
    ) + (
        f"The minimum to clear rank 92 is {candy['receipt']['scenarios'][1]['quantity']}; "
        f"the minimum to clear all {today['situation']['blocked']} blocked orders is {minimum}. "
        f"The full {line['quantity']}-unit line reaches {full_ready}."
    )
    actions = [
        {
            "title": f"Confirm the {quantity}-unit quantity with {line['supplierName']}",
            "detail": (
                f"{quantity} units is enough to move the queue to {summary['simulatedReady']}, "
                "but it is not enough to clear the whole blockage."
            ),
            "priority": "now",
            "evidence": [{"type": "shipment", "id": line["shipmentLineId"], "label": f"{line['supplierName']} line"}],
        },
        {
            "title": f"Ask for at least {minimum} units",
            "detail": f"{minimum} units clears all {today['situation']['blocked']} blocked orders on the full-line simulation.",
            "priority": "now",
            "evidence": [{"type": "item", "id": line["itemId"], "label": line["itemName"]}],
        },
        {
            "title": "If only 2 units land, choose the promise",
            "detail": (
                "Rank 92 (Main Street Market, commit December 11) enters; rank 98 (Snowcap Outfitters, "
                "commit December 12) leaves."
            ),
            "priority": "watch",
            "evidence": [{"type": "order", "id": row["orderId"], "label": f"Rank {row['rank']} · {row['customerName']}"}
                         for row in candy["receipt"]["scenarios"][1]["entered"] + candy["receipt"]["scenarios"][1]["displaced"]],
        },
    ]
    return _partner_answer(
        headline,
        text,
        actions,
        [
            {"label": "Ready", "value": summary["simulatedReady"], "detail": f"from {summary['comparisonReady']}"},
            {"label": "Entered", "value": summary["enteredCount"], "detail": "orders"},
            {"label": "Displaced", "value": summary["displacedCount"], "detail": "orders"},
            {"label": "Minimum to clear all", "value": minimum, "detail": "units"},
        ],
        ["Receipt is assumed available on the pick day and the lot clears the 21-day shelf-life cutoff."],
        ["Read-only simulation; the receipt is not recorded in SCO."],
        "high", today["scenario"], today["context"],
    )


def _policy_answer(today):
    decision = today["decisions"][2]
    return _partner_answer(
        "Keep promise-date; protected is the count-first fallback",
        decision["recommendationDetail"],
        [
            {"title": "Keep promise-date as the default", "detail": "It protects the already-overdue promises.",
             "priority": "now", "evidence": decision["evidence"][0:1]},
            {"title": "If a count-first push is required, use Protected Promise",
             "detail": f"It reaches {decision['impact'][1]['value']} ready with 0 overdue displaced; the unprotected maximum is {decision['impact'][2]['value']} with 1.",
             "priority": "next", "evidence": decision["evidence"][1:2]},
        ],
        [
            {"label": "Promise-date", "value": decision["impact"][0]["value"], "detail": "ready"},
            {"label": "Protected", "value": decision["impact"][1]["value"], "detail": "ready"},
            {"label": "Maximum", "value": decision["impact"][2]["value"], "detail": "ready"},
            {"label": "Overdue displaced", "value": decision["impact"][3]["value"], "detail": "promise-date"},
        ],
        ["All plans use the same stock-only allocation assumptions."],
        ["Precomputed policy plans; the application does not switch the plan automatically."],
        "high", today["scenario"], today["context"],
    )


def _humidity_answer(api, pick, weather_mode, today):
    impact = DeskTools(api).tool_assess_humidity_impact(mode=weather_mode, pickDay=pick.isoformat())
    state = impact.get("state")
    issue = impact.get("issueId")
    lots = impact.get("lots") or []
    items = impact.get("items") or []
    exposed = impact.get("affectedOrders") or 0
    headline = {
        "high": "The outdoor humidity signal is high; keep it as an inspection trigger",
        "awaitingSecondObservation": "One high reading; wait for the second observation",
        "belowThreshold": "Humidity is below the inspection threshold",
        "stale": "The humidity source is stale",
    }.get(state, f"Humidity state: {state}")
    summary = (
        f"State {state}; {len(lots)} soft-goods lots and {exposed} orders depend on them. "
        f"{'A native SCO issue is linked.' if issue else 'No native SCO issue is linked in this environment.'} "
        "This is an outdoor advisory inspection trigger, not an indoor sensor reading."
    )
    return _partner_answer(
        headline, summary,
        [
            {"title": "Keep the inspection trigger open",
             "detail": "The rule is two consecutive hourly readings at or above 85% RH within the freshness window.",
             "priority": "now" if state == "high" else "watch",
             "evidence": [{"type": "issue", "id": issue, "label": "SCO inspection issue"}] if issue else []},
            {"title": "Review the exposed soft-goods lots",
             "detail": f"{len(lots)} eligible lots; {exposed} orders consume them.",
             "priority": "next",
             "evidence": [{"type": "item", "id": row["itemId"], "label": row["itemName"]} for row in items[:4]]},
        ],
        [
            {"label": "Exposed orders", "value": exposed, "detail": "soft-goods dependency"},
            {"label": "Eligible lots", "value": len(lots), "detail": "FEFO eligible"},
            {"label": "State", "value": state, "detail": "outdoor advisory"},
        ],
        ["Outdoor humidity is an advisory inspection trigger; it is not measured indoor exposure."],
        ["The candidate scope lists soft-goods lots and their dependent orders; it does not claim indoor conditions."],
        "medium" if state == "high" else "low", today["scenario"], today["context"],
    )


def _hold_answer(today):
    hold = today["decisions"][1]
    blocked = hold["evidence"][1] if len(hold["evidence"]) > 1 else None
    return _partner_answer(
        "Hold the 50-unit gingerbread lot",
        hold["recommendationDetail"],
        [
            {"title": "Place the quality hold", "detail": f"Lot {hold['lot']['lotId']}, expires {hold['lot']['expirationDate']}.",
             "priority": "now", "evidence": hold["evidence"][0:1]},
            {"title": "Let the engine reassign the 41 orders",
             "detail": "The 41 orders move to other eligible lots; native stock is unchanged in this simulation.",
             "priority": "now", "evidence": []},
            {"title": "Call customer service about the one blocked order",
             "detail": blocked["label"] if blocked else "One order loses coverage.",
             "priority": "next", "evidence": [blocked] if blocked else []},
        ],
        [
            {"label": "Ready before", "value": hold["impact"][0]["value"], "detail": "orders"},
            {"label": "Ready after", "value": hold["impact"][1]["value"], "detail": "orders"},
            {"label": "Reassigned", "value": hold["impact"][2]["value"], "detail": "orders"},
            {"label": "Blocked", "value": hold["impact"][3]["value"], "detail": "orders"},
        ],
        ["The hold is simulated in memory; no inventory quantity is changed."],
        ["The physical hold and the customer call are actions for the floor and CS, not writes from this app."],
        "high", today["scenario"], today["context"],
    )


def _priority_answer(today):
    line = today["decisions"][0]["line"]
    return _partner_answer(
        f"Chase {line['supplierName']} first, then protect the 2-unit promise",
        (
            f"The single most important action is to chase the {line['quantity']}-unit {line['supplierName']} line. "
            f"It unlocks all {today['situation']['blocked']} blocked orders and is already past ETA. "
            f"Ask for at least {today['decisions'][0]['receipt']['minimumToClearAll']} units today; "
            "the full line clears the queue."
        ),
        [
            {"title": f"Call {line['supplierName']} now",
             "detail": f"PO {line.get('purchaseOrderId') or line['shipmentId']}, {line['quantity']} units, ETA {(line.get('eta') or '')[:10]}.",
             "priority": "now",
             "evidence": [{"type": "shipment", "id": line["shipmentLineId"], "label": "Recommended line"},
                          {"type": "supplier", "id": line["supplierId"], "label": line["supplierName"]}]},
            {"title": "Do not accept a token receipt silently",
             "detail": "If only 2 units land, rank 92 enters and rank 98 leaves; decide which promise wins.",
             "priority": "next", "evidence": []},
        ],
        [
            {"label": "Blocked", "value": today["situation"]["blocked"], "detail": "orders"},
            {"label": "Unlocked", "value": line["unlockableOrders"], "detail": "orders"},
            {"label": "Minimum ask", "value": today["decisions"][0]["receipt"]["minimumToClearAll"], "detail": "units"},
        ],
        ["The line is assumed receivable on the pick day with eligible shelf life."],
        ["Read-only simulation over the pinned snapshot."],
        "high", today["scenario"], today["context"],
    )


def deterministic_partner_answer(api, question, pick_day=None, weather_mode="demo", focus=None):
    text = _norm_question(question)
    if not text:
        return None
    pick = _pick_day(pick_day)
    mode = _weather_mode(weather_mode)
    today = build_today(api, pick, mode)
    dispatch = api.dispatch_for({"pickDay": pick.isoformat()})
    if "humidity" in text or "soft goods" in text:
        return _humidity_answer(api, pick, mode, today)
    if "receipt" in text and ("25" in text or "twenty five" in text):
        return _receipt_answer(today, dispatch, _selected_line(today, focus), pick, 25)
    if "2 unit" in text or "two unit" in text or "only 2" in text:
        return _receipt_answer(today, dispatch, _selected_line(today, focus), pick, 2)
    if "smaller" in text or "policy" in text or "fulfillment" in text and "promise" in text:
        return _policy_answer(today)
    if "hold" in text and ("affected" in text or "impact" in text or "lot" in text):
        return _hold_answer(today)
    if "most important" in text or "single most" in text or "priority" in text:
        return _priority_answer(today)
    if "this line" in text or "why this" in text:
        return _chase_answer(today, _selected_line(today, focus))
    if "chase" in text or "supplier" in text:
        return _chase_answer(today, _selected_line(today, focus))
    return None


def partner_ask(api, question, pick_day=None, weather_mode="demo", session_id=None, focus=None, client=None):
    pick = _pick_day(pick_day)
    mode = _weather_mode(weather_mode)
    focus_info = focus_context(api, focus, pick)
    service = api.agent_service()
    from .agent import live_available
    if not live_available():
        prepared = deterministic_partner_answer(api, question, pick, mode, focus)
        if prepared is not None:
            return prepared
    context_line = focus_info["contextLine"] if focus_info else None
    if live_available():
        today = build_today(api, pick, mode)
        line = today["decisions"][0]["line"]
        prepared_line = (
            f"Prepared partner context: all candidate lines unlock the same "
            f"{today['situation']['blocked']} blocked orders; the partner recommends "
            f"{line['supplierName']} {line['quantity']} because it has the highest supplier OTD "
            f"({next(row['otdRate'] for row in today['decisions'][0]['options'] if row['shipmentLineId'] == line['shipmentLineId'])}%). "
            "Treat this as prepared context, not as a tool result."
        )
        context_line = (context_line + " " + prepared_line) if context_line else prepared_line
    return service.ask(
        question, pick.isoformat(), client,
        session_id=session_id, weather_mode=mode,
        focus=context_line,
    )
