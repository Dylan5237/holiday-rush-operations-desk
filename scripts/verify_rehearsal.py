"""Exercise the private bridge on a dedicated localhost instance. Creates only test comparisons."""

import argparse
import json
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from rehearsal.engine import order_manifest, reference
from rush.api import PREFIX, Api
from rush.data import PICK_DAY, load_csv
from scripts.local_bridge import PATH
from scripts.verify_joint import scenario


def verify(origin):
    url = urlsplit(origin)
    if not url.port or origin != f"http://127.0.0.1:{url.port}" or url.port in (58173, 58174):
        raise ValueError("Use a dedicated IPv4 loopback workbench port.")
    headers = {"Content-Type": "application/json", "Origin": origin, "X-HR-Rehearsal": "local"}

    def send(payload=None, expected=200, path=PATH, extra=None):
        allowed = expected if isinstance(expected, tuple) else (expected,)
        body = None if payload is None else json.dumps(payload).encode()
        req = Request(origin + path, body, {**headers, **(extra or {})})
        try:
            with urlopen(req, timeout=32) as response:
                assert response.status in allowed, (path, expected, response.status)
                return json.load(response)
        except HTTPError as exc:
            assert exc.code in allowed, (path, expected, exc.code)
            return json.load(exc)

    assert send() == {"enabled": True}
    assert send(path=PREFIX + "/health")["source"] == "sco"
    api = Api(load_csv(Path(".local/official-template/dataset")), None, "official-csv")
    baseline = send(path=PREFIX + "/dispatch/overview")
    lot = send(path=PREFIX + "/inventory/fefo?itemId=PART004")
    issue = send(path=PREFIX + "/weather/humidity?mode=demo")["issueId"]
    assert issue

    def inputs(day, quantity, policy, target, limit=None):
        ctx = scenario(api.dispatch(day), quantity, policy, target)
        if limit is not None:
            ctx["relief"]["limit"] = limit
        decision = send(ctx, path=PREFIX + "/dispatch/joint")
        owner = "owner_" + secrets.token_hex(32)
        case = {"key": owner, "decisionId": decision["decisionId"], "scenario": ctx}
        return case, decision, reference(owner)[2]

    first, model, reader = inputs(PICK_DAY, 50, "overdue", 135)
    other, model2, reader2 = inputs(date(2026, 12, 15), 62, "current", 151)
    request = {**first, "action": "start"}
    send(request, 403, extra={"Origin": "https://example.invalid"})
    send(request, 403, extra={"X-HR-Rehearsal": ""})
    send(request, 403, extra={"Host": "example.invalid"})
    send({"action": "check", "key": other["key"]}, 404)
    send({**request, "decisionId": "0" * 64}, 409)
    with ThreadPoolExecutor(2) as pool:
        a, b = list(pool.map(send, (request, request)))
    assert a["runId"] == b["runId"]
    c = send({**other, "action": "start"})
    assert c["runId"] != a["runId"]
    send({**other, "key": first["key"], "action": "start"}, 409)
    send({"action": "check", "key": reader}, 404)
    send({"action": "confirm", "key": reader}, 404)

    def wait_for(case, run, expected):
        end = time.monotonic() + 115
        while time.monotonic() < end:
            value = send({"action": "check", "key": case["key"]})
            assert value["runId"] == run["runId"] and value["issueId"] == issue
            if value["state"] == "pending":
                time.sleep(3)
                continue
            assert value["state"] == "ready", (value["state"], value.get("nativeStatus"))
            assert value["decisionId"] == case["decisionId"]
            assert value["inspection"] == "pending" and value["issueStatus"] == "open"
            choice = next(o for o in value["options"] if o["snapshotId"] == value["snapshotId"])
            plan = expected["minimum"]["plan"]
            assert choice["manifest"] == order_manifest(plan["retained"] + plan["entered"])
            assert choice["extra"] == expected["minimum"]["quantity"] and choice["ready"] == plan["ready"]
            proof = value["nativeProof"]["atOneLess"]
            if proof is not None:
                assert {k: v for k, v in proof.items() if k != "snapshotId"} == expected["minimum"][
                    "atOneLess"
                ]
            else:
                assert choice["extra"] == 0
            return value, choice
        raise AssertionError("SCO did not finish within the local test window")

    ready, choice = wait_for(first, a, model)
    assert {row["rule"]: (row["extra"], row["ready"], row["displaced"]) for row in ready["options"]} == {
        "HR2Minimum": (1, 135, 1),
        "HR2Preserve": (4, 135, 0),
        "HR2Coverage": (19, 140, 0),
    }
    confirm = {**first, "action": "confirm", "version": ready["version"], "snapshotId": ready["snapshotId"]}
    send({**confirm, "version": 0}, 409)
    send({**confirm, "snapshotId": c["runId"]}, 409)
    send({**confirm, "scenario": {**first["scenario"], "target": 136}}, 409)
    with ThreadPoolExecutor(2) as pool:
        one, two = list(pool.map(send, (confirm, confirm)))
    assert one == two and one["version"] == 2 and one["readKey"] == reader
    restored = send({"action": "check", "key": reader})
    assert restored["state"] == "confirmed" and "readKey" not in restored and "key" not in restored
    assert restored["confirmedSnapshotId"] == choice["snapshotId"]
    assert restored["approval"] == one["approval"]
    assert restored["approval"]["orderManifest"] == choice["manifest"]
    assert restored["approval"]["displaced"] == model["minimum"]["plan"]["displaced"]
    assert restored["approval"]["inspection"] == "pending"
    assert restored["runId"] == a["runId"] and restored["decisionId"] == model["decisionId"]
    send({"action": "check", "key": reader2}, 404)
    send({**confirm, "key": reader, "action": "withdraw"}, 404)
    send({**confirm, "key": other["key"]}, 409)
    send({**confirm, "action": "withdraw"}, 409)
    # A replayed confirmation racing withdrawal must never resurrect the record.
    with ThreadPoolExecutor(2) as pool:
        withdrawal = pool.submit(send, {**confirm, "action": "withdraw", "version": 2})
        replay = pool.submit(send, confirm, (200, 409))
        replacement = withdrawal.result()
        old = replay.result()
    assert old == one or old["error"]["code"] == "WITHDRAWN"
    assert replacement["state"] == "withdrawn"
    assert send({"action": "check", "key": reader}) == replacement
    send(confirm, 409)
    ready2, choice2 = wait_for(other, c, model2)
    assert ready2["version"] == 1 and ready2["snapshotId"] != ready["snapshotId"]
    # At a zero limit the only viable option needs no extra receipt. Do not label
    # this as a comparative recommendation when SAM returns no winner.
    single, model3, reader3 = inputs(PICK_DAY, 50, "maximum", 135, limit=0)
    run3 = send({**single, "action": "start"})
    ready3, choice3 = wait_for(single, run3, model3)
    assert ready3["selection"] == "sole" and len(ready3["options"]) == 1
    assert choice3["extra"] == 0 and choice3["lateLost"] == 1
    send({"action": "check", "key": reader3}, 404)
    for case in (other, single):
        assert send({**case, "action": "withdraw", "version": 1})["state"] == "withdrawn"
    assert send(path=PREFIX + "/dispatch/overview") == baseline
    assert send(path=PREFIX + "/inventory/fefo?itemId=PART004") == lot
    assert send(path=PREFIX + "/weather/humidity?mode=demo")["issueId"] == issue
    return {
        "status": "PASS",
        "native": ready["template"],
        "issue": issue,
        "issueStatus": ready2["issueStatus"],
        "sameInventory": True,
        "duplicateStartAndConfirm": True,
        "readerRestored": True,
        "changedPlanBlocked": True,
        "withdrawalPropagated": True,
        "separateExercises": True,
        "approval": restored["approval"],
        "concurrentWithdrawal": True,
        "runs": [
            {
                "runId": checked["runId"],
                "decisionId": checked["decisionId"],
                "selection": checked["selection"],
                "selected": winner,
                "options": checked["options"],
            }
            for checked, winner in ((ready, choice), (ready2, choice2), (ready3, choice3))
        ],
    }


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions must be enabled.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin")
    print(json.dumps(verify(parser.parse_args().origin), indent=2))
