# Open Exchange submission handoff

## Release checkpoint

Verified on December 9, 2026:

| Surface | Evidence and next action |
| --- | --- |
| Public listing | Version 0.4.0 is public on Open Exchange (release date December 9, 2026); the package page shows 0.4.0 and the new release notes. GitHub `v0.4.0` tag and release assets are public. |
| Community articles | English article published December 8 at `community.intersystems.com/post/what-quality-hold-does-mondays-ready-queue-sco` (node 591492, public). The second independent article, "Beyond Q&A: Building a Tool-Calling Supply Chain Decision Agent on InterSystems SCO", is public at `community.intersystems.com/post/beyond-qa-building-tool-calling-supply-chain-decision-agent-intersystems-sco`; the requested architecture sentence was added on December 9. The Chinese translation of the first article remains at node 591493. |
| Contest 50 | The public contest page lists the application among 13 registered applications. The Apply dialog offers only the other account application (PaymentGuard AI), which means Holiday Rush Operations Desk is already registered; no additional selection was submitted. Confirm the final application record on the owner dashboard before the deadline. |
| Public source and video | `v0.4.0` is tagged on `main`. The GitHub release carries the narrated AI walkthrough, its SRT and `holiday-rush-sco-0.4.0.tgz`. The public demo runs the 0.4.0 code. |
| Local candidate | Final verification passed against the official CSVs (`--source official-csv --agent`) and against local SCO (`--source sco --native --agent`): dispatch, FEFO, batch hold, supplier OTD, humidity, warehouse, native KPIs, both DeepSee cubes, the dashboard definition, two-turn context, cross-session isolation and grounding. |
| Public demo | Live at `https://43.139.159.100/holiday-rush/`. The AI Briefing and Ask the desk run against the public SCO snapshot with a server-side key, per-client rate limits and a 60-second proxy timeout. `GET` remains the only method outside `/agent/`. The 0.4.0 verifier passed against the public instance. |
| Demo HTTPS | The certificate was renewed on December 9. The served certificate serial is `0541651FF98334D881AF44F72D6C4F73EC85`, valid to December 15, 2026 08:05 UTC. The account uses Let's Encrypt's short-lived IP profile, so the active `snap.certbot.renew.timer` renews it through ARI. Recheck on December 13-14. |
| IPM registry | `holiday-rush-sco` 0.4.0 is in the public registry. A second clean SCO container installed it with `zpm "install holiday-rush-sco"`, loaded 30,938 rows, and passed the `--agent` verifier; both KPIs and the dashboard definition returned. The 0.4.0 archive was also verified directly. |

## Listing fields

