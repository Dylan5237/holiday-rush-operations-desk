# Open Exchange submission handoff

## Release checkpoint

Verified on December 9, 2026:

| Surface | Evidence and next action |
| --- | --- |
| Public listing | Version 0.4.1 is public on Open Exchange (December 9, 2026); the package page shows 0.4.1 and the new release notes. GitHub `v0.4.1` tag and release assets are public. |
| Community articles | English article published December 8 and retitled December 9 as “From Data to Decisions: An AI-Native Supply Chain Operations Desk on InterSystems SCO” at `community.intersystems.com/post/data-decisions-ai-native-supply-chain-operations-desk-intersystems-sco` (node 591492, public). The second independent article, "Beyond Q&A: Building a Tool-Calling Supply Chain Decision Agent on InterSystems SCO", is public at `community.intersystems.com/post/beyond-qa-building-tool-calling-supply-chain-decision-agent-intersystems-sco`; the requested architecture sentence was added on December 9. The Chinese translation of the first article remains at node 591493. |
| Contest 50 | The public contest page lists the application among 13 registered applications. The Apply dialog offers only the other account application (PaymentGuard AI), which means Holiday Rush Operations Desk is already registered; no additional selection was submitted. Confirm the final application record on the owner dashboard before the deadline. |
| Public source and video | `v0.4.1` is tagged on `main`. The GitHub release carries the final Gemini-narrated walkthrough, its SRT and `holiday-rush-sco-0.4.1.tgz`; the public demo runs the patched code. YouTube is public at `https://www.youtube.com/watch?v=LfanntUNMYc` with English (US) subtitles. |
| Local candidate | Final verification passed against the official CSVs (`--source official-csv --agent`) and against local SCO (`--source sco --native --agent`): dispatch, FEFO, batch hold, supplier OTD, humidity, warehouse, native KPIs, both DeepSee cubes, the dashboard definition, two-turn context, cross-session isolation and grounding. |
| Public demo | Live at `https://43.139.159.100/holiday-rush/`. The AI Briefing and Ask the desk run against the public SCO snapshot with a server-side key, per-client rate limits and a 60-second proxy timeout. `GET` remains the only method outside `/agent/`. The 0.4.1 verifier passed. |
| Demo HTTPS | The certificate was renewed on December 9. The served certificate serial is `0541651FF98334D881AF44F72D6C4F73EC85`, valid to December 15, 2026 08:05 UTC. The account uses Let's Encrypt's short-lived IP profile, so the active `snap.certbot.renew.timer` renews it through ARI. Recheck on December 13-14. |
| IPM registry | `holiday-rush-sco` 0.4.1 is in the public registry. A clean SCO container installed it with `zpm "install holiday-rush-sco"`, loaded 30,938 rows, and passed the `--agent` verifier; both KPIs and the dashboard definition returned. The archive was also verified directly. |
| YouTube | Public video at `https://www.youtube.com/watch?v=LfanntUNMYc`; title, description and English (US) subtitles are set in Studio. Open Exchange now uses this URL in its Video field. |

## Listing fields

