# Open Exchange submission handoff

## Release checkpoint

Verified on December 8, 2026:

| Surface | Evidence and next action |
| --- | --- |
| Public listing | Version 0.2.1 is approved and public. The AI-native 0.3.0 release, new logo, short description, AI tag and README long description were sent for approval on December 8. |
| Community articles | English article published December 8 at `community.intersystems.com/post/what-quality-hold-does-mondays-ready-queue-sco` (node 591492, public). A second, independent technical article, "Beyond Q&A: Building a Tool-Calling Supply Chain Decision Agent on InterSystems SCO", was published December 9 at `community.intersystems.com/post/beyond-qa-building-tool-calling-supply-chain-decision-agent-intersystems-sco`. The Chinese translation of the first article remains at node 591493. |
| Contest 50 | The public contest page lists the application among 13 registered applications. Confirm the Apply record in the Open Exchange account before the code deadline. |
| Public source and video | `v0.3.0` is tagged on `main`. The GitHub release carries the narrated AI walkthrough, its SRT and `holiday-rush-sco-0.3.0.tgz`. The public demo already runs the 0.3.0 code. |
| Local candidate | The README install path passed in an isolated Compose project with a new SCO data volume. Native verification checked the KPIs, the persisted inspection issue and the unchanged lot quantity. The `--agent` verifier also passed against local SCO and the official CSVs. |
| Public demo | Live at `https://43.139.159.100/holiday-rush/`. The AI Briefing and Ask the desk run against the public SCO snapshot with a server-side key, per-client rate limits and a 60-second proxy timeout. `GET` remains the only method outside `/agent/`. |
| IPM registry | `holiday-rush-sco` 0.3.0 is in the public registry. A clean SCO container installed it with `zpm "install holiday-rush-sco"`, loaded 30,938 rows, and passed the `--agent` verifier. |
| Demo HTTPS | The certificate served on December 8 expires on December 12, 2026 at 07:03 UTC. The certbot renewal timer is active. Recheck the certificate on December 10-11 and during the voting period. |

## Listing fields

| Field | Value |
| --- | --- |
| Application name | Holiday Rush Operations Desk |
| Short description | Try a batch hold or a qualified receipt in SCO, see which gift-basket orders need to switch lots or wait, and trace shortages to the shipment to chase. |
| InterSystems technology | InterSystems Supply Chain Orchestrator Community Edition, InterSystems IRIS |
| Repository URL | [Dylan5237/holiday-rush-operations-desk](https://github.com/Dylan5237/holiday-rush-operations-desk) |
| Full description | Import the public repository README. Verify that the TL;DR, commands, review path, screenshots and Bonus Table match the repository after the documentation and icon update. |
| Demo URL | [SCO-backed interactive demo](https://43.139.159.100/holiday-rush/) |
| Video | [Tag-pinned AI walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.3.0/Holiday-Rush-AI-Walkthrough.mp4) with an SRT. Add a YouTube URL only if the video is also published on YouTube. |

## Submission order

1. Published the reviewed source and README together. Created the `v0.2.0` release and attached the reviewed MP4. Re-ran setup and the native verifier from a fresh checkout. Opened the demo and video anonymously.
2. Published the application on Open Exchange as version 0.2.0 on December 8, 2026. The listing shows the demo and the repository.
3. The application is visible on the Contest 50 page among 13 registered applications. Confirm the Apply record in the Open Exchange account.
4. Sent the documentation and icon release 0.2.1 for approval on December 8, 2026; it was approved the same day.
5. Published the `v0.3.0` GitHub release with the AI walkthrough and IPM archive, deployed the AI decision desk to the public demo, and sent the 0.3.0 Open Exchange release for approval on December 8, 2026.

Version note: the Open Exchange listing version (0.3.0, pending approval), the GitHub source revision (`v0.3.0` on `main`) and the IPM package version (0.3.0) are tracked separately. The 0.2.1 listing remains public until 0.3.0 is approved.

Use the public API for a read-only smoke check:

```shell
python -m scripts.verify https://43.139.159.100/holiday-rush/ --source sco --require-issue
```

The code and application deadline is December 20, 2026 at 11:59 p.m. Eastern, or December 21 at 12:59 p.m. in China. Allow time for Open Exchange review before applying. [Official announcement](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain) · [How to apply](https://docs.openexchange.intersystems.com/contest/apply/)

## Remaining actions

- **AI release:** verify the public AI Briefing and Ask the desk anonymously after the 0.3.0 approval, confirm that `/agent/` is the only POST surface, and keep the model key only in the server volume. The narrated walkthrough already shows the brief, a tool-calling answer and the deterministic workbench.
- **Documentation:** the README carries the AI architecture, the brief and ask screenshots, the contest-task map, the pinned evidence links and rendering-safe commands. The 0.3.0 Open Exchange release was sent for approval with the new logo and short description; verify the rendered README and logo after approval.
- **IPM:** install `holiday-rush-sco` 0.3.0 in a clean SCO container, retain the output, then mark the IPM row in the Bonus Table.
- **Articles and survey:** the English article and the Chinese translation were published on December 8, 2026. A second independent technical article was published in English on December 9, so the second-article bonus no longer depends on the Chinese translation. The contest survey still needs the account owner. Add the survey proof only after it is complete.
- **Bug report:** decide whether to file the SCO readback candidate in `intersystems-community/sco-bug-reports` after deduplicating against existing reports; mark the claim only after the report is public.
- **Power BI:** complete the Desktop open, refresh and filter checks before marking the BI claim. If the checks are incomplete, leave the claim unmarked.
- **Demo:** recheck the certificate on December 10-11 and during the voting period; keep the public demo and verifier healthy through December 27.

## Bonus claims

The [Bonus Table](../README.md#bonus-table) currently marks nine claims: Build Your Own Dataset, Embedded Python, Docker, Online Demo, Community Idea, Video, First Article, Second Article and IPM Package Deployment. The 0.3.0 archive was installed in a clean SCO container and passed the `--agent` verifier. The BI, bug and survey rows remain open until their evidence is complete. [Official bonus requirements](https://community.intersystems.com/post/technology-bonuses-intersystems-programming-contest-holiday-rush-supply-chain)
