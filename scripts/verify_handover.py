"""Real HTTPS check for a dedicated local exercise. Does not print credentials or tickets."""

import argparse
import json
import ssl
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from rehearsal.engine import order_manifest
from rush.api import Api
from rush.data import PICK_DAY, load_csv
from scripts.verify_joint import scenario

BASE = "/holiday-rush/api/holiday-rush/"
SHIFT = BASE + "shift"


def check_contention(owner, reader, other, approval, withdraw_other):
    # A synchronized, bounded test. The other exercise must remain independently revocable.
    barrier = threading.Barrier(13, timeout=15)

    def run(index):
        barrier.wait()
        if index == 12:
            time.sleep(0.1)
        started = time.monotonic()
        if index == 12:
            result = other.send(withdraw_other)
            assert result["state"] == "withdrawn"
        else:
            result = (reader if index % 2 else owner).send({"action": "check"})
            assert result["state"] == "confirmed" and result["approval"] == approval
        return {"state": result["state"], "ms": round(1000 * (time.monotonic() - started))}

    # shift.conf permits four requests per second with a burst of 13. Reserve
    # that burst for the simultaneous requests only, then let it drain before
    # asserting access errors. A gateway 429 must never count as a 403.
    burst_seconds = 13 / 4 + 0.1
    time.sleep(burst_seconds)
    with ThreadPoolExecutor(13) as pool:
        rows = list(pool.map(run, range(13)))
    time.sleep(burst_seconds)
    return {"simultaneousChecks": 12, "checks": rows[:-1], "otherWithdrawal": rows[-1]}


