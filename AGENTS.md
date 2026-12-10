# Holiday Rush AI Operations Desk

A warehouse decision workbench for the InterSystems Holiday Rush contest. It uses IRIS Embedded Python and native SCO data with a same-origin HTML, CSS and JavaScript frontend.

## Run and verify

- Follow the [README](README.md) to start SCO with `python scripts/setup.py --serve` from this repository.
- Run `python -m scripts.verify http://127.0.0.1:58174 --source sco --native` against an isolated local SCO instance. The native verifier replays the synthetic inspection fixture.
- For a public read-only check, use the deployed URL with `--source sco --require-issue` and omit `--native`.

## Project boundaries

- `iris/` owns the native SCO integration and `rush/` the Python rules. `web/` contains the workbench and its English and Chinese UI. `data/` contains the authored replay and `bi/` the external Power BI report.
- Keep the frozen ERP snapshot, scenario pick day and weather clocks distinct. Receipt and batch-hold scenarios must leave the native stock intact. See the [API contract](docs/api.md).
- Keep runtime assets, fetched contest data and generated evidence outside the public source. `.local/` holds local setup data and runtime files.

## Public repository hygiene

This repository is the public contest and reviewer artifact: product source, tests, public evidence and reviewer documentation only.

- Do not commit internal handoff notes, owner-only action lists, production topology, server addresses, credential locations or personal machine paths. Keep them in the private knowledge base.
- Runtime data, fetched contest data and generated evidence stay in `.local/` (ignored by Git).
- `.gitignore` does not affect files that are already tracked. Check `git ls-files` before assuming a file is private.
- Public acceptance evidence must be sanitized: keep reproducible technical results, remove owner actions, internal artifact paths and infrastructure details.
