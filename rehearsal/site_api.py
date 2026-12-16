"""Session binding and one-use transfer for an isolated SCO exercise site.

Recheck the signed grant twice, before planning and at commit. The expensive
read-only work runs outside the short state transactions. No credentials,
raw addresses or invitations are saved in an analysis.
"""

import hashlib
import hmac
import json
import re
import secrets
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from email.utils import formatdate
from http import HTTPStatus

from rush.data import RequestError
from rush.joint import require

from .engine import PlanReview, operate

LIFETIME = 8 * 3600
READ_TTL = 15 * 60
OWNER_TTL = 60 * 60
MAX_RUNS = 128
MAX_IN_FLIGHT = 4
MAX_PER_MINUTE = 8
MAX_PER_ADDRESS = 6
FIELDS = {
    "open": set(),
    "start": {"scenario", "decisionId"},
    "check": set(),
    "confirm": {"scenario", "decisionId", "version", "snapshotId"},
    "withdraw": {"decisionId", "version"},
    "invite": {"decisionId", "version", "accessVersion"},
    "recovery": {"decisionId", "version", "accessVersion"},
    "read": {"ticket"},
    "takeover": {"ticket"},
    "leave": set(),
}


def iso(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat()


class ShiftRateLimit(RequestError):
    def __init__(self, retry_at):
        super().__init__("SHIFT_RATE", "Temporary request limit. Please try again shortly.", 429)
        self.retry_at = iso(retry_at)


def denied():
    raise RequestError("SHIFT_DENIED", "Access is unavailable or expired.", 403)


def current(ok):
    require(ok, "Reload this exercise before continuing.", "CONFLICT", 409)


def queue_depth():
    import iris

    counts = iris.sql.exec(
        "SELECT COUNT(*) FROM SC_Core_Analytics_SAM_Data.ScenarioAnalysis "
        "WHERE status IN ('Created','In Progress','InProgress')"
    )
    return int(next(iter(counts))[0])


def parse(raw):
    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError
        return obj

    try:
        data = json.loads(raw, object_pairs_hook=unique)
    except (ValueError, TypeError, RecursionError) as exc:
        raise RequestError("INVALID_BODY", "Invalid exercise input.") from exc
    require(isinstance(data, dict) and isinstance(data.get("action"), str), "Select an action.")
    action = data["action"]
    require(action in FIELDS and set(data) == FIELDS[action] | {"action"}, "Invalid exercise input.")
    for field in ("version", "accessVersion"):
        if field in data:
            current(type(data[field]) is int)
    return data


class Site:
    def __init__(self, db, now, review=None):
        self.db = db
        self.now = now
        self.review = review
        self.key = db["site", "key"].encode("ascii")
        if len(self.key) != 64:
            raise RuntimeError("Handover is disabled.")

    def sign(self, kind, value):
        return hmac.new(self.key, (kind + "/" + value).encode(), hashlib.sha256).hexdigest()

    def session(self, slot, cookie):
        if not re.fullmatch("[0-9a-f]{32}", slot) or not re.fullmatch(r"[0-9]{10}\.[0-9a-f]{64}", cookie):
            denied()
        end, sig = cookie.split(".")
        if self.now >= int(end) or not hmac.compare_digest(sig, self.sign("session", f"{slot}/{end}")):
            denied()
        return self.sign("seat", slot), int(end)

    def open(self):
        slot, end = secrets.token_hex(16), self.now + LIFETIME
        cookie = str(end) + "." + self.sign("session", f"{slot}/{end}")
        return {"slot": slot, "state": "empty"}, {
            "bind": slot,
            "cookie": cookie,
            "expires": formatdate(end, usegmt=True),
        }

    def capacity(self, address, *, reserve=True):
        # Keep only this five-minute window's pseudonymous address counters.
        db = self.db
        minute, window = self.now // 60, self.now // 300
        if int(db["window"] or 0) != window:
            db.kill(["address"])
            db["window"] = window
        if int(db["minute"] or 0) != minute:
            db["minute"] = minute
            db["starts"] = 0
        addr = self.sign("rate", f"{window}/{address}")
        address_key = ("address", addr)
        if int(db["total"] or 0) >= MAX_RUNS:
            raise RequestError(
                "SHIFT_LIMIT", "Native analysis limit reached. Joint planning remains available.", 429
            )
        # The five-minute window always ends at or after the current minute.
        if int(db[address_key] or 0) >= MAX_PER_ADDRESS:
            raise ShiftRateLimit((window + 1) * 300)
        if int(db["starts"] or 0) >= MAX_PER_MINUTE:
            raise ShiftRateLimit((minute + 1) * 60)
        # Count native jobs under the submission lock, including withdrawn work.
        require(
            queue_depth() < MAX_IN_FLIGHT,
            "The native queue is full. Try again later or use the joint plan.",
            "SHIFT_QUEUE",
            429,
        )
        if reserve:
            for path in (("total",), ("starts",), address_key):
                db[path] = int(db[path] or 0) + 1

    def drop_ticket(self, record, kind):
        ticket = record.pop(kind + "Ticket", None)
        if ticket:
            self.db.kill(["ticket", ticket["hash"]])

    def retire(self, record, role):
        seat = record.pop(role, None)
        if seat:
            self.db.kill(["seat", seat])

    def expire(self, scope, record):
        for role in ("owner", "reader"):
            self.retire(record, role)
            self.drop_ticket(record, role)
        self.db.kill(["access", scope])
        self.db.kill(["expiry", f"{record['end']}/{scope}"])

    def prune(self):
        # Scope count is capped even on a busy host. Never edit SCO history or the inspection.
        for _ in range(4):
            key = self.db.order(["expiry", ""])
            if not key or int(key[:10]) > self.now:
                break
            scope = key[11:]
            raw = self.db["access", scope]
            if raw:
                self.expire(scope, json.loads(raw))
            else:
                self.db.kill(["expiry", key])

    def save(self, scope, access):
        self.db["access", scope] = json.dumps(access, separators=(",", ":"))

    def fetch(self, scope):
        raw = self.db["access", scope]
        if not raw:
            denied()
        record = json.loads(raw)
        if self.now >= record["end"]:
            denied()
        return record

    def issue(self, scope, record, payload, result):
        kind = "reader" if payload["action"] == "invite" else "owner"
        current(
            payload["accessVersion"] == record["revision"]
            and payload["version"] == result["version"]
            and payload["decisionId"] == result.get("decisionId")
        )
        current(result["state"] == "confirmed" or kind == "owner" and result["state"] in ("ready", "pending"))
        self.drop_ticket(record, kind)
        if kind == "reader":
            self.retire(record, "reader")
        code = ("HR-R-" if kind == "reader" else "HR-O-") + secrets.token_urlsafe(24)
        key = self.sign("ticket", code)
        end = min(record["end"], self.now + (READ_TTL if kind == "reader" else OWNER_TTL))
        record[kind + "Ticket"] = {"hash": key, "end": end}
        self.db["ticket", key] = scope
        record["revision"] += 1
        self.save(scope, record)
        return {"ticket": code, "validUntil": iso(end)}

    def ticket(self, payload):
        kind = "owner" if payload["action"] == "takeover" else "reader"
        code = payload["ticket"]
        prefix = "HR-O-" if kind == "owner" else "HR-R-"
        if not isinstance(code, str) or not re.fullmatch(prefix + r"[a-zA-Z0-9_-]{32}", code):
            denied()
        key = self.sign("ticket", code)
        scope = self.db["ticket", key]
        if not scope:
            denied()
        access = self.fetch(scope)
        ticket = access.get(kind + "Ticket")
        if not ticket or self.now >= ticket["end"] or not hmac.compare_digest(ticket["hash"], key):
            denied()
        return scope, access, kind == "owner"

    def redeem(self, seat, scope, access, owner):
        kind = "owner" if owner else "reader"
        result = operate({"action": "check"}, scope, owner, review=self.review)
        current(result["state"] == "confirmed" or kind == "owner" and result["state"] in ("ready", "pending"))
        self.drop_ticket(access, kind)
        self.retire(access, kind)
        if kind == "owner":
            self.drop_ticket(access, "reader")
            self.retire(access, "reader")
            access["revision"] += 1
        access[kind] = seat
        self.db["seat", seat] = scope
        self.save(scope, access)
        return self.view(result, access, owner)

    def authorize(self, data, seat):
        scope = self.db["seat", seat]
        action = data["action"]
        if action in ("read", "takeover"):
            if scope:
                denied()
            return self.ticket(data)
        if not scope:
            if action == "start":
                return None, None, True
            denied()
        access = self.fetch(scope)
        owner = access.get("owner") == seat
        if not owner and (action != "check" or access.get("reader") != seat):
            denied()
        return scope, access, owner

    def source(self, data, slot, cookie, address, exercises):
        seat, _ = self.session(slot, cookie)
        scope, access, _ = self.authorize(data, seat)
        if not scope:
            # Do not read 17 ERP tables for a request the worker cannot accept.
            self.capacity(address, reserve=False)
        if access and access.get("withdrawn"):
            return scope, None
        if data["action"] in ("start", "confirm"):
            return scope, data
        raw = exercises["exercise", scope]
        if not raw:
            denied()
        return scope, json.loads(raw)

    def leave(self, seat, slot):
        scope = self.db["seat", seat]
        raw = self.db["access", scope] if scope else None
        if raw:
            access = json.loads(raw)
            if self.now >= access["end"]:
                # A recipient's signed cookie can outlive the original exercise.
                self.expire(scope, access)
            elif seat == access.get("reader"):
                self.retire(access, "reader")
                self.save(scope, access)
            elif seat == access.get("owner"):
                # An accidental sign-out must not orphan a live handover.
                current(access.get("withdrawn"))
                self.retire(access, "owner")
                self.save(scope, access)
        elif scope:
            self.db.kill(["seat", seat])
        return {"state": "empty"}, {"bind": slot, "cookie": "", "expires": formatdate(0, usegmt=True)}

    @staticmethod
    def view(result, access, owner):
        return {
            **result,
            "role": "owner" if owner else "reader",
            "expiresAt": iso(access["end"]),
            **({"accessVersion": access["revision"]} if owner else {}),
        }

    def execute(self, data, slot, cookie, address, initial_scope=None):
        action = data["action"]
        if action == "open":
            require(not slot, "A new tab is required.")
            self.prune()
            return self.open()
        seat, end = self.session(slot, cookie)
        if action == "leave":
            return self.leave(seat, slot)
        scope, access, owner = self.authorize(data, seat)
        if initial_scope and scope != initial_scope:
            denied()
        if action in ("read", "takeover"):
            return self.redeem(seat, scope, access, owner), {}
        if action == "start" and not scope:
            self.capacity(address, reserve=True)
            scope = "site-" + secrets.token_hex(24)
            result = operate(data, scope, True, review=self.review)
            access = {"owner": seat, "end": end, "revision": 1}
            self.db["seat", seat] = scope
            self.db["expiry", f"{end}/{scope}"] = 1
            self.save(scope, access)
            return self.view(result, access, True), {}
        extra = {}
        if action in ("invite", "recovery"):
            result = operate({"action": "check"}, scope, True, review=self.review)
            extra = self.issue(scope, access, data, result)
        else:
            result = operate(data, scope, owner, review=self.review)
            if action == "withdraw":
                access["withdrawn"] = True
                for kind in ("owner", "reader"):
                    self.drop_ticket(access, kind)
                self.save(scope, access)
        return {**self.view(result, access, owner), **extra}, {}


@contextmanager
def transaction(iris):
    lock = ["^HolidayRush.ShiftGate"]
    if not iris.lock(lock, 5):
        raise RequestError("SHIFT_BUSY", "Please check again.", 503)
    try:
        level = iris.tlevel()
        iris.tstart()
        try:
            yield
            iris.tcommit()
        finally:
            if iris.tlevel() > level:
                iris.trollbackone()
    finally:
        iris.unlock(lock)


def exchange(raw, slot, cookie, address):
    import iris

    extra = {}
    try:
        data = parse(raw)
        db = iris.gref("^HolidayRush.Shift")
        slot, cookie = slot or "", cookie or ""
        scope = review = None
        if data["action"] not in ("open", "leave", "withdraw"):
            with transaction(iris):
                scope, payload = Site(db, int(time.time())).source(
                    data, slot, cookie, address, iris.gref("^HolidayRush.SAM")
                )
            if payload:
                review = PlanReview(payload)
        with transaction(iris):
            site = Site(db, int(time.time()), review)
            body, extra = site.execute(data, slot, cookie, address, scope)
        status = 200
    except RequestError as exc:
        status = exc.status
        body = {"error": {"code": exc.code, "message": str(exc)}}
        if isinstance(exc, ShiftRateLimit):
            body["error"]["retryAt"] = exc.retry_at
    return json.dumps(
        {"code": status, "status": f"{status} {HTTPStatus(status).phrase}", "body": body, **extra},
        separators=(",", ":"),
    )
