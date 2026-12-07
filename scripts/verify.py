"""Verify the pinned contest workflow against a running Holiday Rush HTTP API."""

import argparse
import json
from pathlib import Path
import subprocess
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen


TARGET = "de9a5575-66ce-4c5f-ba9e-02d317e45ac9"
DISPLACED = "0832d2ad-0f72-459f-932e-6c301bafbc00"
SECOND_TARGET = "6f057e0e-386e-4098-9322-aa40ac7d57f0"
LINE = "190f9f52-8de6-4678-932d-a945ba701d12-20"
DATASET_VERSION = "90f15b90705043aab2cd79092db925acc3604a62"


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
    for basis, on_time, supplier_on_time in (("committed", 994, 165), ("requested", 1381, 186)):
        report = get("/suppliers/otd", basis=basis, supplierId="SUP-0002")
        supplier = next(row for row in report["suppliers"] if row["supplierId"] == "SUP-0002")
        assert (report["overall"]["onTime"], report["overall"]["delivered"], report["overall"]["inTransit"]) == (on_time, 1667, 110)
        assert (supplier["onTime"], supplier["delivered"]) == (supplier_on_time, 292)
    assert get("/weather/humidity", mode="recorded")["state"] == "awaitingSecondObservation"
    demo = get("/weather/humidity", mode="demo")
    assert demo["state"] == "high" and demo["outdoorOnly"]
    if require_issue:
        assert demo["issueId"] and demo["issueState"] == "linked", demo
        assert get("/weather/humidity", mode="demo")["issueId"] == demo["issueId"]
    assert get("/warehouse/overview")["references"] == {"forecastRows": 38, "thresholdRows": 24}
    print(f"PASS: {expected_source}, dispatch, FEFO, supplier OTD, humidity, warehouse overview")
    return demo.get("issueId")


def check_native(issue_id):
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
    print("PASS: native SCO KPI 994/1667 and 88% RH, two replays share one persistent inspection issue")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="HTTP origin of Holiday Rush")
    parser.add_argument("--source", choices=("sco", "official-csv"), required=True)
    parser.add_argument("--require-issue", action="store_true")
    parser.add_argument("--native", action="store_true", help="also verify native KPIs and replay in this Compose project")
    args = parser.parse_args()
    if not __debug__:
        parser.error("run verification without Python optimization so the checks execute")
    if args.native and args.source != "sco":
        parser.error("--native requires --source sco")
    issue = run(args.origin, args.source, args.require_issue or args.native)
    if args.native:
        check_native(issue)
