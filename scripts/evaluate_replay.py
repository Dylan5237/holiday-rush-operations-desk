"""Check expected decisions for the authored humidity replay and event lifecycle."""

import json
import tempfile
from pathlib import Path
from urllib.request import urlopen

from rush.weather import Weather, classify, replay_observations, time_at


# Expected independently from the input table: two adjacent fresh hourly buckets
# at or above the boundary. A single spike or stale signal cannot trigger inspection.
SCENARIOS = (
    ("05:00", "belowThreshold", None),
    ("09:00", "awaitingSecondObservation", None),
    ("10:00", "belowThreshold", None),
    ("12:00", "awaitingSecondObservation", None),
    ("13:00", "high", "12:00"),
    ("14:00", "belowThreshold", None),
    ("15:00", "belowThreshold", None),
    ("16:00", "awaitingSecondObservation", None),
    ("17:00", "high", "16:00"),
    ("18:00", "high", "16:00"),
    ("22:00", "belowThreshold", None),
    ("22:01", "stale", None),
)


def instant(hhmm):
    return time_at(f"2026-12-14T{hhmm}:00Z")


class CountingWriter:
    """Collect the notifications that would be sent to the native issue writer."""

    def __init__(self):
        self.events = {}
        self.requests = []

    def read_or_create(self, key):
        self.requests.append(key)
        return self.events.setdefault(key, f"simulated-inspection-{len(self.events) + 1}")


def run():
    rows = replay_observations()
    if len(rows) != 16:
        raise AssertionError("Expected the frozen 16-observation replay")
    for at, state, start in SCENARIOS:
        outcome, episode, _ = classify(instant(at), rows)
        expected = (state, instant(start) if start else None)
        if (outcome, episode) != expected:
            raise AssertionError((at, (outcome, episode), expected))

    writer = CountingWriter()
    steps = (
        ("09:00", None), ("13:00", "simulated-inspection-1"),
        ("13:00", "simulated-inspection-1"), ("14:00", "simulated-inspection-1"),
        ("15:00", None), ("13:00", None), ("17:00", "simulated-inspection-2"),
        ("18:00", "simulated-inspection-2"), ("22:01", None),
    )
    with tempfile.TemporaryDirectory() as scratch:
        state_file = Path(scratch) / "weather.sqlite3"
        for at, expected in steps:
            # Reopen the persisted state on every step to model an application restart.
            weather = Weather(state_file, writer)
            result = weather.ingest("demo", lambda _: (instant(at), rows))
            if result != expected:
                raise AssertionError((at, result, expected))
        gap_writer = CountingWriter()
        gap_file = Path(scratch) / "weather-gap.sqlite3"
        gap_hours = {instant(at) for at in ("12:00", "13:00", "17:00", "18:00")}
        gap_rows = [row for row in rows if row.at in gap_hours]
        gap_steps = (
            ("13:00", "simulated-inspection-1"), ("17:00", None),
            ("18:00", "simulated-inspection-2"), ("18:00", "simulated-inspection-2"),
        )
        for at, expected in gap_steps:
            weather = Weather(gap_file, gap_writer)
            result = weather.ingest("demo", lambda _: (instant(at), gap_rows))
            if result != expected:
                raise AssertionError((at, result, expected))
    if len(writer.events) != 2 or len(writer.requests) != 2:
        raise AssertionError(f"Expected only one write per event, received {writer.requests}")
    if len(gap_writer.events) != 2 or len(gap_writer.requests) != 2:
        raise AssertionError(f"Expected a distinct event after the source gap, received {gap_writer.requests}")
    print(f"PASS: {len(SCENARIOS)} expected decisions, {len(steps)} lifecycle steps, 2 distinct events")
    print(f"PASS: {len(gap_steps)} source-gap steps, 2 distinct events and no duplicate")


def check_http(origin):
    with urlopen(origin.rstrip("/") + "/api/holiday-rush/weather/humidity?mode=demo", timeout=30) as response:
        data = json.load(response)
    if data["replay"]["observationCount"] != 16 or not data["issueId"]:
        raise AssertionError("The SCO-backed API must read the dataset and link the native demo issue")
    actual = [(row["checkpoint"], row["state"]) for row in data["replay"]["checkpoints"]]
    expected = [
        ("09:00", "awaitingSecondObservation"), ("13:00", "high"),
        ("15:00", "belowThreshold"), ("17:00", "high"), ("22:01", "stale"),
    ]
    if actual != expected:
        raise AssertionError((actual, expected))
    print(f"PASS: SCO REST returned {len(actual)} replay checkpoints and a linked native inspection issue")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", help="also verify the published replay through a running SCO-backed API")
    args = parser.parse_args()
    run()
    if args.origin:
        check_http(args.origin)
