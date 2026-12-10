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

    def test_hold_and_policy_numbers(self):
        hold = self.today["decisions"][1]
        self.assertEqual([row["value"] for row in hold["impact"]], [117, 116, 41, 1])
        policy = self.today["decisions"][2]
        self.assertEqual([row["value"] for row in policy["impact"]], [117, 120, 121, 0])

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
        standup = build_artifact(self.api, "standup-brief", {}, "2026-12-14", "demo")
        for number in ("140", "117", "23", "50", "41"):
            self.assertIn(number, standup["body"])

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

    def test_deterministic_partner_answers(self):
        from rush.partner import deterministic_partner_answer
        chase = deterministic_partner_answer(
            self.api, "Which supplier should we chase first, and which orders does it unlock?", "2026-12-14", "demo")
        self.assertEqual(chase["mode"], "deterministic")
        self.assertIn("Cocoa Ridge", chase["headline"])
        self.assertEqual(chase["metrics"][0]["value"], 23)
        receipt = deterministic_partner_answer(self.api, "What happens if only 2 units arrive?", "2026-12-14", "demo")
        self.assertIn("rank 92", receipt["headline"])
        self.assertIn("rank 98", receipt["headline"])
        policy = deterministic_partner_answer(
            self.api, "Would smaller-orders-first improve fulfillment without hurting overdue promises?", "2026-12-14", "demo")
        self.assertIn("Protected", policy["headline"] + str(policy["metrics"]))
        humidity = deterministic_partner_answer(
            self.api, "Which soft-goods lots are exposed if humidity stays high?", "2026-12-14", "demo")
        self.assertIn("advisory", humidity["summary"].lower())
        self.assertIsNone(deterministic_partner_answer(self.api, "hello there", "2026-12-14", "demo"))

    def test_api_endpoints(self):
        status, today = self.api.response("/api/holiday-rush/partner/today", "pickDay=2026-12-14&weatherMode=demo")
        self.assertEqual(status, 200)
        self.assertEqual(today["situation"]["blocked"], 23)
        status, artifact = self.api.response_post(
            "/api/holiday-rush/partner/artifact",
            json.dumps({"kind": "chase-message", "pickDay": "2026-12-14", "weatherMode": "demo"}).encode(),
        )
        self.assertEqual(status, 200)
        self.assertEqual(artifact["kind"], "chase-message")
        status, answer = self.api.response_post(
            "/api/holiday-rush/partner/ask",
            json.dumps({
                "question": "Which supplier should we chase first, and which orders does it unlock?",
                "pickDay": "2026-12-14", "weatherMode": "demo",
                "focus": {"type": "shipment", "id": self.today["decisions"][0]["line"]["shipmentLineId"]},
            }).encode(),
        )
        self.assertEqual(status, 200)
        self.assertEqual(answer["mode"], "deterministic")
        self.assertIn("Cocoa Ridge", answer["headline"])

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


if __name__ == "__main__":
    unittest.main()
