"""Verify the pinned contest workflow against a running Holiday Rush HTTP API."""

import argparse
import json
from pathlib import Path
import subprocess
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


TARGET = "de9a5575-66ce-4c5f-ba9e-02d317e45ac9"
DISPLACED = "0832d2ad-0f72-459f-932e-6c301bafbc00"
SECOND_TARGET = "6f057e0e-386e-4098-9322-aa40ac7d57f0"
LINE = "190f9f52-8de6-4678-932d-a945ba701d12-20"
DATASET_VERSION = "90f15b90705043aab2cd79092db925acc3604a62"
CHALLENGE_LOT = "258f96f8-0007-4008-9ec4-00623a2778ea"


def run(origin, expected_source, require_issue=False):
    def get(route, code=200, **query):
        url = origin.rstrip("/") + "/api/holiday-rush" + route
        if query:
            url += "?" + urlencode(query)
        try:
            with urlopen(url, timeout=30) as response:
                assert response.status == code, (route, response.status, code)
                return json.load(response)
        except HTTPError as error:
            if error.code != code:
                raise AssertionError((error.code, error.read().decode())) from error
            return json.load(error)

    health = get("/health")
    assert (health["source"], health["datasetVersion"]) == (expected_source, DATASET_VERSION)
    start = get("/dispatch/overview")
    assert (start["summary"]["dueOrders"], start["summary"]["totalBaskets"], start["summary"]["baselineReady"]) == (140, 186, 117)
    assert start["bottlenecks"][0]["eligibleOnHand"] == 70
    order = get(f"/dispatch/orders/{TARGET}")
    inbound = next(line for line in order["inTransitLinks"] if line["shipmentLineId"] == LINE)
    assert (inbound["quantity"], inbound["supplierId"], inbound["deliveredDate"], inbound["etaPastSnapshot"]) == (
        150, "SUP-0006", None, True,
    )
    receipt = dict(shipmentLineId=LINE, sku="PART001", availableDate="2026-12-14", expirationDate="2027-01-14")
    results = [
        get("/dispatch/simulate", orderId=TARGET, extraQty=amount, **receipt)
        for amount in (0, 10, 25, 50)
    ]
    assert [result["summary"]["simulatedReady"] for result in results] == [117, 122, 130, 140]
    assert get(f"/dispatch/orders/{TARGET}/unlock-preview", **receipt)["target"]["minimumQualifiedQty"] == 2
    assert get(f"/dispatch/orders/{SECOND_TARGET}/unlock-preview", **receipt)["target"]["minimumQualifiedQty"] == 11
    swap = get("/dispatch/simulate", orderId=TARGET, extraQty=2, compareToExtra=1, **receipt)
    assert (swap["summary"]["comparisonReady"], swap["summary"]["simulatedReady"], swap["summary"]["netChange"]) == (118, 118, 0)
    assert [row["orderId"] for row in swap["enteredOrders"]] == [TARGET]
    assert [row["orderId"] for row in swap["displacedOrders"]] == [DISPLACED]
    assert swap["displacedOrders"][0]["displacedByOrderIds"] == [TARGET]
    assert sum(
        lot["quantity"] for lot in swap["target"]["allocations"] if lot["itemId"] == "PART001"
    ) == 2
    excluded = {**receipt, "expirationDate": "2027-01-04"}
    assert get("/dispatch/simulate", orderId=TARGET, extraQty=50, **excluded)["summary"]["simulatedReady"] == 117
    delayed = {**receipt, "availableDate": "2026-12-15"}
    assert get("/dispatch/simulate", orderId=TARGET, extraQty=50, **delayed)["summary"]["simulatedReady"] == 117
    assert get("/dispatch/simulate", code=400, orderId=TARGET, extraQty=151, **receipt)["error"]["code"] == "INVALID_QUANTITY"
    assert get("/dispatch/overview", code=409, ruleVersion="previous")["error"]["code"] == "CONTEXT_CHANGED"
    assert get("/dispatch/overview")["bottlenecks"][0]["eligibleOnHand"] == 70
    for pick_day, lot in (("2026-12-11", "7c6c1fec"), ("2026-12-14", "258f96f8")):
        response = get("/inventory/fefo", itemId="PART004", pickDay=pick_day)
        assert response["selectedLot"]["lotId"].startswith(lot)
        assert any(row["status"] == "EXCLUDED_DAY_21" for row in response["auditLots"])
    verify_lot_hold(get, start)
    for basis, on_time, supplier_on_time in (("committed", 994, 165), ("requested", 1381, 186)):
        report = get("/suppliers/otd", basis=basis, supplierId="SUP-0002")
        supplier = next(row for row in report["suppliers"] if row["supplierId"] == "SUP-0002")
        assert (report["overall"]["onTime"], report["overall"]["delivered"], report["overall"]["inTransit"]) == (on_time, 1667, 110)
        assert (supplier["onTime"], supplier["delivered"]) == (supplier_on_time, 292)
        bulk = get("/suppliers/otd", basis=basis, detail="all")
        assert bulk["overall"] == report["overall"]
        assert len(bulk["shipments"]) == len({row["shipmentId"] for row in bulk["shipments"]}) == 1777
        supplier_rows = [row for row in bulk["shipments"] if row["supplierId"] == "SUP-0002"]
        assert [{key: value for key, value in row.items() if key != "supplierId"} for row in supplier_rows] == report["shipments"]
        overdue = next(row for row in bulk["shipments"] if row["shipmentId"] == LINE.rsplit("-", 1)[0])
        assert (overdue["supplierId"], overdue["status"], overdue["etaPastSnapshot"]) == ("SUP-0006", "inTransit", True)
    assert get("/suppliers/otd", code=400, detail="all", supplierId="SUP-0002")["error"]["code"] == "INVALID_DETAIL"
    assert get("/weather/humidity", mode="recorded")["state"] == "awaitingSecondObservation"
    demo = get("/weather/humidity", mode="demo")
    assert demo["state"] == "high" and demo["outdoorOnly"]
    if require_issue:
        assert demo["issueId"] and demo["issueState"] == "linked", demo
        assert get("/weather/humidity", mode="demo")["issueId"] == demo["issueId"]
    production = get("/weather/production")
    if expected_source == "sco":
        assert production["source"] == "sco-production"
        assert production["productionItem"] == "HolidayRushWeatherPoll"
        assert production["live"]["windowHours"] == 24
        replay = production["replay"]
        counts = {row["type"]: row["count"] for row in replay["errors"]}
        assert counts["missing"] >= 2 and counts["stale"] >= 1, replay
        assert replay["succeeded"] >= 1 and replay["lastSuccessAt"], replay
        for series in (production["live"], replay):
            assert series["polls"] == series["succeeded"] + series["failures"]
            assert series["failures"] == sum(row["count"] for row in series["errors"])
        assert get("/weather/production")["replay"] == replay
    else:
        assert production == {"source": "official-csv"}
    assert get("/warehouse/overview")["references"] == {"forecastRows": 38, "thresholdRows": 24}
    print(f"PASS: {expected_source}, dispatch, FEFO, supplier OTD, humidity, warehouse overview")
    return demo.get("issueId"), production.get("replay")


