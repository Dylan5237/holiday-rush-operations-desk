# Holiday Rush Operations Desk — final handoff

Date: 2026-12-09. Final product version: **v0.4.1**. Status: **frozen; maintenance and contest operations only**.

This document is the single starting point for a new maintainer or a new Claude Code session. It records what is published, why the product is built this way, how to verify it, where the assets live, and what remains for the contest owner. It contains no passwords, API keys or private credentials.

## 1. Final release state

| Item | Final state |
| --- | --- |
| Product | Holiday Rush Operations Desk |
| Source repository | https://github.com/Dylan5237/holiday-rush-operations-desk |
| Final tag | `v0.4.1` at `d1d3204` |
| `main` at handoff | repository head after `v0.4.1`; it contains this archive and the post-tag documentation commits |
| GitHub release | https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.4.1 |
| Release video | `Holiday-Rush-AI-Walkthrough.mp4` (30,085,330 bytes; 3:49; 1920x1200; H.264/AAC) |
| Release subtitles | `Holiday-Rush-AI-Walkthrough.srt` (5,312 bytes) |
| IPM archive | `holiday-rush-sco-0.4.1.tgz` |
| Open Exchange | https://openexchange.intersystems.com/package/Holiday-Rush-Operations-Desk (0.4.1 public) |
| IPM registry | `zpm "install holiday-rush-sco"` installs 0.4.1 |
| Live demo | https://43.139.159.100/holiday-rush/ |
| YouTube | https://www.youtube.com/watch?v=LfanntUNMYc (Public, English subtitles uploaded) |
| First article | https://community.intersystems.com/post/data-decisions-ai-native-supply-chain-operations-desk-intersystems-sco |
| Second article | https://community.intersystems.com/post/beyond-qa-building-tool-calling-supply-chain-decision-agent-intersystems-sco |
| Native issue demo | Community idea DPI-I-772, implemented in Humidity & Alerts |
| Acceptance matrix | [acceptance-0.4.0.md](acceptance-0.4.0.md), including the 0.4.1 addendum |
| Analytics | [analytics.md](analytics.md), script `scripts/access_report.py` |

The release tag is the immutable source snapshot. Documentation commits after the tag do not change the shipped archive or release assets.

## 2. What the product does

The product is a read-only warehouse decision desk on InterSystems Supply Chain Orchestrator (SCO) Community Edition 2026.1-1.7.3. It turns the pinned CrunchCo snapshot into a Monday decision brief, a bounded natural-language tool-calling agent, and deterministic what-if workbenches.

The demo's reference scenario:

- Snapshot: 2026-12-11 (Friday). Pick day: 2026-12-14 (Monday). 140 gift-basket orders.
- 117 orders are ready in the promise-date baseline; 23 are blocked by Candy Canes (12 ct), 70 eligible units against 120 demand.
- Three past-ETA supplier lines can each unlock all 23 blocked orders. Totals are order-ID unions; line sums are retained for audit only. A separate joint-arrival simulation answers what happens when several lines land together.
- Policy comparison: promise-date 117 ready / 0 overdue displaced; smaller-orders-first 121 / 4; maximum count 121 / 1; protected promise 120 / 0. Promise-date remains the default; comparisons never switch the plan automatically.
- Batch-hold demo: holding 50 gingerbread packs takes ready orders from 117 to 116, reassigns 41 orders to other lots, and leaves rank 139 short. Native SCO stock is unchanged.
- Receipt demo: one unit of the relevant Candy Canes line is below the minimum; two units make rank 92 ready (117 → 118) and rank 98 leaves the ready set. The result is a promise swap, not merely a larger count.
- Cross-year language: a yearless month/day is resolved to the next occurrence on or after the pick day. With pick day 2026-12-14, “January 14” applies 2027-01-14. An explicit year is preserved. Applied dates appear in the tool trace and assumptions.
- Humidity: the rule is two consecutive hourly outdoor observations at or above 85% RH within a 2-hour freshness window. The authored synthetic replay reaches 86–88% and opens one native SCO inspection issue. The recorded observation awaits a second reading and stays a watch item. The outdoor reading is an inspection trigger, never an indoor warehouse sensor.
- Weather modes are labelled everywhere: Synthetic Demo Replay, Recorded Observation, Live NWS Observation. The briefing, Ask and Humidity view share one `pickDay + weatherMode` context.

## 3. Architecture decisions

