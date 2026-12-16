# Joint dispatch planning

Sam needs 135 complete orders for Monday. A partial Candy Canes delivery would clear the original shortage. The warehouse may also have to set aside a Gingerbread Cookies lot for inspection. Which orders still fit if both happen? What is the smallest extra delivery that preserves the promises Sam has chosen?

## Start a read-only desk

Use the [SCO prerequisites](../README.md#run-locally-with-sco). Run the following from the source root with free ports and a fresh Compose project. The dedicated project keeps its data volume and gateway settings separate from a default checkout.

```sh
python scripts/setup.py --read-only-project hr06read --port 58693 --workbench-port 58694 --serve
```

Open [Today](http://127.0.0.1:58694/#/brief) and choose **Plan together**. A model key is optional. The standard REST application and the IPM package include the solver. Saving an exercise decision requires either the [dedicated HTTPS site](handover.md) or the [local developer console](#optional-local-sco-rehearsal). The default setup keeps the planner read-only.

## Follow one shift

1. On **December 14**, start from a fresh desk. **Edit assumptions** shows the actual in-transit lines. The first quantity defaults to the Today shortage or the last applied receipt simulation. The initial extra line has the closest ETA to the pick day for the held material. The editable defaults assume availability on the pick day, expiry 31 days later and a target of 96% of due orders rounded up. These are planning assumptions. The recorded ETA, purchase order request and supplier commitment stay visible.
2. With 50 Candy Canes and a conditional hold of lot `258f96f8`, the promise-date allocation goes from 117 to 140 to 131 complete orders. A hold in isolation covers 116. Adding its net effect to 140 would predict 139. Choose **Lost after hold** to inspect the nine affected IDs. Try a first delivery of 10. Both counts are then 121, but joining the lists would include #129 Lakeview Supermarket and omit #139 Riverbend Pharmacy.
3. Restore 50. Compare the same 135-order goal under each protection rule. With no additional receipt the maximum is 135 and #74 Hilltop General Store loses its overdue promise. Keeping the 82 previously covered overdue orders permits 134 at zero extra. One extra Gingerbread Cookies unit reaches 135 and displaces #113 Main Street Market. Golden Oven Bakery committed to December 17. Confirm whether it can deliver early by December 14.
4. Choose **Protect #113**. Two extra units are now required and #121 Corner Pantry is displaced. Remove that manual lock. Choose **Keep the current orders** to retain all 131 and add four more with four units. Change the goal to 140 and inspect why 18 falls short. Selecting a new goal recalculates the exact order sets.
5. **Ask Partner** can check the same revision. **Use in standup** binds that revision to the Morning Review summary and all five Action Kit materials. The joint copies are read-only, conditional drafts. An input change blocks those copies until Sam selects a freshly calculated plan or returns to separate reviews. The original single-decision drafts remain separate. No emails, receipts, holds or shipment releases are sent.
6. Select **December 15**. With a first delivery of 62, the receipt covers 151, the hold leaves 134 and protecting all 134 takes 38 extra units to reach 151. The snapshot remains December 11.

## Decision contract

Use the same-origin prefix `/api/holiday-rush`. Start with `GET /dispatch/joint?pickDay=2026-12-14` to get the context, eligible lots and inbound lines. Send the following complete JSON object to `POST /dispatch/joint`.

```json
{
  "context": {
    "warehouseId": "LOC-WARE-001",
    "snapshotDate": "2026-12-11",
    "pickDay": "2026-12-14",
    "datasetVersion": "90f15b90705043aab2cd79092db925acc3604a62",
    "ruleVersion": "promise-fefo-v1"
  },
  "receipt": {
    "lineId": "d9882c88-e199-4d8b-a7c6-42243814230c-30",
    "itemId": "PART001",
    "quantity": 50,
    "availableDate": "2026-12-14",
    "expirationDate": "2027-01-14"
  },
  "relief": {
    "lineId": "83cec37e-62fb-4075-854b-37ca435dac44-10",
    "itemId": "PART004",
    "limit": 130,
    "availableDate": "2026-12-14",
    "expirationDate": "2027-01-14"
  },
  "holdLotId": "258f96f8-0007-4008-9ec4-00623a2778ea",
  "weatherMode": "demo",
  "policy": "overdue",
  "target": 135,
  "protectOrderIds": []
}
```

Use a different unreceived line for each resource, with its actual SKU and a whole quantity within that line's capacity. Dates have day precision. An assumed receipt counts only if it is available by pick day and expires **strictly later** than pick day plus 21 days. Late or short-dated receipts contribute zero. Set `holdLotId` to `null` for no hold. Changing the weather basis changes the decision context. Outdoor humidity alone cannot prove indoor lot damage.

| Protection rule | Automatically locked orders | Monday minimum extra for at least 135 |
| --- | --- | ---: |
| `maximum` | None | 0 |
| `overdue` | Originally covered and committed before the December 11 snapshot | 1 |
| `current` | All 131 covered after the receipt and hold | 4 |
| `original` | All 117 covered before either event | 6 |
| `receipt` | All 140 covered just after the first receipt | 19 |

Manual locks use the full order IDs in `orders`. They apply to every row in `tradeoffs`. A customer can have multiple orders. `basis` gives the named reference lists. `interaction` compares the separate and joint evaluations. `holdImpact` compares the joint allocation to the receipt-only allocation. `now` shows what fits before extra supply. Its `maximum` and `overdue` examples omit manual locks for a stable comparison. `now.selected` includes them.

`minimum.plan` reports retained, entering and displaced IDs relative to the joint list, lost overdue promises and actual FEFO lot use. `frontier` gives each improvement in attainable coverage. `minimum.atOneLess` gives the best possible count one unit below the minimum or indicates that the locked promises already fail. A zero minimum needs no negative-quantity comparison. An infeasible request returns the ceiling and reason with no approved plan.

The server computes a SHA-256 decision ID over versioned inputs and facts, including the source, dataset, rule version, BOM, lots, dates, protection IDs and order outcomes. Pass the returned `scenario` and `decisionId` together as `params` for `POST /partner/artifact` with `kind` set to `joint-plan`. For `POST /partner/ask`, put the pair in `focus` with `type` set to `joint` and `id` equal to `decisionId`. Use the matching top-level `pickDay` and `weatherMode`. Both paths recompute the decision before producing material. Stale revisions return HTTP 409. A direct question topic (`flow`, `risk`, `tradeoffs` or `minimum`) runs without a model call. When configured, the existing model can choose a view for free text. It cannot supply numbers, change assumptions or perform actions. Conflicting output falls back to the verified facts.

## Why the solution is exact

The pinned warehouse has complete flat recipes, no substitutions, one common pick day and interchangeable eligible units per material. The solver sums every due order's BOM, subtracts the eligible inventory and works on the remaining material shortages. Each unprotected order can be dropped once. The dynamic program caps released quantities at the original shortages. At each cell it keeps the fewest dropped orders, then the largest sum of dropped ranks, then the earliest remaining orders at the first difference. Rank is ordered by commitment, placement and order ID. Thus ties have a deterministic business rule.

A prefix minimum across additional quantities gives the full service frontier. The primary objective is the smallest additional quantity that reaches the target and honors every lock. At that quantity, maximize whole orders and apply the rank rules. The selected order set is allocated again against individual lots, earliest eligible expiry first. Each order's full BOM and each lot's capacity are checked.

For shortages `a` and `b`, one fixed lock set needs at most `n(a+1)(b+1)` state visits and `O((a+1)(b+1))` cells with a bounded order bitset. Identical lock sets reuse their frontier. The service accepts at most two short materials, 400 orders, 12,000 cells and 1,500,000 potential visits per lock set. Larger problems return HTTP 422 with `JOINT_DIMENSIONS` or `JOINT_LIMIT`. The solver makes no approximate substitution. Multiple availability windows in one solve, split shipments across pick days and package substitutions would require a different model.

## Native SCO review

Two installation choices share the same optimizer and native SAM comparison. The [dedicated HTTPS site](handover.md) supports expiring access, single-use handover codes and owner recovery across devices. The loopback console below is a simpler developer exercise with its own keys. Use different instances for the two modes.

### Optional local SCO rehearsal

Run the following in a **separate** project with a fresh SCO volume. The solver also works when this instance is absent.

```sh
python scripts/setup.py --rehearsal-project hr06desk --port 58683 --workbench-port 58684 --serve
```

Open [Today](http://127.0.0.1:58684/#/brief), choose **Plan together** with **Synthetic replay** and a feasible goal. Scroll to **SCO Scenario Analysis** and choose **Run in SCO**. Use **Check status** after the native queue processes the run. The queue normally checks every 30 seconds. A pending or unverifiable result cannot be confirmed.

The local operator registers the `HolidayRushJointV2` [Scenario Analysis](https://docs.intersystems.com/supplychain20261/csp/docbook/DocBook.UI.Page.cls?KEY=SCAPI_scenanly) template. Four transformation rules test the minimum, one unit less, the smallest budget that can also retain the current list and the smallest budget that reaches the highest attainable coverage. The latter two use distinct extra quantities when available. All alternatives keep the selected locks, including manual orders. For Monday this compares 1 extra unit for 135, 4 for 135 without displacing any current order and 19 for 140. The 130-unit line capacity is an upper bound. Each SCO option checks both shipment lines, the assumed arrival and expiration dates, reads warehouse lots and simulates a hold inside a private inventory snapshot. The optimizer runs in IRIS Embedded Python with this inventory and the validated order requirements. Assumed arrivals are scenario inputs. The frozen ERP records stay unchanged.

SCO validation accepts whole-order plans satisfying the locks and target. Impact rules record extra units, coverage, displaced and overdue counts, and a full SHA-256 digest of the covered order IDs. A native business rule prefers fewer additional units. The operator checks the recommendation and every retained option against the decision, including all order manifests. A single feasible option can be shown without a comparative recommendation.

**Confirm +1 for next shift** (for the Monday default) records the selected SCO snapshot, order manifest, decision ID, pending inspection, affected orders and confirmation time in a local IRIS exercise record. The existing [Issue Management](https://docs.intersystems.com/supplychain20261/csp/docbook/DocBook.UI.Page.cls?KEY=SCAPI_issue) record remains open. Approval does not run `completeissueworkflow`, change inventory or trigger an external action.

- The local bridge requires IPv4 loopback, the matching origin, JSON and a scoped header. It verifies the Compose project, working tree, volume, gateway and container identity. The operator classes use the separate `HolidayRushRehearsal` package. The browser never receives a Docker endpoint or database role.
- The exercise owner key lives in the tab's session storage. Reload the tab and choose **Check status** to recover. A different browser profile needs a deliberately shared read-only code. Anyone with that code can read that exercise until withdrawal. Keep both keys private. Closing the owner session can forfeit the ability to withdraw. This is a local exercise, with no public multi-user identity service.
- After confirmation, use **Copy read-only code** and **Open read-only handover** in another profile. Inspect the exact receipt dates, lot and customer exceptions. Changes to inputs invalidate the displayed approval. Checking again revalidates the plan, open issue and SCO response. The next shift must refresh before acting. The owner can explicitly withdraw an earlier handover. Trying a different plan leaves previous exercises as separate history.
- The owner must choose the exercise actions. The server serializes short record updates in an IRIS transaction, checks the version and rejects cross-exercise changes. The standard workbench refuses rehearsal writes. Never expose the rehearsal listener through a public reverse proxy.

## Run the checks

Run from the project root after the pinned dataset has been fetched. The optional independent solver uses SciPy with HiGHS in the tester's Python environment. The running workbench does not require SciPy.

```sh
python -m unittest discover -s tests
python -m scripts.verify_joint --oracle --origin http://127.0.0.1:58694
python -m scripts.verify_rehearsal http://127.0.0.1:58684
```

The first verification scans 51 receipt quantities, checks 102 optima, resolves two equal-objective cases independently and solves 58 minimum-quantity comparisons. The second creates private exercise runs on a dedicated loopback instance, including a single feasible option, a duplicate submission, competing confirmation and withdrawal, and a second client. It also checks that inventory and the inspection issue survive.

For browser checks install `playwright-core` in the test environment and use Edge, or set `HR_BROWSER` to another installed Chromium channel. Set `HR_URL` to a dedicated loopback workbench origin. Run `node tests/joint-plan.cjs` and `node tests/review-handoff.cjs`. Enable `HR_REHEARSAL=yes` only for the joint test against the separate local rehearsal instance. Both browser checks block off-origin requests and paid model calls. Optional `HR_OUTPUT` points to an existing local evidence directory.
