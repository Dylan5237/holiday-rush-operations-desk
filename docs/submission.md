# Open Exchange submission handoff

## Release checkpoint

Verified on December 8, 2026:

| Surface | Evidence and next action |
| --- | --- |
| Local candidate | The README install path passed in an isolated Compose project with a new SCO data volume. Native verification checked the KPIs, the persisted inspection issue and the unchanged lot quantity. |
| Public demo | The batch-hold update from local deployment snapshot `e6705cf` is live. Public HTTP checks cover both receipt and lot-hold scenarios. Desktop and mobile browser checks cover the English and Chinese lot-hold flow. The hold changes ready orders from 117 to 116, reassigns 41 and blocks order rank 139. |
| Public source and video | GitHub `main` and `v0.1.0` still point to `2c49eee`. The public README predates the demo link and the latest Bonus Table. The local `v0.2.0` candidate includes a new 76-second English-subtitled walkthrough filmed against the public demo. It covers both batch hold and receipt impact. |
| Open Exchange and contest | Submission remains pending. The public Contest 50 list does not show Holiday Rush Operations Desk. |
| Demo HTTPS | The certificate served on December 8 expires on December 12, 2026 at 07:03 UTC. Automatic renewal is enabled. Recheck the certificate served by the public URL before submission. |

## Listing fields

| Field | Value |
| --- | --- |
| Application name | Holiday Rush Operations Desk |
| Short description | Try a batch hold or a qualified receipt in SCO, see which gift-basket orders need to switch lots or wait, and trace shortages to the shipment to chase. |
| InterSystems technology | InterSystems Supply Chain Orchestrator Community Edition, InterSystems IRIS |
| Repository URL | [Dylan5237/holiday-rush-operations-desk](https://github.com/Dylan5237/holiday-rush-operations-desk) |
| Full description | Import the public repository README. Verify that the TL;DR, run instructions, review path and Bonus Table match the repository. |
| Demo URL | [SCO-backed interactive demo](https://43.139.159.100/holiday-rush/) |
| Video | Attach the new `Holiday-Rush-Judge-Walkthrough.mp4` to the `v0.2.0` GitHub release. The [README video URL](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/latest/download/Holiday-Rush-Judge-Walkthrough.mp4) resolves to the currently published asset. Fill **YouTube URL** only if the video is also published on YouTube. |

## Submission order

1. Publish the reviewed source and English [README](../README.md) together. Create the `v0.2.0` release at that revision and attach the reviewed MP4. From a fresh checkout of the published revision, rerun setup and the native verifier. Open the demo and video anonymously and confirm that the Bonus Table proof links point to the reviewed version.
2. When authorized to submit, open the [application submission form](https://docs.openexchange.intersystems.com/apps/submit/). Import the repository URL, review the listing and request approval. Select **Publish in Package Manager** if the reviewed IPM package is ready for the public registry.
3. Once the application is published on Open Exchange, open [contest 50](https://openexchange.intersystems.com/contest/50), click **Apply** and choose the application. Read back the contest listing or application status and retain the resulting link.

Use the public API for a read-only smoke check:

```shell
python scripts/verify.py https://43.139.159.100/holiday-rush/ --source sco --require-issue
```

The code and application deadline is December 20, 2026 at 11:59 p.m. Eastern, or December 21 at 12:59 p.m. in China. Allow time for Open Exchange review before applying. [Official announcement](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain) · [How to apply](https://docs.openexchange.intersystems.com/contest/apply/)

## Bonus claims

The candidate [Bonus Table](../README.md#bonus-table) includes six claims with evidence corresponding to 17 possible points under the official scale. The organizers verify claims through the published table. [Official bonus requirements](https://community.intersystems.com/post/technology-bonuses-intersystems-programming-contest-holiday-rush-supply-chain)

- **Power BI:** The refresh query ran in PQTest. Complete Desktop open, refresh and filter checks using the [report instructions](../bi/README.md) before marking the claim.
- **IPM:** A local archive load has been verified. Mark the claim after the reviewed package is available in the public registry and `zpm "install holiday-rush-sco"` succeeds on clean SCO. [Manifest](../module.xml) · [Installation guide](ipm.md)
- **Community articles, survey and bug report:** The article and translation drafts, survey notes and one reproducible issue candidate are ready for review. Add proof only after the corresponding submission or publication.
