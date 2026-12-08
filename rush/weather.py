import csv
import json
import os
import sqlite3
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from .data import WAREHOUSE, RequestError


STATION = "KCXY"
THRESHOLD = 85
FRESHNESS = timedelta(hours=2)
HOUR = timedelta(hours=1)
REPLAY_FILE = Path(__file__).resolve().parents[1] / "data" / "humidity-replay.csv"
REPLAY_CHECKPOINTS = (
    ("09:00", "Isolated spike"),
    ("13:00", "First sustained high"),
    ("15:00", "Two lower readings"),
    ("17:00", "Second episode"),
    ("22:01", "Source falls stale"),
)


def sco_weather_state():
    state = os.environ.get("HOLIDAY_RUSH_WEATHER_DB")
    if state:
        return Path(state)
    if Path("/external").is_dir():
        return Path("/external/holiday-rush/weather.sqlite3")
    return REPLAY_FILE.parents[1] / "state" / "weather.sqlite3"


@dataclass(frozen=True)
class Observation:
    at: datetime
    humidity: float

    @property
    def bucket(self):
        return self.at.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)

    def json(self):
        return {"observedAt": self.at.isoformat(), "humidity": self.humidity}


def time_at(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)


def replay_observations():
    """Load authored outdoor-humidity values for the synthetic Monday exercise."""
    with REPLAY_FILE.open(encoding="utf-8", newline="") as stream:
        return [
            Observation(time_at(row["observed_at_utc"]), float(row["relative_humidity_pct"]))
            for row in csv.DictReader(stream)
        ]


def read_observations(mode):
    if mode == "recorded":
        at = time_at("2026-11-30T07:50:00Z")
        return at, [Observation(at, 93.45)]
    if mode == "demo":
        clock = time_at("2026-12-14T13:00:00Z")
        return clock, replay_observations()
    if mode != "live":
        raise RequestError("INVALID_MODE", "Choose recorded, demo, or live")

    now = datetime.now(timezone.utc)
    query = urlencode({"start": (now - timedelta(hours=6)).isoformat(timespec="seconds")})
    request = Request(
        f"https://api.weather.gov/stations/{STATION}/observations?{query}",
        headers={"Accept": "application/geo+json", "User-Agent": os.environ.get("NWS_USER_AGENT", "HolidayRushContest/1.0")},
    )
    try:
        with urlopen(request, timeout=8) as response:
            records = json.load(response)["features"]
        observations = []
        for record in records:
            values = record["properties"]
            relative = values.get("relativeHumidity") or {}
            humidity = relative.get("value")
            if relative.get("unitCode") == "wmoUnit:percent" and isinstance(humidity, (float, int)) and 0 <= humidity <= 100:
                observations.append(Observation(time_at(values["timestamp"]), humidity))
        return now, observations
    except (OSError, URLError, ValueError, KeyError, TypeError) as error:
        raise RequestError("WEATHER_UNAVAILABLE", "NWS observations could not be loaded", 503) from error


def hourly_observations(clock, observations):
    hourly = {}
    for obs in sorted(observations, key=lambda item: item.at):
        if obs.at <= clock:
            hourly[obs.bucket] = obs
    return list(hourly.values())


def classify(clock, observations):
    rows = hourly_observations(clock, observations)
    recent = rows[-2:]
    if not recent:
        return "missing", None, recent
    if clock - recent[-1].at > FRESHNESS:
        return "stale", None, recent
    if recent[-1].humidity < THRESHOLD:
        return "belowThreshold", None, recent
    if (len(recent) != 2 or clock - recent[0].at > FRESHNESS
            or recent[1].bucket - recent[0].bucket != HOUR or recent[0].humidity < THRESHOLD):
        return "awaitingSecondObservation", None, recent
    # One low reading does not re-arm an ongoing event. A gap starts a new series
    # only after a pair of valid events establishes its new episode.
    start = recent[0].bucket
    low = 0
    newer = recent[-1].bucket
    for obs in reversed(rows[:-1]):
        if newer - obs.bucket != HOUR:
            break
        if obs.humidity >= THRESHOLD:
            start = obs.bucket
            low = 0
        else:
            low += 1
            if low == 2:
                break
        newer = obs.bucket
    return "high", start, recent


