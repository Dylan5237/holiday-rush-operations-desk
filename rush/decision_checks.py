"""Bind critical claims to one simulation, independently of numeric token matches."""

import re


def _claim(kind, value, expected, reason):
    return {"kind": kind, "value": str(value), "expected": [str(expected)],
            "ok": value == expected, "text": reason}


def _decision_texts(answer):
    yield answer.get("headline", "")
    yield answer.get("summary", "")
    for action in answer.get("actions", []):
        yield action.get("title", "")
        yield action.get("detail", "")
    for metric in answer.get("metrics", []):
        yield " ".join(metric.get(k, "") for k in ("label", "value", "detail"))


def _receipt_conflict(text, result, quantity):
    """Catch explicit prose contradictions even if the structured check was copied correctly."""
    def order_ref(row):
        return (rf"(?:{re.escape(row['customerName'])}|{row['orderId'][:8]}|"
                rf"(?:rank\s*#?|#){row['rank']}\b)")

    target = result["target"]
    words = {1: "one", 2: "two", 3: "three"}
    count = rf"(?:{quantity}|{words.get(quantity, quantity)})"
    amount = rf"\b{count}[- ]+(?:packs?|units?)\b"
    order = rf"(?:{order_ref(target)}|the target(?: order)?)"
    # In "A stays blocked and B enters", the verb belongs to B. Keep "A gets
    # the missing unit and becomes ready" together when the subject is unchanged.
    switches = [r"(?:\d+|one|two|three)[- ]+(?:packs?|units?)\b"]
    switches.extend(order_ref(row) for row in result["enteredOrders"] + result["displacedOrders"]
                    if row["orderId"] != target["orderId"])
    boundary = (r"[.;!?\n]|\b(?:but|while|whereas|instead|with|at)\b"
                rf"|(?:,|\band\b)\s*(?={'|'.join(switches)})")
    for part in re.split(boundary, text, flags=re.I):
        if re.search(r"\b(?:not|no|never|cannot|insufficient|doesn't|won't|isn't|can't)\b", part, re.I):
            continue
        if re.search(rf"{amount},?\s+(?:already\s+)?(?:makes?|clears?|covers?|secures?|unlocks?)\s+{order}", part, re.I):
            return True
        if re.search(rf"{amount},?\s+{order}[^;]{{0,65}}?\b(?:enters|becomes ready|is ready|is covered)\b", part, re.I):
            return True
    return False


def _unchanged_summary(result, chinese):
    line, prior = result["receiptLine"], result["comparison"]
    pick = result["context"]["pickDay"]
    counts = dict.fromkeys((prior["receiptQty"], line["receivedQty"]))
    rows = result["unchangedOrders"]
    if chinese:
        unit = "包" if line["unit"] == "pack" else "件"
        totals = "，".join(f"{qty} {unit}可配齐 {prior['ready']} 单" for qty in counts)
        statuses = "，".join(f"{r['customerName']} (#{r['rank']}) {'已就绪' if r['ready'] else '受阻'}" for r in rows)
        reason = ""
        if line["availableDate"] and line["availableDate"] > pick:
            reason = f"到货晚于 {pick} 的拣货日。"
        elif "shelf-life" in (result["target"].get("reason") or ""):
            reason = "该批次未满足保质期要求。"
        return (f"{line['supplierName']}，{line['availableDate']} 可用，{line['expirationDate']} 到期。"
                f"{reason}{totals}。拣货名单不变，{statuses}。")
    totals = " ".join(f"{qty} {line['unit']}{'' if qty == 1 else 's'} → {prior['ready']} ready." for qty in counts)
    statuses = ", ".join(f"{r['customerName']} (#{r['rank']}) {'ready' if r['ready'] else 'blocked'}" for r in rows)
    return (f"{line['supplierName']} · available {line['availableDate']}, expires {line['expirationDate']}. "
            f"{totals} Pick list for {pick} unchanged. {statuses}. "
            + (result["target"].get("reason") or "")).strip()