def verify_lot_hold(get, start):
    case = get("/dispatch/challenge", pickDay="2026-12-18", datasetVersion=DATASET_VERSION)
    assert (case["caseId"], case["seconds"], case["readOnly"]) == ("gingerbread-lot-hold", 90, True)
    assert case["context"] == start["context"] and "summary" not in case
    assert (case["lot"]["lotId"], case["lot"]["itemId"], case["lot"]["quantity"]) == (CHALLENGE_LOT, "PART004", 50)
    held = get("/dispatch/lot-hold", lotId=CHALLENGE_LOT, **case["context"])
    assert held["readOnly"] is True and held["lot"] == case["lot"]
    assert held["summary"] == {
        "baselineReady": 117, "simulatedReady": 116, "netChange": -1,
        "baselineEligibleQty": 140, "simulatedEligibleQty": 90, "eligibleQtyRemoved": 50,
        "blockedCount": 1, "reassignedCount": 41, "newlyReadyCount": 0,
        "unallocatedEligibleQty": 0,
    }
    blocked, = held["blockedOrders"]
    assert blocked["rank"] == 139 and not blocked["ready"] and not blocked["simulatedLots"]
    assert blocked["shortages"][0]["itemId"] == "PART004"
    reassigned = next(row for row in held["reassignedOrders"] if row["rank"] == 1)
    assert [row["lotId"] for row in reassigned["baselineLots"]] == [CHALLENGE_LOT]
    assert [row["lotId"] for row in reassigned["simulatedLots"]] == ["2ab86b85-ed69-4148-91e5-8062711331f0"]
    assert all(CHALLENGE_LOT != lot["lotId"] for row in held["reassignedOrders"] for lot in row["simulatedLots"])

    boundary = get("/dispatch/lot-hold", lotId="7c6c1fec-05e8-4c04-864c-c1be8d6d942e")
    assert boundary["lot"]["eligibility"] == "EXCLUDED_DAY_21"
    assert (boundary["summary"]["eligibleQtyRemoved"], boundary["summary"]["netChange"]) == (0, 0)
    unused = get("/dispatch/lot-hold", lotId="dc6f93ce-da61-45e7-badb-731c83143546")
    assert (unused["summary"]["eligibleQtyRemoved"], unused["summary"]["netChange"]) == (30, 0)
    for result in (boundary, unused):
        assert all(not result[group] for group in ("blockedOrders", "reassignedOrders", "newlyReadyOrders"))

    candy = get("/dispatch/lot-hold", lotId="179458b8-4e8d-4c9a-9d5d-e45fe68c8012")
    assert (candy["summary"]["netChange"], candy["summary"]["blockedCount"], candy["summary"]["newlyReadyCount"]) == (-3, 4, 1)
    assert [order["orderId"] for order in candy["newlyReadyOrders"]] == [DISPLACED]
    assert get("/dispatch/lot-hold", code=400)["error"]["code"] == "INVALID_LOT"
    assert get("/dispatch/lot-hold", code=404, lotId="unknown")["error"]["code"] == "UNKNOWN_LOT"
    assert get("/dispatch/lot-hold", code=409, lotId=CHALLENGE_LOT, ruleVersion="previous")["error"]["code"] == "CONTEXT_CHANGED"
    assert get("/dispatch/lot-hold", lotId=CHALLENGE_LOT) == held
    assert get("/dispatch/overview") == start
    assert get("/inventory/fefo", itemId="PART004")["selectedLot"]["quantity"] == 50
    print("PASS: fixed lot-hold demo case, blocked and reassigned orders, FEFO boundary and unchanged baseline")


