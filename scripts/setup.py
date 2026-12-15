"""Start and install the isolated Holiday Rush SCO instance."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen

if __package__:
    from .local_bridge import check_project
else:
    from local_bridge import check_project


ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / ".local"
TEMPLATE = "https://github.com/isc-chlangle/sc-developer-contest-setup.git"
TEMPLATE_REV = "90f15b90705043aab2cd79092db925acc3604a62"
GATEWAY = "https://github.com/intersystems-community/sco-community-setup-example.git"
GATEWAY_REV = "6e0119435e209739f59cb325ce68c5f5433b1f76"


def checkout(path, repo, revision):
    if not (path / ".git").is_dir():
        if path.exists():
            raise ValueError(f"{path} already exists without a Git checkout")
        subprocess.run(["git", "init", "-q", str(path)], check=True)
    lookup = subprocess.run(
        ["git", "-C", str(path), "rev-parse", "--verify", "HEAD"],
        text=True, capture_output=True,
    )
    if lookup.returncode:
        subprocess.run(["git", "-C", str(path), "fetch", "-q", "--depth=1", repo, revision], check=True)
        subprocess.run(
            ["git", "-C", str(path), "-c", "core.autocrlf=false", "checkout", "-q", "--detach", "FETCH_HEAD"],
            check=True,
        )
    current = subprocess.check_output(["git", "-C", str(path), "rev-parse", "HEAD"], text=True).strip()
    if current != revision:
        raise ValueError(f"{path} does not match pinned revision {revision}")
    return path


def compose(*args, env, payload=None, capture=False):
    return subprocess.run(
        ["docker", "compose", *args], cwd=ROOT, env=env, input=payload, text=True,
        encoding="utf-8", errors="replace", check=True, stdout=subprocess.PIPE if capture else None,
    ).stdout


def prepare_assets(dataset_override=None, gateway_folder=None):
    LOCAL.mkdir(exist_ok=True)
    if dataset_override:
        dataset = dataset_override.resolve()
    else:
        dataset = checkout(LOCAL / "official-template", TEMPLATE, TEMPLATE_REV) / "dataset"
    if not (dataset / "BOM.csv").is_file():
        raise ValueError(f"Missing pinned CrunchCo dataset in {dataset}")
    gateway = gateway_folder or LOCAL / "webgateway"
    if not all((gateway / name).is_file() for name in ("CSP.conf", "CSP.ini")):
        source = checkout(LOCAL / "official-gateway", GATEWAY, GATEWAY_REV) / "webgateway"
        gateway.mkdir(parents=True, exist_ok=True)
        for name in ("CSP.conf", "CSP.ini"):
            if not (gateway / name).exists():
                shutil.copyfile(source / name, gateway / name)
    return dataset


def health(origin, seconds=30):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        try:
            with urlopen(origin + "/api/holiday-rush/health", timeout=4) as response:
                record = json.load(response)
            if record.get("source") == "sco" and record.get("datasetVersion") == TEMPLATE_REV:
                return record
        except (OSError, URLError, ValueError):
            time.sleep(1)
    raise RuntimeError("IRIS REST did not confirm the imported SCO dataset")


def install(dataset, port, project=None, *, rehearsal=False):
    env = {**os.environ, "SCO_DATASET_DIR": str(dataset), "SCO_GATEWAY_PORT": str(port)}
    if rehearsal and not project:
        raise ValueError("Use a dedicated project for rehearsal.")
    if project:
        env["COMPOSE_PROJECT_NAME"] = check_project(project)
        env["SCO_GATEWAY_CONFIG_DIR"] = str(LOCAL / project / "webgateway")
    compose("up", "-d", "--wait", "--wait-timeout", "120", env=env)
    commands = [
        'zn "SC"',
        'try { set s=$SYSTEM.OBJ.LoadDir("/opt/holiday-rush/iris/HolidayRush","ck") if $SYSTEM.Status.IsError(s) { do $SYSTEM.Status.DisplayError(s) halt } } catch ex { write ex.DisplayString(),! halt }',
        'try { set s=##class(HolidayRush.Install).RegisterApi() if $SYSTEM.Status.IsError(s) { do $SYSTEM.Status.DisplayError(s) halt } } catch ex { write ex.DisplayString(),! halt }',
        'try { write ##class(HolidayRush.Install).ImportData("/opt/crunchco-dataset"),! } catch ex { write ex.DisplayString(),! halt }',
        'try { set s=##class(HolidayRush.Install).SetupAnalytics() if $SYSTEM.Status.IsError(s) { do $SYSTEM.Status.DisplayError(s) halt } } catch ex { write ex.DisplayString(),! halt }',
        'try { set s=##class(HolidayRush.WeatherService).Configure() if $SYSTEM.Status.IsError(s) { do $SYSTEM.Status.DisplayError(s) halt } } catch ex { write ex.DisplayString(),! halt }',
        'try { set s=##class(HolidayRush.WeatherService).SeedReplay() if $SYSTEM.Status.IsError(s) { do $SYSTEM.Status.DisplayError(s) halt } } catch ex { write ex.DisplayString(),! halt }',
        'write "HOLIDAY_RUSH_INSTALL_OK",!',
        'halt',
    ]
    if rehearsal:
        commands[-2:-2] = [
            'try { set s=$SYSTEM.OBJ.LoadDir("/opt/holiday-rush/rehearsal/iris","ck") if $SYSTEM.Status.IsError(s) { do $SYSTEM.Status.DisplayError(s) halt } } catch ex { write ex.DisplayString(),! halt }',
            'try { set s=##class(HolidayRushRehearsal.PromiseScenario).Install() if $SYSTEM.Status.IsError(s) { do $SYSTEM.Status.DisplayError(s) halt } } catch ex { write ex.DisplayString(),! halt }',
        ]
    output = compose(
        "exec", "-T", "sco", "iris", "session", "IRIS", env=env, payload="\n".join(commands) + "\n", capture=True,
    )
    print(output)
    if "HOLIDAY_RUSH_INSTALL_OK" not in output:
        raise RuntimeError("SCO did not finish importing data, building analytics and registering the demo issue")
    origin = f"http://127.0.0.1:{port}"
    print(json.dumps(health(origin)))
    return origin


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, help="reuse an existing checkout of the pinned contest dataset")
    parser.add_argument("--port", type=int, default=58173)
    parser.add_argument("--serve", action="store_true", help="start the review workbench after installation")
    parser.add_argument("--workbench-port", type=int, default=58174)
    isolated = parser.add_mutually_exclusive_group()
    isolated.add_argument("--read-only-project", help="Use a separate hr06... project with the standard read-only app")
    isolated.add_argument("--rehearsal-project", help="Opt into a new local-only hr06... Compose project and native SAM")
    args = parser.parse_args()
    extra = []
    folder = None
    project = args.rehearsal_project or args.read_only_project
    if project:
        check_project(project)
        if (len({args.port, args.workbench_port, 58173, 58174}) != 4
                or not all(1024 <= p <= 65535 for p in (args.port, args.workbench_port))):
            parser.error("Choose two distinct non-default ports for the isolated project.")
        folder = LOCAL / project / "webgateway"
        if args.rehearsal_project:
            extra = ["--rehearsal-project", project]
    url = install(prepare_assets(args.dataset, folder), args.port, project, rehearsal=bool(args.rehearsal_project))
    print(f"SCO data API ready: {url}")
    if args.serve:
        try:
            subprocess.run(
                [sys.executable, "-B", "serve.py", "--sco-url", url, "--port", str(args.workbench_port), *extra],
                cwd=ROOT, check=True,
            )
        except KeyboardInterrupt:
            pass
    else:
        print(f"Run the workbench: {Path(sys.executable).name} serve.py --sco-url {url} "
              f"--port {args.workbench_port} {' '.join(extra)}")


if __name__ == "__main__":
    main()