The architecture is intentionally unchanged since the frozen acceptance contract. Do not redesign it for maintenance work.

- **Custom AgentService over the native SCO assistant.** The SCO Community Edition image contains `SC.Core.AI.*` and `/api/SC/scai/v1`, but its assistant does not expose supported custom tool registration with per-tool policy and audit. The product therefore keeps a domain-specific agent loop in Embedded Python while preserving native SCO data and services. Full reasoning: [ADR 0001](adr/0001-custom-agent-over-native-assistant.md).
- **The deterministic engine computes every number.** Receipts, FEFO, allocation, supplier unions, joint arrival, policy plans and lot holds run in the Python rules engine under `rush/`; the model plans, selects tools and explains. The model does not run SQL, shell commands or writes.
- **Native SCO remains in the evidence chain.** The installer creates two DeepSee cubes (`HolidayRushSupplier`, `HolidayRushHumidity`), two SCO Business KPIs, and a four-widget `HolidayRushWarehouse.dashboard`. The community image lacks the DeepSee portal, so the dashboard is verified server-side through `DashboardEvidence()` and MDX; no screenshot is fabricated.
- **Read-only tool surface.** Fourteen tools with a per-question budget; no SQL, no OS commands, no write path. Sessions are server-side SQLite, 4 turns / 30 minutes, keyed by `pickDay|weatherMode`; cross-session isolation is tested.
- **Semantic grounding and evidence.** Numeric fields, documented derived fields, business claims and evidence chips are checked separately from execution success. Unmatched claims and unverified records remain visible. The UI shows grounding and evidence status as separate badges.
- **Scenario-strict replay.** Recorded answers are stored with `pickDay` and `weatherMode`; a replay is served only for an exact match. The shipped replay has five demo and five recorded entries, all quality 4/4.
- **Weather polling through IRIS Production.** `HolidayRushWeatherPoll` is an IRIS Production business service; the Humidity view reads its event log and distinguishes missing, stale and below-threshold polls.
- **Lightweight analytics.** `agent_metric` records route, mode, latency, tokens, tool calls and grounding result; it stores no question text and no raw IP. `scripts/access_report.py` parses nginx logs, separates page/agent/API/health/bot traffic, uses salted visitor hashes, and reports only `/holiday-rush` paths.
- **Packaging.** IRIS REST dispatch, Embedded Python rules, the agent runtime, analytics and weather service are installed from the IPM package. The web workbench is same-origin HTML/CSS/JS; the public demo is this static web plus the native SCO REST gateway.

## 4. Frozen acceptance and historical consensus

The frozen contract is **HR-ACCEPTANCE-001 v1.0**, dated 2026-12-09, baseline `v0.3.0`. The remediation release is `v0.4.0`; `v0.4.1` is the blind-test and reporting patch. The ten contract items and their evidence are in [acceptance-0.4.0.md](acceptance-0.4.0.md).

Consensus recorded across the project:

- Preserve native SCO data, KPI, Issue, REST and Embedded Python; do not replace them with a parallel demo data source.
- Keep the product scope frozen. No new features during acceptance or contest closeout.
- No invented claims, no guaranteed placement, no self-declared TOP 3.
- Do not file an SCO bug without a reproducible product defect; none survived review, so the bug bonus remains unmarked.
- Do not fake visits, dashboard screenshots, or native evidence.
- The model provider key stays server-side only; it never reaches the browser, public repository, logs or contest materials.
- Independent acceptance is performed against the frozen contract, not against a moving feature list.

The 0.4.1 patch fixed two independent blind-test defects: cross-year receipt-date interpretation and replay entries that still referenced old supplier counts, old policy or an inconsistent humidity scenario. It also separated validation errors from service errors in the access report and limited the report to `/holiday-rush` paths. No scope was added.

## 5. Verification evidence

