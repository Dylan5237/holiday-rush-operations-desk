"""One versioned promise calculation behind Ask Partner and the shift brief."""

import json

from .data import RequestError
from .joint import recheck, require

LABELS = {
    "overdue": ("Originally covered overdue orders", "原先覆盖的逾期订单"),
    "current": ("All covered after both events", "联合情景当前覆盖的全部订单"),
    "original": ("All originally covered", "原始库存覆盖的全部订单"),
    "receipt": ("All covered after the first receipt", "仅首批到货后覆盖的全部订单"),
    "maximum": ("No automatic locks", "不自动锁单"),
}
TOPICS = ("flow", "risk", "tradeoffs", "minimum", "all")


def current(api, payload, pick, weather):
    require(isinstance(payload, dict), "Attach a current joint decision.")
    result = recheck(api, payload)
    ctx = result["scenario"]
    require(
        ctx["context"]["pickDay"] == pick and ctx["weatherMode"] == weather,
        "Refresh the joint plan for this day and weather source.",
        "STALE_DECISION",
        409,
    )
    return result


def order_label(result, order_id, full=False):
    item = result["orders"][order_id]
    base = f"#{item['rank']} {item['customerName']} ({item['committedShipDate']})"
    return base + (" · " + order_id if full else "")


def sources(result):
    pairs = [("shipment", result["receipt"]), ("shipment", result["relief"])]
    rows = [
        {"type": kind, "id": item["lineId"], "label": f"{item['supplierName']} · {item['itemId']}"}
        for kind, item in pairs
    ]
    if result["hold"]:
        lot = result["hold"]
        rows.append({"type": "lot", "id": lot["lotId"], "label": lot["lotId"][:8], "itemId": lot["itemId"]})
    return rows


def exclusion(result, line, zh):
    """Explain why an otherwise real shipment cannot be allocated on the selected day."""
    if not line["exclusion"]:
        return ""
    name = line["itemName"]
    if line["exclusion"] == "late":
        day, pick = line["availableDate"], result["scenario"]["context"]["pickDay"]
        return (
            f"{name} 到 {day} 才可用，晚于拣货日 {pick}，本次可用量为 0。"
            if zh
            else f"{name} arrives on {day}, after the {pick} pick day. Zero units count."
        )
    expiry, cutoff = line["expirationDate"], result["cutoff"]
    return (
        f"{name} 的到期日为 {expiry}，必须晚于 {cutoff} 才能使用，本次可用量为 0。"
        if zh
        else f"{name} expires on {expiry}. Expiry must be strictly after {cutoff}. Zero units count."
    )


