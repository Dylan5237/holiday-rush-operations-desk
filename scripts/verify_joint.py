"""Reproduce the joint trial on a pinned CSV or a local, isolated SCO workbench."""

import argparse
import json
from collections import Counter
from datetime import date
from pathlib import Path
from statistics import median
from time import perf_counter
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from rush.api import PREFIX, Api
from rush.data import PICK_DAY, load_csv
from rush.joint import decide
from rush.partner import HOLD_LOT


def scenario(d, candy=50, policy="overdue", target=135):
    return {
        "context": d.context(),
        "weatherMode": "demo",
        "holdLotId": HOLD_LOT,
        "receipt": {
            "lineId": "d9882c88-e199-4d8b-a7c6-42243814230c-30",
            "itemId": "PART001",
            "quantity": candy,
            "availableDate": d.pick_day.isoformat(),
            "expirationDate": "2027-01-14",
        },
        "relief": {
            "lineId": "83cec37e-62fb-4075-854b-37ca435dac44-10",
            "itemId": "PART004",
            "limit": 130,
            "availableDate": d.pick_day.isoformat(),
            "expirationDate": "2027-01-14",
        },
        "policy": policy,
        "target": target,
        "protectOrderIds": [],
    }


def independent_minimum(d, result):
    """A different formulation: one integer purchase variable and one binary per order."""
    from scipy.optimize import Bounds, LinearConstraint, milp

    supply = d.stock.copy()
    first, hold, extra = result["receipt"], result["hold"], result["relief"]
    supply[first["itemId"]] += first["usable"]
    if hold:
        supply[hold["itemId"]] -= hold["quantity"]
    parts = sorted({p for k in d.ids for p in d.demand[k]})
    matrix = [[d.demand[k][p] for k in d.ids] + [-int(p == extra["itemId"])] for p in parts]
    matrix.append([-1] * len(d.ids) + [0])
    bounds = [supply[p] for p in parts] + [-result["scenario"]["target"]]
    locks = set(result["locked"])
    res = milp(
        c=[0] * len(d.ids) + [1],
        integrality=1,
        bounds=Bounds([int(k in locks) for k in d.ids] + [0], [1] * len(d.ids) + [extra["usable"]]),
        constraints=LinearConstraint(matrix, -float("inf"), bounds),
        options={"time_limit": 20, "mip_rel_gap": 0},
    )
    if res.status == 2:
        assert not result["minimum"]["feasible"]
        return
    assert res.status == 0 and res.x is not None, res.message
    assert abs(res.x[-1] - result["minimum"]["quantity"]) < 1e-6


def independent_tie(d, supply, locked, ready):
    """At a fixed optimum, maximize the earliest 16 inclusion bits, then fix that prefix."""
    from scipy.optimize import Bounds, LinearConstraint, milp

    parts = sorted({p for k in d.ids for p in d.demand[k]})
    n = len(d.ids)
    matrix = [[d.demand[k][p] for k in d.ids] for p in parts]
    matrix.extend([[1] * n, [d.rank[k] for k in d.ids]])
    optimum = [len(ready), sum(d.rank[k] for k in ready)]
    constraint = LinearConstraint(matrix, [0] * len(parts) + optimum, [supply[p] for p in parts] + optimum)
    lower = [int(k in locked) for k in d.ids]
    upper = [1] * n
    for start in range(0, n, 16):
        stop = min(n, start + 16)
        weights = [-(1 << (stop - 1 - i)) if start <= i < stop else 0 for i in range(n)]
        res = milp(
            c=weights,
            integrality=1,
            bounds=Bounds(lower, upper),
            constraints=constraint,
            options={"time_limit": 20, "mip_rel_gap": 0},
        )
        assert res.status == 0 and res.x is not None, res.message
        for i in range(start, stop):
            lower[i] = upper[i] = int(res.x[i] > 0.5)
    assert {k for k, bit in zip(d.ids, lower) if bit} == ready


