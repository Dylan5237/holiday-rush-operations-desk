"""Boundary cases that should never require waiting eight hours or filling a real SCO database."""

import unittest
from unittest.mock import patch

from rehearsal.engine import native_bound
from rehearsal.site_api import (
    LIFETIME,
    MAX_IN_FLIGHT,
    MAX_PER_ADDRESS,
    MAX_PER_MINUTE,
    MAX_RUNS,
    OWNER_TTL,
    READ_TTL,
    Site,
    iso,
    parse,
)
from rush.data import RequestError
from rush.joint import digest
from scripts.configure_handover import public_origin


class Nodes(dict):
    """In-memory subset of the gref interface. The HTTPS suite exercises real locking and rollback."""

    def __getitem__(self, key):
        return self.get(key if isinstance(key, tuple) else (key,))

    def __setitem__(self, key, value):
        super().__setitem__(key if isinstance(key, tuple) else (key,), value)

    def kill(self, prefix):
        for key in list(self):
            if key[: len(prefix)] == tuple(prefix):
                del self[key]

    def order(self, args):
        return min((k[1] for k in self if k[0] == args[0]), default="")


class Handover(unittest.TestCase):
    def setUp(self):
        self.now = 1_800_000_000
        self.db = Nodes()
        self.db["site", "key"] = "a" * 64
        self.site = Site(self.db, self.now)

    def new_tab(self):
        info, auth = self.site.open()
        return info["slot"], auth["cookie"]

    def error(self, code, fn, *args):
        with self.assertRaises(RequestError) as failure:
            fn(*args)
        self.assertEqual(failure.exception.code, code)
        return failure.exception

    def test_exact_origin_and_closed_verb_contract(self):
        for name in ("https://localhost:58715", "https://warehouse.example"):
            self.assertEqual(public_origin(name), name)
        for bad in (
            "http://localhost",
            "https://host/path",
            "https://host/",
            "https://name@host",
            "https://user:pass@host",
            "https://host?x",
            "https://host\n",
            "https://host:443",
        ):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                public_origin(bad)
        for bad in (
            '{"action":"open","action":"check"}',
            "[]",
            '{"action":"open","key":"x"}',
            '{"action":"resolve"}',
            '{"action":"check","role":"owner"}',
        ):
            with self.assertRaises(RequestError):
                parse(bad)
        self.error("CONFLICT", parse, '{"action":"withdraw","version":true,"decisionId":"x"}')

    def test_authentication_deadline_is_enforced_by_server(self):
        slot, cookie = self.new_tab()
        self.assertEqual(self.site.session(slot, cookie)[1], self.now + LIFETIME)
        self.error("SHIFT_DENIED", self.site.session, self.new_tab()[0], cookie)
        self.error("SHIFT_DENIED", self.site.session, slot, "")
        self.error("SHIFT_DENIED", self.site.session, slot, str(self.now + LIFETIME + 60) + cookie[10:])
        self.site.now += LIFETIME
        self.error("SHIFT_DENIED", self.site.session, slot, cookie)

    @patch("rehearsal.site_api.queue_depth", return_value=0)
    @patch("rehearsal.site_api.operate")
    def test_ticket_lifetimes_hashes_and_scope_expiry(self, execute, _depth):
        execute.return_value = {"state": "confirmed", "version": 2, "decisionId": "abc"}
        tab, extra = self.new_tab(), self.new_tab()

        def call(data, seat=tab):
            return self.site.execute(data, *seat, "192.0.2.1")[0]

        self.assertEqual(call({"action": "start"})["role"], "owner")
        self.error("CONFLICT", call, {"action": "leave"})
        self.assertEqual(call({"action": "check"})["role"], "owner")
        approval = {"decisionId": "abc", "version": 2}
        first = call({"action": "invite", "accessVersion": 1, **approval})
        second = call({"action": "recovery", "accessVersion": 2, **approval})
        for secret in (first["ticket"], second["ticket"], *tab, "192.0.2.1"):
            self.assertNotIn(secret, str(self.db))
        self.site.now = self.now + READ_TTL
        self.error("SHIFT_DENIED", call, {"action": "read", "ticket": first["ticket"]}, extra)
        self.site.now = self.now + OWNER_TTL
        self.error("SHIFT_DENIED", call, {"action": "takeover", "ticket": second["ticket"]}, extra)
        self.site.now = self.now + LIFETIME - 20
        late = call({"action": "invite", "accessVersion": 3, **approval})
        self.assertEqual(late["validUntil"], late["expiresAt"])
        last = self.new_tab()
        self.assertEqual(call({"action": "read", "ticket": late["ticket"]}, last)["role"], "reader")
        self.site.now += 20
        self.error("SHIFT_DENIED", call, {"action": "check"}, last)
        # The reader cookie was signed later and is still valid. Leaving must
        # delete its cookie and both role indexes without waiting for another open.
        result, clear = self.site.execute({"action": "leave"}, *last, "192.0.2.1")
        self.assertEqual(result["state"], "empty")
        self.assertEqual((clear["bind"], clear["cookie"]), (last[0], ""))
        self.assertIn("1970", clear["expires"])
        self.assertFalse(any(k[0] in ("expiry", "access", "seat", "ticket") for k in self.db))

    @patch("rehearsal.site_api.queue_depth", return_value=0)
    @patch("rehearsal.site_api.operate")
    def test_bounded_expiry_cleanup_preserves_other_exercises(self, execute, _depth):
        execute.return_value = {"state": "pending", "version": 1, "decisionId": "abc"}
        for _ in range(5):
            self.site.execute({"action": "start"}, *self.new_tab(), "192.0.2.1")
        self.site.now += 30
        active = self.new_tab()
        self.site.execute({"action": "start"}, *active, "192.0.2.1")
        self.site.now = self.now + LIFETIME
        self.site.prune()
        self.assertEqual(sum(k[0] == "access" for k in self.db), 2)
        self.site.prune()
        self.assertEqual(sum(k[0] == "access" for k in self.db), 1)
        self.assertEqual(self.site.execute({"action": "check"}, *active, "192.0.2.1")[0]["role"], "owner")

    @patch("rehearsal.site_api.queue_depth")
    @patch("rehearsal.site_api.operate")
    def test_queue_rejects_only_new_runs_without_spending_budget(self, execute, depth):
        depth.return_value = MAX_IN_FLIGHT - 1
        execute.return_value = {"state": "pending", "runId": "first"}
        first, second = self.new_tab(), self.new_tab()

        def start(tab):
            return self.site.execute({"action": "start"}, *tab, "192.0.2.1")[0]

        first_record = start(first)
        depth.return_value = MAX_IN_FLIGHT
        self.error("SHIFT_QUEUE", start, second)
        self.assertEqual(execute.call_count, 1)
        self.assertEqual(start(first), first_record)
        self.assertEqual(self.db["total"], 1)
        depth.return_value -= 1
        self.assertEqual(start(second)["role"], "owner")
        self.assertEqual(self.db["total"], 2)
        self.db["total"] = MAX_RUNS
        depth.return_value = MAX_IN_FLIGHT
        self.error("SHIFT_LIMIT", start, self.new_tab())
        self.assertEqual(start(first), first_record)
        self.assertEqual(self.db["total"], MAX_RUNS)

    @patch("rehearsal.site_api.queue_depth", return_value=0)
    def test_limits_survive_fresh_workers_and_preserve_existing_access(self, depth):
        for _ in range(MAX_PER_ADDRESS):
            self.site.capacity("192.0.2.1")
        self.error("SHIFT_RATE", Site(self.db, self.now).capacity, "192.0.2.1")
        for i in range(MAX_PER_MINUTE - MAX_PER_ADDRESS):
            self.site.capacity("192.0.2.2")
        self.site.now += 59
        minute = self.error("SHIFT_RATE", self.site.capacity, "192.0.2.3")
        both = self.error("SHIFT_RATE", self.site.capacity, "192.0.2.1")
        self.assertEqual(minute.retry_at, iso(self.now + 60))
        self.assertEqual(both.retry_at, iso(self.now + 300))
        self.site.now = self.now + 60
        self.site.capacity("192.0.2.3", reserve=False)
        self.site.now = self.now + 299
        address = self.error("SHIFT_RATE", self.site.capacity, "192.0.2.1")
        self.assertEqual(address.retry_at, iso(self.now + 300))
        self.assertEqual(self.db["total"], MAX_PER_MINUTE)
        self.site.now = self.now + 300
        self.site.capacity("192.0.2.1")
        self.db["total"] = MAX_RUNS
        self.error("SHIFT_LIMIT", Site(self.db, self.now + 3600).capacity, "192.0.2.1")
        self.assertEqual(self.db["total"], MAX_RUNS)
        self.assertTrue(self.site.session(*self.new_tab()))