def sections(result, zh=False):
    def tr(en, cn):
        return cn if zh else en

    def orders(keys):
        return " · ".join(order_label(result, k) for k in keys) or tr("None", "无")

    ctx, basis = result["scenario"], result["basis"]
    goal, best, relief = ctx["target"], result["minimum"], result["relief"]
    before, after, both = (len(basis[k]) for k in ("original", "receipt", "current"))
    maximum, protected = result["now"]["maximum"], result["now"]["overdue"]
    held = result["hold"]
    first = result["receipt"]
    flow = tr(f"{before} originally.", f"原始库存可覆盖 {before} 单。")
    if first["usable"]:
        flow += tr(f" The assumed receipt brings coverage to {after}.", f"计入假设到货后可覆盖 {after} 单。")
    elif first["quantity"]:
        flow += (" " if not zh else "") + exclusion(result, first, zh)
    else:
        flow += tr(" No first delivery assumed.", "首批假设到货量为 0。")
    flow += (
        tr(f" With the conditional hold, {both} orders fit.", f"若暂扣所选批次，可覆盖 {both} 单。")
        if held
        else tr(" No hold is assumed.", "未假设暂扣任何批次。")
    )
    check = result["interaction"]
    if held and first["usable"]:
        n = check["additiveCount"]
        solo = len(check["holdOnly"])
        flow += tr(
            f" The hold alone covers {solo}. Adding the two effects would predict {n}.",
            f"仅暂扣时覆盖 {solo} 单。独立结果相加会得到 {n} 单。",
        )
        for field, prefix in (
            ("wronglyIncluded", tr(" Combining lists would wrongly include ", "拼接名单会错保 ")),
            ("wronglyExcluded", tr(" Combining lists would omit ", "拼接名单会漏掉 ")),
        ):
            if check[field]:
                flow += prefix + orders(check[field]) + tr(".", "。")
    consequences = tr("Orders losing coverage after the hold", "暂扣后失去覆盖的订单")
    risk = f"{consequences} · {orders(result['holdImpact']['lost'])}"
    if not held:
        risk = tr("No lot is set aside in this scenario.", "本情景未假设暂扣批次。")
    elif not result["holdImpact"]["lost"]:
        risk = tr("The hold displaces no orders.", "暂扣该批次不会挤出已覆盖订单。")
    at_risk = orders(maximum["lostOverdue"])
    compare = tr(
        f"Without extra supply or manual pins, maximizing the count covers {maximum['ready']}.",
        f"未额外补货、未手动锁单时，最多覆盖 {maximum['ready']} 单。",
    )
    compare += (
        tr(f" Overdue promises lost · {at_risk}.", f"由此失去覆盖的逾期承诺为 {at_risk}。")
        if maximum["lostOverdue"]
        else tr(" No overdue promises are displaced.", "原先覆盖的逾期承诺全部保留。")
    )
    compare += (
        tr(
            f" Protecting overdue orders covers {protected['ready']}.",
            f"保护逾期订单时可覆盖 {protected['ready']} 单。",
        )
        if protected
        else tr(" The overdue locks cannot all be met.", "现有资源无法保住全部逾期承诺。")
    )
    label = LABELS[ctx["policy"]][int(zh)]
    if ctx["protectOrderIds"]:
        label += tr(" + named orders · ", "，另指定 ") + orders(ctx["protectOrderIds"])
    one_less = best["atOneLess"]
    if best["feasible"]:
        q = best["quantity"]
        plan = best["plan"]
        amount_note = (
            tr(
                f"Request {q} extra unit{'s' if q != 1 else ''} of {relief['itemName']} from {relief['supplierName']}.",
                f"至少从 {relief['supplierName']} 追加 {q} 份 {relief['itemName']}。",
            )
            if q
            else tr("No extra supply is needed.", "无需额外补货。")
        )
        sentence = tr(
            f"Target {goal} with {len(result['locked'])} protected ({label}). {amount_note} "
            f"This covers {plan['ready']} orders.",
            f"目标 {goal} 单，锁定 {len(result['locked'])} 单（{label}）。{amount_note}"
            f"可覆盖 {plan['ready']} 单。",
        )
        sentence += (
            tr(
                f" Displaced · {orders(plan['displaced'])}.",
                f"退出当前名单的订单为 {orders(plan['displaced'])}。",
            )
            if plan["displaced"]
            else tr(" Every currently covered order is kept.", "当前覆盖的订单全部保留。")
        )
        for line, units in ((result["receipt"], result["receipt"]["usable"]), (relief, q)):
            if units and line["advanceDays"]:
                supplier, committed = line["supplierName"], line["committedDate"][:10]
                available = line["availableDate"]
                sentence += tr(
                    f" {supplier} committed to {committed}. Confirm early arrival by {available}.",
                    f"{supplier} 的承诺日为 {committed}，须确认能否提前至 {available} 到货。",
                )
        if plan["lostOverdue"]:
            sentence += tr(" Overdue promises lost · ", "未保住的逾期承诺为 ") + orders(plan["lostOverdue"])
        if one_less:
            amount, n = one_less["quantity"], one_less["bestReady"]
            smaller = f"只补 {amount} 份" if amount else "不追加补货"
            sentence += ("" if zh else " ") + (
                tr(f"With {amount} instead, at most {n} orders fit.", f"{smaller}时最多覆盖 {n} 单。")
                if n is not None
                else tr(f"With {amount}, the locks cannot all be kept.", f"{smaller}时无法保留所有锁定订单。")
            )
        more = next((point for point in result["frontier"] if point["ready"] > plan["ready"]), None)
        if more:
            higher, units = more["ready"], more["quantity"]
            sentence += tr(
                f" Keeping the same locks, {higher} orders need {units} extra units in total.",
                f"同样的保护条件下，要覆盖 {higher} 单，合计至少追加 {units} 份。",
            )
    else:
        ceiling = best["maxAtLimit"]
        reasons = [exclusion(result, line, zh) for line in (first, relief) if line["exclusion"]]
        sentence = tr(f"Target {goal} is infeasible under {label}. ", f"按「{label}」无法达到 {goal} 单。")
        for reason in reasons:
            sentence += reason + tr(" ", "")
        sentence += (
            tr("The named promises cannot all fit.", "资源无法覆盖所有锁定订单。")
            if ceiling is None
            else tr(
                f"With up to {relief['usable']} eligible extra units, at most {ceiling} orders fit.",
                f"最多可追加 {relief['usable']} 份合格物料，履约上限为 {ceiling} 单。",
            )
        )
    evidence = sources(result)
    return {
        "flow": (
            tr("Two events, one inventory", "两个变化，一份库存")
            if held
            else tr("Receipt only", "仅首批到货"),
            flow,
            evidence[:1] + evidence[2:],
        ),
        "risk": (
            tr("Who loses coverage?", "谁失去了覆盖？"),
            risk,
            [
                {"type": "order", "id": k, "label": order_label(result, k)}
                for k in result["holdImpact"]["lost"][:6]
            ],
        ),
        "tradeoffs": (
            tr("The cost of maximizing volume", "最大履约量的代价"),
            compare,
            [{"type": "order", "id": k, "label": order_label(result, k)} for k in maximum["lostOverdue"][:6]],
        ),
        "minimum": (
            tr("Smallest feasible request", "最低补货需求")
            if best["feasible"]
            else tr("Why the target is out of reach", "为什么无法达到目标"),
            sentence,
            evidence[1:2] + (evidence[:1] if first["exclusion"] else []),
        ),
    }


