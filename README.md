# Holiday Rush AI Operations Desk

**0.6.0 candidate · [Joint planning](docs/joint-planning.md) · [SCO review and shift handover](docs/handover.md)**

Open **Today → Plan together** in this build. A shipment clears a shortage, then a quality hold puts nine commitments back at risk. Protect overdue orders and try to cover 135. One more pack gets Sam there but displaces Main Street Market. Keeping every currently covered customer order takes four. Use **SCO review** on a separate, opt-in exercise instance to check the order lists, inspect the rejected lower quantity and pass a reviewed plan to another browser. The public links below still refer to 0.5.0.

**TL;DR** — Sam has 20 minutes before the warehouse standup. Of 140 orders due, 23 need the same missing item. Holiday Rush uses InterSystems Supply Chain Orchestrator (SCO) to show which shipment to chase, whose order a partial delivery would protect and when to inspect a lot. In 0.5.0, **Morning Review** turns those decisions into an editable handoff. **Ask Partner** can use 14 read-only tools to explain the evidence. Sam decides what to send.

[Open the 0.5.0 SCO demo](https://43.139.159.100/holiday-rush/) · [Watch the 4:01 walkthrough](https://www.youtube.com/watch?v=sep1cCbBQwA) · [Release and downloads](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.5.0) · [Open Exchange](https://openexchange.intersystems.com/package/Holiday-Rush-AI-Operations-Desk-1)

The public demo opens on **Today**. Choose **Start Morning Review** to follow the three decisions. The English walkthrough includes English and Simplified Chinese subtitles. The review also works locally without a model key.

![Holiday Rush AI Operations Desk on InterSystems SCO](docs/readme-hero-0.5.0.png)

## Two-minute review path

1. In **Today**, keep the December 11 ERP snapshot, December 14 pick day and Synthetic Demo Replay. The desk shows **117 ready, 23 blocked, 50 packs short**.
2. Start **Morning Review**. Select Cocoa Ridge's 440-pack line. Compare two packs against one, both arriving December 14. **118 orders** are ready in both cases. Expand the changed orders. Main Street Market (#92) enters and Snowcap Outfitters (#98) leaves. Carry two packs into the draft, add a request for a dock ETA and mark the step reviewed.
3. Inspect the gingerbread risk. Outdoor humidity of **88%** is a simulated signal. If quality control holds the lot, 41 orders change lots and Riverbend Pharmacy (#139) loses coverage. Review the conditional notice.
4. Compare the policies. Protected Promise reaches **120** with zero previously covered overdue orders displaced. Keep the default promise-date plan for this run. Confirm and open the **8:00 AM Standup Brief**. Review the same text and edited supplier message in **Action Kit**.
5. Return to the first decision and choose Harvest Hollow's 280-pack line. The summary drops to **2/3 reviewed**. The previous purchasing instruction disappears from the current brief. Regenerate and recheck to hand off the new purchase order.

When **Live AI** is available, open **Ask Partner** from Step 1 before switching suppliers. Ask “What makes Cocoa Ridge the top chase priority today?” Then ask “If Cocoa Ridge slips again, what is our fallback line and how many orders does it cover?” Inspect **Uses prior turns**, the **Grounding report**, the **Read-only tool trace** and a linked supplier record.

## Run locally with SCO

To reproduce the public demo, use `main` or [download the demo source at e11b0d4](https://github.com/Dylan5237/holiday-rush-operations-desk/archive/e11b0d4e5b26dd7328046346b4abfdb311354175.zip). This revision includes the [delayed-receipt fix](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/docs/final-validation.md#public-deployment-check). The original v0.5.0 source and IPM archives predate that fix.

You need Python 3.10+, Git, Docker Compose v2 and a running Docker engine with access to the InterSystems container registry. From the repository root run

```shell
python scripts/setup.py --serve
```

Setup retrieves the pinned official dataset and gateway configuration, starts SCO Community Edition `2026.1-1.7.3` and imports the snapshot. Look for `HOLIDAY_RUSH_INSTALL_OK`, open [the local desk](http://127.0.0.1:58174/) and check for **Live SCO**. The gateway binds to loopback on port 58173. In a second terminal in the same folder run

```shell
python -m scripts.verify http://127.0.0.1:58174 --source sco --native
python -m unittest discover -s tests -q
```

Run checks from the current `main` checkout. If using the frozen source ZIP, replace `scripts/verify.py` with the [updated verifier](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/scripts/verify.py) to check the new zero-unallocated-stock field. The native check uses the local Compose instance. It replays the demo humidity signal and checks that it maps to one inspection issue. Expect PASS for the allocation, lot, supplier, weather and native checks. A key is optional. The separate `--agent` check can make billable requests when a provider is configured. The status endpoint and an answer's `mode` tell you whether a live model was used.

### Install the backend with IPM

For the exact **0.5.0** backend, download the [IPM archive](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.5.0/holiday-rush-sco-0.5.0.tgz) from the [release](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.5.0). In a fresh SCO instance, use a path visible to IRIS and run these commands in namespace `SC`.

```objectscript
zpm "load /path/to/holiday-rush-sco-0.5.0.tgz"
zpm "list holiday-rush-sco"
```

The [community registry](https://pm.community.intersystems.com/packages/holiday-rush-sco) also served **0.5.0** on December 12, 2026. To use this path, start with a separate fresh instance. In `SC` check `zpm "repo -list"` and [configure the community repository](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/docs/ipm.md#install-from-the-public-registry) if missing.

```objectscript
zpm "install holiday-rush-sco"
zpm "list holiday-rush-sco"
```

Confirm `holiday-rush-sco 0.5.0` before using the 0.5.0 UI. If the registry lists a different version, use the release archive in a fresh instance. IPM installs the backend. Follow the [initialization steps](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/docs/ipm.md) for the CrunchCo data, Production, analytics and REST service. A successful import reads back **30,938 of 30,938 rows**. Serve the matching browser UI from the source folder with `python serve.py --sco-url http://127.0.0.1:58173` when the gateway is on port 58173.

## What changes when the second pack arrives?

Each of ten inbound lines could cover the same 23 order IDs. Summing their impact would count the same customers ten times. The desk groups orders by ID, ranks shipments and keeps the underlying records one click away.

![Today shows the review queue, recommended shipment and order-ID union](docs/screenshot-today-0.5.0.png)

Four lines are past their estimated arrival dates at the snapshot. Only one of the four comes from Cocoa Ridge. All four tie on coverage. Supplier on-time delivery (OTD) favors Cocoa Ridge at **185 of 276 deliveries**, or **67.0%**. The size of the shipment is a late tie-breaker. The backup is Harvest Hollow at **160 of 259**, or **61.8%**. Its ETA was December 8 and its supplier commitment is December 16. Sam can ask for a new dock estimate without declaring the supplier in breach.

| Arriving December 14 | Ready | What purchasing needs to know |
| --- | ---: | --- |
| No extra packs | 117 | 70 eligible packs on hand against 120 needed |
| One pack | 118 | Snowcap Outfitters can be filled |
| Two packs | 118 | Main Street Market takes that place and prioritizes the earlier promise |
| 50 packs | 140 | The binding shortage clears under the same pick-day assumptions |

The two-pack request gives priority to Main Street Market’s December 11 commitment over Snowcap’s December 12 commitment. Both are already overdue on pick day. Fifty packs would clear the whole shortage. If the extra packs arrive on December 15, they miss the pick. Either quantity leaves 117 orders ready, with #92 and #98 both blocked.

## From a recommendation to the standup

Sam can work freely or review three decisions in order. The brief includes the reviewed purchase order, the inspection contingency and the chosen picking policy. Copy the brief or download Markdown from Action Kit. All messages stay in draft.

![Three decisions reviewed and a two-pack request in the standup draft](docs/screenshot-morning-review-0.5.0.png)

Changing a material input reopens the affected decision. In this example, Step 1 needs another check. Sam can still brief the team on the other two decisions. A previous manual draft remains available for reference. The current handoff omits the superseded instruction until the new line is reviewed. The desk asks before replacing a manual edit. Review state and draft edits live in the current page session and can be lost on reload.

![Two decisions remain reviewed after a supplier change. The current brief withholds the old PO](docs/screenshot-needs-recheck-0.5.0.png)

| December 14 policy, no extra stock | Ready | Enter | Displaced | Already overdue and displaced |
| --- | ---: | ---: | ---: | ---: |
| Promise-date baseline | 117 | 0 | 0 | 0 |
| Smaller orders first | 121 | 12 | 8 | 4 |
| Maximum count | 121 | 7 | 3 | 1 |
| Protected Promise | 120 | 5 | 2 | 0 |

Protected Promise keeps all already-covered overdue orders. Two other orders still lose coverage. Inspect the order lists before choosing. [Policy method](docs/protected-policy.md) · [Allocation evaluation](docs/evaluation.md) · [Shipment overlap](docs/chase-priorities.md)

## What the AI can check

The selected object travels with Sam’s question. In the supplier conversation recorded for the video, the first answer verified **6/6** cited records. The follow-up reused context, checked **13 figures** and verified **4/4** records. Expand the tool trace to see `rank_chase_priorities`. The coverage assumes the goods arrive in time.

![Two cropped Ask Partner answers from the same Live AI session, including the verified records and prior-turn indicator](docs/screenshot-live-ai-0.5.0.png)

The model chooses among 14 read-only domain tools, with up to six calls per answer and four model rounds. Code computes allocations, supplier rates and policy changes. Grounding compares figures, selected business claims and cited IDs with tool outputs and documented derived fields.

If the shipment slips past pick day, Ask Partner rechecks the affected orders against the new simulation. An unchanged pick list can mean both customers are still blocked. The desk checks the model’s ready and blocked lists before showing its suggested next step. Open the order records before promising shipment.

With no provider, **Ask Partner** offers deterministic tool queries. The live path can send the question and selected context to a model provider. The session store can retain questions, answers and tool context for follow-ups. The normal SQLite path reuses up to four prior turns in a 30-minute window for the same session, pick day and humidity basis. The metrics table separately records operational data such as question length, timings and token use. Use the contest data only.

![From native SCO data through the decision engine and constrained tools to the workbench](docs/architecture-ai-0.5.0.png)

## Native SCO evidence

- The server reads the official CrunchCo snapshot in the `SC` namespace. IRIS REST classes bridge to Embedded Python. The [API contract](docs/api.md) covers `GET /partner/today`, `POST /partner/artifact` and `POST /partner/ask`.
- Supplier OTD uses delivered shipments and the committed date. The KPI returns **994 / 1,667**, displayed as **59.6%** on the desk and rounded to **60** by the native scorecard. Open a supplier record to inspect its denominator.
- The synthetic humidity replay yields **88%** and one linked inspection issue. The weather service can persist observations, issues and error events. The AI and what-if tools cannot change inventory, release orders or send messages.
- Two business KPIs and two cube pivots make up a four-widget dashboard. The native check reads the dashboard definition and runs both cube queries, with axis sizes 2 and 1. SCO Community Edition has no DeepSee Web Portal here. See [native analytics](docs/native-dashboard.md) and [verification results](docs/final-validation.md).

<details>
<summary>Mobile layout</summary>

<img src="docs/screenshot-mobile-0.5.0.png" width="280" alt="Today on a 390-pixel viewport">

</details>

## Contest tasks to features

| Contest task | What the application does | Where to verify |
| --- | --- | --- |
| Supplier performance KPI | Suppliers & OTD reports on-time delivery against the supplier commitment date, with the delivered-only denominator and separate in-transit cases. | [SCO Analytics Cube](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/iris/HolidayRush/SupplierCube.cls), [KPI definition](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/iris/kpi/supplier-otd.json), [data adapter](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/rush/sco_data.py) |
| Next-expiring lot API | FEFO Lot Picker returns the in-stock lot that expires next, skips expired lots and lots inside the 21-day shipping window, and explains each excluded lot. | [Selection rules](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/rush/dispatch.py), [HTTP contract](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/docs/api.md), [boundary checks](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/scripts/verify.py) |
| Humidity alerts | Humidity & Alerts ingests NWS observations, applies the two-reading rule, links the sustained signal to one native SCO issue, and separates missing, stale and below-threshold states. | [Observation rule](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/rush/weather.py), [native issue job](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/iris/HolidayRush/WeatherJob.cls), [humidity KPI](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/iris/kpi/outdoor-humidity.json) |
| Warehouse dashboard | Monday Dispatch and Warehouse Overview summarize ready, blocked and bottlenecked orders, supplier follow-up, FEFO stock, active issues and the weather poll. The native path adds two DeepSee cubes, two SCO Business KPIs and a `HolidayRushWarehouse.dashboard` definition with KPI scorecards and cube pivots. | [IRIS REST dispatch](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/iris/HolidayRush/Dispatch.cls), [Analytics setup](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/iris/HolidayRush/Install.cls), [HTTP contract](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/docs/api.md), [the verifier](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/scripts/verify.py) |

## Working with a separate installation

The installer checks out the official CrunchCo dataset at revision `90f15b90705043aab2cd79092db925acc3604a62`. Reuse it with `python scripts/setup.py --serve --dataset .local/official-template/dataset`. The Compose volume retains imported records and issue linkage across restarts. Stop the project with `docker compose stop`.

### CSV development mode

```shell
python serve.py --dataset .local/official-template/dataset
python -m scripts.verify http://127.0.0.1:58174 --source official-csv
```

Run these commands in separate terminals. The server reports `official-csv`. This mode exercises the desk with the original CSVs. Native issue linkage, cubes and KPIs require the SCO container.

### Live weather

The default review uses an authored replay. To fetch National Weather Service observations for station KCXY in your own instance, run `python scripts/poll_weather.py --once`. For continued polling use `python scripts/poll_weather.py --interval 15`. These operations can create a persistent inspection issue if the rule is met. The UI shows the basis and observation time.

[Weather and supplier analytics](docs/native-dashboard.md) · [Reporting scope](docs/analytics.md) · [0.5.0 release notes](docs/release-notes-0.5.0.md) · [Contest requirements](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain)

## Bonus Table

A plus indicates submitted evidence. The organizers determine eligibility. Links to the released version document the features available in that build.

| Bonus Title | Proof | Added |
| --- | --- | --- |
| Build Your Own Dataset | [Authored humidity shift CSV](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/data/humidity-replay.csv) and [replay checks](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/docs/evaluation.md#authored-shift-replay). Open Humidity & Alerts → Synthetic Demo Replay. | + |
| Business Intelligence Visualization | [Power BI project, refresh and Desktop filter verification](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/bi/README.md). Verified Golden Oven Bakery at 63.7% (PO request) and 56.5% (supplier commitment), plus the overdue Ribbon & Box shipment. | + |
| Embedded Python | [IRIS REST bridge](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/iris/HolidayRush/Dispatch.cls) and [allocation logic](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/rush/dispatch.py). Run the two-minute dispatch scenario against SCO. | + |
| Docker Container Usage | [Compose configuration](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/compose.yaml) and [local setup](https://github.com/Dylan5237/holiday-rush-operations-desk#run-locally-with-sco). Check that health reports `source: sco`. | + |
| IPM Package Deployment | [`holiday-rush-sco` 0.5.0 archive](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.5.0/holiday-rush-sco-0.5.0.tgz) · [IPM guide](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/docs/ipm.md). Fresh registry and archive installs each read back all 30,938 rows. | + |
| Online Demo | [SCO demo](https://43.139.159.100/holiday-rush/) opens on Today. Start Morning Review or use Ask Partner and follow a record link. No sign-in required. | + |
| Implement an InterSystems Community Idea | [DPI-I-772](https://ideas.intersystems.com/ideas/DPI-I-772). Open Humidity & Alerts → Weather Poll Reliability to see error types and counts from the [IRIS Production business service](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.5.0/iris/HolidayRush/WeatherService.cls). | + |
| Find a Bug in Supply Chain Orchestrator | | |
| Complete the Survey | [Official SCO contest survey](https://forms.cloud.microsoft/r/AGuRKF5Jpn) completed and submitted on December 9, 2026. | + |
| First Article on Developer Community | [From Data to Decisions](https://community.intersystems.com/post/data-decisions-ai-native-supply-chain-operations-desk-intersystems-sco) · [中文版](https://cn.community.intersystems.com/node/591493). Business walkthrough and allocation trade-offs. | + |
| Second Article on Developer Community | [Beyond Q&A](https://community.intersystems.com/post/beyond-qa-building-tool-calling-supply-chain-decision-agent-intersystems-sco). Tool calls, bounded context and evidence checks. | + |
| Video | [0.5.0 walkthrough](https://www.youtube.com/watch?v=sep1cCbBQwA) (4:01, English narration, English and Simplified Chinese subtitles). Morning Review, two live supplier questions, a changed shipment and the native SCO records. | + |

## License

The application source is available under the [MIT License](LICENSE). The official CrunchCo dataset, gateway configuration and SCO Community Edition image are distributed separately.
