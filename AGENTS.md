# Holiday Rush Operations Desk

A warehouse decision workbench for the InterSystems Holiday Rush contest. It uses IRIS Embedded Python and native SCO data with a same-origin HTML, CSS and JavaScript frontend.

## Run and verify

- Follow the [README](README.md) to start SCO with `python scripts/setup.py --serve` from this repository.
- Run `python scripts/verify.py http://127.0.0.1:58174 --source sco --native` against an isolated local SCO instance. The native verifier replays the synthetic inspection fixture.
- For a public read-only check, use the deployed URL with `--source sco --require-issue` and omit `--native`.

## Project boundaries

- `iris/` owns the native SCO integration and `rush/` the Python rules. `web/` contains the workbench and its English and Chinese UI. `data/` contains the authored replay and `bi/` the external Power BI report.
- Keep the frozen ERP snapshot, scenario pick day and weather clocks distinct. Receipt and batch-hold scenarios must leave the native stock intact. See the [API contract](docs/api.md).
- Keep runtime assets, fetched contest data and generated evidence outside the public source. `.local/` holds local setup data and runtime files.

## Handoff

Use [the submission handoff](docs/submission.md) for verification and remaining actions. Check the working tree, public source and public demo independently. Track GitHub publication, demo deployment, Open Exchange review and contest Apply separately, and follow the user's authorization for each action.