- Unit tests: `python -m unittest discover -s tests -q` → 19 tests, OK.
- Local SCO: `python -m scripts.verify http://127.0.0.1:58174 --source sco --native --agent` → PASS, including native KPIs, both cubes, dashboard definition, two-turn context, isolation and grounding.
- Public demo: `python -m scripts.verify https://43.139.159.100/holiday-rush/ --source sco --require-issue --agent` → PASS on 2026-12-09.
- IPM: a clean SCO container installed registry 0.4.1, loaded 30,938 rows, and passed the `--agent` verifier.
- First visit: a fresh Chromium context loaded the live brief in 4.6 s with `Live AI · deepseek-chat`, full grounding/evidence and no login prompt.
- TLS: serial `0541651FF98334D881AF44F72D6C4F73EC85`, valid to **2026-12-15 08:05 UTC**. The certificate uses Let's Encrypt's short-lived IP profile; the active `snap.certbot.renew.timer` renews through ARI. Recheck on December 13–14.
- 72-hour public analytics baseline (to 2026-12-09 04:03 UTC): 31 page views, 5 salted unique visitors, 7 sessions, 408 bot requests excluded, 27 health checks excluded, 22 AI requests (18 ok, 4 intentional validation errors, 0 service errors), 179,673 tokens, 4,440 ms average latency, 1 grounding partial, 1 failed claim, 0 HTTP 5xx on application paths. The report is in `.local/artifacts/public-access-report.md`. It includes maintainer verification traffic; no traffic was fabricated.

## 6. Local project and deployment environment

### Local

- Repository: `D:\_projects\mine\IRIS\holiday-rush`
- Article sources: `D:\_projects\mine\IRIS\kb\holiday-rush\community-article-en.md` and `community-article-2-en.md` (not a Git repository; the public pages are the source of truth)
- Final media workspace: `D:\_projects\mine\IRIS\record\holiday-rush-final-2026-12-09`
- Local setup data and runtime files: repository `.local/` (ignored by Git)
- Local checks: Python 3.10+ for the app and verifier; Docker Compose v2 for SCO; Playwright for browser checks

The local SCO test containers were stopped at handoff. The public demo runs remotely; stopping local containers does not affect it.

### Public demo

- Host: `VM-0-3-ubuntu` at `43.139.159.100`; SSH alias used during development: `tx` (key material is owner-managed and is not recorded here)
- App directory: `/srv/holiday-rush-demo`; it is bind-mounted into the SCO container as `/opt/holiday-rush`
- Static web: nginx serves `/srv/holiday-rush-demo/web/` at `/holiday-rush/`
- Agent API: nginx proxies `/holiday-rush/api/holiday-rush/agent/` to `127.0.0.1:58173`, the public web gateway; only GET/POST is allowed
- Containers: `holiday-rush-public-gateway-1` and `holiday-rush-public-sco-1`
- SCO data volume: `holiday-rush-public_sco-data`; the metrics database is `/external/holiday-rush/agent-rate.sqlite3` inside the container
- Weather: `holiday-rush-demo-weather.timer` triggers `holiday-rush-demo-weather.service` every 15 minutes
- nginx include: `/etc/nginx/holiday-rush-demo.conf`
- Access log: `/var/log/nginx/access.log`
- TLS: certbot snap timer `snap.certbot.renew.timer`; short-lived IP profile, ARI renewal
- Credentials: the model key and SSO credentials are server-side/owner-managed; never in this repository, article, logs or browser UI. The local `D:\_projects\mine\IRIS\.env` is owner-managed and must not be copied into project docs or chat.

Deployment sequence for a static/web change: copy the changed files into `/srv/holiday-rush-demo` (the same directory is visible inside the SCO container), reload nginx if web assets changed, restart `holiday-rush-public-sco-1` if Python modules need reloading, then run the public verifier. Do not expose the gateway port publicly.

## 7. Video assets and Gemini TTS workflow

Final master and release asset:

- `D:\_projects\mine\IRIS\record\holiday-rush-final-2026-12-09\Holiday-Rush-AI-Walkthrough.mp4` (3:49, 1920x1200, H.264/AAC, burned captions)
- `D:\_projects\mine\IRIS\record\holiday-rush-final-2026-12-09\Holiday-Rush-AI-Walkthrough.srt` (50 caption cues, release asset)
- YouTube: https://www.youtube.com/watch?v=LfanntUNMYc (Public; English (US) subtitles uploaded in Studio)

Source assets:

- Seven narration scripts: `google-ai-studio/segment-01.txt` … `segment-07.txt`
- Gemini 3.8 Flash TTS audio: `google-ai-studio/audio/segment-01.wav` … `segment-07.wav` (24 kHz mono PCM)
- Final narration description and scene plan: `narration-en.md`
- Captions: `narration-draft.ass` (burned into the final video)
- Timings: `narration-timings.json`
- Builder: `build_final.py` (fits each Gemini segment to its recorded scene window, assembles the raw screen recording, burns ASS captions and writes the final MP4)
- Raw screen recording: `video-raw/` (scenes 1–6), `video-raw-scene4-v2/` (coherent two-turn receipt scene), `video-raw-scene7/` (dedicated grounding scene)

