"""Cross-year receipt date resolution tests."""

from datetime import date
import json
import unittest
from pathlib import Path
from unittest.mock import patch

import rush.agent as agent
from rush.agent import AgentService, MemoryRateLimiter
from rush.tools import _resolve_receipt_date


DATASET = Path(__file__).resolve().parents[1] / ".local" / "official-template" / "dataset"


class DateResolutionTest(unittest.TestCase):
    def test_yearless_january_expiry_rolls_to_next_year(self):
        resolved, note = _resolve_receipt_date(
            "2026-01-14", "expirationDate", date(2026, 12, 14),
            "Can 2 units clear rank 92 if the expiry is January 14?",
        )
        self.assertEqual(resolved, date(2027, 1, 14))
        self.assertIn("2027-01-14", note)
        self.assertIn("next occurrence", note)

    def test_explicit_past_year_is_not_silently_changed(self):
        resolved, note = _resolve_receipt_date(
            "2026-01-14", "expirationDate", date(2026, 12, 14),
            "The expiry is January 14, 2026; can it clear rank 92?",
        )
        self.assertEqual(resolved, date(2026, 1, 14))
        self.assertIsNone(note)

    def test_month_day_text_is_resolved(self):
        resolved, note = _resolve_receipt_date(
            "January 14", "expirationDate", date(2026, 12, 14),
            "Use January 14 as the expiry.",
        )
        self.assertEqual(resolved, date(2027, 1, 14))
        self.assertIn("next occurrence", note)

    def test_future_iso_date_is_unchanged(self):
        resolved, note = _resolve_receipt_date(
            "2027-01-14", "expirationDate", date(2026, 12, 14), "January 14 expiry",
        )
        self.assertEqual(resolved, date(2027, 1, 14))
        self.assertIsNone(note)

    def test_available_date_on_pick_day_is_not_rolled(self):
        resolved, note = _resolve_receipt_date(
            "December 14", "availableDate", date(2026, 12, 14), "Available December 14.",
        )
        self.assertEqual(resolved, date(2026, 12, 14))
        self.assertIsNone(note)

    def test_numeric_month_day_rolls(self):
        resolved, note = _resolve_receipt_date(
            "2026-01-14", "expirationDate", date(2026, 12, 14), "Use 1/14 as expiry.",
        )
        self.assertEqual(resolved, date(2027, 1, 14))
        self.assertIn("2027-01-14", note)

    def test_pick_day_year_does_not_count_as_expiry_year(self):
        resolved, note = _resolve_receipt_date(
            "2026-01-14", "expirationDate", date(2026, 12, 14),
            "Pick day is December 14, 2026; what about a January 14 expiry?",
        )
        self.assertEqual(resolved, date(2027, 1, 14))
        self.assertIn("next occurrence", note)


class AgentDateContextTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not DATASET.is_dir():
            raise unittest.SkipTest("pinned dataset is not available")
        from rush.api import csv_api
        cls.api = csv_api(DATASET, Path(__file__).resolve().parents[1] / ".local" / "weather.sqlite3")

    def test_model_passing_past_year_is_corrected_and_disclosed(self):
        call = {
            "id": "call_receipt_cross_year",
            "type": "function",
            "function": {
                "name": "simulate_receipt",
                "arguments": json.dumps({
                    "orderId": "de9a5575-66ce-4c5f-ba9e-02d317e45ac9",
                    "shipmentLineId": "190f9f52-8de6-4678-932d-a945ba701d12-20",
                    "sku": "PART001",
                    "extraQty": 2,
                    "availableDate": "2026-12-14",
                    "expirationDate": "2026-01-14",
                    "pickDay": "2026-12-14",
                }),
            },
        }
        final = {
            "headline": "Two units clear rank 92",
            "summary": "The receipt makes rank 92 ready.",
            "actions": [],
            "metrics": [],
            "assumptions": [],
            "caveats": [],
            "confidence": "high",
        }
        responses = iter([
            {"choices": [{"message": {"content": "", "tool_calls": [call]}}]},
            {"choices": [{"message": {"content": json.dumps(final)}}]},
        ])

        def fake_chat(messages, tools=None, **kwargs):
            for message in messages:
                if message.get("role") == "assistant" and message.get("tool_calls"):
                    answered = {item.get("tool_call_id") for item in messages if item.get("role") == "tool"}
                    for item in message["tool_calls"]:
                        self.assertIn(item["id"], answered)
            return next(responses)

        service = AgentService(self.api, MemoryRateLimiter())
        with patch.object(agent, "live_available", return_value=True),              patch.object(agent, "llm_config", return_value={"key": "x", "url": "http://x", "model": "fake"}),              patch.object(agent, "chat", side_effect=fake_chat):
            answer = service.ask(
                "Can 2 units clear rank 92 if the expiry is January 14?",
                "2026-12-14", "cross-year-test", weather_mode="demo",
            )
        trace = answer["toolTrace"][0]
        self.assertEqual(trace["arguments"]["expirationDate"], "2027-01-14")
        self.assertTrue(trace["dateResolution"])
        self.assertTrue(any("2027-01-14" in item for item in answer["assumptions"]))


if __name__ == "__main__":
    unittest.main()
