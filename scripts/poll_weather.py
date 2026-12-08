"""Run the live SCO humidity poll in the foreground until interrupted."""

import argparse
import json
import os
import subprocess
import sys
import time

from setup import compose


POLL = """zn "SC"
try { set result=##class(HolidayRush.WeatherService).Poll("live") write "RUSH_WEATHER ",result,! } catch ex { write ex.DisplayString(),! }
halt
"""


def poll():
    output = compose("exec", "-T", "sco", "iris", "session", "IRIS", env=os.environ, payload=POLL, capture=True)
    for line in output.splitlines():
        if line.startswith("RUSH_WEATHER "):
            return json.loads(line.partition(" ")[2])
    raise RuntimeError("SCO could not complete the weather poll. Check that setup has finished and NWS is reachable.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="process one set of live observations")
    parser.add_argument("--interval", type=int, default=15, help="poll interval in whole minutes")
    args = parser.parse_args()
    if args.interval < 1:
        parser.error("--interval must be a positive whole number of minutes")
    try:
        while True:
            try:
                result = poll()
                print(json.dumps(result), flush=True)
                if args.once:
                    return int(result["outcome"] != "processed")
            except (OSError, RuntimeError, ValueError, subprocess.CalledProcessError) as error:
                print(str(error), file=sys.stderr, flush=True)
                if args.once:
                    return 1
            time.sleep(args.interval * 60)
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