Voice decision: Gemini 3.8 Flash TTS with the Kira voice and a custom style — “Clear, confident product narrator. Calm, measured pace, warm but professional, with natural sentence pauses. Explain a warehouse decision workflow to a business audience; no drama, no sales hype.” The earlier Edge TTS render was retained only as a timing reference; Gemini gives a more natural, professional read and is the released voice.

Rebuild command after replacing any `google-ai-studio/audio/segment-0N.wav` file:

```shell
cd D:\_projects\mine\IRIS\record\holiday-rush-final-2026-12-09
python build_final.py
```

The builder accepts a segment between 70% and 140% of its window and tempo-fits it to the exact scene length. The output is `Holiday-Rush-Final-Gemini.mp4`. Rename/copy it to `Holiday-Rush-AI-Walkthrough.mp4` only after reviewing the result and confirming the release asset replacement.

Release asset replacement:

```shell
gh release upload v0.4.1 Holiday-Rush-AI-Walkthrough.mp4 Holiday-Rush-AI-Walkthrough.srt --clobber
```

Both community articles use `releases/latest/download/Holiday-Rush-AI-Walkthrough.mp4`, so replacing the asset updates both article video entries without editing the articles again. Open Exchange uses the YouTube URL in its Video field.

YouTube maintenance: use the owner’s ego-browser session at `https://studio.youtube.com/video/LfanntUNMYc/edit`. The subtitles page is `/video/LfanntUNMYc/translations`; upload the SRT as English (United States) with timing, then publish. If public captions remain unavailable after processing, re-open the English (US) subtitle editor and republish the file. External links in the description may require the owner’s one-time YouTube verification to become clickable; this does not affect the video itself.

## 8. Browser automation and local tooling

- ego lite is installed at `C:\Program Files\Citro Labs\ego lite\Application\0.6.4.33\ego-browser.exe`. The `ego-browser` command is not always on PATH, so use the full path if necessary. Read the skill first: `ego-browser skill`.
- ego-browser is the correct tool for actions that need the owner’s real Google/YouTube or Open Exchange session. It uses a TaskSpace and Page API; see the installed skill guide. Do not put credentials in scripts; read the local `.env` at runtime only if the owner has authorized that action, and never print values.
- Playwright (Python 3.7-32 on this machine) is available for standalone local scripts; previous article edits used it. The Python 3.11 environment has `edge-tts` for fallback draft audio. Neither path stores credentials in the repository.
- The integrated browser tools are suitable for public page checks. The public article edit uses the Drupal CKEditor source-mode textarea and the hidden body field; save only after confirming the hidden field contains the new URL.

## 9. Maintenance runbook

Daily or before a contest checkpoint:

```shell
python -m scripts.verify https://43.139.159.100/holiday-rush/ --source sco --require-issue --agent
curl -s -o /dev/null -w '%{http_code}\n' https://43.139.159.100/holiday-rush/
echo | openssl s_client -connect 43.139.159.100:443 -servername 43.139.159.100 2>/dev/null | openssl x509 -noout -serial -dates
```

Access report (pull the current nginx log and metrics DB locally first):

```shell
python -m scripts.access_report \
  --nginx-log .local/public-access.log \
  --metrics-db .local/public-agent-rate.sqlite3 \
  --hours 72
```

The report counts only `/holiday-rush` paths; `INVALID_*` input validation errors are reported separately from service errors. Do not add tracking cookies or collect personal data.

Open Exchange metadata change:

1. Sign in as the owner at `https://openexchange.intersystems.com/portal/products/Holiday-Rush-Operations-Desk/edit`.
2. Change only the requested field (Video URL or article URL).
3. Save, then use **Send for approval → Send edits**. The public page refreshes after approval; the current public page already shows the YouTube URL and the first article URL.

Article change: edit the public Drupal page in source mode, replace only the intended URL/text, save, and verify the public page. Keep the two articles independent: the first is the business/product story, the second is the architecture/protocol story. Do not republish or duplicate the full text.

Version/release change (only for a review-blocking defect): bump `module.xml`, update README and acceptance notes, run tests and both verifiers, build the IPM archive, tag, release, submit to Open Exchange, verify registry install. Do not start new feature work.