def _receipt_summary(result, chinese=False):
    if result.get("unchangedOrders"):
        return _unchanged_summary(result, chinese)
    target = result["target"]
    prior = result["comparison"]
    line = result["receiptLine"]

    def case(qty, count, ready):
        units = line["unit"] + ("" if qty == 1 else "s")
        status = "ready" if ready else "blocked"
        return f"{qty} {units} → {count} ready, {target['customerName']} (#{target['rank']}) {status}."

    def names(rows):
        return ", ".join(f"{r['customerName']} (#{r['rank']}, committed ship date {r['committedShipDate']})"
                         for r in rows[:3])

    parts = [case(prior["receiptQty"], prior["ready"], prior["target"]["ready"]),
             case(line["receivedQty"], result["summary"]["simulatedReady"], target["ready"])]
    for label, key in (("Entering", "enteredOrders"), ("Losing coverage", "displacedOrders")):
        if result[key]:
            parts.append(f"{label} when switching from {prior['receiptQty']} to {line['receivedQty']}: "
                         f"{names(result[key])}.")
    context = (f"{line['supplierName']} · available {line['availableDate']}, expires {line['expirationDate']}. ")
    if target.get("reason"):
        parts.append(target["reason"])
    return context + " ".join(parts)


def _receipt_fallback(results, chinese=False):
    # A follow-up may test both a late delivery and an on-time alternative.
    # Preserve every distinct scenario, including ones that change no orders.
    summaries, evidence = [], {}
    receipts = [r for r in results if "receiptLine" in r and "comparison" in r]
    for row in receipts:
        text = _receipt_summary(row, chinese)
        if text not in summaries:
            summaries.append(text)
        for item in row["evidence"]:
            evidence[item["type"], item["id"]] = item
    records = sorted(evidence.values(), key=lambda item: item["type"] != "shipment")
    return {"evidence": records}, " ".join(summaries)


def _review_unchanged(answer, results, result, review, chinese):
    """The model selects an action. All visible customer outcomes come from the current trial."""
    rows = result["unchangedOrders"]
    expected = {key: sorted(row["rank"] for row in rows if row["ready"] is ready)
                for key, ready in (("readyRanks", True), ("blockedRanks", False))}
    review = review if isinstance(review, dict) else {}
    reported = {}
    for key in expected:
        ranks = review.get(key)
        if isinstance(ranks, list) and all(type(rank) is int for rank in ranks):
            reported[key] = sorted(ranks)
    check = _claim("receipt-orders", reported, expected,
                   "Check each order against the current pick list at both quantities.")
    records, summary = _receipt_fallback(results, chinese)
    step = review.get("nextStep")
    allowed = ("review",) if result["target"]["ready"] else ("alternative", "escalate")
    if not check["ok"] or step not in allowed:
        if check["ok"]:
            check = _claim("receipt-action", "unsupported", " or ".join(allowed),
                           "The next step must match the target's current coverage.")
        return check, (records, summary)
    # Correct structured data can still accompany contradictory free text,
    # including in a caveat or a model-written evidence label. Project only checked fields.
    if chinese:
        headline = "到货试算 · 拣货名单不变"
        actions = {
            "alternative": ("核实备选货源", "确认合格库存能否在拣货日当天或更早到位，重新试算后再承诺发货。"),
            "escalate": ("协调受阻订单", "在早会上说明缺口，确认新的到货时间后再向客户承诺。"),
            "review": ("复核原分配", "没有这批到货，目标订单也已配齐。"),
        }
    else:
        headline = "Receipt check · No change to the pick list"
        actions = {
            "alternative": ("Check another source", "Confirm eligible stock can arrive by the pick day. "
                            "Re-run the trial before promising shipment."),
            "escalate": ("Escalate the blocked order", "Flag the missed coverage at standup and confirm a new ETA "
                         "before making a customer commitment."),
            "review": ("Review the existing allocation", "The target is already covered without this receipt."),
        }
    title, detail = actions[step]
    if sum("receiptLine" in row and "comparison" in row for row in results) > 1:
        headline = "按到货方案比较拣货名单" if chinese else "Pick lists by receipt scenario"
        line = result["receiptLine"]
        title = f"{line['supplierName']} · {line['availableDate']} · {title}"
    answer.update({
        "answerSource": "receipt-review", "summary": summary, "headline": headline,
        "actions": [{"title": title, "detail": detail, "priority": "now", "evidence": records["evidence"][:6]}],
        "metrics": [], "assumptions": [],
        "caveats": ["订单状态来自本轮只读试算。" if chinese else "Order status comes from the current read-only simulation."],
    })
    return check, None


