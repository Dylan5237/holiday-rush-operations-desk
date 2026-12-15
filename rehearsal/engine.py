"""Native comparisons for a separate exercise instance. No route in Dispatch or the agent."""

import json
import re
import secrets
from base64 import urlsafe_b64encode
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from types import SimpleNamespace

from rush.data import WAREHOUSE, RequestError, units
from rush.joint import (
    _selected,
    decide,
    decision_id,
    digest,
    exact_frontier,
    recheck,
    require,
    validate_scenario,
)

NATIVE_TEMPLATE = "HolidayRushJointV2"


def order_manifest(keys):
    # SAM 2026.1 impactResult has a 50 character limit. Keep all 256 bits.
    return urlsafe_b64encode(bytes.fromhex(digest(sorted(keys)))).decode().rstrip("=")


def projection(d, result):
    """Freeze the validated order inputs for the SAM worker, without access keys."""
    hold = result["hold"]
    return {
        "warehouse": WAREHOUSE,
        "ids": d.ids,
        "demand": {k: dict(d.demand[k]) for k in d.ids},
        "locked": result["locked"],
        "current": result["basis"]["current"],
        "overdue": result["basis"]["overdue"],
        "target": result["scenario"]["target"],
        "held": hold["lotId"] if hold else "",
        "heldUnits": hold["quantity"] if hold else 0,
        "pickDay": d.pick_day.isoformat(),
        "lines": [
            {
                **{
                    k: result[name][k]
                    for k in (
                        "shipmentLineId",
                        "itemId",
                        "capacity",
                        "usable",
                        "availableDate",
                        "expirationDate",
                    )
                },
                "requested": result[name]["quantity" if name == "receipt" else "limit"],
            }
            for name in ("receipt", "relief")
        ],
        "lots": {
            k: [row["ProductId"], units(row["Quantity"]), row["ExpirationDate"][:10]]
            for k, row in d.lots_by_id.items()
        },
        "cutoff": result["cutoff"],
    }


def evaluate(data, lots, quantity, keep_current=False):
    """SAM transformation. Solve from this option's inventory, then expose typed impacts."""
    expected = data["lots"].copy()
    if data["held"]:
        item, _, expiry = expected[data["held"]]
        expected[data["held"]] = [item, 0, expiry]
    if expected != lots:
        raise ValueError("SCO snapshot differs from the exercise inventory")
    first, extra = data["lines"]
    pick = date.fromisoformat(data["pickDay"])
    cutoff = pick + timedelta(days=21)
    if data["cutoff"] != cutoff.isoformat() or first["shipmentLineId"] == extra["shipmentLineId"]:
        raise ValueError("Invalid SCO planning basis")
    for line in data["lines"]:
        eligible = (
            date.fromisoformat(line["availableDate"]) <= pick
            and date.fromisoformat(line["expirationDate"]) > cutoff
        )
        usable = line["requested"] if eligible else 0
        if not 0 <= line["requested"] <= line["capacity"] or line["usable"] != usable:
            raise ValueError("Inconsistent inbound assumptions in the SCO snapshot")
    # -1 denotes an absent option (e.g. testing one less than zero).
    if not 0 <= quantity <= extra["usable"]:
        return {"acceptable": 0}
    stock = Counter()
    for item, balance, expiry in lots.values():
        if balance > 0 and expiry > data["cutoff"]:
            stock[item] += balance
    stock[first["itemId"]] += first["usable"]
    stock[extra["itemId"]] += quantity
    view = SimpleNamespace(
        ids=data["ids"],
        rank={k: i for i, k in enumerate(data["ids"], 1)},
        demand={k: Counter(v) for k, v in data["demand"].items()},
    )
    locked = set(data["locked"])
    if keep_current:
        locked.update(data["current"])
    ready = _selected(view, exact_frontier(view, stock, locked, extra["itemId"], 0)[0])
    if ready is None or not locked <= ready or len(ready) < data["target"]:
        # SAM omits invalid options from its final report. Keep the independently
        # calculated bound in the rejected snapshot's native context for review.
        feasible = ready is not None and locked <= ready
        return {"acceptable": 0, "testedUnits": quantity, "bestReady": len(ready) if feasible else -1}
    needed = Counter()
    for k in ready:
        needed.update(view.demand[k])
    if needed - stock:
        raise ValueError("Incomplete order in native comparison")
    return {
        "acceptable": 1,
        "extraUnits": quantity,
        "ready": len(ready),
        "displaced": len(set(data["current"]) - ready),
        "lateLost": len(set(data["overdue"]) - ready),
        "manifest": order_manifest(ready),
    }