| Field | Value |
| --- | --- |
| Application name | Holiday Rush Operations Desk |
| Short description | Try a batch hold or a qualified receipt in SCO, see which gift-basket orders need to switch lots or wait, and trace shortages to the shipment to chase. |
| InterSystems technology | InterSystems Supply Chain Orchestrator Community Edition, InterSystems IRIS |
| Repository URL | [Dylan5237/holiday-rush-operations-desk](https://github.com/Dylan5237/holiday-rush-operations-desk) |
| Full description | Import the public repository README. Verify that the TL;DR, commands, review path, screenshots and Bonus Table match the repository after the documentation and icon update. |
| Demo URL | [SCO-backed interactive demo](https://43.139.159.100/holiday-rush/) |
| Video | [YouTube walkthrough](https://www.youtube.com/watch?v=LfanntUNMYc). The tag-pinned MP4 and SRT remain on the [v0.4.1 release](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.4.1). |

## Submission order

1. Published the reviewed source and README together. Created the `v0.2.0` release and attached the reviewed MP4. Re-ran setup and the native verifier from a fresh checkout. Opened the demo and video anonymously.
2. Published the application on Open Exchange as version 0.2.0 on December 8, 2026. The listing shows the demo and the repository.
3. The application is visible on the Contest 50 page among 13 registered applications. Confirm the Apply record in the Open Exchange account.
4. Sent the documentation and icon release 0.2.1 for approval on December 8, 2026; it was approved the same day.
5. Published the `v0.3.0` GitHub release with the AI walkthrough and IPM archive, deployed the AI decision desk to the public demo, and sent the 0.3.0 Open Exchange release for approval on December 8, 2026. It is approved and public.
6. Released and deployed the `v0.4.1` acceptance-remediation build: tool-call protocol repair, bounded multi-turn sessions, shared humidity scenario, semantic grounding, protected promise plan, chase-union counting and native dashboard evidence. Submitted 0.4.1 to Open Exchange; it is public and current, and the IPM registry now serves 0.4.1.

Version note: the Open Exchange listing (0.4.1 public), the GitHub source revision (`v0.4.1` on `main`) and the IPM package (`holiday-rush-sco` 0.4.1 public) are aligned. The release tag remains the immutable 0.4.1 source snapshot; documentation commits after the tag do not change the release assets.

Use the public API for a read-only smoke check:

```shell
python -m scripts.verify https://43.139.159.100/holiday-rush/ --source sco --require-issue
```

The code and application deadline is December 20, 2026 at 11:59 p.m. Eastern, or December 21 at 12:59 p.m. in China. Allow time for Open Exchange review before applying. [Official announcement](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain) · [How to apply](https://docs.openexchange.intersystems.com/contest/apply/)

## Remaining actions

- **Open Exchange 0.4.1:** public page and registry are verified on 0.4.1. Recheck the rendered README after the next cache refresh; no further submission is needed.
- **AI release:** the 0.4.1 public page is live and the public verifier passes through nginx. `/agent/` remains the only POST surface and the model key stays only in the server volume. The final Gemini-narrated walkthrough is on YouTube and in the release; it covers the brief, the supplier question, the two-turn receipt with cross-year resolution, the protected policy, humidity and grounding. The 0.4.1 additions are documented in the README and ADR.
- **Final handoff:** [final-handoff.md](final-handoff.md) records the frozen release, architecture decisions, business rules, deployment, video assets, maintenance runbook and remaining owner actions. [handoff-prompt.md](handoff-prompt.md) is the copy-ready prompt for a new maintenance session.
- **IPM:** registry 0.4.1 is installed and verified in a fresh SCO container; the 0.3.0 and 0.4.1 archives are retained as evidence. No pending install action.
- **Articles:** the second article carries the requested architecture sentence. Both articles use `releases/latest/download/Holiday-Rush-AI-Walkthrough.mp4`, which now serves the final video; no article edit is needed after future same-name asset replacement. The Idea link remains pending until the Ideas Portal submission is public.
- **Ideas Portal:** the proposal and duplicate search are ready in `.local/artifacts/ideas-proposal-2026-12-09.md` and `.local/artifacts/ideas-submission-handoff.md`. Wait for the account owner to complete the portal sign-in; do not retry the disabled GitHub authorization or probe the page. Submit after the owner confirms login, then send the public Idea URL so the article can link it.
- **Bug report:** no reproducible SCO defect was confirmed, so no report was filed and the claim stays unmarked. Do not file a product limitation or a test-harness issue as a bug.
- **Survey:** prepared answers and entry checklist are in `.local/artifacts/contest-survey-entry.md`. The entry route is not confirmed; wait for the account owner to obtain the official link from the organizer. Do not probe the pages repeatedly and do not mark the claim before the confirmation is visible.
- **Power BI:** the Desktop refresh and filter checks are complete and recorded in `bi/README.md` with a screenshot; the BI row is marked. The source endpoint remains local and read-only.
- **Demo:** recheck the short-lived certificate on December 13-14 and during the voting period; keep the public demo and verifier healthy through December 27.

## Bonus claims

The [Bonus Table](../README.md#bonus-table) marks ten claims: Build Your Own Dataset, Business Intelligence Visualization, Embedded Python, Docker, Online Demo, Community Idea, Video, First Article, Second Article and IPM Package Deployment. The 0.3.0 and 0.4.1 archives were installed in clean SCO containers and passed the `--agent` verifier; registry 0.4.1 is public. The bug and survey rows remain open until their evidence is complete. [Official bonus requirements](https://community.intersystems.com/post/technology-bonuses-intersystems-programming-contest-holiday-rush-supply-chain)