def _hold_summary(result):
    summary = result["summary"]
    destinations = ", ".join(
        f"{group['orderCount']} to " + " + ".join(lot["expirationDate"] or "unknown expiry"
                                                 for lot in group["lots"])
        for group in result["reassignmentGroups"]
    )
    lost = ", ".join(f"{r['customerName']} (#{r['rank']})" for r in result["sample"]["blockedOrders"][:3])
    return (f"Inspect first. If quality confirms a hold, ready orders go from {summary['baselineReady']} "
            f"to {summary['simulatedReady']}. {summary['reassignedCount']} reassigned by lot expiry: "
            f"{destinations}. Unallocated eligible units: {summary['unallocatedEligibleQty']}."
            + (f" Lost coverage includes {lost}." if lost else ""))


def scope_checks(answer, facts):
    """Do not let an item or example count pass as a matching overall total."""
    checks = []
    sources = facts.get("tools", []) or [facts.get("humidity", {}), facts.get("chase", {})]
    lots = {r["lotCount"] for r in sources if "lotCount" in r}
    past = {r["pastEtaCount"] for r in sources if "pastEtaCount" in r}
    readings = {r["weatherContext"]["latestOutdoorRHPct"] for r in sources
                if (r.get("weatherContext") or {}).get("latestOutdoorRHPct") is not None}
    for text in _decision_texts(answer):
        if len(readings) == 1:
            for match in re.finditer(
                r"\b(?:RH|relative humidity|outdoor humidity)\s*(?:is|at|reads?|:|=)?\s*(\d+(?:\.\d+)?)\s*%?",
                text, re.I,
            ):
                if re.search(r"threshold(?:\s+of)?\s*$", text[:match.start()], re.I):
                    continue
                checks.append(_claim("humidity-reading", float(match[1]), next(iter(readings)),
                                     "Use the observed outdoor humidity, not the inspection threshold."))
        if len(lots) == 1:
            for match in re.finditer(r"\b(\d+)\s+(?:eligible\s+)?soft[- ]goods\s+lots\b", text, re.I):
                checks.append(_claim("eligible-lots", int(match[1]), next(iter(lots)),
                                     "Use the total eligible lots, not the number of items."))
        if len(past) == 1:
            for match in re.finditer(
                r"\b(\d+|one|two|three|four|five|six)\s+(?:of\s+\d+\s+)?"
                r"(?:(?:supplier|matching|in-transit|inbound|shipment)\s+)*"
                r"(?:past[- ]ETA\s+lines|lines (?:are |have |already |with )*past(?:-due)? ETAs?)\b",
                text, re.I,
            ):
                # A supplier's own lanes are a subset of the full chase queue.
                prefix = text[:match.start()].rstrip()
                if re.search(r"(?:\bits|\btheir|\bhas|\bwith|\bof|['’]s)$", prefix, re.I):
                    continue
                words = ["zero", "one", "two", "three", "four", "five", "six"]
                count = int(match[1]) if match[1].isdigit() else words.index(match[1].lower())
                checks.append(_claim("past-eta", count, next(iter(past)),
                                     "Use the full past-ETA line count for this snapshot."))
    return checks