def reference(key):
    """The one-way derived reader key cannot be used to reconstruct the owner key."""
    if not isinstance(key, str) or not re.fullmatch(r"(owner|read)_[a-f0-9]{64}", key):
        raise RequestError("NO_EXERCISE", "Unknown exercise key.", 404)
    owner = key.startswith("owner_")
    reader = "read_" + sha256(("handover/" + key).encode()).hexdigest() if owner else key
    return sha256(("exercise/" + reader).encode()).hexdigest(), owner, reader


def comparison_plans(api, result):
    """Compare useful spend levels while keeping all of the selected locks."""
    scenario = result["scenario"]
    best = result["minimum"]
    plans = {"HR2Minimum": best}
    if best["maxAtLimit"] > best["plan"]["ready"]:
        # Buying the whole shipment would obscure the actual cost of full coverage.
        top = decide(api, {**scenario, "target": best["maxAtLimit"]})["minimum"]
        plans["HR2Coverage"] = top
    if best["plan"]["displaced"]:
        preserve = decide(api, {**scenario, "policy": "current", "protectOrderIds": result["locked"]})[
            "minimum"
        ]
        # SAM compares distinct budgets. All policies remain inspectable in Today.
        if preserve["feasible"] and preserve["quantity"] not in {v["quantity"] for v in plans.values()}:
            plans["HR2Preserve"] = preserve
    return plans


class PlanReview:
    """One request's fresh computation. Never cached or deserialized from a client."""

    def __init__(self, payload):
        from rush.api import read_sco

        self.api = None
        self.inputs = digest([payload.get("decisionId"), payload.get("scenario")])
        self.invalid = None
        try:
            decision_id(payload)
            validate_scenario(payload.get("scenario"))
            self.api = read_sco()
            self.decision = recheck(self.api, payload)
            self.plans = (
                comparison_plans(self.api, self.decision) if self.decision["minimum"]["feasible"] else {}
            )
        except RequestError as exc:
            self.invalid = RequestError(exc.code, str(exc), exc.status)

    def checked(self, record):
        # Rebind to the actual record under the write lock. A changed scope must
        # never get a result computed for different inputs, even for the same count.
        key = digest([record.get("decisionId"), record.get("scenario")])
        require(
            key == self.inputs
            or (not self.invalid and key == digest([self.decision["decisionId"], self.decision["scenario"]])),
            "Reload the exercise.",
            "CONFLICT",
            409,
        )
        if self.invalid:
            raise self.invalid
        return self.decision


def verified_report(raw, result, api, plans=None):
    """Reject a completed native comparison if its chosen ID set or bounds differ."""
    status = raw["status"]
    if status in ("Created", "In Progress", "InProgress"):
        return {"state": "pending", "nativeStatus": status}
    if status != "Complete":
        return {"state": "failed", "nativeStatus": status}

    def expected(qty, plan):
        return {
            "extra": qty,
            "ready": plan["ready"],
            "displaced": len(plan["displaced"]),
            "lateLost": len(plan["lostOverdue"]),
            "manifest": order_manifest(plan["retained"] + plan["entered"]),
        }

    checks = {
        name: expected(entry["quantity"], entry["plan"])
        for name, entry in (comparison_plans(api, result) if plans is None else plans).items()
    }
    options = []
    rows = raw.get("report", [])
    mismatch = {"state": "mismatch", "nativeStatus": status}
    if not isinstance(rows, list) or len(rows) != len(checks):
        return mismatch
    sole = not raw.get("recommendation") and len(checks) == 1
    chosen = raw.get("recommendation")
    seen = set()
    try:
        for row in rows:
            uid, rule = row["snapshotId"], row["transformationRuleName"]
            if not isinstance(uid, str) or not uid or uid in seen or rule not in checks:
                return mismatch
            seen.add(uid)
            if sole:
                chosen = uid
            items = row["impactResultItems"]
            values = {r["impactName"]: r["impactResult"] for r in items}
            if len(items) != 5 or len(values) != 5:
                return mismatch
            for name in ("HR2ExtraUnits", "HR2Ready", "HR2Displaced", "HR2OverdueLost"):
                if not re.fullmatch(r"[0-9]+", str(values[name])):
                    return mismatch
            impacts = {
                "extra": int(values["HR2ExtraUnits"]),
                "ready": int(values["HR2Ready"]),
                "displaced": int(values["HR2Displaced"]),
                "lateLost": int(values["HR2OverdueLost"]),
                "manifest": values["HR2Manifest"],
            }
            if impacts != checks.pop(rule) or (uid == chosen) != (rule == "HR2Minimum"):
                return mismatch
            options.append({**impacts, "snapshotId": uid, "rule": rule})
    except (KeyError, TypeError, ValueError, OverflowError):
        return mismatch
    return {
        "state": "ready",
        "nativeStatus": status,
        "selection": "sole" if sole else "recommended",
        "snapshotId": chosen,
        "options": options,
    }


