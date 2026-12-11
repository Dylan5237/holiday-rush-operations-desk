# Release Notes — Holiday Rush AI Operations Desk 0.5.0 (Draft)

**Status:** release-candidate notes. Not published; requires product-owner authorization.

## Highlights

- **In-place Morning Review** inside Today: optional three-step review, context-aware footer, Reviewed/Deferred/Needs re-check states, three-segment progress, stale downgrade and summary.
- **Morning Review Summary — Standup Action Plan**: real reviewed conditions, deferred/pending honesty, editable 8:00 AM standup brief reusing the existing standup artifact; Copy and Open in Action Kit.
- **Per-decision draft cache**: manual edits survive step changes, summary links and page navigation; a needs-recheck change preserves the edit and requires an explicit Regenerate confirmation.
- **Hold plan / Policy memo draft body fix**: non-chase artifacts now render the full engine-generated body instead of an empty `Message` extraction.
- **Topbar short date**: `Mon, Dec 14 · 117 ready · 23 blocked`.
- **Modal close controls**: inline SVG, visible on System & SCO evidence and Policy & Shortcuts.
- **Live AI grounding fix**: a 1-unit comparison’s zero-displacement claim is now grounded against `comparisonDisplacedCount` correctly; regression test added.
- Read-only semantics preserved: no ERP/SCO writes, no email sent, no approval/task system.

## Source

- Product/UI freeze: `b37fb00`
- Final engineering source: `4fd1391` plus release metadata commit
- Candidate branch: `partner/v0.5`
- Release preparation branch: `release/v0.5.0`
- IPM module version: `0.5.0`
- Suggested Git tag: `v0.5.0` (not created)

## Verification

- `python -m unittest discover -s tests -q`: 32 tests pass.
- Real SCO: `scripts.verify http://127.0.0.1:58174 --source sco --native --agent` PASS.
- Clean SCO container: 0.5.0 IPM archive loaded; dataset import 30,938 rows exact; native KPI `994/1667`; humidity 88; native issue count 1; lot quantity 50; dashboard with 4 widgets and axes 2/1; REST core tasks PASS.
- Browser acceptance: 39 checks on Morning Review; b37fb00 draft-body local/public 13/13 each; public readback 14/14; console 0 errors.
- Public candidate preview remains Official CSV and No live AI; formal Live AI requires a server-side model config.

## Install / upgrade

- IPM archive: `holiday-rush-sco-0.5.0.tgz`.
- In SCO `SC`: `zpm "load /path/holiday-rush-sco-0.5.0.tgz"` then `zpm "list holiday-rush-sco"` reports 0.5.0.
- Import `/opt/crunchco-dataset` and run `ImportData`, `SetupAnalytics`, `RegisterApi`, `WeatherService.Configure`, `SeedReplay`.
- The public package release and Open Exchange update are separate, authorized steps.

## Rollback

- `v0.4.1` remains the stable release and IPM package.
- Do not move/rewrite existing tags or delete the SCO data volume.
- If formal 0.5.0 deployment fails, switch the service back to 0.4.1 and keep the 0.5.0 artifacts for investigation.

## Known limitations

- SCO CE does not expose DeepSee Web Portal; native evidence is KPI/cube/dashboard definitions and queries, not a portal screenshot.
- Morning Review state/draft cache is session-only frontend state.
- Editable standup/action-kit bodies remain English server artifacts.
- Public Live AI and formal HTTPS deployment are not authorized/performed in this round.