def verify(origin=None, oracle=False):
    if origin:
        url = urlsplit(origin)
        if (
            url.scheme != "http"
            or url.hostname not in ("127.0.0.1", "localhost")
            or not url.port
            or url.port in (58173, 58174)
            or url.username
            or url.password
            or url.path
            or url.query
            or url.fragment
        ):
            raise ValueError("Use an isolated local HTTP origin without a path")
    if oracle:
        from scripts.build_policy_plans import (
            check_feasible,
            maximum_count,
            protected_count,
        )
    api = Api(load_csv(Path(".local/official-template/dataset")), None, "official-csv")
    d = api.dispatch(PICK_DAY)
    totals = Counter()
    ties = []
    timings = []

    def run(inputs):
        local = decide(api, inputs)
        if not origin:
            return local
        start = perf_counter()
        request = Request(
            origin + PREFIX + "/dispatch/joint",
            data=json.dumps(inputs).encode(),
            headers={"Content-Type": "application/json"},
        )
        with urlopen(request, timeout=25) as response:
            result = json.load(response)
        timings.append((perf_counter() - start) * 1000)
        assert result["source"] == "sco"
        for key, value in local.items():
            if key not in {"source", "decisionId"}:
                assert result[key] == value, (key, inputs)
        return result

    held = d.simulate_lot_hold(HOLD_LOT)
    hold_losses = {order["orderId"] for order in held["blockedOrders"]}
    hold_gains = {order["orderId"] for order in held["newlyReadyOrders"]}
    for q in range(51):
        inputs = scenario(d, q)
        r = run(inputs)
        bases = r["basis"]
        receipt = d.receipt(d.ids[91], inputs["receipt"]["lineId"], "PART001", PICK_DAY, date(2027, 1, 14))
        s = d.supply(receipt, q)
        received, _ = d.allocate(s)
        s["PART004"] -= d.lot_details(HOLD_LOT)["quantity"]
        joint, _ = d.allocate(s)
        assert set(bases["receipt"]) == received and set(bases["current"]) == joint
        prediction = len(received) + held["summary"]["netChange"]
        projected = (received - hold_losses) | hold_gains
        assert r["interaction"]["additiveCount"] == prediction
        assert set(r["interaction"]["wronglyIncluded"]) == projected - joint
        assert set(r["interaction"]["wronglyExcluded"]) == joint - projected
        totals["countDifference"] += prediction != len(joint)
        totals["listDifference"] += projected != joint
        if oracle:
            independent_minimum(d, r)
            totals["independentMinima"] += 1
            for policy, solve in (("maximum", maximum_count), ("overdue", protected_count)):
                plan = r["now"][policy]
                ready = set(plan["retained"] + plan["entered"])
                assert not (ready & set(plan["displaced"]))
                if policy == "overdue":
                    assert set(bases["overdue"]) <= ready
                expected = solve(d, s)
                check_feasible(ready, d, s)
                assert len(ready) == len(expected) and sum(map(d.rank.get, ready)) == sum(
                    map(d.rank.get, expected)
                )
                if ready != expected:
                    ties.append(
                        {
                            "quantity": q,
                            "policy": policy,
                            "ours": sorted(d.rank[k] for k in ready - expected),
                            "oracle": sorted(d.rank[k] for k in expected - ready),
                        }
                    )
                # Stable ID-level results on equal-objective cases, independent of solver ties.
                if ready != expected or (q, policy) in {(7, "maximum"), (29, "overdue")}:
                    assert plan == run(inputs)["now"][policy]
                    independent_tie(d, s, set(bases["overdue"]) if policy == "overdue" else set(), ready)
                    totals["tieBreaksVerified"] += 1
                used = Counter()
                for order, item in d.assigned_lots(ready, receipt, q, excluded_lot=HOLD_LOT):
                    assert item["lotId"] != HOLD_LOT
                    used[order, item["itemId"]] += item["quantity"]
                assert used == Counter({(k, p): n for k in ready for p, n in d.demand[k].items()})
                totals["exactPlans"] += 1
    assert (totals["countDifference"], totals["listDifference"]) == (42, 46)
    for policy, target, qty in (
        ("overdue", 135, 1),
        ("current", 135, 4),
        ("current", 140, 19),
        ("original", 135, 6),
        ("receipt", 135, 19),
    ):
        calculated = run(scenario(d, 50, policy, target))
        proof = calculated["minimum"]
        if oracle:
            independent_minimum(d, calculated)
            totals["independentMinima"] += 1
        assert proof["quantity"] == qty and proof["plan"]["ready"] >= target
        assert (proof["atOneLess"]["bestReady"] or 0) < target
    tuesday = run(scenario(api.dispatch(date(2026, 12, 15)), 62, target=151))
    assert len(tuesday["basis"]["current"]) == 134 and tuesday["minimum"]["quantity"] == 38
    pinned = run({**scenario(d), "protectOrderIds": [d.ids[112]]})
    assert pinned["minimum"]["quantity"] == 2 and pinned["minimum"]["plan"]["displaced"] == [d.ids[120]]
    if oracle:
        independent_minimum(api.dispatch(date(2026, 12, 15)), tuesday)
        independent_minimum(d, pinned)
        totals["independentMinima"] += 2
    return {
        "status": "PASS",
        "primaryQuantities": 51,
        **totals,
        "equalObjectiveDifferentSets": ties,
        "minimumChecks": 5,
        "manualLock": True,
        "tuesday": True,
        "scoCalls": len(timings),
        "localHttpMs": (
            {
                "min": round(min(timings), 2),
                "median": round(median(timings), 2),
                "max": round(max(timings), 2),
            }
            if timings
            else None
        ),
    }


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions must be enabled.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin")
    parser.add_argument(
        "--oracle", action="store_true", help="Cross-check offline using the existing SciPy/HiGHS solver"
    )
    args = parser.parse_args()
    print(json.dumps(verify(args.origin, args.oracle), indent=2))