def _issue(iris, api):
    linked = api.weather.view("demo")["issueId"]
    rows = iris.sql.exec(
        "SELECT status FROM SC_Data.Issue WHERE uid=? AND impactedObjectId=?", linked, WAREHOUSE
    )
    current = next(iter(rows), None)
    return linked if current and current[0] == "open" else None


def approval(decision, report):
    """Capture exactly what the operator reviewed, without changing the inspection."""
    plan = decision["minimum"]["plan"]
    return {
        "kind": "shift-review-v1",
        "snapshotId": report["snapshotId"],
        "extraUnits": decision["minimum"]["quantity"],
        "ready": plan["ready"],
        "orderManifest": order_manifest(plan["retained"] + plan["entered"]),
        **({"nativeProof": report["nativeProof"]} if "nativeProof" in report else {}),
        "displaced": plan["displaced"],
        "lostOverdue": plan["lostOverdue"],
        "inspection": "pending",
    }


def _start(iris, review, sam, store, payload, scope):
    decision = review.checked(payload)
    minimum = decision["minimum"]
    require(minimum["feasible"], "An achievable plan is required for rehearsal.")
    require(decision["scenario"]["weatherMode"] == "demo", "Rehearsals use the recorded exercise issue only.")
    issue_id = _issue(iris, review.api)
    require(issue_id, "The exercise issue is no longer open.", "STALE_ISSUE", 409)
    qty = minimum["quantity"]
    plans = review.plans
    ref = secrets.token_hex(24)
    data = projection(review.api.dispatch_for(payload["scenario"]["context"]), decision)
    store["input", ref] = json.dumps(data, separators=(",", ":"))
    values = {
        "inputRef": ref,
        "minimum": qty,
        "coverage": plans.get("HR2Coverage", {}).get("quantity", -1),
        "preserve": plans.get("HR2Preserve", {}).get("quantity", -1),
        "baseLocks": 0,
        "keepAll": 1,
        "below": qty - 1,
        "decisionId": decision["decisionId"],
        "pickDay": payload["scenario"]["context"]["pickDay"],
        "issueId": issue_id,
        "target": data["target"],
        "protection": payload["scenario"]["policy"],
        "receiptLine": data["lines"][0]["shipmentLineId"],
        "receiptUnits": data["lines"][0]["requested"],
        "receiptBy": data["lines"][0]["availableDate"],
        "receiptExpiry": data["lines"][0]["expirationDate"],
        "extraLine": data["lines"][1]["shipmentLineId"],
        "extraLimit": data["lines"][1]["requested"],
        "extraBy": data["lines"][1]["availableDate"],
        "extraExpiry": data["lines"][1]["expirationDate"],
        "heldLot": data["held"] or "none",
        "locksManifest": order_manifest(data["locked"]),
        "inventoryAndBom": decision["inputDigest"],
    }
    contexts = [{"parameterName": k, "value": str(v)} for k, v in values.items()]
    run = sam.Start(json.dumps(contexts))
    store["seal", scope] = digest([run, {k: str(v) for k, v in values.items()}])
    return {
        "runId": run,
        "template": NATIVE_TEMPLATE,
        "scenario": decision["scenario"],
        "decisionId": decision["decisionId"],
        "issueId": issue_id,
        "version": 1,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }


def native_bound(rows, run, seal, minimum):
    """Bind the native input context and the rejected lower budget to this exact run."""
    inputs = {}
    snapshots = {}
    for uid, name, value in rows:
        target = snapshots.setdefault(uid, {}) if uid else inputs
        if name in target:
            return None
        target[name] = str(value)
    if not inputs or digest([run, inputs]) != seal:
        return None
    lower = minimum["atOneLess"]
    if not lower:
        return {"atOneLess": None} if minimum["quantity"] == 0 else None
    witnesses = [(uid, row) for uid, row in snapshots.items() if "testedUnits" in row]
    if len(witnesses) != 1:
        return None
    uid, facts = witnesses[0]
    if (
        facts.get("acceptable") != "0"
        or facts["testedUnits"] != str(lower["quantity"])
        or facts.get("bestReady") != str(lower["bestReady"] if lower["locksFeasible"] else -1)
    ):
        return None
    return {"atOneLess": {**lower, "snapshotId": uid}}