def assumption_lines(result, zh):
    ctx = result["scenario"]
    yield (
        f"拣货日 {ctx['context']['pickDay']}，有效期必须晚于 {result['cutoff']}。"
        if zh
        else f"Pick day {ctx['context']['pickDay']}. Expiry must be later than {result['cutoff']}."
    )
    for kind in ("receipt", "relief"):
        line = result[kind]
        quantity = line["quantity"] if kind == "receipt" else line["limit"]
        label = (("Assumed receipt", "假设到货") if kind == "receipt" else ("Extra limit", "额外补货上限"))[
            int(zh)
        ]
        yield (
            f"{label} · {line['supplierName']} · {line['itemName']} × {quantity} · "
            f"{line['lineId']} · {line['availableDate']} → {line['expirationDate']} · "
            + (f"可用 {line['usable']}" if zh else f"{line['usable']} eligible")
        )
    if result["hold"]:
        lot = result["hold"]
        yield (
            "有条件暂扣" if zh else "Conditional hold"
        ) + f" · {lot['lotId']} · {lot['itemName']} × {lot['quantity']}"
    else:
        yield "没有暂扣批次" if zh else "No lot on hold"
    yield (
        "仅作演练。先核实到货数量和效期，再现场核查湿度与批次状态。尚未收货、隔离或发出通知。"
        if zh
        else "Rehearsal only. Verify arrivals and shelf life, then inspect indoor humidity and lot condition. "
        "No receipt, quarantine or notification has been issued."
    )


