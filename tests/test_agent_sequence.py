"""Deterministic regression tests for the agent loop and grounding."""

import json
import unittest
from unittest.mock import patch

import rush.agent as agent
from rush.agent import AgentService, MemoryRateLimiter, _grounding, _repair_tool_sequence, _tool_sequence_issues


class FakeTools:
    def __init__(self):
        self.calls = []

    def execute(self, name, args):
        self.calls.append((name, args))
        return {"ok": True, "_summary": f"{name} ok", "evidence": [], "value": len(self.calls)}


class FakeMessage:
    def __init__(self, content="", tool_calls=None):
        self.content = content
        self.tool_calls = tool_calls or []


def tool_call(call_id, name="get_dispatch_overview", arguments="{}"):
    return {"id": call_id, "type": "function", "function": {"name": name, "arguments": arguments}}


class ToolSequenceTest(unittest.TestCase):
    def test_repair_inserts_missing_tool_response(self):
        messages = [
            {"role": "assistant", "tool_calls": [{"id": "a"}, {"id": "b"}]},
            {"role": "tool", "tool_call_id": "a", "content": "{}"},
            {"role": "user", "content": "next"},
        ]
        self.assertEqual(_tool_sequence_issues(messages), ["b"])
        repaired = _repair_tool_sequence(messages)
        self.assertEqual(_tool_sequence_issues(repaired), [])
        self.assertEqual(repaired[2]["tool_call_id"], "b")

    def test_tool_budget_keeps_every_tool_call_id(self):
        calls = [tool_call(f"c{i}", "get_order", json.dumps({"orderId": f"o{i}"})) for i in range(8)]
        responses = iter([
            {"choices": [{"message": {"content": "", "tool_calls": calls}}]},
            {"choices": [{"message": {"content": json.dumps({
                "headline": "done", "summary": "All eight calls were accounted for.",
                "actions": [], "metrics": [], "assumptions": [], "caveats": [],
                "confidence": "high",
            })}}]},
        ])
        seen = []

        def fake_chat(messages, tools=None, **kwargs):
            seen.append([dict(message) for message in messages])
            for message in messages:
                if message.get("role") != "assistant" or not message.get("tool_calls"):
                    continue
                responses_for_call = {
                    item.get("tool_call_id") for item in messages if item.get("role") == "tool"
                }
                for call in message["tool_calls"]:
                    if call["id"] not in responses_for_call:
                        raise AssertionError(f"orphaned tool call before provider request: {call['id']}")
            return next(responses)

        service = AgentService(None, MemoryRateLimiter())
        with patch.object(agent, "live_available", return_value=True), \
             patch.object(agent, "llm_config", return_value={"key": "x", "url": "http://x", "model": "fake"}), \
             patch.object(agent, "chat", side_effect=fake_chat), \
             patch.object(agent, "DeskTools", return_value=FakeTools()):
            answer = service.ask("test", "2026-12-14", "fake-client")
        self.assertEqual(answer["mode"], "live")
        self.assertEqual(answer["toolCallsUsed"], 6)
        self.assertTrue(answer["toolBudgetExceeded"])
        self.assertEqual(len(answer["toolTrace"]), 8)
        self.assertEqual(sum(1 for item in answer["toolTrace"] if not item["executed"]), 2)
        self.assertTrue(seen)


class SessionTest(unittest.TestCase):
    def test_follow_up_context_and_isolation(self):
        captured = []

        def fake_chat(messages, tools=None, **kwargs):
            captured.append(json.dumps(messages, ensure_ascii=False))
            return {"choices": [{"message": {"content": json.dumps({
                "headline": "answer", "summary": "The answer is grounded.",
                "actions": [], "metrics": [], "assumptions": [], "caveats": [], "confidence": "high",
            })}}]}

        service = AgentService(None, MemoryRateLimiter())
        with patch.object(agent, "live_available", return_value=True), \
             patch.object(agent, "llm_config", return_value={"key": "x", "url": "http://x", "model": "fake"}), \
             patch.object(agent, "chat", side_effect=fake_chat), \
             patch.object(agent, "DeskTools", return_value=FakeTools()):
            first = service.ask("first question", "2026-12-14", "client-a")
            second = service.ask("follow-up question", "2026-12-14", "client-a", session_id=first["sessionId"])
            isolated = service.ask("follow-up question", "2026-12-14", "client-b")
        self.assertFalse(first["contextUsed"])
        self.assertTrue(second["contextUsed"])
        self.assertFalse(isolated["contextUsed"])
        self.assertIn("first question", captured[1])
        self.assertNotIn("first question", captured[2])
        self.assertEqual(second["turn"], 2)


class GroundingTest(unittest.TestCase):
    def test_derived_delta_and_ratio_are_not_false_positives(self):
        facts = {
            "summary": {"baselineReady": 117, "blocked": 23, "totalBaskets": 186},
            "bottlenecks": [{"eligibleOnHand": 70, "demand": 120}],
            "plans": {"protected": {"deltaReady": 3, "ready": 120, "overdueDisplaced": 0}},
            "receiptLine": {"quantity": 150, "receivedQty": 2, "remainingQty": 148},
            "target": {"minimumQualifiedQty": 2},
        }
        answer = {
            "summary": "Protected adds 3 ready orders over promise. PART001 remains at 70/120 baskets.",
            "actions": [{"detail": "The 2-unit minimum leaves 148 on the line.", "evidence": []}],
            "metrics": [],
        }
        _grounding(answer, facts)
        self.assertEqual(answer["grounding"], "full")
        self.assertEqual(answer["groundingReport"]["failedClaims"], [])
        self.assertEqual(answer["groundingReport"]["unmatched"], [])

    def test_wrong_business_claim_is_flagged(self):
        facts = {"summary": {"baselineReady": 117, "blocked": 23}}
        answer = {"summary": "999 orders are ready.", "actions": [], "metrics": []}
        _grounding(answer, facts)
        self.assertEqual(answer["grounding"], "partial")
        self.assertTrue(answer["groundingReport"]["failedClaims"])

    def test_one_unit_comparison_zero_displacement_is_grounded(self):
        text = (
            "1 unit gives the same deltaReady (+1) with zero displacement, "
            "clearing Snowcap Outfitters instead."
        )
        claims = agent._claims(
            [text],
            {"comparisonDisplacedCount": {"0"}, "displacedCount": {"1"}},
            set(),
        )
        no_displacement = [claim for claim in claims if claim["kind"] == "no-displacement"]
        self.assertTrue(no_displacement)
        self.assertTrue(all(claim["ok"] for claim in no_displacement))


if __name__ == "__main__":
    unittest.main()
