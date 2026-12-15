"""Opt-in local bridge. Never expose Docker or operator access on a public listener."""

import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
PATH = "/_local/rehearsal"


def check_project(project):
    if not isinstance(project, str) or not re.fullmatch(r"hr06[a-z0-9]{2,24}", project):
        raise ValueError("Use a dedicated hr06... Compose project for local rehearsal.")
    return project


def check_container(container, project, service):
    labels = container["Config"]["Labels"]
    if not (
        labels.get("com.docker.compose.project") == project
        and labels.get("com.docker.compose.service") == service
        and Path(labels.get("com.docker.compose.project.working_dir", "")).resolve() == ROOT
        and container["State"]["Running"]
    ):
        raise ValueError("The rehearsal must use this checkout's dedicated running containers.")


def exercise_container(project, upstream, bind):
    check_project(project)
    origin = urlsplit(upstream or "")
    if bind != "127.0.0.1" or origin.hostname != "127.0.0.1" or origin.scheme != "http" or not origin.port:
        raise ValueError("The operator and the SCO gateway must both use IPv4 loopback.")
    sco, gateway = json.loads(
        subprocess.check_output(["docker", "inspect", project + "-sco-1", project + "-gateway-1"], timeout=10)
    )
    check_container(sco, project, "sco")
    check_container(gateway, project, "gateway")
    published = gateway["NetworkSettings"]["Ports"]["80/tcp"]
    if published != [{"HostIp": "127.0.0.1", "HostPort": str(origin.port)}]:
        raise ValueError("Wrong gateway for the local exercise.")
    if not any(
        m["Destination"] == "/external" and m.get("Name") == project + "_sco-data" for m in sco["Mounts"]
    ):
        raise ValueError("A separate rehearsal volume is required.")
    return sco["Id"]


def local_bridge(project, upstream, bind):
    # Pin the inspected container ID. Only JSON goes to stdin, never into a command.
    container = exercise_container(project, upstream, bind)
    command = [
        "docker",
        "exec",
        "-i",
        container,
        "iris",
        "session",
        "IRIS",
        "-U",
        "SC",
        "##class(HolidayRushRehearsal.Rehearsal).Exchange()",
    ]

    def execute(raw):
        try:
            document = json.loads(raw)
            if not isinstance(document, dict):
                raise TypeError
            line = json.dumps(document, separators=(",", ":"), allow_nan=False).encode()
            if len(line) > 20_000:
                raise ValueError
        except (TypeError, ValueError, RecursionError):
            return 400, {"error": {"code": "INVALID_BODY", "message": "Invalid rehearsal input."}}
        try:
            result = subprocess.run(command, input=line + b"\n", capture_output=True, check=True, timeout=25)
            reply = json.loads(result.stdout)
            return int(reply["status"]), reply["body"]
        except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
            return 503, {
                "error": {"code": "LOCAL_SCO_UNAVAILABLE", "message": "Check local SCO rehearsal setup."}
            }

    return execute