def execute(payload):
    """Key-based private console. The site adapter uses server-bound scopes instead."""
    require(isinstance(payload, dict), "Invalid exercise request.")
    scope, owner, reader = reference(payload.get("key"))
    return operate(payload, scope, owner, reader)


def operate(payload, scope, owner, reader=None, *, review=None):
    """Both callers serialize changes in IRIS. Never accept a scope from HTTP."""
    import iris

    action = payload.get("action")
    require(action in ("start", "check", "confirm", "withdraw"), "Unknown exercise operation.")
    store = iris.gref("^HolidayRush.SAM")
    saved = store["exercise", scope]
    record = json.loads(saved) if saved else None
    if not owner and (action != "check" or not record or not record.get("confirmedAt")):
        raise RequestError("NO_EXERCISE", "Unknown exercise key.", 404)
    if not record and action != "start":
        raise RequestError("NO_EXERCISE", "Unknown exercise key.", 404)
    if record and action != "check":
        require(
            record["decisionId"] == payload.get("decisionId"),
            "This key belongs to a different plan.",
            "STALE_DECISION",
            409,
        )
    if record and record.get("withdrawnAt"):
        require(action in ("check", "withdraw"), "This exercise was withdrawn.", "WITHDRAWN", 409)
        return {"state": "withdrawn", "version": record["version"], "withdrawnAt": record["withdrawnAt"]}
    if action == "withdraw":
        require(
            type(payload.get("version")) is int and payload["version"] == record["version"],
            "Reload the exercise.",
            "CONFLICT",
            409,
        )
        record.update(withdrawnAt=datetime.now(timezone.utc).isoformat(), version=record["version"] + 1)
        store["exercise", scope] = json.dumps(record)
        return {"state": "withdrawn", "version": record["version"], "withdrawnAt": record["withdrawnAt"]}

    # The HTTPS site computes before locking. The private console has a dedicated instance.
    if review is None:
        require(not scope.startswith("site-"), "Recheck the exercise.", "CONFLICT", 409)
        review = PlanReview(payload if action in ("start", "confirm") else record)
    api = review.api
    sam = iris.cls("HolidayRushRehearsal.PromiseScenario")
    if not record:
        record = _start(iris, review, sam, store, payload, scope)
        store["exercise", scope] = json.dumps(record)
        return {**record, "state": "pending", "nativeStatus": "Created"}
    if action in ("start", "confirm"):
        review.checked(payload)
    try:
        decision = review.checked(record)
        require(
            _issue(iris, api) == record["issueId"], "Inspect the original issue again.", "STALE_ISSUE", 409
        )
    except RequestError:
        if action == "check":
            return {"state": "stale", "version": record["version"], "decisionId": record["decisionId"]}
        raise
    raw = json.loads(sam.Report(record["runId"]))
    report = verified_report(raw, decision, api, review.plans)
    seal = store["seal", scope]
    if report["state"] == "ready":
        rows = iris.sql.exec(
            "SELECT snapshotId,parameterName,value FROM SC_Core_Analytics_SAM_Data.ContextParameter WHERE contextId=?",
            raw.get("contextId", ""),
        )
        bound = native_bound(rows, record["runId"], seal, decision["minimum"])
        if bound is None:
            report = {"state": "mismatch", "nativeStatus": raw["status"]}
        else:
            report["nativeProof"] = bound
    if action == "confirm":
        require(report["state"] == "ready", "SCO has not confirmed this comparison.", "NOT_READY", 409)
        require(
            type(payload.get("version")) is int
            and payload["version"] == 1
            and payload.get("snapshotId") == report["snapshotId"],
            "Reload the recommendation.",
            "CONFLICT",
            409,
        )
        if not record.get("confirmedAt"):
            record.update(
                confirmedAt=datetime.now(timezone.utc).isoformat(),
                version=2,
                confirmedSnapshotId=report["snapshotId"],
                approval=approval(decision, report),
            )
            store["exercise", scope] = json.dumps(record)
    if record.get("confirmedAt"):
        if (
            report["state"] != "ready"
            or record["confirmedSnapshotId"] != report["snapshotId"]
            or record.get("approval") != approval(decision, report)
        ):
            return {"state": "stale", "version": record["version"], "decisionId": record["decisionId"]}
        report["state"] = "confirmed"
        if owner and reader:
            report["readKey"] = reader
    return {**record, **report, "issueStatus": "open", "inspection": "pending"}


def exchange(raw):
    try:
        result = execute(json.loads(raw))
        return json.dumps({"status": 200, "body": result}, separators=(",", ":"))
    except RequestError as exc:
        return json.dumps({"status": exc.status, "body": {"error": {"code": exc.code, "message": str(exc)}}})