| Field | Value |
| --- | --- |
| Application name | Holiday Rush Operations Desk |
| Short description | Try a batch hold or a qualified receipt in SCO, see which gift-basket orders need to switch lots or wait, and trace shortages to the shipment to chase. |
| InterSystems technology | InterSystems Supply Chain Orchestrator Community Edition, InterSystems IRIS |
| Repository URL | [Dylan5237/holiday-rush-operations-desk](https://github.com/Dylan5237/holiday-rush-operations-desk) |
| Full description | Import the public repository README. Verify that the TL;DR, commands, review path, screenshots and Bonus Table match the repository after the documentation and icon update. |
| Demo URL | [SCO-backed interactive demo](https://43.139.159.100/holiday-rush/) |
| Video | [Tag-pinned AI walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.4.0/Holiday-Rush-AI-Walkthrough.mp4) with an SRT. Add a YouTube URL only if the video is also published on YouTube. |

## Submission order

1. Published the reviewed source and README together. Created the `v0.2.0` release and attached the reviewed MP4. Re-ran setup and the native verifier from a fresh checkout. Opened the demo and video anonymously.
2. Published the application on Open Exchange as version 0.2.0 on December 8, 2026. The listing shows the demo and the repository.
3. The application is visible on the Contest 50 page among 13 registered applications. Confirm the Apply record in the Open Exchange account.
4. Sent the documentation and icon release 0.2.1 for approval on December 8, 2026; it was approved the same day.
5. Published the `v0.3.0` GitHub release with the AI walkthrough and IPM archive, deployed the AI decision desk to the public demo, and sent the 0.3.0 Open Exchange release for approval on December 8, 2026. It is approved and public.
6. Prepared the `v0.4.0` acceptance-remediation release: tool-call protocol repair, bounded multi-turn sessions, shared humidity scenario, semantic grounding, protected promise plan, chase-union counting and native dashboard evidence. After the tag and assets are public, submit 0.4.0 to Open Exchange and confirm the registry update after approval.

Version note: the Open Exchange listing (0.4.0 public), the GitHub source revision (`v0.4.0` on `main`) and the IPM package (`holiday-rush-sco` 0.4.0 public) are aligned. The release tag remains the immutable 0.4.0 source snapshot; documentation commits after the tag do not change the release assets.

Use the public API for a read-only smoke check:

```shell
python -m scripts.verify https://43.139.159.100/holiday-rush/ --source sco --require-issue
```

The code and application deadline is December 20, 2026 at 11:59 p.m. Eastern, or December 21 at 12:59 p.m. in China. Allow time for Open Exchange review before applying. [Official announcement](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain) · [How to apply](https://docs.openexchange.intersystems.com/contest/apply/)

## Remaining actions

- **Open Exchange 0.4.0:** public page and registry are verified on 0.4.0. Recheck the rendered README after the next cache refresh; no further submission is needed.
- **AI release:** verify the public AI Briefing and Ask the desk anonymously after the 0.4.0 approval. Confirm that `/agent/` is the only POST surface and that the model key stays only in the server volume. The narrated walkthrough covers the brief, a tool-calling answer and the deterministic workbench; the 0.4.0 additions are documented in the README and ADR.
- **IPM:** the 0.3.0 registry install is retained as evidence. After 0.4.0 approval, install the registry version in a clean SCO container, keep the output, and update the IPM row only with the approved version.
- **Articles and survey:** the second article now carries the requested architecture sentence. The contest survey still needs the account owner; prepared answers are in `.local/artifacts/contest-survey-entry.md`. Add proof only after submission.
- **Ideas Portal:** the proposal and duplicate search are ready in `.local/artifacts/ideas-proposal-2026-12-09.md` and `.local/artifacts/ideas-submission-handoff.md`. The portal login is the blocker: the GitHub Authorize button was disabled, and the Google accounts shown do not match the community email. Submit after signing in, then send the public Idea URL so the article can link it.
- **Bug report:** no reproducible SCO defect was confirmed, so no report was filed and the claim stays unmarked. Do not file a product limitation or a test-harness issue as a bug.
- **Survey:** the prepared answers and entry checklist are in `.local/artifacts/contest-survey-entry.md`. The account owner must open the official survey from the Open Exchange contest entry and submit it; do not mark the claim before the confirmation is visible.
- **Power BI:** the Desktop refresh and filter checks are complete and recorded in `bi/README.md` with a screenshot; the BI row is marked. The source endpoint remains local and read-only.
- **Demo:** recheck the short-lived certificate on December 13-14 and during the voting period; keep the public demo and verifier healthy through December 27.

## Bonus claims

The [Bonus Table](../README.md#bonus-table) marks ten claims: Build Your Own Dataset, Business Intelligence Visualization, Embedded Python, Docker, Online Demo, Community Idea, Video, First Article, Second Article and IPM Package Deployment. The 0.3.0 archive was installed in a clean SCO container and passed the `--agent` verifier; the 0.4.0 archive is attached to the new release. The bug and survey rows remain open until their evidence is complete. [Official bonus requirements](https://community.intersystems.com/post/technology-bonuses-intersystems-programming-contest-holiday-rush-supply-chain)