def verify(port, certificate, parallel=False):
    if not 1024 <= port <= 65535 or port in (58173, 58174):
        raise ValueError("Choose the dedicated localhost HTTPS rehearsal port.")
    origin = f"https://localhost:{port}"
    tls = ssl.create_default_context(cafile=certificate)
    desk = Api(load_csv(Path(".local/official-template/dataset")), None, "official-csv")

    last_serial = 0.0

    def request(body=None, expected=200, path=SHIFT, extra=None):
        nonlocal last_serial
        if path == SHIFT and threading.current_thread() is threading.main_thread():
            # Pace serial checks on fast machines. Keep worker races simultaneous.
            delay = last_serial + 0.26 - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            last_serial = time.monotonic()
        headers = {"Origin": origin, "Content-Type": "application/json", "X-HR-Shift": "1", **(extra or {})}
        req = Request(origin + path, None if body is None else json.dumps(body).encode(), headers)
        try:
            res = urlopen(req, context=tls, timeout=40)
        except HTTPError as exc:
            res = exc
        with res:
            if res.status not in (expected if isinstance(expected, tuple) else (expected,)):
                reason = (
                    json.load(res).get("error", {}).get("code")
                    if res.headers.get_content_type() == "application/json"
                    else "gateway"
                )
                raise AssertionError((path, (body or {}).get("action"), res.status, reason))
            assert res.url == origin + path
            cookies = res.headers.get_all("Set-Cookie") or []
            assert "no-store" in res.headers.get("Cache-Control", "")
            assert not res.headers.get("Authorization") and not res.headers.get("WWW-Authenticate")
            if res.headers.get_content_type() != "application/json":
                assert res.status >= 400
                return {}, ""
            value = json.load(res)
            assert not {"owner", "ownerKey", "readKey", "cookie", "key"} & value.keys()
            assert len(cookies) <= 1
            return value, cookies[0] if cookies else ""

    def desk_request(route, body=None):
        value, cookie = request(body, path=BASE + route)
        assert not cookie
        return value

    class Tab:
        def __init__(self):
            value, cookie = request({"action": "open"})
            prefix = "__Secure-HRShift" + value["slot"] + "="
            assert cookie.startswith(prefix) and "domain=" not in cookie.lower()
            flags = {k.strip().lower() for k in cookie.split(";")[1:]}
            assert {"secure", "httponly", "samesite=strict", "path=" + SHIFT} <= flags
            self.headers = {"X-HR-Tab": value["slot"], "Cookie": cookie.split(";")[0]}

        def send(self, body, status=200):
            value, cookie = request(body, status, extra=self.headers)
            if body["action"] == "leave" and status == 200:
                assert "1970" in cookie
            else:
                assert not cookie
            return value

    assert request() == ({"enabled": True, "protocol": "shift-v1"}, "")
    assert desk_request("health")["source"] == "sco"
    baseline = desk_request("dispatch/overview")
    inventory = desk_request("inventory/fefo?itemId=PART004")
    issue = desk_request("weather/humidity?mode=demo")["issueId"]
    assert issue
    for path in ("/_local/rehearsal", "/hr-shift/exchange", "/holiday-rush/_local/rehearsal"):
        request(path=path, expected=404)
    request(path=SHIFT + "?test=1", expected=400)
    for bad in (
        {"Origin": "https://example.invalid"},
        {"Origin": ""},
        {"X-HR-Shift": ""},
        {"Content-Type": "text/plain"},
    ):
        request({"action": "open"}, 403, extra=bad)
    request({"action": "open", "role": "owner"}, 400)
    check = {"action": "check"}
    request(check, 403)
    owner, separate = Tab(), Tab()
    request(check, 403, extra={"X-HR-Tab": owner.headers["X-HR-Tab"]})
    request(check, 403, extra={**separate.headers, "X-HR-Tab": owner.headers["X-HR-Tab"]})

    def inputs(day, amount, protect, target):
        model = desk_request("dispatch/joint", scenario(desk.dispatch(day), amount, protect, target))
        return model, {k: model[k] for k in ("decisionId", "scenario")}

    model, primary = inputs(PICK_DAY, 50, "overdue", 135)
    second_model, secondary = inputs(date(2026, 12, 15), 62, "current", 151)
    start = {"action": "start", **primary}
    owner.send({**start, "decisionId": "0" * 64}, 409)
    owner.send({**start, "key": "untrusted"}, 400)
    owner.send(check, 403)
    with ThreadPoolExecutor(2) as pool:
        first, dup = list(pool.map(owner.send, (start, start)))
    assert first["runId"] == dup["runId"] and first["role"] == "owner"
    other = separate.send({"action": "start", **secondary})
    assert first["runId"] != other["runId"]
    owner.send({"action": "start", **secondary}, 409)
    owner.send({"action": "check", "runId": other["runId"]}, 400)

    def grant(action, record):
        return {"action": action, **{k: record[k] for k in ("decisionId", "version", "accessVersion")}}

    owner.send(grant("invite", first), 409)

    def ready(tab, run, decision):
        end = time.monotonic() + 120
        while time.monotonic() < end:
            record = tab.send(check)
            assert record["issueId"] == issue and record["runId"] == run["runId"]
            if record["state"] == "pending":
                time.sleep(3)
                continue
            assert record["state"] == "ready", (record["state"], record["nativeStatus"])
            assert record["issueStatus"] == "open" and record["inspection"] == "pending"
            assert record["decisionId"] == decision["decisionId"]
            winner = next(o for o in record["options"] if o["snapshotId"] == record["snapshotId"])
            plan = decision["minimum"]["plan"]
            assert winner["manifest"] == order_manifest(plan["retained"] + plan["entered"])
            assert winner["extra"] == decision["minimum"]["quantity"] and winner["ready"] == plan["ready"]
            lower = record["nativeProof"]["atOneLess"]
            assert lower["snapshotId"] not in {o["snapshotId"] for o in record["options"]}
            assert {k: v for k, v in lower.items() if k != "snapshotId"} == decision["minimum"]["atOneLess"]
            return record
        raise AssertionError("SAM queue did not complete within two minutes")

    a = ready(owner, first, model)
    b = ready(separate, other, second_model)
    confirm = {"action": "confirm", **primary, "version": 1, "snapshotId": a["snapshotId"]}
    owner.send({**confirm, "snapshotId": b["snapshotId"]}, 409)
    owner.send({**confirm, "scenario": {**primary["scenario"], "target": 136}}, 409)
    owner.send({**confirm, "version": 0}, 409)
    separate.send(confirm, 409)
    with ThreadPoolExecutor(2) as pool:
        approved, duplicate = list(pool.map(owner.send, (confirm, confirm)))
    assert approved == duplicate and approved["state"] == "confirmed" and approved["version"] == 2
    assert approved["approval"]["displaced"] == model["minimum"]["plan"]["displaced"]
    assert approved["approval"]["inspection"] == "pending"
    owner.send({"action": "leave"}, 409)
    assert owner.send(check)["approval"] == approved["approval"]

    invitation = grant("invite", approved)
    with ThreadPoolExecutor(2) as pool:
        issued = list(pool.map(lambda _: owner.send(invitation, (200, 409)), range(2)))
    assert sum("ticket" in row for row in issued) == 1
    offered = next(row for row in issued if "ticket" in row)
    share = {"action": "read", "ticket": offered["ticket"]}
    attempt1, attempt2 = Tab(), Tab()
    attempt1.send({**share, "action": "takeover"}, 403)
    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(lambda tab: tab.send(share, (200, 403)), (attempt1, attempt2)))
    assert sum(row.get("role") == "reader" for row in responses) == 1
    index = next(i for i, row in enumerate(responses) if "role" in row)
    reader, unused = (attempt1, attempt2) if index == 0 else (attempt2, attempt1)
    restored = reader.send(check)
    assert restored["approval"] == approved["approval"] and restored["role"] == "reader"
    assert "accessVersion" not in restored and "ticket" not in restored
    withdraw = {"action": "withdraw", "version": 2, "decisionId": a["decisionId"]}
    for data in (confirm, withdraw, grant("recovery", offered), grant("invite", offered)):
        reader.send(data, 403)
    rotated = owner.send(grant("invite", offered))
    reader.send(check, 403)
    recovery = owner.send(grant("recovery", rotated))
    newer = owner.send(grant("recovery", recovery))
    unused.send({"action": "takeover", "ticket": recovery["ticket"]}, 403)
    takeover = {"action": "takeover", "ticket": newer["ticket"]}
    receiver = Tab()
    receiver.send({**takeover, "action": "read"}, 403)
    resumed = receiver.send(takeover)
    assert resumed["role"] == "owner" and resumed["approval"] == approved["approval"]
    unused.send(takeover, 403)
    unused.send({"action": "read", "ticket": rotated["ticket"]}, 403)
    owner.send(check, 403)
    owner.send(withdraw, 403)
    current = receiver.send(grant("invite", resumed))
    assert unused.send({"action": "read", "ticket": current["ticket"]})["approval"] == approved["approval"]
    assert separate.send(check)["decisionId"] == b["decisionId"]
    close_other = {"action": "withdraw", "decisionId": b["decisionId"], "version": 1}
    timing = (
        check_contention(receiver, unused, separate, approved["approval"], close_other) if parallel else None
    )
    with ThreadPoolExecutor(2) as pool:
        withdrawal = pool.submit(receiver.send, withdraw)
        concurrent = pool.submit(receiver.send, confirm, (200, 409))
        final, replay = withdrawal.result(), concurrent.result()
    assert final["state"] == "withdrawn" and final["version"] == 3
    assert replay.get("state") == "confirmed" or replay["error"]["code"] == "WITHDRAWN"
    assert unused.send(check)["state"] == "withdrawn"
    receiver.send(confirm, 409)
    assert receiver.send(withdraw)["state"] == "withdrawn"
    assert separate.send(close_other)["state"] == "withdrawn"
    for tab in (unused, separate, receiver):
        tab.send({"action": "leave"})
        tab.send(check, 403)
    assert desk_request("dispatch/overview") == baseline
    assert desk_request("inventory/fefo?itemId=PART004") == inventory
    assert desk_request("weather/humidity?mode=demo")["issueId"] == issue
    return {
        "status": "PASS",
        "transport": "nginx HTTPS / Web Gateway / IRIS / SAM",
        "parallel": timing,
        "access": [
            "secure scoped HttpOnly cookie",
            "separate tab required",
            "origin and header required",
            "duplicate share conflict",
            "one winner on concurrent redemption",
            "reader cannot write",
            "active owner cannot drop withdrawal authority",
            "owner takeover revokes old grants",
            "old owner rejected",
            "withdrawal propagated",
            "sign-out",
        ],
        "integrity": [
            "two separate pick days",
            "duplicate start and confirm",
            "stale plan blocked",
            "foreign snapshot rejected",
            "inventory and overview unchanged",
            "issue open",
        ],
        "issue": issue,
        "approval": approved["approval"],
        "runs": [
            {
                k: row[k]
                for k in (
                    "runId",
                    "snapshotId",
                    "decisionId",
                    "scenario",
                    "options",
                    "selection",
                    "nativeProof",
                )
            }
            for row in (a, b)
        ],
    }


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions must be enabled.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--certificate", type=Path, required=True)
    parser.add_argument(
        "--parallel", action="store_true", help="Check 12 overlapping reads and another withdrawal"
    )
    args = parser.parse_args()
    print(json.dumps(verify(args.port, args.certificate, args.parallel), indent=2))
