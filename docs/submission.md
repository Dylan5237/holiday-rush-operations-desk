# Open Exchange submission handoff

## Release checkpoint

Verified on December 8, 2026:

| Surface | Evidence and next action |
| --- | --- |
| Public listing | Version 0.2.0 is public. A documentation and icon release, version 0.2.1, was sent for approval on December 8. The new icon, screenshots and README take effect after Open Exchange approves it. |
| Community articles | English article published December 8 at `community.intersystems.com/post/what-quality-hold-does-mondays-ready-queue-sco` (node 591492, public). Chinese translation published at `cn.community.intersystems.com/node/591493`; the Chinese site is reviewing it. |
| Contest 50 | The public contest page lists the application among 13 registered applications. Confirm the Apply record in the Open Exchange account before the code deadline. |
| Public source and video | The `v0.2.0` tag is the released application code. `main` at `c21c09c` carries the documentation, icon and screenshot update. The GitHub release contains `Holiday-Rush-Judge-Walkthrough.mp4`, its English SRT and `holiday-rush-sco-0.2.0.tgz`. The README links to the tag-pinned video. |
| Local candidate | The README install path passed in an isolated Compose project with a new SCO data volume. Native verification checked the KPIs, the persisted inspection issue and the unchanged lot quantity. |
| Public demo | The batch-hold update from local deployment snapshot `e6705cf` is live. Public HTTP checks cover both receipt and lot-hold scenarios. The December 8 deployment also serves the new icon, favicon and manifest. Desktop and mobile browser checks cover the English and Chinese lot-hold flow. The hold changes ready orders from 117 to 116, reassigns 41 and blocks order rank 139. |
| IPM registry | `holiday-rush-sco` 0.2.0 is in the public registry. Before marking the IPM bonus, run `zpm "install holiday-rush-sco"` in a clean SCO container and retain the verification output. |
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
| Video | [Tag-pinned walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.2.0/Holiday-Rush-Judge-Walkthrough.mp4). Add a YouTube URL only if the video is also published on YouTube. |

## Submission order

1. Published the reviewed source and README together. Created the `v0.2.0` release and attached the reviewed MP4. Re-ran setup and the native verifier from a fresh checkout. Opened the demo and video anonymously.
2. Published the application on Open Exchange as version 0.2.0 on December 8, 2026. The listing shows the demo and the repository.
3. The application is visible on the Contest 50 page among 13 registered applications. Confirm the Apply record in the Open Exchange account.
4. Sent the documentation and icon release 0.2.1 for approval on December 8, 2026. The application code remains v0.2.0 and the IPM package remains `holiday-rush-sco` 0.2.0.

Version note: the Open Exchange listing version (0.2.1, pending approval), the GitHub source revision (`c21c09c` on `main`, with `v0.2.0` for the application code) and the IPM package version (0.2.0) are tracked separately. The release notes state that the application code is unchanged.

Use the public API for a read-only smoke check:

```shell
python -m scripts.verify https://43.139.159.100/holiday-rush/ --source sco --require-issue
```

The code and application deadline is December 20, 2026 at 11:59 p.m. Eastern, or December 21 at 12:59 p.m. in China. Allow time for Open Exchange review before applying. [Official announcement](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain) · [How to apply](https://docs.openexchange.intersystems.com/contest/apply/)

## Remaining actions

- **Documentation:** the README now carries the icon, screenshots, the contest-task map, the pinned evidence links and rendering-safe commands. The Open Exchange 0.2.1 release was sent for approval; after approval, verify the rendered commands, links and images anonymously. The public demo already serves the updated icon and favicon.
- **IPM:** verify the registry installation on a clean SCO container, retain the output, then mark the IPM row in the Bonus Table.
- **Articles and survey:** the English article and the Chinese translation were published on December 8, 2026. The English article is public; the Chinese post is under moderation. The Bonus Table links both. The contest survey still needs the account owner. Add the survey proof only after it is complete.
- **Bug report:** decide whether to file the SCO readback candidate in `intersystems-community/sco-bug-reports` after deduplicating against existing reports; mark the claim only after the report is public.
- **Power BI:** complete the Desktop open, refresh and filter checks before marking the BI claim. If the checks are incomplete, leave the claim unmarked.
- **Demo:** recheck the certificate on December 10-11 and during the voting period; keep the public demo and verifier healthy through December 27.

## Bonus claims

The [Bonus Table](../README.md#bonus-table) currently marks eight claims: Build Your Own Dataset, Embedded Python, Docker, Online Demo, Community Idea, Video, First Article and Second Article. The IPM, BI, bug and survey rows remain open until their evidence is complete. [Official bonus requirements](https://community.intersystems.com/post/technology-bonuses-intersystems-programming-contest-holiday-rush-supply-chain)
