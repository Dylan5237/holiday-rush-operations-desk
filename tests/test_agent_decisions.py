"""Exercise the same decision boundaries as a live turn, without a model key."""

import json
from pathlib import Path
import unittest
from unittest.mock import patch

from rush import agent
from rush.api import csv_api
from rush.partner import HOLD_LOT, focus_context
from rush.tools import DeskTools


DATASET = Path(__file__).resolve().parents[1] / ".local" / "official-template" / "dataset"
DAY = "2026-12-14"


class DecisionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not DATASET.is_dir():
            raise unittest.SkipTest("pinned dataset is not available")
        cls.api = csv_api(DATASET, DATASET.parents[1] / "weather.sqlite3")
        cls.tools = DeskTools(cls.api)
        cls.ranking = cls.tools.tool_rank_chase_priorities(limit=10)
        line = cls.ranking["priorities"][0]
        cls.args = dict(orderId=line["targetOrderId"], shipmentLineId=line["shipmentLineId"],
                        sku=line["itemId"], extraQty=2, compareToExtra=1, pickDay=DAY,
                        availableDate=DAY, expirationDate="2027-01-14")
        cls.receipt = cls.tools.tool_simulate_receipt(**cls.args)
        cls.hold = cls.tools.tool_simulate_lot_hold(HOLD_LOT)
        cls.humidity = cls.tools.tool_assess_humidity_impact()

    def test_receipt_side_by_side_preserves_customer_not_just_total(self):
        result = self.receipt
        prior = result["comparison"]
        self.assertEqual([prior["ready"], result["summary"]["simulatedReady"]], [118, 118])
        self.assertEqual((prior["target"]["rank"], prior["target"]["ready"]), (92, False))
        self.assertEqual((result["target"]["rank"], result["target"]["ready"]), (92, True))
        self.assertEqual(prior["enteredOrders"][0]["customerName"], "Snowcap Outfitters")
        self.assertEqual(prior["displacedOrders"], [])
        self.assertEqual(result["enteredOrders"][0]["customerName"], "Main Street Market")
        self.assertEqual(result["displacedOrders"][0]["orderId"], prior["enteredOrders"][0]["orderId"])
        ids = {row["id"] for row in result["evidence"] if row["type"] == "order"}
        self.assertTrue({result["target"]["orderId"], prior["enteredOrders"][0]["orderId"]} <= ids)

    def test_receipt_units_and_quantity_boundaries(self):
        line = self.args["shipmentLineId"]
        focus = focus_context(self.api, {"type": "shipment", "id": line}, DAY)
        self.assertIn("PART001", focus["contextLine"])
        self.assertIn("pack", focus["contextLine"])
        self.assertEqual(self.receipt["receiptLine"]["unit"], "pack")
        for key in ("extraQty", "compareToExtra"):
            for invalid in (True, False, 1.5, -1, 880):
                with self.subTest(key=key, invalid=invalid):
                    result = self.tools.execute("simulate_receipt", {**self.args, key: invalid})
                    self.assertEqual(result.get("error", {}).get("code"), "INVALID_QUANTITY")

    def test_receipt_reverse_and_unqualified(self):
        reverse = self.tools.tool_simulate_receipt(**dict(self.args, extraQty=1, compareToExtra=2))
        self.assertEqual([row["rank"] for row in reverse["enteredOrders"]], [98])
        self.assertFalse(reverse["target"]["ready"])
        self.assertTrue(reverse["comparison"]["target"]["ready"])
        late = self.tools.tool_simulate_receipt(**dict(self.args, availableDate="2026-12-15"))
        self.assertEqual(late["summary"]["simulatedReady"], 117)
        self.assertFalse(late["comparison"]["target"]["ready"])
        self.assertFalse(late["target"]["ready"])
        self.assertIsNone(late["target"]["minimumQualifiedQty"])

    def test_late_followup_rechecks_the_previous_swap_before_answer_and_memory(self):
        first = {"summary": "One pack clears Snowcap Outfitters. Two packs clear Main Street Market.",
                 "receiptCheck": {"targetRank": 92, "readyQty": 2, "blockedQty": 1}}
        wrong = "Nothing entered, nothing displaced, so Snowcap Outfitters keeps its slot."
        late = dict(self.args, availableDate="2026-12-15")
        bad = {"summary": "117 ready at both quantities. " + wrong, "headline": wrong,
               "actions": [{"title": wrong, "detail": wrong}], "assumptions": [wrong],
               "caveats": [wrong], "metrics": [{"label": wrong, "value": "117"}]}
        for review, accepted in (
            (None, False),
            ({"blockedRanks": [92], "readyRanks": [98], "nextStep": "escalate"}, False),
            ({"blockedRanks": [92], "readyRanks": [], "nextStep": "escalate"}, False),
            ({"blockedRanks": [98, 92], "readyRanks": [], "nextStep": "review"}, False),
            ({"blockedRanks": [98, 92], "readyRanks": [], "nextStep": "alternative"}, True),
        ):
            with self.subTest(review=review):
                service = agent.AgentService(self.api, agent.MemoryRateLimiter())
                replies = []
                for args, response in ((self.args, first), (late, dict(bad, receiptReview=review))):
                    call = {"id": "test", "type": "function",
                            "function": {"name": "simulate_receipt", "arguments": json.dumps(args)}}
                    replies.extend([{"choices": [{"message": {"tool_calls": [call]}}]},
                                    {"choices": [{"message": {"content": json.dumps(response)}}]}])
                with patch.object(agent, "live_available", return_value=True), \
                        patch.object(agent, "llm_config", return_value={"model": "test"}), \
                        patch.object(agent, "chat", side_effect=replies) as chat:
                    one = service.ask("Compare two packs against one.", DAY)
                    two = service.ask("Same line but a day late. Recalculate both.", DAY,
                                      session_id=one["sessionId"])
                self.assertEqual(one["grounding"], "full")
                self.assertTrue(two["contextUsed"])
                tool = json.loads(chat.call_args.args[0][-1]["content"])
                self.assertEqual([(r["rank"], r["ready"]) for r in tool["unchangedOrders"]],
                                 [(92, False), (98, False)])
                self.assertIn("117 ready", two["summary"])
                self.assertIn("Main Street Market (#92) blocked", two["summary"])
                self.assertIn("Snowcap Outfitters (#98) blocked", two["summary"])
                self.assertNotIn("keeps its slot", json.dumps(two))
                history = service.sessions.turns(one["sessionId"], f"{DAY}|demo")
                self.assertNotIn("keeps its slot", history[-1]["answer"])
                self.assertIn("Snowcap Outfitters (#98) blocked", history[-1]["answer"])
                self.assertEqual(two["groundingReport"]["evidence"]["verified"], 3)
                self.assertEqual(two["grounding"], "full" if accepted else "partial")
                self.assertEqual(two["answerSource"], "receipt-review" if accepted else "simulation")
                self.assertEqual(two["groundingReport"]["claims"][0]["ok"], accepted)
                self.assertNotIn("receiptReview", two)

    def test_no_change_uses_actual_membership_not_totals_or_previous_status(self):
        tools = DeskTools(self.api)
        self.assertNotIn("unchangedOrders", self.receipt)
        other = self.ranking["priorities"][1]["shipmentLineId"]
        late = dict(self.args, availableDate="2026-12-15", extraQty=1, compareToExtra=2)
        tools.remember_receipt(self.args, self.receipt["evidence"])
        unrelated = tools.tool_simulate_receipt(**dict(late, shipmentLineId=other))
        self.assertEqual([r["rank"] for r in unrelated["unchangedOrders"]], [92])
        staged = tools.tool_simulate_receipt(**late)
        self.assertEqual([(r["rank"], r["ready"]) for r in staged["unchangedOrders"]],
                         [(92, False), (98, False)])
        # A genuinely ready order stays ready. A second customer is not necessarily blocked.
        dispatch = tools.dispatch()
        ready_id = next(key for key in dispatch.ids if key in dispatch.baseline)
        tools.remember_receipt(self.args, [*self.receipt["evidence"], {"type": "order", "id": ready_id}])
        expired = tools.tool_simulate_receipt(**dict(self.args, expirationDate="2026-12-30"))
        rows = {row["orderId"]: row["ready"] for row in expired["unchangedOrders"]}
        self.assertTrue(rows[ready_id])
        self.assertFalse(rows[self.args["orderId"]])
        self.assertNotIn("unchangedOrders", tools.tool_simulate_receipt(**self.args))

    def test_current_receipt_handles_chinese_and_a_second_delivery_window(self):
        tools = DeskTools(self.api)
        tools.remember_receipt(self.args, self.receipt["evidence"])
        late = tools.tool_simulate_receipt(**dict(self.args, availableDate="2026-12-15"))
        review = {"blockedRanks": [92, 98], "readyRanks": [], "nextStep": "escalate"}
        answer = {"summary": "第二位客户仍然能配齐。", "receiptReview": review}
        agent._grounding(answer, {"question": "晚一天到还能配齐吗？", "tools": [late]})
        self.assertIn("到货晚于 2026-12-14", answer["summary"])
        self.assertIn("Snowcap Outfitters (#98) 受阻", answer["summary"])
        self.assertIn("Main Street Market (#92) 受阻", answer["summary"])
        self.assertIn("协调受阻订单", answer["actions"][0]["title"])
        self.assertEqual(answer["grounding"], "full")
        fallback = tools.tool_simulate_receipt(**dict(
            self.args, shipmentLineId=self.ranking["priorities"][1]["shipmentLineId"]))
        answer = {"summary": "Check both receipts.", "receiptReview": review,
                  "receiptCheck": {"targetRank": 92, "readyQty": 2, "blockedQty": 1}}
        agent._grounding(answer, {"tools": [late, fallback]})
        self.assertEqual(answer["grounding"], "full", answer["groundingReport"])
        self.assertIn("by receipt scenario", answer["headline"])
        self.assertIn("Cocoa Ridge", answer["actions"][0]["title"])
        first, second = answer["summary"].split("Harvest Hollow")
        self.assertIn("Snowcap Outfitters (#98) blocked", first)
        self.assertNotIn("118 ready", first)
        self.assertIn("118 ready", second)
        self.assertIn("Losing coverage", second)

    def test_full_lot_distribution_outside_sample(self):
        groups = self.hold["reassignmentGroups"]
        self.assertEqual({g["lots"][0]["expirationDate"]: g["orderCount"] for g in groups},
                         {"2027-01-24": 26, "2027-01-27": 15})
        self.assertEqual(sum(g["orderCount"] for g in groups), self.hold["reassignedCount"])
        self.assertEqual(self.hold["reassignedCount"], 41)
        self.assertEqual(self.hold["sample"]["blockedOrders"][0]["customerName"], "Riverbend Pharmacy")
        self.assertTrue({g["lots"][0]["lotId"] for g in groups} <= {e["id"] for e in self.hold["evidence"]})
        self.assertLessEqual(len(self.hold["sample"]["reassignedOrders"]), 8)

    def test_complete_tool_messages_preserve_unsampled_totals(self):
        for name, result in (("rank_chase_priorities", self.ranking), ("simulate_lot_hold", self.hold),
                             ("simulate_receipt", self.receipt), ("assess_humidity_impact", self.humidity)):
            with self.subTest(name=name):
                payload = agent._tool_message(name, result)
                self.assertLessEqual(len(payload), 6000)
                data = json.loads(payload)
                self.assertTrue(data["ok"])
                if name == "rank_chase_priorities":
                    self.assertEqual((data["lineCount"], data["pastEtaCount"]), (10, 4))
                    self.assertEqual(data["priorities"][1]["quantity"], 280)
                    self.assertEqual(data["priorities"][1]["unlockableOrders"], 23)
                    self.assertEqual(data["priorities"][0]["shipmentLineId"], self.args["shipmentLineId"])
                elif name == "simulate_lot_hold":
                    self.assertEqual(data["reassignmentGroups"], result["reassignmentGroups"])
                elif name == "simulate_receipt":
                    self.assertEqual(data["comparison"]["target"], result["comparison"]["target"])
                else:
                    self.assertEqual(data["lotCount"], 52)

    def test_conflicting_advice_with_valid_numbers_never_reaches_session(self):
        bad = {"headline": "Choose a single pack",
               "summary": "With 1 pack, Main Street Market also enters. Both cases have 118 ready.",
               "receiptCheck": {"targetRank": 92, "readyQty": 2, "blockedQty": 1},
               "actions": [{"title": "Ship 1 pack", "detail": "One pack already makes the target order ready."}]}
        call = {"id": "compare", "type": "function",
                "function": {"name": "simulate_receipt", "arguments": json.dumps(self.args)}}
        replies = [{"choices": [{"message": {"tool_calls": [call]}}]},
                   {"choices": [{"message": {"content": json.dumps(bad)}}]}]
        service = agent.AgentService(self.api, agent.MemoryRateLimiter())
        with patch.object(agent, "live_available", return_value=True), \
             patch.object(agent, "llm_config", return_value={"model": "test"}), \
             patch.object(agent, "chat", side_effect=replies):
            response = service.ask("Compare two packs against one.", DAY)
        self.assertEqual(response["answerSource"], "simulation")
        self.assertEqual(response["grounding"], "partial")
        self.assertEqual(response["confidence"], "low")
        self.assertIn("Main Street Market (#92) blocked", response["summary"])
        self.assertIn("Entering when switching from 1 to 2: Main Street Market (#92, committed ship date 2026-12-11)",
                      response["summary"])
        self.assertIn("Losing coverage when switching from 1 to 2: Snowcap Outfitters (#98, committed ship date 2026-12-12)",
                      response["summary"])
        self.assertEqual(response["groundingReport"]["failedClaims"][0]["kind"], "receipt-advice")
        turns = service.sessions.turns(response["sessionId"], f"{DAY}|demo")
        self.assertEqual(len(turns), 1)
        self.assertIn(response["summary"], turns[0]["answer"])
        self.assertNotIn("Ship 1 pack", turns[0]["answer"])
        self.assertNotIn("also enters", turns[0]["answer"])

    def test_receipt_advice_keeps_each_customer_and_quantity_in_scope(self):
        check = {"targetRank": 92, "readyQty": 2, "blockedQty": 1}
        for text in (
            "With 1 pack, Main Street Market (#92) remains blocked and Snowcap Outfitters (#98) enters.",
            "With 1 pack, Main Street Market stays blocked, #98 is ready.",
            "1 pack, Main Street Market is blocked, 2 packs, Main Street Market is ready.",
        ):
            with self.subTest(text=text):
                answer = {"summary": text, "receiptCheck": check}
                agent._grounding(answer, {"tools": [self.receipt]})
                self.assertEqual(answer["grounding"], "full", answer["groundingReport"])
                self.assertEqual(answer["summary"], text)
        for text in (
            "With 1 pack, Main Street Market is ready and Snowcap Outfitters loses coverage.",
            "With one pack, Main Street Market gets the missing unit and becomes ready.",
            "With 1 pack, #92 is ready.",
        ):
            with self.subTest(text=text):
                answer = {"summary": text, "receiptCheck": check}
                agent._grounding(answer, {"tools": [self.receipt]})
                self.assertEqual(answer["answerSource"], "simulation")
                self.assertEqual(answer["groundingReport"]["failedClaims"][0]["kind"], "receipt-advice")
        for text, kind in (("#118 is ready.", "rank"), ("98 orders are ready.", "ready")):
            with self.subTest(text=text):
                answer = {"summary": text, "receiptCheck": check}
                agent._grounding(answer, {"tools": [self.receipt]})
                self.assertEqual(answer["grounding"], "partial")
                self.assertEqual(answer["groundingReport"]["failedClaims"][0]["kind"], kind)

    def test_receipt_check_compares_booleans_and_rank_under_reversal(self):
        reverse = self.tools.tool_simulate_receipt(**dict(self.args, extraQty=1, compareToExtra=2))
        fallback = {}
        agent._grounding(fallback, {"tools": [reverse]})
        self.assertIn("Entering when switching from 2 to 1: Snowcap Outfitters (#98, committed ship date 2026-12-12)",
                      fallback["summary"])
        self.assertIn("Losing coverage when switching from 2 to 1: Main Street Market (#92, committed ship date 2026-12-11)",
                      fallback["summary"])
        for check in (None, {"targetRank": 92, "readyQty": 1, "blockedQty": 2},
                      {"targetRank": 98, "readyQty": 2, "blockedQty": 1},
                      {"targetRank": 92, "readyQty": 2, "blockedQty": True}):
            answer = {"summary": "Both options yield 118 ready.", "receiptCheck": check}
            agent._grounding(answer, {"tools": [self.receipt]})
            self.assertEqual(answer["grounding"], "partial")
            self.assertEqual(answer["answerSource"], "simulation")
        for result in (self.receipt, reverse):
            answer = {"summary": "1 pack clears Snowcap Outfitters. Main Street Market becomes ready at 2 packs.",
                      "receiptCheck": {"targetRank": 92, "readyQty": 2, "blockedQty": 1}}
            agent._grounding(answer, {"tools": [result]})
            self.assertEqual(answer["grounding"], "full", answer["groundingReport"])
            self.assertNotIn("answerSource", answer)

    def test_single_lot_extrapolation_is_withheld_but_a_delta_is_valid(self):
        wrong = {"summary": "41 are reassigned to later-expiring lot 2ab86b85."}
        agent._grounding(wrong, {"tools": [self.hold]})
        self.assertEqual(wrong["answerSource"], "simulation")
        self.assertEqual(wrong["grounding"], "partial")
        self.assertIn("15 to 2027-01-27", wrong["summary"])
        right = {"summary": "A hold costs 1 ready order. 41 reassigned: 26 to 2027-01-24 and 15 to 2027-01-27."}
        agent._grounding(right, {"tools": [self.hold]})
        self.assertEqual(right["grounding"], "full", right["groundingReport"])
        wrong_delta = {"summary": "A hold costs 26 ready orders."}
        agent._grounding(wrong_delta, {"tools": [self.hold]})
        self.assertEqual(wrong_delta["grounding"], "partial")

    def test_scope_counts_cannot_be_substituted(self):
        for text in ("Three supplier lines have past-due ETAs.", "15 eligible soft-goods lots."):
            answer = {"summary": text}
            agent._grounding(answer, {"tools": [self.humidity, self.ranking]})
            self.assertEqual(answer["grounding"], "partial")
            self.assertTrue(answer["groundingReport"]["failedClaims"])
        self.assertEqual(agent._text_numbers("HRH-LOC-WARE-001_demo_rh85_2026-12-14T12_00_00_00_00. 52 lots"), ["52"])

    def test_no_successful_tool_is_not_fully_grounded(self):
        answer = {"summary": "Everything is fine."}
        agent._grounding(answer, {"tools": []})
        self.assertEqual(answer["grounding"], "partial")
        self.assertEqual(answer["confidence"], "low")

    def test_spent_stock_cannot_be_promised_to_the_blocked_order(self):
        self.assertEqual(self.hold["summary"]["unallocatedEligibleQty"], 0)
        for advice in ("Re-source that single unit from lot 2ab86b85 so the promise holds.",
                       "Reserve a unit from the replacement lot for Riverbend Pharmacy."):
            response = {"summary": "41 are reassigned to later lots.", "actions": [{"detail": advice}]}
            agent._grounding(response, {"tools": [self.hold]})
            self.assertEqual(response["answerSource"], "simulation")
            self.assertEqual(response["groundingReport"]["failedClaims"][0]["kind"], "stock-after-hold")
        right = {"summary": "41 reassigned, 26 to lot 2ab86b85 and 15 to lot dc6f93ce."}
        agent._grounding(right, {"tools": [self.hold]})
        self.assertEqual(right["grounding"], "full")

    def test_split_lot_order_counts_once(self):
        from rush.tools import _reassignment_groups
        lots = [{"lotId": "a", "expirationDate": "2027-01-24"},
                {"lotId": "b", "expirationDate": "2027-01-27"}]
        rows = [{"simulatedLots": lots}, {"simulatedLots": list(reversed(lots))}]
        self.assertEqual(_reassignment_groups(rows), [{"lots": lots, "orderCount": 2}])

    def test_observed_humidity_is_distinct_from_the_inspection_threshold(self):
        context = self.humidity["weatherContext"]
        self.assertEqual((context["latestOutdoorRHPct"], context["inspectionThresholdPct"]), (88, 85))
        bad = {"summary": "Outdoor humidity is high (demo replay, RH 85)."}
        agent._grounding(bad, {"tools": [self.humidity]})
        self.assertEqual(bad["groundingReport"]["failedClaims"][0]["kind"], "humidity-reading")
        good = {"summary": "Outdoor RH is 88%, above the inspection threshold of 85%."}
        agent._grounding(good, {"tools": [self.humidity]})
        self.assertEqual(good["grounding"], "full")

    def test_metric_gain_uses_the_label_to_check_the_value(self):
        answer = {"metrics": [{"label": "Protected policy gain", "value": "3 ready"}]}
        agent._grounding(answer, {"tools": [self.tools.tool_compare_plans()]})
        self.assertEqual(answer["grounding"], "full")
        self.assertEqual(answer["groundingReport"]["claims"][0]["kind"], "readyDelta")

    def test_timestamp_allows_a_human_readable_eta(self):
        response = {"summary": "The next line has already passed its ETA (December 8)."}
        agent._grounding(response, {"tools": [self.ranking]})
        self.assertEqual(response["grounding"], "full")
        self.assertNotIn("9", agent._fact_sets({"eta": "2026-12-08 09:00:00"})[0])

    def test_supplier_subset_is_not_the_total_queue(self):
        response = {"summary": "Its two past-ETA lines unlock the same 23 orders."}
        agent._grounding(response, {"tools": [self.ranking]})
        self.assertEqual(response["grounding"], "full")
        result = json.loads(agent._tool_message("rank_chase_priorities", self.ranking))
        self.assertEqual(len(result["priorities"]), 10)
        self.assertEqual(sum(r["pastEtaLines"] for r in result["suppliers"]), 4)

    def test_policy_uses_all_displaced_ranks_and_checks_net_delta(self):
        result = self.tools.tool_compare_plans()
        payload = json.loads(agent._tool_message("compare_plans", result))
        self.assertEqual([row["rank"] for row in payload["plans"]["protected"]["displacedOrders"]], [84, 87])
        good = {"summary": "Protected displaces rank 84 and rank 87. Smaller-first has a net gain of 4 ready orders."}
        agent._grounding(good, {"tools": [result]})
        self.assertEqual(good["grounding"], "full", good["groundingReport"])
        bad = {"summary": "A net gain of 8 ready orders."}
        agent._grounding(bad, {"tools": [result]})
        self.assertEqual(bad["grounding"], "partial")

    def test_evidence_does_not_accept_uuid_prefix_label_or_wrong_type(self):
        key = self.args["orderId"]
        records = [{"type": "order", "id": key[:8]}, {"type": "lot", "id": key},
                   {"type": "order", "id": "unknown", "label": key}, {"type": "order", "id": key}]
        ans = {"actions": [{"evidence": records}]}
        agent._align_evidence(ans, self.receipt["evidence"])
        self.assertEqual([item["verified"] for item in ans["actions"][0]["evidence"]], [False, False, False, True])

    def test_two_delivery_windows_keep_the_late_line_and_the_alternative_separate(self):
        late = self.tools.tool_simulate_receipt(**dict(self.args, availableDate="2026-12-15"))
        fallback = self.tools.tool_simulate_receipt(**dict(
            self.args, shipmentLineId=self.ranking["priorities"][1]["shipmentLineId"]))
        answer = {"summary": "The alternative could protect the earlier order."}
        agent._grounding(answer, {"tools": [late, fallback]})
        self.assertEqual(answer["answerSource"], "simulation")
        first, second = answer["summary"].split("Harvest Hollow")
        self.assertIn("Cocoa Ridge", first)
        self.assertIn("2026-12-15", first)
        self.assertIn("117 ready", first)
        self.assertNotIn("118 ready", first)
        self.assertIn("after pick day", first)
        self.assertNotIn("committed ship date", first)
        self.assertIn("2026-12-14", second)
        self.assertIn("118 ready", second)
        self.assertIn("Main Street Market (#92, committed ship date 2026-12-11)", second)
        self.assertIn("Snowcap Outfitters (#98, committed ship date 2026-12-12)", second)
        self.assertEqual(sum(e["type"] == "shipment" for e in answer["actions"][0]["evidence"]), 2)

    def test_focused_lot_is_read_from_dispatch_not_a_screen_label(self):
        tools = DeskTools(self.api)
        tools.focus_lot_id = HOLD_LOT
        result = tools.tool_assess_humidity_impact()
        self.assertEqual(result["focusedLot"]["quantity"], 50)
        self.assertEqual(result["focusedLot"]["itemId"], "PART004")
        self.assertEqual(result["lotCount"], 52)
        self.assertIsNone(self.humidity["focusedLot"])
        answer = {"summary": "Inspect this 50 unit lot."}
        agent._grounding(answer, {"tools": [result]})
        self.assertEqual(answer["grounding"], "full")

    def test_shipment_focus_resolves_real_order_and_line_ids(self):
        from rush.partner import partner_ask
        with patch.object(agent, "live_available", return_value=True), \
             patch.object(agent.AgentService, "ask", return_value={}) as ask:
            partner_ask(self.api, "Which order?", DAY, focus={"type": "shipment",
                        "id": self.args["shipmentLineId"], "label": "other line"})
        focus = ask.call_args.kwargs["focus"]
        self.assertIn("orderId " + self.args["orderId"], focus)
        self.assertIn("shipment line " + self.args["shipmentLineId"], focus)
        self.assertIn("Main Street Market", focus)
        self.assertNotIn("other line", focus)

    def test_brief_scope_live_and_offline(self):
        self.assertEqual((self.humidity["itemCount"], self.humidity["lotCount"]), (15, 52))
        self.assertEqual(sum(row["eligibleLots"] for row in self.humidity["items"]), 52)
        self.assertEqual(self.humidity["items"][0]["eligibleLots"], 7)
        service = agent.AgentService(self.api, agent.MemoryRateLimiter())
        with patch.object(agent, "live_available", return_value=False):
            offline = service.brief(DAY)
        self.assertEqual(offline["humidity"]["lotCount"], 52)
        self.assertIn("52 eligible", json.dumps(offline["actions"]))
        self.assertEqual(offline["grounding"], "full", offline["groundingReport"])
        with patch.object(agent, "live_available", return_value=True), \
             patch.object(agent, "llm_config", return_value={"model": "test"}), \
             patch.object(agent, "chat", return_value={"choices": [{"message": {"content":
                 json.dumps({"summary": "Inspect 52 eligible lots across 15 items. 4 of 10 lines are past ETA."})}}]}) as chat:
            live = service.brief(DAY)
        facts = chat.call_args.args[0][1]["content"]
        self.assertIn("4 of 10", facts)
        self.assertIn("#84 2026-12-11, #87 2026-12-11", facts)
        self.assertIn("52 eligible", facts)
        self.assertNotIn("None eligible", facts)
        self.assertEqual(live["humidity"]["lotCount"], 52)
        self.assertEqual(live["grounding"], "full", live["groundingReport"])


if __name__ == "__main__":
    unittest.main()
