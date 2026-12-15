"""A correct total alone does not verify a decision, handoff, or AI answer."""

import copy
import json
import unittest
from functools import partial
from pathlib import Path
from unittest.mock import Mock, patch

from rehearsal.engine import (
    PlanReview,
    evaluate,
    projection,
    reference,
    verified_report,
)
from rush.api import Api
from rush.data import PICK_DAY, RequestError, load_csv
from rush.joint import decide
from rush.partner import build_artifact, partner_ask
from scripts.verify_joint import scenario


@unittest.skipUnless(Path(".local/official-template/dataset").is_dir(), "requires pinned CrunchCo data")
class JointOutputs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.api = Api(load_csv(Path(".local/official-template/dataset")), None, "official-csv")
        cls.d = cls.api.dispatch(PICK_DAY)
        cls.result = decide(cls.api, scenario(cls.d))
        cls.focus = {
            "type": "joint",
            "id": cls.result["decisionId"],
            "decisionId": cls.result["decisionId"],
            "scenario": cls.result["scenario"],
        }

    def test_conditional_brief_contains_current_lists_and_dates(self):
        r = self.result
        for language in ("zh-CN", "en"):
            draft = build_artifact(self.api, "joint-plan", {**self.focus, "language": language})
            self.assertEqual(draft["decisionId"], r["decisionId"])
            for key in ("entered", "displaced", "retained"):
                for k in r["minimum"]["plan"][key]:
                    self.assertIn(k, draft["body"])
                    self.assertIn(r["orders"][k]["customerName"], draft["body"])
            for value in (
                r["receipt"]["lineId"],
                r["relief"]["lineId"],
                r["hold"]["lotId"],
                r["decisionId"],
                r["cutoff"],
                "Main Street Market",
            ):
                self.assertIn(value, draft["body"])
        self.assertEqual(
            {k: v["quantity"] for k, v in r["tradeoffs"].items()},
            {"maximum": 0, "overdue": 1, "current": 4, "original": 6, "receipt": 19},
        )
        pin = self.d.ids[112]
        changed = decide(self.api, {**r["scenario"], "protectOrderIds": [pin]})
        self.assertTrue(all(pin not in opt["displaced"] for opt in changed["tradeoffs"].values()))

    def test_explanation_tracks_absent_hold_and_unusable_shipments(self):
        raw = self.result["scenario"]
        no_hold = decide(self.api, {**raw, "holdLotId": None})
        late = decide(self.api, {**raw, "receipt": {**raw["receipt"], "availableDate": "2026-12-15"}})
        expires = decide(
            self.api, {**raw, "relief": {**raw["relief"], "expirationDate": self.result["cutoff"]}}
        )
        for language, skipped, no_units, deadline in (
            ("en", "No hold is assumed", "Zero units count", "strictly after 2027-01-04"),
            ("zh-CN", "未假设暂扣任何批次", "本次可用量为 0", "必须晚于 2027-01-04"),
        ):
            for decision, words in (
                (no_hold, (skipped, "140")),
                (late, (no_units, "2026-12-15", "120")),
                (expires, (no_units, deadline, "134")),
            ):
                rev = decision["decisionId"]
                params = dict(
                    self.focus, id=rev, decisionId=rev, scenario=decision["scenario"], language=language
                )
                draft = build_artifact(self.api, "joint-plan", params)
                answer = partner_ask(self.api, "", focus={**params, "topic": "all"})
                self.assertEqual(answer["decisionId"], rev)
                text = " ".join(card["detail"] for card in answer["actions"])
                for word in words:
                    self.assertIn(word, text)
                    self.assertIn(word, draft["body"])
                if decision is no_hold:
                    self.assertNotIn("after the hold", text)
                    self.assertNotIn("加入暂扣条件后", text)
                    self.assertFalse(any(source["type"] == "lot" for source in draft["sources"]))
                else:
                    self.assertIn(no_units, answer["actions"][-1]["detail"])
                    self.assertEqual(draft["parts"], {})

    def test_changed_scenario_blocks_both_surfaces(self):
        with patch("rush.agent.chat", side_effect=AssertionError("Do not call a model for a stale decision")):
            for pick, mode, focus in [
                ("2026-12-15", "demo", self.focus),
                ("2026-12-14", "recorded", self.focus),
                ("2026-12-14", "demo", {**self.focus, "scenario": scenario(self.d, 47)}),
                ("2026-12-14", "demo", {**self.focus, "decisionId": "b" * 64}),
            ]:
                for fn in (
                    partial(build_artifact, self.api, "joint-plan", focus, pick, mode),
                    partial(partner_ask, self.api, "Explain", pick, mode, focus=focus),
                ):
                    with self.assertRaises(RequestError) as caught:
                        fn()
                    self.assertEqual(caught.exception.status, 409)

    def test_model_only_routes_when_its_request_is_strictly_allowed(self):
        def response(name="inspect_joint", content="", **args):
            message = {
                "content": content,
                "tool_calls": [{"function": {"name": name, "arguments": json.dumps(args)}}],
            }
            return {"choices": [{"message": message}], "usage": {"total_tokens": 49}}

        service = Mock()
        with (
            patch.object(self.api, "agent_service", return_value=service),
            patch("rush.agent.live_available", return_value=True),
            patch("rush.agent.chat") as llm,
        ):
            for output, expected in [
                (response(topic="minimum"), "live"),
                (response("completeissueworkflow", topic="risk"), "fallback"),
                (response(content="Cocoa Ridge restores all 140 after the hold", topic="flow"), "fallback"),
                (response(topic="minimum", quantity=140), "fallback"),
                ({"choices": []}, "fallback"),
            ]:
                llm.return_value = output
                data = partner_ask(self.api, "Explain this plan", focus=self.focus)
                self.assertEqual(data["mode"], expected)
                self.assertEqual(data["decisionId"], self.result["decisionId"])
                self.assertIn("#113 Main Street Market", data["actions"][-1]["detail"])
                self.assertNotIn("restores all", json.dumps(data))
                self.assertNotIn("completeissueworkflow", json.dumps(data))
                self.assertEqual(data["toolTrace"][0]["name"], "inspect_joint")
            llm.reset_mock()
            result = partner_ask(self.api, "", focus={**self.focus, "topic": "risk", "language": "zh-CN"})
            self.assertIn("暂扣", result["actions"][0]["detail"])
            llm.assert_not_called()

    def test_native_inventory_and_manifest_are_mandatory(self):
        p = projection(self.d, self.result)
        lots = copy.deepcopy(p["lots"])
        with self.assertRaises(ValueError):
            evaluate(p, lots, 1)
        lots[p["held"]][1] = 0
        self.assertFalse(evaluate(p, lots, 0)["acceptable"])
        plan = evaluate(p, lots, 1)
        self.assertEqual((plan["ready"], plan["displaced"], plan["lateLost"]), (135, 1, 0))
        self.assertEqual(len(plan["manifest"]), 43)
        result = decide(self.api, {**scenario(self.d), "relief": {**scenario(self.d)["relief"], "limit": 1}})
        row = {
            "snapshotId": "snapshot",
            "transformationRuleName": "HR2Minimum",
            "impactResultItems": [
                {"impactName": k, "impactResult": v}
                for k, v in (
                    ("HR2Ready", 135),
                    ("HR2ExtraUnits", 1),
                    ("HR2OverdueLost", 0),
                    ("HR2Displaced", 1),
                    ("HR2Manifest", plan["manifest"]),
                )
            ],
        }
        raw = {"status": "Complete", "report": [row]}
        self.assertEqual(verified_report(raw, result, self.api)["selection"], "sole")
        self.assertEqual(verified_report(raw, result, self.api)["state"], "ready")
        row["impactResultItems"][-1]["impactResult"] = "wrong-order-set"
        self.assertEqual(verified_report(raw, result, self.api)["state"], "mismatch")
        changed = copy.deepcopy(lots)
        changed[p["held"]][2] = "2026-12-01"
        with self.assertRaises(ValueError):
            evaluate(p, changed, 1)
        for field, value in (
            ("expirationDate", p["cutoff"]),
            ("availableDate", "2026-12-15"),
            ("requested", 99999),
        ):
            other = copy.deepcopy(p)
            other["lines"][1][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                evaluate(other, lots, 1)

    def test_native_checks_all_id_sets_and_snapshot_selection(self):
        p = projection(self.d, self.result)
        lots = copy.deepcopy(p["lots"])
        lots[p["held"]][1] = 0

        def row(rule, qty):
            selection = evaluate(p, lots, qty, rule == "HR2Preserve")
            fields = {
                "HR2Ready": "ready",
                "HR2ExtraUnits": "extraUnits",
                "HR2OverdueLost": "lateLost",
                "HR2Displaced": "displaced",
                "HR2Manifest": "manifest",
            }
            return {
                "snapshotId": rule + "-id",
                "transformationRuleName": rule,
                "impactResultItems": [
                    {"impactName": key, "impactResult": selection[value]} for key, value in fields.items()
                ],
            }

        raw = {
            "status": "Complete",
            "recommendation": "HR2Minimum-id",
            "report": [row("HR2Minimum", 1), row("HR2Preserve", 4), row("HR2Coverage", 19)],
        }
        self.assertEqual(verified_report(raw, self.result, self.api)["state"], "ready")
        for field, value in (("recommendation", "HR2Coverage-id"), ("report", raw["report"][:1])):
            altered = {**raw, field: value}
            self.assertEqual(verified_report(altered, self.result, self.api)["state"], "mismatch")
        for key, value in (
            ("snapshotId", "HR2Minimum-id"),
            ("transformationRuleName", "HR2Minimum"),
            ("impactResultItems", []),
        ):
            altered = copy.deepcopy(raw)
            altered["report"][1][key] = value
            self.assertEqual(verified_report(altered, self.result, self.api)["state"], "mismatch")
        raw["report"][1]["impactResultItems"][-1]["impactResult"] = "wrong-limit-manifest"
        self.assertEqual(verified_report(raw, self.result, self.api)["state"], "mismatch")

    def test_invalid_review_input_is_rejected_before_reading_sco(self):
        scenario = self.focus["scenario"]
        for changes in (
            {"decisionId": "x"},
            {"decisionId": "z" * 64},
            {"scenario": {}},
            {"scenario": {**scenario, "receipt": {}}},
            {"scenario": {**scenario, "target": False}},
            {"scenario": {**scenario, "protectOrderIds": [{}]}},
        ):
            payload = {**self.focus, **changes}
            with self.subTest(changes=changes), patch("rush.api.read_sco") as read:
                review = PlanReview(payload)
                with self.assertRaises(RequestError) as raised:
                    review.checked(payload)
                self.assertEqual(raised.exception.status, 400)
                read.assert_not_called()

    def test_precomputed_review_cannot_be_used_for_different_inputs(self):
        with patch("rush.api.read_sco", return_value=self.api):
            review = PlanReview(self.focus)
        self.assertEqual(review.checked(self.focus), self.result)
        for key in ("target", "policy"):
            changed = copy.deepcopy(self.focus)
            changed["scenario"][key] = 136 if key == "target" else "current"
            with self.assertRaises(RequestError):
                review.checked(changed)
        with self.assertRaises(RequestError):
            review.checked({**self.focus, "decisionId": "0" * 64})

    def test_read_key_cannot_be_upgraded_by_changing_its_prefix(self):
        scope, role, token = reference("owner_" + "f" * 64)
        self.assertTrue(role)
        self.assertEqual(reference(token)[:2], (scope, False))
        self.assertNotEqual(reference(token.replace("read_", "owner_"))[0], scope)
