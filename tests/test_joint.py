"""Joint planning regression on the pinned stock, plus independent small exhaustive cases."""

import random
import unittest
from collections import Counter
from datetime import date
from itertools import combinations
from pathlib import Path
from types import SimpleNamespace

from rush.api import Api
from rush.data import PICK_DAY, RequestError, load_csv
from rush.joint import _selected, decide, exact_frontier, recheck
from scripts.verify_joint import HOLD_LOT, scenario

DATA = Path(__file__).resolve().parents[1] / ".local/official-template/dataset"


class ExactTest(unittest.TestCase):
    def test_exhaustive_shortage_and_ties(self):
        rng = random.Random(226)
        for _ in range(45):
            ids = list(range(1, 8))
            demand = {i: Counter(A=rng.randrange(4), B=rng.randrange(3), C=1) for i in ids}
            d = SimpleNamespace(ids=ids, rank={k: k for k in ids}, demand=demand)
            stock = Counter(A=rng.randrange(12), B=rng.randrange(10), C=7)
            pins = {i for i in ids if rng.random() < 0.22}
            masks = exact_frontier(d, stock, pins, "B", 5)
            for qty in range(6):
                available = stock + Counter(B=qty)
                # Exhaust all subsets, independent of the product's shortage DP.
                feasible = []
                for n in range(8):
                    for group in combinations(ids, n):
                        if pins <= set(group) and not (
                            sum((demand[k] for k in group), Counter()) - available
                        ):
                            feasible.append(group)
                expected = min(feasible, key=lambda g: (-len(g), sum(g), g), default=None)
                selected = _selected(d, masks[min(qty, len(masks) - 1)])
                self.assertEqual(selected, set(expected) if expected is not None else None)

    def test_exact_or_explicit_limit(self):
        d = SimpleNamespace(ids=[1], rank={1: 1}, demand={1: Counter(A=2, B=1, C=1)})
        with self.assertRaises(RequestError) as err:
            exact_frontier(d, Counter(), set(), "C", 5)
        self.assertEqual(err.exception.code, "JOINT_DIMENSIONS")
        d.demand[1] = Counter(A=100000)
        with self.assertRaises(RequestError) as err:
            exact_frontier(d, Counter(), set(), "A", 5)
        self.assertEqual(err.exception.code, "JOINT_LIMIT")


