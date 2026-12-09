"""Record canonical live agent answers for replay when no model key is configured."""

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from rush.agent import _normalise_question
from rush.api import csv_api
from rush.data import RequestError


QUESTIONS = [
    "Which supplier should we chase first, and which orders does it unlock?",
    "Can a 25-unit receipt clear our earliest blocked order?",
    "Would smaller-orders-first improve fulfillment without hurting overdue promises?",
    "Which soft-goods lots are exposed if humidity stays high?",
    "What is the single most important action for Monday?",
]

MODES = ("demo", "recorded")
MAX_ATTEMPTS = 3


def post_ask(origin, body, client=None):
    url = origin.rstrip("/") + "/api/holiday-rush/agent/ask"
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if client:
        headers["X-Real-IP"] = client
    request = Request(url, data=json.dumps(body).encode("utf-8"), method="POST", headers=headers)
    try:
        with urlopen(request, timeout=120) as response:
            return json.load(response)
    except HTTPError as error:
        raise RequestError("HTTP_ERROR", error.read().decode("utf-8", "replace")[:300], error.code) from error


def quality(answer):
    report = answer.get("groundingReport") or {}
    evidence = report.get("evidence") or {}
    return sum((
        answer.get("grounding") == "full",
        answer.get("evidenceStatus") == "full",
        not (report.get("failedClaims") or []),
        not evidence.get("unverified"),
    ))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=Path(".local/official-template/dataset"))
    parser.add_argument("--weather", type=Path, default=Path(".local/weather.sqlite3"))
    parser.add_argument("--out", type=Path, default=Path("data/agent-replay.json"))
    parser.add_argument("--pick-day", default="2026-12-14")
    parser.add_argument("--origin", help="Use a running SCO-backed origin instead of the local CSV engine")
    args = parser.parse_args()

    service = None if args.origin else csv_api(args.dataset, args.weather).agent_service()
    entries = []
    for mode in MODES:
        for index, question in enumerate(QUESTIONS):
            best = None
            best_score = -1
            for attempt in range(MAX_ATTEMPTS):
                if entries or attempt:
                    time.sleep(2.1)
                try:
                    if args.origin:
                        answer = post_ask(args.origin, {
                            "question": question, "pickDay": args.pick_day, "weatherMode": mode,
                        }, client=f"198.51.100.{(10 if mode == 'demo' else 60) + index * MAX_ATTEMPTS + attempt}")
                    else:
                        answer = service.ask(
                            question, args.pick_day,
                            client=f"replay-recorder-{mode}-{index}-{attempt}", weather_mode=mode,
                        )
                except RequestError:
                    if attempt == MAX_ATTEMPTS - 1:
                        raise
                    continue
                if answer.get("mode") != "live":
                    raise SystemExit(f"Live AI is not configured; cannot record: {mode} / {question}")
                score = quality(answer)
                if score > best_score:
                    best, best_score = answer, score
                if score == 4:
                    break
            entries.append({
                "key": _normalise_question(question),
                "question": question,
                "pickDay": args.pick_day,
                "weatherMode": mode,
                "answer": best,
                "quality": best_score,
                "recordedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "model": best.get("model"),
            })
            print(f"recorded: {mode} / {question} -> quality {best_score}/4 / {best.get('headline')}")

    payload = {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "model": entries[0].get("model") if entries else None,
        "pickDay": args.pick_day,
        "weatherModes": list(MODES),
        "entries": entries,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {len(entries)} entries to {args.out}")


if __name__ == "__main__":
    main()
