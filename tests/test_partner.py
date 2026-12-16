"""Partner composition, artifacts, focus and API-boundary tests."""

import json
import unittest
from pathlib import Path
from unittest.mock import patch

import rush.agent as agent
from rush.agent import AgentService, MemoryRateLimiter


DATASET = Path(__file__).resolve().parents[1] / ".local" / "official-template" / "dataset"


class PartnerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not DATASET.is_dir():
            raise unittest.SkipTest("pinned dataset is not available")
        from rush.api import csv_api
        from rush.partner import build_today
        cls.api = csv_api(DATASET, Path(__file__).resolve().parents[1] / ".local" / "partner-weather.sqlite3")
        cls.today = build_today(cls.api, "2026-12-14", "demo")

    def test_situation_uses_engine_numbers(self):
        situation = self.today["situation"]
        self.assertEqual(situation["due"], 140)
        self.assertEqual(situation["ready"], 117)
        self.assertEqual(situation["blocked"], 23)
        self.assertEqual(situation["bottleneck"]["itemId"], "PART001")
        self.assertEqual(situation["bottleneck"]["shortfall"], 50)
        self.assertEqual(situation["pastEtaLines"], 4)

    def test_three_decisions_and_recommendation(self):
        decisions = {row["id"]: row for row in self.today["decisions"]}
        self.assertEqual(set(decisions), {"candy-canes", "gingerbread-hold", "policy"})
        candy = decisions["candy-canes"]
        self.assertEqual(candy["priority"], "now")
        self.assertIn("Cocoa Ridge", candy["recommendation"])
        self.assertEqual(candy["options"][0]["recommended"], True)
        self.assertEqual(candy["options"][0]["otdRate"], 67.0)
        self.assertEqual(candy["options"][0]["quantity"], 440)
        self.assertTrue(candy["options"][0]["etaPastSnapshot"])
        future_same_supplier = [
            row for row in candy["options"][1:]
            if row["supplierId"] == candy["options"][0]["supplierId"]
        ]
        self.assertTrue(future_same_supplier)
        self.assertTrue(all(not row["etaPastSnapshot"] for row in future_same_supplier))
        self.assertIn("past ETA", candy["lineBasisShort"])
        self.assertIn("future-dated", candy["lineBasisShort"])
        self.assertIn("440", candy["lineBasisShort"])
        hold = decisions["gingerbread-hold"]
        self.assertIn("Inspect", hold["title"])
        self.assertIn("conditional hold", hold["recommendation"])
        self.assertIn("No quality defect is confirmed", hold["recommendationDetail"])
        self.assertIn("No hold is executed", hold["recommendationDetail"])
        self.assertNotIn("execute the reassignment", hold["recommendation"])
        self.assertIn("If inspection holds", hold["why"][0])

    def test_chase_tool_matches_partner_recommendation(self):
        from rush.tools import DeskTools
        chase = DeskTools(self.api).tool_rank_chase_priorities("2026-12-14", 10)
        top = chase["priorities"][0]
        self.assertEqual(top["supplierName"], "Cocoa Ridge Chocolatiers")
        self.assertEqual(top["quantity"], 440)
        self.assertTrue(top["recommended"])
        self.assertTrue(chase["suppliers"][0]["recommended"])
        self.assertIn("past ETA", chase["recommendationBasis"])
        self.assertIn("OTD is the first differentiator", chase["recommendationBasis"])
        self.assertIn("quantity is the final tie-break", chase["recommendationBasis"])
        self.assertIn("Cocoa Ridge", chase["_summary"])
        self.assertEqual(chase["recommendedLineId"], top["shipmentLineId"])

    def test_lot_hold_tool_uses_counts_not_sample_totals(self):
        from rush.tools import DeskTools
        hold = self.today["decisions"][1]
        result = DeskTools(self.api).tool_simulate_lot_hold(hold["lot"]["lotId"], "2026-12-14")
        self.assertEqual(result["reassignedCount"], 41)
        self.assertEqual(result["blockedCount"], 1)
        self.assertEqual(result["newlyReadyCount"], 0)
        self.assertLessEqual(len(result["sample"]["reassignedOrders"]), 8)
        self.assertIn("use the count fields for totals", result["_summary"])
        self.assertIn("reassignedCount 41 orders", result["_summary"])

    def test_receipt_tradeoff(self):
        receipt = self.today["decisions"][0]["receipt"]
        one, two, full = receipt["scenarios"]
        self.assertEqual(one["ready"], 118)
        self.assertEqual([row["rank"] for row in one["entered"]], [98])
        self.assertEqual(two["ready"], 118)
        self.assertEqual([row["rank"] for row in two["entered"]], [92])
        self.assertEqual([row["rank"] for row in two["displaced"]], [98])
        self.assertEqual(full["ready"], 140)
        self.assertEqual(len(full["entered"]), 23)
        self.assertEqual(receipt["minimumToClearAll"], 50)

    def test_two_shortages_are_not_a_promise_to_clear_all(self):
        from rush.partner import build_artifact, build_today
        day = "2026-12-18"
        today = build_today(self.api, day)
        self.assertEqual([row["shortfall"] for row in today["situation"]["bottlenecks"]], [104, 28])
        receipt = today["decisions"][0]["receipt"]
        self.assertIsNone(receipt["minimumToClearAll"])
        self.assertEqual(receipt["recommendedQty"], 104)
        full = receipt["scenarios"][-1]
        self.assertEqual((len(full["entered"]), len(full["displaced"])), (41, 2))
        self.assertEqual(today["situation"]["due"] - full["ready"], 12)
        self.assertIn("12 remain blocked", today["situation"]["headline"])
        for kind in ("standup-brief", "chase-message"):
            draft = build_artifact(self.api, kind, {}, day, "demo")
            self.assertEqual(draft["params"]["askQty"], 104)
            self.assertIn("12 orders blocked", draft["body"])
            self.assertNotIn("Clearing all", draft["body"])
            if kind == "standup-brief":
                self.assertIn("28 short", draft["body"])
            else:
                message = next(s for s in draft["sections"] if s["heading"] == "Message")
                content = " ".join(p["text"] for p in message["blocks"])
                self.assertIn("104 units", content)
                self.assertIn("2026-12-18", content)
                self.assertIn("lot expiry", content)
                self.assertNotIn("blocked", content)
                self.assertNotIn("coverage", content)

    def test_delivery_and_hold_preview_matches_joint_order_changes(self):
        from rush.joint import decide
        from rush.partner import build_today
        from scripts.verify_joint import scenario
        for day in ("2026-12-11", "2026-12-14", "2026-12-15", "2026-12-18"):
            with self.subTest(day=day):
                today = build_today(self.api, day)
                preview = today["decisions"][0]["receipt"]["withHold"]
                d = self.api.dispatch_for({"pickDay": day})
                case = scenario(d, candy=preview["quantity"], target=len(d.ids))
                case["receipt"]["expirationDate"] = preview["expirationDate"]
                self.assertEqual(preview["lineId"], case["receipt"]["lineId"])
                self.assertEqual(preview["holdLotId"], case["holdLotId"])
                self.assertEqual(preview["availableDate"], day)
                result = decide(self.api, case)
                self.assertEqual(today["decisions"][0]["receipt"]["recommendedReady"], len(result["basis"]["receipt"]))
                self.assertEqual(preview["receiptReady"], len(result["basis"]["receipt"]))
                self.assertEqual(preview["ready"], len(result["basis"]["current"]))
                self.assertEqual(preview["lost"], result["holdImpact"]["lost"])
                self.assertEqual(preview["gained"], result["holdImpact"]["gained"])
                if day == "2026-12-14":
                    self.assertEqual((preview["receiptReady"], preview["ready"]), (140, 131))
                    self.assertNotEqual(preview["ready"], result["interaction"]["additiveCount"])

    def test_warehouse_uses_the_actual_promise_queue(self):
        from rush.api import PREFIX
        for pick in ("2026-12-11", "2026-12-14", "2026-12-15", "2026-12-18"):
            with self.subTest(pick=pick):
                _, queue = self.api.response(PREFIX + "/dispatch/overview", "pickDay=" + pick)
                _, warehouse = self.api.response(PREFIX + "/warehouse/overview", "pickDay=" + pick)
                self.assertEqual(warehouse["dispatch"], queue["summary"])
                self.assertEqual(warehouse["bottlenecks"], queue["bottlenecks"])
                self.assertEqual(warehouse["blockedOrders"], [r for r in queue["orders"] if not r["ready"]])

    def test_hold_and_policy_numbers(self):
        hold = self.today["decisions"][1]
        self.assertEqual([row["value"] for row in hold["impact"]], [117, 116, 41, 1])
        policy = self.today["decisions"][2]
        self.assertEqual([row["value"] for row in policy["impact"]], [117, 120, 121, 0])

    def test_policy_sensitivity_and_order_refs(self):
        policy = self.today["decisions"][2]
        sensitivity = policy["sensitivity"]
        self.assertEqual([row["extraUnits"] for row in sensitivity], [0, 25, 50])
        self.assertEqual(sensitivity[0]["protectedReady"], 120)
        self.assertEqual(sensitivity[0]["maximumReady"], 121)
        smaller = next(row for row in policy["options"] if row["id"] == "smaller")
        self.assertEqual(len(smaller["enteredOrders"]), 12)
        self.assertEqual(len(smaller["displacedOrders"]), 8)
        self.assertTrue(all("rank" in row and "customerName" in row for row in smaller["enteredOrders"]))

    def test_artifacts_are_complete_and_read_only(self):
        from rush.partner import build_artifact
        for kind in ("standup-brief", "chase-message", "hold-notice", "customer-impact", "policy-memo"):
            artifact = build_artifact(self.api, kind, {}, "2026-12-14", "demo")
            self.assertTrue(artifact["readOnly"])
            self.assertIn("pinned", artifact["body"].lower())
            self.assertGreater(len(artifact["sections"]), 0)
        chase = build_artifact(self.api, "chase-message", {}, "2026-12-14", "demo")
        self.assertIn("50", chase["body"])
        self.assertIn("Cocoa Ridge", chase["body"])
        self.assertEqual(chase["scenario"]["weatherMode"], "demo")
        self.assertEqual(chase["params"]["availableDate"], "2026-12-14")
        self.assertTrue(chase["params"]["lineId"])
        custom = build_artifact(
            self.api, "chase-message", {"askQty": 25, "availableDate": "2026-12-15"}, "2026-12-14", "demo")
        self.assertIn("25 units", custom["body"])
        self.assertIn("2026-12-15", custom["body"])
        self.assertIn("needed on 2026-12-15", custom["body"])
        harvest = next(
            row for row in self.today["decisions"][0]["options"] if "Harvest Hollow" in row["supplierName"])
        selected = build_artifact(
            self.api, "chase-message", {"lineId": harvest["shipmentLineId"]}, "2026-12-14", "demo")
        self.assertIn(harvest["shipmentId"], selected["body"])
        self.assertIn(harvest["purchaseOrderId"], selected["body"])
        self.assertNotIn(self.today["decisions"][0]["line"]["shipmentId"], selected["body"])
        source_ids = {item["id"] for item in selected["sources"]}
        self.assertIn(harvest["shipmentLineId"], source_ids)
        self.assertNotIn(self.today["decisions"][0]["line"]["shipmentLineId"], source_ids)
        standup = build_artifact(self.api, "standup-brief", {}, "2026-12-14", "demo")
        for number in ("140", "117", "23", "50", "41"):
            self.assertIn(number, standup["body"])
        self.assertIn("gingerbread lot inspection", standup["body"])
        self.assertIn("conditional hold", standup["body"])
        hold_notice = build_artifact(self.api, "hold-notice", {}, "2026-12-14", "demo")
        self.assertIn("Conditional instruction", hold_notice["body"])
        self.assertIn("does not execute a hold", hold_notice["body"])
        self.assertIn("No confirmed lot defect", hold_notice["body"])
        self.assertIn("Prepared draft only", hold_notice["body"])

    def test_selected_procurement_line_and_partial_ask(self):
        from rush.data import RequestError
        from rush.partner import build_artifact
        self.assertIn("4 lines are past ETA", self.today["situation"]["headline"])
        default = self.today["decisions"][0]["line"]
        harvest = next(row for row in self.today["decisions"][0]["options"]
                       if row["supplierId"] == "SUP-0004" and row["quantity"] == 280)
        self.assertEqual(harvest["eta"], "2026-12-08")
        self.assertEqual(harvest["committedDate"], "2026-12-16")
        params = {"lineId": harvest["shipmentLineId"], "askQty": 2, "availableDate": "2026-12-14"}
        for qty, expected in ((1, "1 unit of Candy Canes"), (279, "the last unit"), (280, "280 units of Candy Canes")):
            draft = build_artifact(self.api, "chase-message", {**params, "askQty": qty}, "2026-12-14", "demo")
            self.assertIn(expected, draft["body"])
            self.assertEqual("When can we expect" in draft["body"], qty < harvest["quantity"])
        for kind in ("standup-brief", "chase-message"):
            with self.subTest(kind=kind):
                draft = build_artifact(self.api, kind, params, "2026-12-14", "demo")
                self.assertEqual(draft["params"], params)
                for value in (harvest["supplierName"], harvest["purchaseOrderId"],
                              "2 units", "50 eligible units", "23 blocked orders"):
                    self.assertIn(value, draft["body"])
                for value in ("Past-due PO", default["supplierName"], default["purchaseOrderId"]):
                    self.assertNotIn(value, draft["body"])
                links = {source["id"] for source in draft["sources"]}
                self.assertTrue({harvest["shipmentLineId"], harvest["supplierId"]} <= links)
                self.assertFalse({default["shipmentLineId"], default["supplierId"]} & links)
                for invalid in (True, 2.8):
                    with self.assertRaises(RequestError) as invalid_qty:
                        build_artifact(self.api, kind, {**params, "askQty": invalid}, "2026-12-14", "demo")
                    self.assertEqual(invalid_qty.exception.code, "INVALID_QUANTITY")

    def test_focus_context_and_validation(self):
        from rush.partner import focus_context
        candy = self.today["decisions"][0]
        focus = focus_context(self.api, {"type": "shipment", "id": candy["line"]["shipmentLineId"]}, "2026-12-14")
        self.assertEqual(focus["type"], "shipment")
        self.assertIn("Cocoa Ridge", focus["contextLine"])
        order = focus_context(self.api, {"type": "order", "id": self.today["decisions"][0]["receipt"]["target"]["orderId"]}, "2026-12-14")
        self.assertEqual(order["type"], "order")
        lot = focus_context(self.api, {"type": "lot", "id": self.today["decisions"][1]["lot"]["lotId"]}, "2026-12-14")
        self.assertEqual(lot["type"], "lot")
        with self.assertRaises(Exception):
            focus_context(self.api, {"type": "shipment", "id": "not-a-line"}, "2026-12-14")

    def test_api_endpoints(self):
        status, today = self.api.response("/api/holiday-rush/partner/today", "pickDay=2026-12-14&weatherMode=demo")
        self.assertEqual(status, 200)
        self.assertEqual(today["situation"]["blocked"], 23)
        status, fefo = self.api.response(
            "/api/holiday-rush/inventory/fefo",
            "lotId=258f96f8-0007-4008-9ec4-00623a2778ea&pickDay=2026-12-14",
        )
        self.assertEqual(status, 200)
        self.assertEqual(fefo["itemId"], "PART004")
        self.assertEqual(fefo["focusLotId"], "258f96f8-0007-4008-9ec4-00623a2778ea")
        status, artifact = self.api.response_post(
            "/api/holiday-rush/partner/artifact",
            json.dumps({"kind": "chase-message", "pickDay": "2026-12-14", "weatherMode": "demo"}).encode(),
        )
        self.assertEqual(status, 200)
        self.assertEqual(artifact["kind"], "chase-message")
        with patch.object(agent, "live_available", return_value=False):
            status, answer = self.api.response_post(
                "/api/holiday-rush/partner/ask",
                json.dumps({
                    "question": "Which supplier should we chase first, and which orders does it unlock?",
                    "pickDay": "2026-12-14", "weatherMode": "demo",
                    "focus": {"type": "shipment", "id": self.today["decisions"][0]["line"]["shipmentLineId"]},
                }).encode(),
            )
        self.assertEqual(status, 200)
        self.assertEqual(answer["mode"], "disabled")
        self.assertIn("Live AI is not configured", answer["headline"])

    def test_agent_focus_line_is_sent_to_the_model(self):
        calls = []

        def fake_chat(messages, tools=None, **kwargs):
            calls.append(messages)
            return {"choices": [{"message": {"content": json.dumps({
                "headline": "Focus received",
                "summary": "The focus is in the system context.",
                "actions": [], "metrics": [], "assumptions": [], "caveats": [], "confidence": "high",
            })}}]}

        service = AgentService(self.api, MemoryRateLimiter())
        with patch.object(agent, "live_available", return_value=True), \
             patch.object(agent, "llm_config", return_value={"key": "x", "url": "http://x", "model": "fake"}), \
             patch.object(agent, "chat", side_effect=fake_chat):
            service.ask("What should I do?", "2026-12-14", "focus-client", focus="The user is looking at order 123.")
        context = "\n".join(message.get("content", "") for message in calls[0] if message.get("role") == "system")
        self.assertIn("User focus", context)
        self.assertIn("order 123", context)

    def test_partner_ask_live_includes_prepared_context(self):
        from rush.partner import partner_ask
        calls = []

        def fake_chat(messages, tools=None, **kwargs):
            calls.append(messages)
            return {"choices": [{"message": {"content": json.dumps({
                "headline": "Prepared context received",
                "summary": "The partner context is in the system message.",
                "actions": [], "metrics": [], "assumptions": [], "caveats": [], "confidence": "high",
            })}}]}

        with patch.object(agent, "live_available", return_value=True), \
             patch.object(agent, "llm_config", return_value={"key": "x", "url": "http://x", "model": "fake"}), \
             patch.object(agent, "chat", side_effect=fake_chat):
            partner_ask(self.api, "Which supplier should we chase first?", "2026-12-14", "demo", client="partner-live-test")
        context = "\n".join(message.get("content", "") for message in calls[0] if message.get("role") == "system")
        self.assertIn("Prepared partner context", context)
        self.assertIn("Cocoa Ridge", context)
        self.assertIn("highest supplier OTD", context)
        self.assertIn("past-ETA", context)
        self.assertIn("future-dated", context)
        self.assertIn("first differentiator", context)
        self.assertIn("final tie-break", context)


if __name__ == "__main__":
    unittest.main()
