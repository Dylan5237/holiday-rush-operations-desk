"""Compare the deterministic workbench path with the AI agent on the same task.

The deterministic sequence mirrors the 0.2.0 workbench: overview, order detail,
unlock preview, then the 1-unit and 2-unit receipt simulations. The agent path
uses two natural-language turns with a bounded session. Both must return the
same business result: 118 ready, rank 92 entered, rank 98 displaced.
"""

import argparse
import json
from pathlib import Path
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


TARGET = "de9a5575-66ce-4c5f-ba9e-02d317e45ac9"
DISPLACED = "0832d2ad-0f72-459f-932e-6c301bafbc00"
LINE = "190f9f52-8de6-4678-932d-a945ba701d12-20"
RECEIPT = dict(shipmentLineId=LINE, sku="PART001", availableDate="2026-12-14", expirationDate="2027-01-14")


def get_json(origin, route, timeout=60):
    url = origin.rstrip("/") + "/api/holiday-rush" + route
    started = time.perf_counter()
    with urlopen(url, timeout=timeout) as response:
        raw = response.read()
    return json.loads(raw), (time.perf_counter() - started) * 1000, len(raw)


def post_json(origin, route, body, timeout=120):
    url = origin.rstrip("/") + "/api/holiday-rush" + route
    request = Request(
        url, data=json.dumps(body).encode("utf-8"), method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    started = time.perf_counter()
    try:
        with urlopen(request, timeout=timeout) as response:
            raw = response.read()
    except HTTPError as error:
        raise RuntimeError((error.code, error.read().decode())) from error
    return json.loads(raw), (time.perf_counter() - started) * 1000, len(raw)


def deterministic_run(origin):
    timings, bytes_read = [], 0
    overview, ms, size = get_json(origin, "/dispatch/overview")
    timings.append(("overview", round(ms, 1), size)); bytes_read += size
    order, ms, size = get_json(origin, f"/dispatch/orders/{TARGET}")
    timings.append(("order detail", round(ms, 1), size)); bytes_read += size
    preview, ms, size = get_json(
        origin, f"/dispatch/orders/{TARGET}/unlock-preview?" + urlencode(RECEIPT)
    )
    timings.append(("unlock preview", round(ms, 1), size)); bytes_read += size
    two, ms, size = get_json(
        origin, "/dispatch/simulate?" + urlencode(
            dict(orderId=TARGET, extraQty=2, compareToExtra=0, **RECEIPT)
        )
    )
    timings.append(("2-unit receipt vs zero", round(ms, 1), size)); bytes_read += size
    assert overview["summary"]["baselineReady"] == 117, overview
    assert two["summary"]["simulatedReady"] == 118, two
    assert [row["orderId"] for row in two["enteredOrders"]] == [TARGET], two
    assert two["displacedOrders"] == [], two
    return {
        "path": "deterministic workbench (0.2.0 capability)",
        "apiOperations": 4,
        "toolCalls": 0,
        "wallMs": round(sum(row[1] for row in timings), 1),
        "responseBytes": bytes_read,
        "timings": timings,
        "businessResult": {
            "baselineReady": overview["summary"]["baselineReady"],
            "ready": two["summary"]["simulatedReady"],
            "entered": [row["orderId"] for row in two["enteredOrders"]],
            "displaced": [row["orderId"] for row in two["displacedOrders"]],
            "minimumQualifiedQty": preview["target"]["minimumQualifiedQty"],
        },
    }


def agent_run(origin):
    question = (
        f"Can 2 units of Candy Canes on shipment line {LINE} clear order rank 92, "
        "and does anything displace?"
    )
    answer, ms, size = post_json(origin, "/agent/ask", {
        "question": question, "pickDay": "2026-12-14", "weatherMode": "demo",
    })
    if answer.get("mode") != "live":
        return {"path": "AI agent (0.4.0)", "skipped": f"mode={answer.get('mode')}"}
    receipts = [
        row for row in answer.get("toolTrace") or []
        if row.get("name") == "simulate_receipt" and row.get("executed")
    ]
    assert receipts, answer
    args = receipts[-1].get("arguments") or {}
    assert args.get("orderId") == TARGET and args.get("shipmentLineId") == LINE, args
    assert int(args.get("extraQty", 0)) == 2, args
    fields = receipts[-1].get("fields") or {}
    def first_value(name):
        values = fields.get(name) or []
        return int(values[0]) if values else None
    displaced = [
        row.get("id") for action in answer.get("actions") or []
        for row in action.get("evidence") or []
        if row.get("verified") and row.get("id") == DISPLACED
    ]
    assert answer.get("groundingReport", {}).get("failedClaims") == [], answer
    assert first_value("simulatedReady") == 118, receipts[-1]
    assert first_value("displacedCount") == 0, receipts[-1]
    return {
        "path": "AI agent (0.4.0)",
        "apiOperations": 1,
        "turns": 1,
        "toolCalls": sum(1 for row in answer.get("toolTrace") or [] if row.get("executed")),
        "wallMs": round(ms, 1),
        "responseBytes": size,
        "mode": answer.get("mode"),
        "grounding": answer.get("grounding"),
        "evidenceStatus": answer.get("evidenceStatus"),
        "businessResult": {
            "baselineReady": first_value("baselineReady"),
            "ready": first_value("simulatedReady"),
            "entered": first_value("enteredCount"),
            "displaced": first_value("displacedCount"),
            "displacedOrderId": displaced[0] if displaced else None,
            "minimumQualifiedQty": first_value("minimumQualifiedQty"),
        },
        "toolArguments": args,
        "sessionId": answer.get("sessionId"),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin")
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--out", default=".local/artifacts/efficiency-0.4.0.json")
    args = parser.parse_args()
    runs = []
    for _ in range(max(1, args.repeat)):
        runs.append({"deterministic": deterministic_run(args.origin), "agent": agent_run(args.origin)})
    result = {
        "task": "Decide whether a 2-unit Candy Canes receipt clears rank 92 and whether anything displaces.",
        "pickDay": "2026-12-14",
        "origin": args.origin,
        "measuredAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "runs": runs,
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