def validate_decisions(answer, results, question=""):
    """Check the current turn only. Never use earlier numbers to validate a new allocation."""
    checks = []
    chinese = bool(re.search(r"[\u4e00-\u9fff]", question or ""))
    receipt_check = answer.pop("receiptCheck", None)
    receipt_review = answer.pop("receiptReview", None)
    # A window may contain a main comparison and a separate baseline lookup.
    comparisons = [r for r in results if r.get("receiptLine") and r.get("comparison", {}).get("receiptQty")
                   and r["comparison"].get("target") and r["target"]["ready"] != r["comparison"]["target"]["ready"]]
    if comparisons:
        result = comparisons[-1]
        target, prior = result["target"], result["comparison"]
        current_qty = result["receiptLine"]["receivedQty"]
        ready, blocked = ((current_qty, prior["receiptQty"]) if target["ready"]
                          else (prior["receiptQty"], current_qty))
        expected = {"targetRank": target["rank"], "readyQty": ready, "blockedQty": blocked}
        if not isinstance(receipt_check, dict) or any(type(receipt_check.get(k)) is not int for k in expected):
            receipt_check = None
        checks.append(_claim("receipt-target", receipt_check, expected,
                             "The receipt quantities must match the target order's status in both scenarios."))
        if any(_receipt_conflict(text, result, blocked) for text in _decision_texts(answer)):
            checks.append(_claim("receipt-advice", "ready", "blocked",
                                 f"Rank {target['rank']} is blocked at quantity {blocked}."))
        if not all(check["ok"] for check in checks):
            return checks, _receipt_fallback(results, chinese)
    for result in results:
        groups = result.get("reassignmentGroups", [])
        if (groups and result["summary"]["unallocatedEligibleQty"] == 0
                and result["summary"]["blockedCount"]):
            direct_allocation = (r"\b(?:re-?source|allocate|pull|take|reserve|fill|cover)\b"
                                 r"[^.;\n]{0,60}\b(?:from|using|to)\s+(?:the\s+)?(?:replacement\s+)?lot\b")
            if any(re.search(direct_allocation, text, re.I)
                   and not re.search(r"\b(?:no|cannot|never|not|can't)\b", text, re.I)
                   for text in _decision_texts(answer)):
                checks.append(_claim("stock-after-hold", "spare", 0,
                                     "All remaining stock of this item is already allocated."))
                return checks, (result, _hold_summary(result))
        if len(groups) < 2:
            continue
        total = result["reassignedCount"]
        single_lot = (rf"\b{total}\b[^.;\n\d]{{0,48}}\b(?:to|onto)\s+"
                      r"(?:(?:the|one|a|another|a single|the same|later-expiring|eligible|replacement)\s+)*lot\b")
        if any(re.search(single_lot, text, re.I) for text in _decision_texts(answer)):
            checks.append(_claim("lot-destinations", 1, len(groups),
                                 "The reassigned orders have multiple destination lot groups."))
            return checks, (result, _hold_summary(result))
    unchanged = [r for r in results if r.get("unchangedOrders")]
    if unchanged:
        check, correction = _review_unchanged(answer, results, unchanged[-1], receipt_review, chinese)
        checks.append(check)
        return checks, correction
    return checks, None


def withhold_advice(answer, result, summary):
    """Show the actual engine result instead of endorsing an unverified operational instruction."""
    answer.update({
        "headline": "Simulation result · AI recommendation withheld",
        "summary": summary, "confidence": "low", "answerSource": "simulation",
        "actions": [{"title": "Review the simulation before acting",
                     "detail": "The AI recommendation did not pass the decision check. No changes were made.",
                     "priority": "now", "evidence": result["evidence"][:6]}],
        "metrics": [], "assumptions": [], "caveats": ["Only the read-only engine result is shown."],
    })