def check_native(issue_id, replay):
    commands = """
zn "SC"
set %request=##class(%CSP.Request).%New(),%response=##class(%CSP.Response).%New()
set result=##class(SC.Core.API.KPI.KpiApiImpl).GetKpiValue("HolidayRushSupplierOTD") write "RUSH_OTD ",result.%ToJSON(),!
set %response=##class(%CSP.Response).%New()
set result=##class(SC.Core.API.KPI.KpiApiImpl).GetKpiValue("HolidayRushOutdoorHumidity") write "RUSH_HUMIDITY ",result.%ToJSON(),!
set rows=##class(%SQL.Statement).%ExecDirect(,"SELECT MAX(RelativeHumidity) AS overall, MAX(CASE WHEN SourceMode='demo' THEN RelativeHumidity END) AS demo FROM HolidayRush.HumidityFact") if rows.%Next() {write "RUSH_HUMIDITY_FACTS [",rows.%Get("overall"),",",rows.%Get("demo"),"]",!}
set result=##class(HolidayRush.WeatherJob).Run("demo") write "RUSH_REPLAY_FIRST ",result,!
set result=##class(HolidayRush.WeatherJob).Run("demo") write "RUSH_REPLAY_SECOND ",result,!
set rows=##class(%SQL.Statement).%ExecDirect(,"SELECT COUNT(*) AS issueCount FROM SC_Data.Issue WHERE uid LIKE 'HRH-LOC-WARE-001_demo_%'") if rows.%Next() {write "RUSH_ISSUE_COUNT ",rows.%Get("issueCount"),!}
set rows=##class(%SQL.Statement).%ExecDirect(,"SELECT COUNT(*) AS errors FROM Ens_Util.Log WHERE ConfigName='HolidayRushWeatherPoll' AND Type=2 AND Text LIKE 'HolidayRushWeather|replay|%'") if rows.%Next() {write "RUSH_NATIVE_REPLAY_ERRORS ",rows.%Get("errors"),!}
set rows=##class(%SQL.Statement).%ExecDirect(,"SELECT quantity FROM SC_Data.ProductInventory WHERE uid = '258f96f8-0007-4008-9ec4-00623a2778ea'") if rows.%Next() {write "RUSH_NATIVE_LOT_QTY ",rows.%Get("quantity"),!}
write "RUSH_DASHBOARD ",##class(HolidayRush.Install).DashboardEvidence(),!
halt
""".lstrip()
    result = subprocess.run(
        ["docker", "compose", "exec", "-T", "sco", "iris", "session", "IRIS"],
        cwd=Path(__file__).resolve().parents[1], input=commands, text=True,
        encoding="utf-8", errors="replace", check=True, capture_output=True, timeout=60,
    )
    records = {}
    for line in result.stdout.splitlines():
        key, _, raw = line.partition(" ")
        if key.startswith("RUSH_"):
            records[key] = json.loads(raw)
    otd = records["RUSH_OTD"]["values"][0]["details"]
    assert (otd["rawValue"], otd["baseValue"]) == (994, 1667)
    latest_max, replay_value = records["RUSH_HUMIDITY_FACTS"]
    assert records["RUSH_HUMIDITY"]["values"][0]["value"] == latest_max and replay_value == 88
    assert records["RUSH_REPLAY_FIRST"]["issueId"] == records["RUSH_REPLAY_SECOND"]["issueId"] == issue_id
    assert records["RUSH_ISSUE_COUNT"] == 1
    assert records["RUSH_NATIVE_REPLAY_ERRORS"] == replay["failures"]
    assert records["RUSH_NATIVE_LOT_QTY"] == 50
    dashboard = records["RUSH_DASHBOARD"]
    assert dashboard["exists"] == 1 and dashboard["title"] == "Holiday Rush Warehouse Dashboard", dashboard
    assert {widget["name"] for widget in dashboard["widgets"]} >= {
        "supplierOtd", "outdoorHumidity", "supplierCube", "humidityCube",
    }, dashboard
    assert dashboard["supplierAxisSize"] >= 1 and dashboard["humidityAxisSize"] >= 1, dashboard
    print("PASS: native SCO KPIs, dashboard, cube queries, persistent inspection issue and Production error counts")