class NativeProof(unittest.TestCase):
    def test_rejected_snapshot_is_bound_to_run_and_exact_inputs(self):
        roots = {"decisionId": "business revision", "inputRef": "source", "issueId": "inspection"}
        seal = digest(["A", roots])
        lower = {"quantity": 0, "bestReady": 134, "locksFeasible": True}
        minimum = {"quantity": 1, "atOneLess": lower}
        rows = [(None, k, v) for k, v in roots.items()]
        rejected = [("id", "acceptable", 0), ("id", "testedUnits", 0), ("id", "bestReady", 134)]

        def verify(inputs=rows, extra=rejected, run="A"):
            return native_bound(inputs + extra, run, seal, minimum)

        self.assertEqual(verify()["atOneLess"], {**lower, "snapshotId": "id"})
        self.assertIsNone(native_bound(rows + rejected, "A", None, minimum))
        self.assertIsNone(verify(run="B"))
        self.assertIsNone(verify(rows[1:]))
        self.assertIsNone(verify(rows + [rows[0]]))
        self.assertIsNone(verify(extra=[]))
        self.assertIsNone(verify(extra=rejected[:-1] + [("id", "bestReady", 135)]))
        self.assertIsNone(verify(extra=rejected + [("other", "testedUnits", 0)]))
        lower.update(bestReady=None, locksFeasible=False)
        self.assertIsNone(verify())
        self.assertFalse(
            verify(extra=rejected[:-1] + [("id", "bestReady", -1)])["atOneLess"]["locksFeasible"]
        )
        self.assertEqual(
            native_bound(rows, "A", seal, {"quantity": 0, "atOneLess": None}), {"atOneLess": None}
        )
