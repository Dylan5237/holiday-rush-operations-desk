"""Record canonical live agent answers for replay when no model key is configured."""

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=Path(".local/official-template/dataset"))
    parser.add_argument("--weather", type=Path, default=Path(".local/weather.sqlite3"))
    parser.add_argument("--out", type=Path, default=Path("data/agent-replay.json"))
    parser.add_argument("--pick-day", default="2026-12-14")
    args = parser.parse_args()

    api = csv_api(args.dataset, args.weather)
    service = api.agent_service()
    entries = []
    for index, question in enumerate(QUESTIONS):
        if index:
            time.sleep(2.1)
        for attempt in range(2):
            try:
                answer = service.ask(question, args.pick_day, client="replay-recorder")
                break
            except RequestError:
                if attempt:
                    raise
                time.sleep(2.1)
        if answer.get("mode") != "live":
            raise SystemExit(f"Live AI is not configured; cannot record: {question}")
        entries.append({
            "key": _normalise_question(question),
            "question": question,
            "answer": answer,
            "recordedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "model": answer.get("model"),
        })
        print(f"recorded: {question} -> {answer.get('headline')}")

    payload = {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "model": entries[0].get("model") if entries else None,
        "pickDay": args.pick_day,
        "entries": entries,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {len(entries)} entries to {args.out}")


if __name__ == "__main__":
    main()
