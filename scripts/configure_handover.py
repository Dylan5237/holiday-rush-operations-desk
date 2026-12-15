"""Opt in to native handover on an isolated SCO exercise instance."""

import argparse
import base64
import json
import os
import re
import secrets
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

if __package__:
    from .local_bridge import ROOT, exercise_container
    from .setup import health
else:
    from local_bridge import ROOT, exercise_container
    from setup import health


def public_origin(value):
    parts = urlsplit(value)
    host = parts.hostname or ""
    canonical = "https://" + host + (f":{parts.port}" if parts.port and parts.port != 443 else "")
    if (
        value != canonical
        or len(host) > 253
        or not all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", s) for s in host.split("."))
    ):
        raise ValueError("Use the exact HTTPS origin, without credentials, path or trailing slash.")
    return canonical


def configure(project, port, origin, include, *, from_ipm=False):
    origin = public_origin(origin)
    target = include.resolve()
    if (
        ROOT in target.parents
        or any((p / ".git").exists() for p in target.parents)
        or not target.parent.is_dir()
        or target.exists()
        or include.is_symlink()
    ):
        raise ValueError(
            "Choose an unused private relay file outside the checkout in a restricted directory."
        )
    upstream = f"http://127.0.0.1:{port}"
    container = exercise_container(project, upstream, "127.0.0.1")
    health(upstream, seconds=5)
    console = ["docker", "exec", "-i", container, "iris", "session", "IRIS"]
    # No credentials enter the interactive console, logs or docker arguments.
    setup = b"""zn "SC"
if $data(^HolidayRush.Shift("site")) {halt}
set root=##class(HolidayRush.Install).AssetRoot()
"""
    if from_ipm:
        setup += b"""if root'=(##class(%File).ManagerDirectory()_"holiday-rush") {halt}
set s=$system.OBJ.LoadDir(root_"/rehearsal/iris","ck") if $system.Status.IsError(s) {halt}
"""
    else:
        setup += b"""if root'="/opt/holiday-rush" {halt}
"""
    setup += b"""
set s=##class(HolidayRushRehearsal.PromiseScenario).Install() if $system.Status.IsError(s) {halt}
set s=$system.OBJ.LoadDir(root_"/rehearsal/site","ck") if $system.Status.IsError(s) {halt}
write "HR_SITE_OK",!
halt
"""
    result = subprocess.run(console, input=setup, capture_output=True, check=True, timeout=60)
    if b"\nHR_SITE_OK" not in result.stdout:
        raise RuntimeError("Already installed, or missing the expected rehearsal template or handover class.")
    password = secrets.token_urlsafe(36) + "Aa0!"
    auth = base64.b64encode(f"HRShiftRelay:{password}".encode()).decode()
    # Keep the recovery file even if provision loses its connection after creating the account.
    fd = os.open(target, os.O_EXCL | os.O_CREAT | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w", encoding="ascii", newline="\n") as stream:
        stream.write(f'proxy_set_header Authorization "Basic {auth}";\n')
    data = json.dumps({"origin": origin, "password": password}).encode() + b"\n"
    result = subprocess.run(
        console + ["-U", "SC", "##class(HolidayRushRehearsal.ShiftApi).Provision()"],
        input=data,
        capture_output=True,
        check=False,
        timeout=60,
    )
    if result.returncode or result.stdout.strip() != b"HANDOVER_CONFIGURED":
        failure = re.search(rb"PROVISION_FAILED ([-0-9,]+)", result.stdout)
        code = failure[1].decode() if failure else "no receipt"
        raise RuntimeError(
            f"Provision rejected ({code}). Do not enable the relay. Check the isolated instance."
        )
    print("HANDOVER_CONFIGURED", project, origin)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True)
    parser.add_argument("--port", required=True, type=int, help="Loopback SCO gateway port")
    parser.add_argument("--origin", required=True)
    parser.add_argument("--include", required=True, type=Path, help="Private nginx relay configuration file")
    parser.add_argument(
        "--from-ipm", action="store_true", help="Use the packaged assets without a source mount"
    )
    args = parser.parse_args()
    configure(args.project, args.port, args.origin, args.include, from_ipm=args.from_ipm)