@unittest.skipUnless(DATA.is_dir(), "requires pinned CrunchCo data")
class JointTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.api = Api(load_csv(DATA), None, "official-csv")
        cls.d = cls.api.dispatch(PICK_DAY)

    def test_joint_reference_sets_and_actual_customers(self):
        d = self.d
        stock = d.stock.copy()
        r = decide(self.api, scenario(d))
        self.assertEqual(
            [len(r["basis"][k]) for k in ("original", "receipt", "current", "overdue")], [117, 140, 131, 82]
        )
        self.assertEqual(
            [d.rank[k] for k in r["holdImpact"]["lost"]], [122, 123, 124, 129, 131, 132, 133, 134, 139]
        )
        self.assertEqual([r["now"][p]["ready"] for p in ("overdue", "maximum")], [134, 135])
        self.assertEqual(r["now"]["maximum"]["lostOverdue"], [d.ids[73]])
        self.assertEqual(r["orders"][d.ids[73]]["committedShipDate"], "2026-12-10")
        self.assertEqual(r["now"]["overdue"]["displaced"], [d.ids[112]])
        self.assertEqual(r["interaction"]["additiveCount"], 139)
        self.assertEqual(len(r["interaction"]["wronglyIncluded"]), 8)
        partial = decide(self.api, scenario(d, 10))
        self.assertEqual(partial["interaction"]["additiveCount"], len(partial["basis"]["current"]))
        self.assertEqual(partial["interaction"]["wronglyIncluded"], [d.ids[128]])
        self.assertEqual(partial["interaction"]["wronglyExcluded"], [d.ids[138]])
        self.assertEqual(r["orders"][d.ids[112]]["customerName"], "Main Street Market")
        self.assertEqual(r["minimum"]["plan"]["lostOverdue"], [])
        self.assertEqual(d.stock, stock)
        self.assertEqual(d.lot_details(HOLD_LOT)["quantity"], 50)

    def test_distinct_protection_bases_and_one_less(self):
        d = self.d
        for policy, target, qty, previous in [
            ("maximum", 135, 0, None),
            ("overdue", 135, 1, 134),
            ("current", 135, 4, 134),
            ("original", 135, 6, 134),
            ("receipt", 135, 19, None),
            ("current", 140, 19, 139),
        ]:
            r = decide(self.api, scenario(d, policy=policy, target=target))
            result = r["minimum"]
            self.assertTrue(result["feasible"])
            self.assertEqual(result["quantity"], qty)
            self.assertEqual((result["atOneLess"] or {}).get("bestReady"), previous)
            if qty:
                self.assertEqual(result["atOneLess"]["quantity"], qty - 1)
            plan = result["plan"]
            self.assertLessEqual(set(r["locked"]), set(plan["retained"] + plan["entered"]))
            self.assertNotIn(HOLD_LOT, plan["lotUse"])
            self.assertEqual(plan["ready"], len(plan["retained"] + plan["entered"]))
            if policy == "current" and target == 135:
                self.assertEqual([d.rank[k] for k in plan["entered"]], [122, 124, 133, 134])
                self.assertFalse(plan["displaced"])

    def test_locked_customer_and_context_expiry(self):
        d = self.d
        raw = scenario(d)
        before = decide(self.api, raw)
        after = decide(self.api, dict(raw, protectOrderIds=[d.ids[112]]))
        self.assertNotIn(d.ids[112], after["minimum"]["plan"]["displaced"])
        self.assertGreater(after["minimum"]["quantity"], 1)
        self.assertNotEqual(before["decisionId"], after["decisionId"])
        self.assertEqual(before, recheck(self.api, before))
        with self.assertRaises(RequestError) as ex:
            recheck(self.api, dict(before, scenario=after["scenario"]))
        self.assertEqual(ex.exception.status, 409)
        self.assertEqual(
            self.api.response_post(
                "/dispatch/joint", dict(raw, context={**d.context(), "datasetVersion": "stale"})
            )[0],
            409,
        )

    def test_late_expired_too_small_and_changed_supply(self):
        d = self.d
        raw = scenario(d)
        for field, bad, ok in [
            ("availableDate", "2026-12-15", "2026-12-14"),
            ("expirationDate", "2027-01-04", "2027-01-05"),
        ]:
            r = decide(self.api, {**raw, "receipt": {**raw["receipt"], field: bad}})
            self.assertEqual([len(r["basis"][k]) for k in ("receipt", "current")], [117, 116])
            self.assertFalse(r["minimum"]["feasible"])
            for val, expected in [(bad, False), (ok, True)]:
                r = decide(self.api, {**raw, "relief": {**raw["relief"], field: val}})
                self.assertEqual(r["minimum"]["feasible"], expected)
        too_small = scenario(d, policy="current")
        too_small["relief"]["limit"] = 3
        result = decide(self.api, too_small)["minimum"]
        self.assertEqual((result["feasible"], result["quantity"], result["maxAtLimit"]), (False, None, 134))
        no_hold = decide(self.api, dict(raw, holdLotId=None))
        self.assertEqual(len(no_hold["basis"]["current"]), 140)
        self.assertEqual(no_hold["minimum"]["quantity"], 0)
        raw["receipt"]["lineId"] = "5b2b1e26-e10d-48fc-90d2-22e30e4f4551-20"
        other = decide(self.api, raw)
        self.assertEqual(other["receipt"]["supplierId"], "SUP-0004")
        self.assertEqual(other["minimum"]["quantity"], 1)

    def test_reject_inconsistent_parameters(self):
        d = self.d
        cases = [
            ("quantity", True),
            ("quantity", -1),
            ("quantity", 441),
            ("itemId", "PART004"),
            ("availableDate", "2026-12-05"),
            ("expirationDate", None),
            ("lineId", "wrong"),
        ]
        for name, value in cases:
            raw = scenario(d)
            raw["receipt"][name] = value
            self.assertEqual(self.api.response_post("/dispatch/joint", raw)[0], 400)
        for field, value in [
            ("policy", "bad"),
            ("holdLotId", []),
            ("target", False),
            ("target", 141),
            ("protectOrderIds", [d.ids[0]] * 2),
            ("protectOrderIds", ["missing"]),
        ]:
            self.assertEqual(self.api.response_post("/dispatch/joint", {**scenario(d), field: value})[0], 400)
        raw = scenario(d)
        raw["relief"] = {**raw["receipt"], "limit": 15}
        del raw["relief"]["quantity"]
        self.assertEqual(self.api.response_post("/dispatch/joint", raw)[0], 400)

    def test_day_change_and_real_eligibility(self):
        d = self.api.dispatch(date(2026, 12, 15))
        r = decide(self.api, scenario(d, 62, target=151))
        self.assertEqual([len(r["basis"][k]) for k in ("original", "receipt", "current")], [123, 151, 134])
        self.assertEqual([r["now"][k]["ready"] for k in ("overdue", "maximum")], [139, 141])
        self.assertEqual(r["minimum"]["quantity"], 38)
        self.assertEqual(r["minimum"]["atOneLess"]["bestReady"], 150)
        monday = self.d
        boundary = next(l["id"] for l in monday.lots["PART004"] if monday.lot_status(l) == "EXCLUDED_DAY_21")
        self.assertEqual(monday.lot_details(boundary)["quantity"], 93)
        self.assertEqual(
            self.api.response_post("/dispatch/joint", dict(scenario(monday), holdLotId=boundary))[0], 400
        )