def artifact(api, payload, pick, weather):
    """Generate an unsigned conditional shift brief. Native sign-off stays private."""
    result = current(api, payload, pick, weather)
    zh = payload.get("language") == "zh-CN"
    ctx, rev = result["scenario"]["context"], result["decisionId"]
    title = "联合履约交接草稿" if zh else "Joint dispatch · shift draft"
    lines = [
        f"# {title}",
        "",
        f"{ctx['warehouseId']} · {ctx['snapshotDate']} · {weather}",
        f"{result['version']} · {rev}",
        f"{ctx['ruleVersion']} · {ctx['datasetVersion']}",
        "",
    ]
    lines.extend("- " + line for line in assumption_lines(result, zh))
    cards = sections(result, zh)
    for heading, text, _ in cards.values():
        lines.extend(("", f"## {heading}", "", text))
    lines.extend(("", "## 保护策略与最低追加量" if zh else "## Protection and minimum extra units", ""))
    for key, option in result["tradeoffs"].items():
        q = option["quantity"]
        cost = f"+{q}" if q is not None else ("不可行" if zh else "infeasible")
        lines.append(f"- {LABELS[key][int(zh)]} ({option['locks']}) · {cost}")
    if result["frontier"]:
        lines.extend(
            (
                "",
                "## 当前保护条件下的履约量与最低追加量"
                if zh
                else "## Coverage and minimum extra supply under these locks",
                "",
            )
        )
        lines.extend(
            f"- {point['ready']} / {result['due']} · +{point['quantity']}" for point in result["frontier"]
        )
    plan = result["minimum"]["plan"]
    if plan:
        rows = [
            ("手动锁定" if zh else "Manual locks", result["scenario"]["protectOrderIds"]),
            ("全部锁定" if zh else "All protected", result["locked"]),
            ("新进入" if zh else "Entering", plan["entered"]),
            ("退出" if zh else "Displaced", plan["displaced"]),
            ("继续覆盖" if zh else "Retained", plan["retained"]),
        ]
        for heading, keys in rows:
            lines.extend(("", f"## {heading} ({len(keys)})", ""))
            lines.extend("- " + order_label(result, key, True) for key in keys)
        lines.extend(("", "## 按效期先出分配" if zh else "## FEFO allocation", ""))
        lines.extend(f"- {lot} × {units}" for lot, units in plan["lotUse"].items())
    body = "\n".join(lines) + "\n"
    return {
        "kind": "joint-plan",
        "title": title,
        "decisionId": rev,
        "readOnly": True,
        "body": body,
        "parts": _parts(result, zh, cards),
        "filename": f"joint-{pick}-{rev[:10]}.md",
        "sources": sources(result),
        "context": ctx,
        "scenario": {"pickDay": pick, "weatherMode": weather},
    }


def _parts(result, zh, cards):
    def tr(en, cn):
        return cn if zh else en

    best = result["minimum"]
    if not best["feasible"]:
        return {}
    plan = best["plan"]
    base = [
        f"{result['scenario']['context']['pickDay']} · {result['decisionId']}",
        tr("Conditional exercise draft. Not sent.", "演练草稿，以现场核验为准，尚未发送。"),
        "",
    ]
    supplier = []
    for key, qty in (("receipt", result["receipt"]["usable"]), ("relief", best["quantity"])):
        line = result[key]
        if not qty:
            continue
        supplier.extend(
            [
                f"## {line['supplierName']} · PO {line['purchaseOrderId']}",
                f"{line['itemName']} · {line['lineId']}",
                "",
                tr(
                    f"Please confirm whether {qty} unit{'s' if qty != 1 else ''} can be available by {line['availableDate']} "
                    f"with expiry after {result['cutoff']}. Please send the actual quantity, lot and expiry.",
                    f"请确认能否在 {line['availableDate']} 前（含当日）提供 {qty} 份，到期日须晚于 {result['cutoff']}。"
                    "请回复实际可用数量、批次及到期日。",
                ),
                "",
            ]
        )
    lot = result["hold"]
    quality = (
        [
            f"{lot['itemName']} · {lot['lotId']} × {lot['quantity']}",
            tr(
                "Inspect indoor humidity and lot condition. Hold only if the inspection warrants it.",
                "请现场检查室内湿度和批次状况，检查确认有必要时才暂扣。",
            ),
            cards["flow"][1],
            cards["risk"][1],
        ]
        if lot
        else [
            tr(
                "No lot hold assumed. Indoor verification remains pending.",
                "未假设暂扣批次，室内检查仍待完成。",
            )
        ]
    )
    customers = [cards["flow"][1], cards["minimum"][1]]
    for keys, label in (
        (result["holdImpact"]["lost"] if lot else None, tr("Lost after hold", "暂扣后失去覆盖")),
        (plan["entered"], tr("Entering", "新进入")),
        (plan["displaced"], tr("Displaced", "退出")),
        (
            set(result["orders"]) - set(plan["entered"]) - set(plan["retained"]),
            tr("Still uncovered", "仍未覆盖"),
        ),
    ):
        if keys is None:
            continue
        customers += ["", f"## {label} ({len(keys)})"]
        customers += [
            "- " + order_label(result, k, True)
            for k in sorted(keys, key=lambda k: result["orders"][k]["rank"])
        ]
    parts = {
        "chase-message": (
            tr("Supplier checks · separate by recipient", "供应商跟进 · 按收件方分开"),
            supplier or [tr("No additional request.", "无需跟进补货。")],
        ),
        "hold-notice": (tr("Conditional lot inspection", "有条件批次检查"), quality),
        "customer-impact": (tr("Customer impact", "客户影响名单"), customers),
        "policy-memo": (
            tr("Promise protection", "承诺保护策略"),
            [cards["tradeoffs"][1], cards["minimum"][1], *assumption_lines(result, zh)],
        ),
    }
    return {
        kind: {"title": title, "body": "\n".join(["# " + title, "", *base, *text]) + "\n"}
        for kind, (title, text) in parts.items()
    }