## 10. Remaining owner actions

1. **Ideas Portal.** The proposal “Enable Custom Business Tools and Agent Orchestration in SCO AI Assistant” and duplicate search are prepared in `.local/artifacts/ideas-proposal-2026-12-09.md` and `.local/artifacts/ideas-submission-handoff.md`. Wait for the owner to complete portal sign-in; do not retry the disabled GitHub authorization or probe the page. After the public Idea URL exists, add it to the second article’s native-assistant section.
2. **Contest survey.** The entry route is not confirmed. Wait for the owner to receive the official organizer link; prepared answers are in `.local/artifacts/contest-survey-entry.md`. Do not probe pages repeatedly or mark the survey bonus before submission.
3. **Contest Apply.** Holiday Rush Operations Desk is among the registered applications on the Contest 50 page. The owner should confirm the final Apply record on the Open Exchange dashboard before the deadline: December 20, 2026 at 11:59 p.m. Eastern (December 21 at 12:59 p.m. China).
4. **TLS.** Recheck the short-lived certificate on December 13–14 and during the voting period. Current serial and expiry are above. If renewal fails, use the certbot timer/ARI path and reload nginx; do not expose the private key.
5. **Access statistics.** Pull a fresh 72-hour report before the final contest checkpoint and keep the aggregate numbers with the evidence. The 2026-12-09 baseline is in section 5.
6. **Voting and contest review.** Monitor the Open Exchange contest page, community comments and the public demo through December 27. Reply to substantive review comments; do not make product changes unless a defect actually blocks review.
7. **YouTube captions.** English (US) subtitles were uploaded and published in Studio. If the public player still shows captions unavailable after processing, republish the SRT from the subtitles editor. Optional: complete YouTube’s one-time external-link verification so description URLs are clickable.

## 11. Rollback and retention

- Keep `v0.3.0` (`c39fd1c`), `v0.4.0` (`7a88c85`) and `v0.4.1` (`d1d3204`) tags and releases; old release assets are the rollback path.
- Keep `holiday-rush-sco-0.4.1.tgz` and the 0.3.0/0.4.0 archives.
- Keep the final MP4, SRT, Gemini audio segments, narration text, ASS/timings, raw scene recordings and builder; they are the reproducible video source.
- Keep acceptance evidence, native-dashboard evidence, analytics report, first-visit screenshot, TLS records, survey/idea drafts and the public analytics JSON/Markdown in `.local/artifacts/`.
- The Edge TTS first-cut drafts are not needed after the Gemini release; the final master and source clips are sufficient. Do not delete the final release assets or the two public articles.
- Local test containers and temporary frame checks were stopped/removed at handoff. The `.local/` directory is ignored by Git but is the owner’s evidence store; preserve it.

## 12. Change control

The default mode is **maintain the published product**, not continue development. Make a code change only when a reproducible defect blocks contest review or breaks the published demo. For any such change:

1. Reproduce it against `v0.4.1`.
2. Add or update a regression test.
3. Keep the frozen scope and business rules; do not redesign the agent or data path.
4. Run the 19-test suite, local native verifier and public verifier.
5. Update the acceptance addendum and handoff notes.
6. Bump the patch version only if the release artifacts change.

## Appendix: key files

| Path | Purpose |
| --- | --- |
| `README.md` | Reviewer-facing product description, setup, review path and bonus table |
| `docs/submission.md` | Public release and contest checklist |
| `docs/acceptance-0.4.0.md` | Frozen-contract matrix and 0.4.1 addendum |
| `docs/adr/0001-custom-agent-over-native-assistant.md` | Architecture decision |
| `docs/api.md` | HTTP contract |
| `docs/native-dashboard.md` | Native cube/KPI/dashboard evidence |
| `docs/analytics.md` | Metrics and access-report operation |
| `docs/protected-policy.md` | Protected Promise Optimization |
| `docs/chase-priorities.md` | Supplier union counting |
| `docs/evaluation.md` | Efficiency comparison and limits |
| `rush/tools.py` | Fourteen read-only tools, date resolution, receipt and policy tools |
| `rush/agent.py` | Agent loop, sessions, grounding, replay, metrics |
| `scripts/access_report.py` | Anonymous traffic and AI usage report |
| `scripts/verify.py` | Deterministic, native and agent verifier |
| `record/holiday-rush-final-2026-12-09/` | Final video, SRT, Gemini audio, narration and builder |
