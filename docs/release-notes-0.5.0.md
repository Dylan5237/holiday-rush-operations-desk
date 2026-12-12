# Holiday Rush AI Operations Desk 0.5.0

**Public demo update.** [Revision e11b0d4](https://github.com/Dylan5237/holiday-rush-operations-desk/commit/e11b0d4e5b26dd7328046346b4abfdb311354175) added an order check for delayed receipts. In the [public retest](final-validation.md#public-deployment-check), a December 15 delivery left both #92 and #98 blocked for the December 14 pick. The v0.5.0 tag and IPM archive preserve the original release.

## Morning Review in Today

Sam can check three decisions before the 8 a.m. standup or work through them individually. The review compares inbound shipments, tests partial receipts, examines the consequences of a conditional lot hold and compares fulfillment policies. Every decision links back to its evidence.

- Two packs and one pack can produce the same ready count with different customers. When the desk withholds AI advice, the receipt comparison still shows who gains and loses coverage and each customer's committed ship date.
- A reviewed supplier message follows the selected shipment, purchase order, quantity and date. The message distinguishes the partial request from the amount needed to clear all blocked orders. The subject uses neutral follow-up wording.
- The editable brief and Action Kit share the current handoff. A supplier change, a material change to the trial or a post-review draft edit reopens the affected step. The desk retains prior manual text and asks before replacing it. Deferred, pending and reopened steps contribute status without a current procurement instruction.
- The policy table labels the number of overdue orders displaced. Protected Promise remains an alternative. Promise-date remains the default.
- Ask Partner resolves the selected order, shipment or lot before answering. Receipt comparisons check the target at both quantities. Hold scenarios report every destination group and stock left unallocated. The drawer labels a withheld recommendation and shows the simulation instead.

## Install and check

Follow [the source setup](../README.md#run-locally-with-sco) for the complete application or the [IPM guide](ipm.md) for the backend. Load `holiday-rush-sco-0.5.0.tgz` into a fresh SCO instance and check `zpm "list holiday-rush-sco"` for version 0.5.0. Initialize the snapshot and serve the UI from the same source version.

[Verification](final-validation.md) covers 56 unit tests for the original release, 59 for the updated demo source, live comparisons on two model routes and a clean archive import of 30,938 rows. It also identifies the separate browser handoff and native analytics checks from the earlier review.

## Operational limits

Review edits live in the current browser page. Copy or download the reviewed material before reloading. The application does not approve, release, hold or send anything on Sam's behalf. The weather ingestion service can record observations and link inspection issues. The native dashboard was checked server-side. This Community Edition setup lacks the DeepSee Web Portal.

When evaluating an upgrade, keep a separate instance of the previous working version. To revert, restore its matching backend, UI and data together. Do not mix the 0.5.0 workspace with an older server.