def _route(service, client, question):
    """A model may select one view. Reject prose, invented inputs and write requests."""
    from . import agent

    service.limiter.allow(client)
    tool = agent._schema(
        "inspect_joint",
        "Inspect one verified part of Sam's current joint plan.",
        {"topic": {"type": "string", "enum": list(TOPICS)}},
        ["topic"],
    )
    usage = {}
    try:
        response = agent.chat(
            [
                {
                    "role": "system",
                    "content": (
                        "Choose exactly one inspect_joint tool call. Do not give prose, numbers or new assumptions. "
                        "flow = receipt and hold together, risk = affected orders, tradeoffs = volume versus overdue, "
                        "minimum = least extra resource and feasibility. Use all for multi-part or unclear questions. "
                        "There is no write or execution tool. Changing inputs requires the operator."
                    ),
                },
                {"role": "user", "content": question},
            ],
            [tool],
            max_tokens=180,
        )
        if isinstance(response.get("usage"), dict):
            usage = {k: v for k, v in response["usage"].items() if type(v) is int and v >= 0}
        message = response["choices"][0]["message"]
        calls = message.get("tool_calls", [])
        if len(calls) == 1 and not str(message.get("content") or "").strip():
            fn = calls[0]["function"]
            args = json.loads(fn["arguments"])
            if (
                fn["name"] == "inspect_joint"
                and isinstance(args, dict)
                and set(args) == {"topic"}
                and args["topic"] in TOPICS
            ):
                return args["topic"], "live", usage
    except (RequestError, ValueError, KeyError, TypeError, IndexError, AttributeError):
        pass
    finally:
        service.limiter.charge(client, usage.get("total_tokens"))
    return "all", "fallback", usage


def answer(api, question, pick, weather, focus, client):
    from . import agent

    result = current(api, focus, pick, weather)
    require(focus.get("id") == result["decisionId"], "Refresh the selected plan.", "STALE_DECISION", 409)
    zh = focus.get("language") == "zh-CN"
    topic = focus.get("topic")
    mode, usage = "computed", {}
    if topic is not None:
        require(topic in TOPICS, "Unknown joint query.")
    else:
        require(
            isinstance(question, str) and 0 < len(question.strip()) <= agent.MAX_QUESTION,
            "Ask a short question about this decision.",
        )
        if agent.live_available():
            topic, mode, usage = _route(api.agent_service(), client, question)
        else:
            topic = "all"
    cards = sections(result, zh)
    title = "当前联合决策" if zh else "Current joint plan"
    actions = []
    for key, (label, detail, evidence) in cards.items():
        if topic in ("all", key):
            actions.append({"priority": "next", "title": label, "detail": detail, "evidence": evidence})
    rev = result["decisionId"]
    summary = (
        f"仅依据当前输入 · {pick} · {rev[:10]}。修改条件后需重新计算。"
        if zh
        else f"Current inputs only · {pick} · {rev[:10]}. Edit the plan to test different assumptions."
    )
    return {
        "headline": title,
        "summary": summary,
        "actions": actions,
        "caveats": list(assumption_lines(result, zh)),
        "confidence": "high",
        "decisionId": rev,
        "topic": topic,
        "mode": mode,
        "usage": usage,
        "answerSource": "joint",
        "sessionId": None,
        "contextUsed": False,
        "scenario": {"pickDay": pick, "weatherMode": weather},
        "readOnly": True,
        "toolTrace": [
            {
                "name": "inspect_joint",
                "ok": True,
                "executed": True,
                "arguments": {"topic": topic},
                "summary": f"{result['version']} · {topic} · {rev}",
            }
        ],
    }