def post_json(origin, route, body, code=200, timeout=120):
    url = origin.rstrip("/") + "/api/holiday-rush" + route
    request = Request(
        url, data=json.dumps(body).encode("utf-8"), method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            assert response.status == code, (route, response.status, code)
            return json.load(response)
    except HTTPError as error:
        if error.code != code:
            raise AssertionError((error.code, error.read().decode())) from error
        return json.load(error)


def ask_json(origin, body):
    last = None
    for attempt in range(2):
        try:
            return post_json(origin, "/agent/ask", body)
        except AssertionError as error:
            last = error
            message = str(error)
            if "AI_INVALID_ANSWER" not in message and "AI_PROVIDER_ERROR" not in message:
                raise
            if attempt == 0:
                time.sleep(2.2)
    raise last


def verify_agent(origin):
    with urlopen(origin.rstrip("/") + "/api/holiday-rush/agent/status", timeout=30) as response:
        status = json.load(response)
    assert status["mode"] in {"live", "replay", "disabled"}, status
    limits = status["limits"]
    assert (limits.get("questionChars"), limits.get("toolCalls"), limits.get("rounds")) == (500, 6, 4), status
    assert limits.get("sessionTurns") == 4 and limits.get("sessionMinutes") == 30, status
    assert status.get("weatherModes") == ["demo", "recorded", "live"], status

    demo = post_json(origin, "/agent/brief", {"pickDay": "2026-12-14", "weatherMode": "demo"})
    recorded = post_json(origin, "/agent/brief", {"pickDay": "2026-12-14", "weatherMode": "recorded"})
    for brief, mode in ((demo, "demo"), (recorded, "recorded")):
        assert brief["mode"] in {"live", "deterministic"}, brief
        assert brief["headline"] and brief["summary"] and isinstance(brief["actions"], list), brief
        assert brief["scenario"]["weatherMode"] == mode, brief
        assert brief["humidity"]["weatherContext"]["mode"] == mode, brief
        assert brief.get("toolTrace"), brief
        plans = brief.get("plans") or {}
        assert {"promise", "smaller", "maximum"} <= set(plans.get("plans") or {}), plans
    assert demo["humidity"]["state"] in {"high", "awaitingSecondObservation"}, demo
    assert recorded["humidity"]["state"] in {"high", "awaitingSecondObservation", "belowThreshold", "stale", "missing"}, recorded

    answer = ask_json(origin, {
        "question": "Which supplier should we chase first?", "pickDay": "2026-12-14", "weatherMode": "demo",
    })
    assert answer["mode"] in {"live", "replay", "disabled"}, answer
    assert answer["headline"] and answer["summary"], answer
    assert answer["scenario"]["weatherMode"] == "demo", answer
    if answer["mode"] == "live":
        assert answer.get("toolTrace"), answer
        assert answer.get("grounding") in {"full", "partial"}, answer
        assert answer.get("groundingReport", {}).get("checked", 0) > 0, answer

    if status["mode"] == "live":
        first = ask_json(origin, {
            "question": "Can 1 unit of Candy Canes on the earliest blocked order's shipment line clear that order?",
            "pickDay": "2026-12-14", "weatherMode": "demo",
        })
        assert first["mode"] == "live" and first.get("sessionId"), first
        assert first.get("contextUsed") is False, first
        session_id = first["sessionId"]
        time.sleep(2.2)
        second = ask_json(origin, {
            "question": "What about 2 units instead?", "pickDay": "2026-12-14",
            "weatherMode": "demo", "sessionId": session_id,
        })
        assert second["mode"] == "live", second
        assert second.get("sessionId") == session_id and second.get("turn") == 2, second
        assert second.get("contextUsed") is True, second
        assert second.get("groundingReport", {}).get("failedClaims") == [], second
        receipts = [
            call for call in second.get("toolTrace", [])
            if call.get("name") == "simulate_receipt" and call.get("executed")
        ]
        first_receipts = [
            call for call in first.get("toolTrace", [])
            if call.get("name") == "simulate_receipt" and call.get("executed")
        ]
        assert receipts, second
        if first_receipts:
            prior = first_receipts[-1].get("arguments", {})
            follow = receipts[-1].get("arguments", {})
            assert follow.get("shipmentLineId") == prior.get("shipmentLineId"), (prior, follow)
            assert follow.get("orderId") == prior.get("orderId"), (prior, follow)
            assert int(follow.get("extraQty", 0)) == 2, follow
        time.sleep(2.2)
        isolated = ask_json(origin, {
            "question": "What about 2 units instead?", "pickDay": "2026-12-14", "weatherMode": "demo",
        })
        assert isolated.get("contextUsed") is False, isolated

    assert post_json(origin, "/agent/ask", {"question": ""}, code=400)["error"]["code"] == "INVALID_QUESTION"
    assert post_json(origin, "/agent/ask", {"question": "x", "weatherMode": "bad"}, code=400)["error"]["code"] == "INVALID_WEATHER_MODE"
    print("PASS: AI agent status, weather-labelled briefs, tool-calling answer, bounded multi-turn context, cross-session isolation and input validation")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="HTTP origin of Holiday Rush")
    parser.add_argument("--source", choices=("sco", "official-csv"), required=True)
    parser.add_argument("--require-issue", action="store_true")
    parser.add_argument("--native", action="store_true", help="also verify native KPIs and replay in this Compose project")
    parser.add_argument("--agent", action="store_true", help="also verify the AI agent endpoints")
    args = parser.parse_args()
    if not __debug__:
        parser.error("run verification without Python optimization so the checks execute")
    if args.native and args.source != "sco":
        parser.error("--native requires --source sco")
    issue, replay = run(args.origin, args.source, args.require_issue or args.native)
    if args.agent:
        verify_agent(args.origin)
    if args.native:
        check_native(issue, replay)
