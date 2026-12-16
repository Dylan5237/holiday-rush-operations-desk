# Historical checks for 0.5.0

These results describe the December 12 release and its hotfix. See the [current checks](final-validation.md) for 0.6.0.

## Reproduce the review

Use a dedicated test instance and the [source setup](../README.md#run-locally-with-sco). Keep the December 14 pick day and Synthetic Demo Replay. The review works with no provider.

```shell
python -m unittest discover -s tests -q
python -m scripts.verify http://127.0.0.1:58174 --source sco --native
```

The [public demo revision](#public-deployment-check) passed **59 unit tests** on the pinned dataset. The original v0.5.0 release passed 56. The local IPM package was built and loaded into a separate, fresh SCO Community Edition instance. The import inserted and read back **30,938** rows. Counts for missing, extra, mismatched, duplicate, invalid and orphaned rows were all zero. The earlier review covered native analytics and an unchanged lot baseline after simulation. Use the [current verifier](../scripts/verify.py) for 0.5.0.

| Observation | Result |
| --- | --- |
| Default pick | 140 due, 117 ready, 23 blocked, 50 packs short |
| Comparing two packs against one | 118 ready in both scenarios, #92 enters and #98 leaves |
| Gingerbread conditional hold | 117 to 116 ready, 41 reassigned, #139 loses coverage. Native lot remains at 50 units |
| Supplier KPI | 994 / 1,667 against commitments, 59.6% at one decimal, native score 60 |
| Weather | Synthetic reading 88%, one persistent inspection issue and three deliberate error events in the fixture |
| Native dashboard | Two KPI scorecards and two cube pivots. Query axis sizes 2 and 1 |

The dashboard check uses the definition and server queries. This edition does not expose the DeepSee Web Portal. The setup, weather service and fixture verifier can create or update demo data. Receipt trials, lot trials and draft handoffs leave inventory unchanged.

## Check the actual handoff

The optional [browser regression](../tests/review-handoff.cjs) requires Node.js, a resolvable `playwright-core` installation and Microsoft Edge. Run `node tests/review-handoff.cjs` against the local source setup. It defaults to loopback port 58174. Set `HR_URL` to another loopback workbench if required. Set `HR_OUTPUT` to an existing, empty evidence directory to save the results. It uses a fresh browser context, intercepts clipboard writes, reads the downloaded Markdown and blocks model endpoints.

| Step | Expected active handoff |
| --- | --- |
| Review Cocoa Ridge's 440-pack line after applying the two-pack simulation | 3/3, PO beginning `2f68421d`, two requested and 50 needed to clear the shortage. The supplier message retains Sam's edit |
| Edit the brief and switch to Harvest Hollow's 280-pack line | 2/3, Step 1 needs re-check. No current PO in the brief. Old manual text stays available for reference. Canceling regeneration preserves it |
| Regenerate the supplier draft and recheck the first step | 3/3, PO beginning `c14fb3be`, shipment beginning `5b2b1e26`, supplier `SUP-0004`. ETA December 8 and commitment December 16 |
| Edit a previously reviewed supplier message or open the kit directly | The affected step reopens. The previous supplier instruction cannot be exported from the current kit |
| Defer the chase | No active procurement instruction or supplier export. Pending steps remain pending |

Nine browser checks passed. Both Today copy routes, the summary, the kit, the clipboard capture, Markdown downloads and source records were compared. The [sample request](api.md#today-and-ask-partner) also produced Harvest Hollow's purchase order and evidence for both standalone artifact kinds. The previous PO and supplier were absent.

## Live AI evidence and scope

In a recorded SCO session, a live `deepseek-chat` answer explained Cocoa Ridge's priority with 6/6 cited records verified. Its follow-up used prior context, verified 4/4 records and matched 13 figures with zero unmatched. The expanded trace showed `rank_chase_priorities`. The supplier link opened the 160/259 delivery history. Separate earlier tests covered lot context, a two-turn recalculation, session isolation and a provider error followed by recovery.

That recording predates the handoff changes. The fresh archive checks used the deterministic path. They ran without a model and covered only the local installation. `--agent` exercises the original agent endpoints. Confirm a live contextual run using the drawer's mode, turn indicator, tool trace and linked evidence. The browser keeps reviews and edits in page memory. They are not shared, signed or durable approvals.

## Agent decision checks

[Decision tests](../tests/test_agent_decisions.py) run offline with the pinned dataset. They cover the receipt target and customer swap, a delayed shipment, the full destination split after a lot hold, remaining eligible stock, weather and policy scopes, and the handling of conflicting advice. When advice is withheld, the simulation shows the committed ship dates for Main Street Market (#92, December 11) and Snowcap Outfitters (#98, December 12) in either comparison direction. The tests distinguish order ranks from totals and check which customer each quantity covers. Run them without a model key.

```shell
python -m unittest discover -s tests -p test_agent_decisions.py -v
```

A local comparison used the same twelve turns per model across two live providers. It included contextual follow-ups, a Chinese question and the separate AI brief. One pack leaves Main Street Market blocked. Two packs protect that earlier promise and displace Snowcap Outfitters. Delivery a day after the pick leaves both quantities at 117 ready orders. A confirmed hold redistributes 41 orders across expiry groups of 26 and 15, with no unallocated eligible stock. The humidity review covers 52 eligible lots across 15 items.

The revised 0.5.0 IPM archive was installed in a fresh, isolated SCO instance using the durable data directory. All 30,938 rows matched. An offline check re-executed 37 read-only tool calls and revalidated the 24 saved responses. The stock baseline and decision results matched. Weather polling history depends on the instance. This check used recorded model outputs and made no provider requests. The UI check exercised the answer-card renderer. The earlier browser review and video remain separate evidence. These offline samples do not establish a general accuracy rate. The separate public check follows.

## Registry install and verifier

On December 12, 2026, a fresh SCO instance with no source mount loaded `holiday-rush-sco 0.5.0` through `zpm "install holiday-rush-sco"`. The [IPM guide](ipm.md) includes the repository setup needed for an empty namespace. The 57 runtime files matched the signed-off source after line-ending normalization. All 30,938 rows were imported and read back with no mismatches.

The tagged verifier compared the entire lot-hold summary against an earlier field list. The 0.5.0 response also includes `unallocatedEligibleQty: 0`. The verifier on `main` checks the additional field explicitly and rejects a missing or nonzero value. It passed the public SCO checks for dispatch, FEFO, supplier OTD, humidity, issue linkage and warehouse overview. This verifier change was separate from the receipt fix below.

## Public deployment check

### Demo on December 12, 2026

The [public SCO desk](https://43.139.159.100/holiday-rush/) ran [e11b0d4](https://github.com/Dylan5237/holiday-rush-operations-desk/commit/e11b0d4e5b26dd7328046346b4abfdb311354175). The receipt check now uses the current allocation to determine which customers are ready. The original v0.5.0 downloads predate this fix. Use the [source setup](../README.md#run-locally-with-sco) to reproduce the demo.

We tested the same two questions with live DeepSeek in an isolated SCO session and again on the public desk. In Morning Review, select Cocoa Ridge's 440-pack line and compare one pack with two for a December 14 pick. Keep the January 14, 2027 expiry and change only the arrival date in the follow-up.

| Arrival | Ready with 1 pack | Ready with 2 packs | Customer outcome |
| --- | ---: | ---: | --- |
| December 14 | 118 | 118 | One pack covers Snowcap Outfitters (#98). Two cover Main Street Market (#92) instead. |
| December 15 | 117 | 117 | Both #92 and #98 remain blocked at either quantity. |

The public follow-up reran the simulation, verified both blocked ranks and linked both orders and the shipment. The desk advised checking an alternative source. The stored conversation matched the displayed answers. Replaying the original incorrect reply offline now withholds the advice and shows the current simulation. The [decision tests](../tests/test_agent_decisions.py) also cover reversed quantities, mixed arrival dates and conflicting model text.

### Original v0.5.0 check

At launch, the public desk served the runtime from `2fbf236`. The home page and key browser scripts matched the release. Today returned 140 due, 117 ready, 23 blocked and a 50-pack shortage. The standup brief was read-only.

One separate two-turn DeepSeek session checked a December 14 pick. The first answer gave 118 ready orders for either one or two packs. Moving from one to two put Main Street Market (#92, committed December 11) in the ready set and removed Snowcap Outfitters (#98, committed December 12). The follow-up reused the session and correctly reported 117 at both quantities for a December 15 arrival. It advised against relying on that receipt for the pick.

The follow-up also said Snowcap kept its slot. That sentence was incorrect. The baseline order list shows both #92 and #98 blocked. An arrival after the pick changes neither order. Both replies passed their numeric checks and all cited IDs matched (6/6 and 4/4). These checks do not validate every inference in the prose. Use the affected orders as the source of truth.

The [video](https://www.youtube.com/watch?v=sep1cCbBQwA) shows a different, earlier live conversation about supplier ranking and a fallback shipment.