def replay_summary(observations):
    checkpoints = []
    for at, label in REPLAY_CHECKPOINTS:
        state, _, recent = classify(time_at(f"2026-12-14T{at}:00Z"), observations)
        checkpoints.append({
            "checkpoint": at, "label": label, "state": state,
            "humidity": [obs.humidity for obs in recent],
        })
    return {"observationCount": len(observations), "timezone": "UTC", "checkpoints": checkpoints}


class ScoIssueWriter:
    def read_or_create(self, key):
        import iris

        identifier = iris.cls("HolidayRush.WeatherJob").EnsureIssue(key)
        if not identifier:
            raise ValueError("SCO did not return an issue identifier")
        return str(identifier)


class Weather:
    def __init__(self, store, writer=None):
        self.store = Path(store)
        self.writer = writer

    def _key(self, mode, start):
        return f"{WAREHOUSE}:{mode}:rh85:{start.isoformat()}"

    def view(self, mode, source=read_observations):
        clock, observations = source(mode)
        state, start, recent = classify(clock, observations)
        identifier = None
        if start and self.store.is_file():
            with closing(sqlite3.connect(self.store)) as db:
                present = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='weather_sources'").fetchone()
                if present:
                    linked = db.execute(
                        "SELECT sco_id,last_at FROM weather_sources WHERE mode = ?", (mode,)
                    ).fetchone()
                    if linked and linked[1] == recent[-1].bucket.isoformat():
                        identifier = linked[0]
        report = {
            "mode": mode, "station": STATION, "observations": [obs.json() for obs in recent],
            "state": state, "issueId": identifier,
            "issueState": "linked" if identifier else "eligible" if state == "high" else "notTriggered",
            "threshold": THRESHOLD, "observedClock": clock.isoformat(), "outdoorOnly": True,
        }
        if mode == "demo":
            report["replay"] = replay_summary(observations)
        return report

    def ingest(self, mode, source=read_observations):
        if mode not in {"demo", "live"} or self.writer is None:
            raise ValueError("An issue writer and a live or synthetic source are required")
        clock, observations = source(mode)
        _, start, recent = classify(clock, observations)
        self.store.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.store, timeout=30)) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS weather_sources "
                "(mode TEXT PRIMARY KEY, sco_id TEXT, last_at TEXT, low_count INTEGER NOT NULL)"
            )
            db.execute("BEGIN IMMEDIATE")
            stored = db.execute(
                "SELECT sco_id,last_at,low_count FROM weather_sources WHERE mode = ?", (mode,)
            ).fetchone()
            identifier, last_at, low = stored or (None, None, 0)
            if last_at and (not recent or recent[-1].bucket.isoformat() < last_at):
                return identifier
            for obs in hourly_observations(clock, observations):
                bucket = obs.bucket.isoformat()
                if last_at is not None and bucket <= last_at:
                    continue
                if last_at is not None and obs.bucket - time_at(last_at) != HOUR:
                    identifier = None
                    low = 0
                low = low + 1 if obs.humidity < THRESHOLD else 0
                if low >= 2:
                    identifier = None
                last_at = bucket
            if start is not None and not identifier:
                identifier = self.writer.read_or_create(self._key(mode, start))
            db.execute(
                "INSERT INTO weather_sources VALUES (?, ?, ?, ?) "
                "ON CONFLICT(mode) DO UPDATE SET sco_id=excluded.sco_id,last_at=excluded.last_at,low_count=excluded.low_count",
                (mode, identifier, last_at, low),
            )
            return identifier
