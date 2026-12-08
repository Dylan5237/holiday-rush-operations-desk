"""Classify and count Holiday Rush events from the scoped IRIS Production log."""

from datetime import datetime, timezone


OUTCOMES = ("unavailable", "missing", "stale", "processingFailed")
WINDOW_HOURS = 24


def production_stats():
    import iris

    def series(name, recent=False):
        clock_filter = f" AND TimeLogged >= DATEADD(hour, -{WINDOW_HOURS}, GETUTCDATE())" if recent else ""
        rows = iris.sql.exec(
            "SELECT %EXACT(Text), COUNT(*), MAX(TimeLogged) FROM HolidayRush.WeatherPollEvent "
            f"WHERE Text LIKE ?{clock_filter} GROUP BY %EXACT(Text)",
            f"HolidayRushWeather|{name}|%",
        )
        outcomes = {text.rsplit("|", 1)[-1]: (int(count), latest) for text, count, latest in rows}
        succeeded, latest = outcomes.get("processed", (0, None))
        errors = [
            {"type": code, "count": outcomes[code][0]} for code in OUTCOMES if code in outcomes
        ]
        failures = sum(row["count"] for row in errors)
        return {
            "polls": succeeded + failures,
            "succeeded": succeeded,
            "failures": failures,
            "errors": sorted(errors, key=lambda row: (-row["count"], row["type"])),
            "lastSuccessAt": datetime.fromisoformat(str(latest)).replace(tzinfo=timezone.utc).isoformat() if latest else None,
        }

    return {
        "source": "sco-production",
        "productionItem": "HolidayRushWeatherPoll",
        "live": {"windowHours": WINDOW_HOURS, **series("live", recent=True)},
        "replay": series("replay"),
    }
