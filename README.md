<p align="center">
  <img src="https://github.com/Dylan5237/holiday-rush-operations-desk/raw/main/docs/logo.png" width="112" alt="Holiday Rush Operations Desk icon">
</p>

# Holiday Rush Operations Desk

**TL;DR** — Holiday Rush Operations Desk helps Sam decide which orders to pack or pause after a batch hold, and which overdue shipment to chase. The default **AI Briefing** turns the pinned SCO snapshot into a Monday-morning decision brief; **Ask the desk** plans over read-only tools while the deterministic engine computes every number. Read-only SCO simulations show which orders switch lots, become ready or leave the ready queue. Try the [SCO-backed online demo](https://43.139.159.100/holiday-rush/), watch the [application walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.3.0/Holiday-Rush-AI-Walkthrough.mp4) or follow [the local setup](#run-locally-with-sco).

![AI Briefing: live model headline, metrics, chase actions and policy comparison over the pinned SCO snapshot](https://github.com/Dylan5237/holiday-rush-operations-desk/raw/main/docs/screenshot-brief.png)

## AI decision layer

The **AI Briefing** tab is the default landing view. A live model plans and explains; the deterministic Holiday Rush engine computes every number through 14 read-only tools. The model cannot write to SCO, run SQL, or invent inventory. Sam makes the decision.

- **Brief**: 23 blocked orders, the binding Candy Canes shortage, three past-ETA chase lines, and a policy comparison. Promise-date keeps 117 orders ready. Smaller-orders-first reaches 121 but displaces 8, including 4 overdue promises. The precomputed maximum reaches 121 with 3 displaced and 1 overdue. The brief explains the trade-off instead of hiding it.
- **Ask the desk**: tool-calling questions over orders, receipts, lots, suppliers, humidity and policies. Answers carry record links that are marked verified only when they match a tool result, plus a read-only tool trace.
- **Graceful fallback**: without a model key the same brief is rendered deterministically, and recorded answers replay canonical live responses. Every workbench tab remains fully usable.
- **Server-side only**: the API key lives in a server file (mode 600) or an environment variable, never in the browser, repository or logs. Per-IP limits are a 2-second interval and 30 requests per hour, with a 2M daily token budget. Questions are capped at 500 characters; each answer uses at most 4 rounds and 6 read-only tool calls.

![Ask the desk: live answer with verified record chips and a read-only tool trace](https://github.com/Dylan5237/holiday-rush-operations-desk/raw/main/docs/screenshot-ask.png)

The custom agent was chosen after checking the SCO Community Edition image. The image contains `SC.Core.AI.*` and `/api/SC/scai/v1`, but the shipped assistant does not expose custom tool or agent registration and requires Azure bring-your-own-license. The application therefore keeps the deterministic SCO capabilities and adds its own guarded tool layer.

![AI decision layer: browser, IRIS/SCO dispatch, AgentService, 14 read-only tools, DeepSeek API, deterministic engine and guardrails](https://github.com/Dylan5237/holiday-rush-operations-desk/raw/main/docs/architecture-ai.png)

## What the evidence says

On the pinned December 11 snapshot, the promise-date policy packs **117 of 140** orders for December 14. A smaller-orders-first policy packs **121**, but 12 orders enter the ready queue and 8 already-ready orders leave it; across the 16 pick-day and receipt combinations, 12 change the ready set. The application keeps the promise-date policy and shows both the entered and displaced orders. [Evaluation](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/evaluation.md) describes the comparison and its limits.

![Monday Dispatch: 117 of 140 orders ready, with the blocked order and minimum qualified receipt panel open](https://github.com/Dylan5237/holiday-rush-operations-desk/raw/main/docs/screenshot-dispatch.png)

## Run locally with SCO

From the repository root, use Python 3.10+, Git, Docker Compose v2 and a running Docker engine with access to the InterSystems container registry. The installer downloads the pinned official data and gateway configuration, pulls missing images and imports the snapshot into an isolated SCO Community Edition `2026.1-1.7.3` container. The gateway and the review UI bind to loopback.

```shell
python scripts/setup.py --serve
```

Setup prints `HOLIDAY_RUSH_INSTALL_OK`. Open [http://127.0.0.1:58174](http://127.0.0.1:58174). The snapshot and synthetic weather demonstration run without API keys. In another terminal, run the verification command from the same repository:

```shell
python -m scripts.verify http://127.0.0.1:58174 --source sco --native --agent
```

The script verifies dispatch, batch holds, FEFO, supplier delivery, humidity, warehouse overview and weather poll statistics through HTTP. With `--agent` it also checks the brief, a recorded or live tool-calling answer, and input validation. The native checks also read SCO KPIs, the original lot quantity and IRIS Production errors, replay the synthetic humidity event twice, and check that SCO still holds one inspection issue for the fixture.

The installer clones the pinned dataset into `.local/official-template/dataset`. To reuse an existing checkout of revision `90f15b90705043aab2cd79092db925acc3604a62`, pass that path:

```shell
python scripts/setup.py --serve --dataset .local/official-template/dataset
```

The Compose volume keeps the imported snapshot and inspection event linkage on restart. The command `docker compose stop` stops only the contest project and retains its data.

For separate terminals, run `python scripts/setup.py` followed by `python serve.py --sco-url http://127.0.0.1:58173`.

## Two-minute review path

1. **Read the Monday brief.** Open the [online demo](https://43.139.159.100/holiday-rush/) or the local workbench. **AI Briefing** is the default tab. It names the 23 blocked orders, the Candy Canes shortage and the three past-ETA lines to chase, then compares the promise-date, smaller-orders-first and maximum policies. The badge shows whether the answer is live, recorded or deterministic.
2. **Ask why.** Select **Ask the desk** and choose a suggested question, or type your own. The answer names the supplier and the records behind it. Select a verified order, supplier, item or shipment chip to open the corresponding workbench view. Expand **Read-only tool trace** to see which deterministic tools were called.
3. **See what a batch hold changes.** Select **Run Lot Hold Demo** from the [online demo](https://43.139.159.100/holiday-rush/) or the local workbench. Holding a batch of 50 gingerbread units lowers ready orders from 117 to 116. Expand the results to see the shortage on order rank 139 and the 41 orders that can switch lots. Use **FEFO Lot Picker** to try another lot.

   ![Lot Hold Demo: ready orders fall from 117 to 116, 41 orders are reassigned and one is blocked](https://github.com/Dylan5237/holiday-rush-operations-desk/raw/main/docs/screenshot-lot-hold.png)

4. **Decide which shipment to chase.** Return to **Monday Dispatch**. The December 11 ERP snapshot supports 117 of 140 orders for December 14. Open order `de9a5575…`, which is missing two candy-cane packs. On shipment `190f9f52…`, select **Use in Read-Only Sim**. Its 150 packs are still listed as shipped after the ETA. **Copy Chase Brief** provides shipment and purchase order references for verification.
5. **See which orders trade places.** Under **Options & Dates**, keep December 14 as the assumed available date and January 14 as the expiry. Select **vs. Previous Step**, then try quantities 1 and 2. Both plans pack 118 orders. Rank 92 enters the ready queue and rank 98 leaves it.

For more review cases, compare the eligible PART004 lots for December 11 and 14 in **FEFO Lot Picker**. **Suppliers & OTD** reports 994 of 1,667 delivered shipments on time against the supplier commitment date.

In **Humidity & Alerts**, select **Synthetic Demo Replay** to see two hourly observations at or above 85% RH and the linked native SCO inspection issue. Open **Weather Poll Reliability** to see four controlled IRIS Production polls, including two missing-input failures and one stale-input failure. The live panel shows the last 24 hours and the last successful poll.

The same path works at 390px; the tab bar scrolls horizontally. <img src="https://github.com/Dylan5237/holiday-rush-operations-desk/raw/main/docs/screenshot-mobile.png" width="260" alt="Holiday Rush Operations Desk on a 390px mobile viewport">

## Contest tasks to features

| Contest task | What the application does | Where to verify |
| --- | --- | --- |
| Supplier performance KPI | Suppliers & OTD reports on-time delivery against the supplier commitment date, with the delivered-only denominator and separate in-transit cases. | [SCO Analytics Cube](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/SupplierCube.cls), [KPI definition](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/kpi/supplier-otd.json), [data adapter](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/sco_data.py) |
| Next-expiring lot API | FEFO Lot Picker returns the in-stock lot that expires next, skips expired lots and lots inside the 21-day shipping window, and explains each excluded lot. | [Selection rules](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/dispatch.py), [HTTP contract](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/api.md), [boundary checks](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/scripts/verify.py) |
| Humidity alerts | Humidity & Alerts ingests NWS observations, applies the two-reading rule, links the sustained signal to one native SCO issue, and separates missing, stale and below-threshold states. | [Observation rule](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/weather.py), [native issue job](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/WeatherJob.cls), [humidity KPI](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/kpi/outdoor-humidity.json) |
| Warehouse dashboard | Monday Dispatch and Warehouse Overview summarize ready, blocked and bottlenecked orders, supplier follow-up, FEFO stock, active issues and the weather poll. | [IRIS REST dispatch](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/Dispatch.cls), [HTTP contract](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/api.md), [the verifier](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/scripts/verify.py) |

## Why this is different

- **The AI layer is not a chat toy.** The model never computes stock, allocation or policy outcomes. It chooses among 14 read-only tools, then explains the deterministic result with verified record links. A failed model call falls back to the same deterministic brief instead of an empty screen.
- **The lot hold changes the queue, not just a count.** Freezing a quality batch recomputes allocation for every active order and names the blocked, reassigned and newly ready orders. The simulation leaves native SCO stock unchanged.
- **The receipt check solves for the minimum qualified quantity.** It finds the smallest usable receipt for a target order, then shows which orders enter and leave the ready queue at that quantity.
- **Three clocks stay separate.** The frozen ERP snapshot, the scenario pick day and the weather replay clock are labeled independently, so a result can be traced back to its inputs.
- **Weather Poll Reliability reads the IRIS Production event log.** It reports poll totals and failure types, not only an alert or an issue.

## Where to verify the implementation

| Feature | Evidence |
| --- | --- |
| AI brief, tool-calling answers and guardrails | [Read-only tool layer](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/tools.py), [agent loop and key handling](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/agent.py), and `python -m scripts.verify http://127.0.0.1:58174 --source sco --agent` |
| Promise-date allocation, receipt impact and batch holds | [Allocation and lot trace](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/dispatch.py), plus order swaps, batch changes and unchanged native inventory in [the verifier](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/scripts/verify.py) |
| Official data and supplier KPI | [Native SCO data adapter](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/sco_data.py), [SCO Analytics Cube](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/SupplierCube.cls), and [KPI definition](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/kpi/supplier-otd.json) |
| Outdoor humidity and inspection | [Hourly observation rule](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/weather.py), [native issue job](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/WeatherJob.cls), and [humidity KPI definition](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/kpi/outdoor-humidity.json) |
| Community Idea DPI-I-772 | [Production business service](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/WeatherService.cls), [event aggregation](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/weather_production.py), and [Community Opportunity](https://ideas.intersystems.com/ideas/DPI-I-772) |
| Same-origin application | [IRIS REST dispatch](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/Dispatch.cls) and [HTTP contract](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/api.md) |

[Evaluation](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/evaluation.md) compares promise-date and smaller-orders-first allocation on equal inputs and provides replay cases with expected outcomes.

[Power BI supplier follow-up](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/bi/README.md) connects a Desktop report to the same SCO shipment data, with filters for supplier, date basis and exceptions. [IPM component installation](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/ipm.md) covers the public registry package and the SCO `SC` namespace.

## Live weather

The review setup uses an independent synthetic replay. To ingest observations from NWS station KCXY, run one poll or keep the poller running in a separate terminal. It creates a native SCO inspection issue when the live rule qualifies. The UI displays the source and observation timestamps.

```shell
python scripts/poll_weather.py --once
python scripts/poll_weather.py --interval 15
```

## Offline development

```powershell
python serve.py --dataset .local/official-template/dataset
python -m scripts.verify http://127.0.0.1:58174 --source official-csv --agent
```

Offline development runs the same allocation, KPI calculation, selection and API contract against the original public CSVs. The server reports `official-csv` as the data source. A linked SCO issue is verified through the container-backed run.

[HTTP contract](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/api.md) · [Official task and submission rules](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain)

## Bonus Table

| Bonus Title | Proof | Added |
| --- | --- | --- |
| Build Your Own Dataset | [Authored humidity shift CSV](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/data/humidity-replay.csv) and [replay checks](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/evaluation.md#authored-shift-replay). Open Humidity & Alerts → Synthetic Demo Replay. | + |
| Business Intelligence Visualization | [Power BI project and refresh instructions](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/bi/README.md) | |
| Embedded Python | [IRIS REST bridge](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/Dispatch.cls) and [allocation logic](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/rush/dispatch.py). Run the two-minute dispatch scenario against SCO. | + |
| Docker Container Usage | [Compose configuration](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/compose.yaml) and [reviewer setup](#run-locally-with-sco). Verify that the API reports source `sco`. | + |
| IPM Package Deployment | [holiday-rush-sco 0.3.0 archive](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.3.0/holiday-rush-sco-0.3.0.tgz) installs in a clean SCO container (`zpm "load ..."` → 0.3.0, Compile/Activate SUCCESS) and the `--agent` verifier passes. Registry installation: `zpm "install holiday-rush-sco"`; see [IPM instructions](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/docs/ipm.md). | + |
| Online Demo | [SCO-backed online demo](https://43.139.159.100/holiday-rush/). Open the AI Briefing, ask the desk a question, then follow the two-minute review path. Demo access requires no sign-in. | + |
| Implement an InterSystems Community Idea | [DPI-I-772](https://ideas.intersystems.com/ideas/DPI-I-772). Open Humidity & Alerts → Weather Poll Reliability to see error types and counts from the [IRIS Production business service](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/iris/HolidayRush/WeatherService.cls). | + |
| Find a Bug in Supply Chain Orchestrator | | |
| Complete the Survey | | |
| First Article on Developer Community | [What a quality hold does to Monday's ready queue in SCO](https://community.intersystems.com/post/what-quality-hold-does-mondays-ready-queue-sco). Published December 8, 2026. | + |
| Second Article on Developer Community | [Chinese translation: 质检扣下一批姜饼后，41 张订单改配](https://cn.community.intersystems.com/node/591493). Published December 8, 2026; the Chinese site is reviewing it. | + |
| Video | [Application walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.3.0/Holiday-Rush-AI-Walkthrough.mp4). See the live AI brief, a tool-calling answer, and the read-only SCO workbench. | + |

## License

The application source is available under the [MIT License](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.3.0/LICENSE). Setup retrieves the official CrunchCo snapshot and gateway configuration from the pinned upstream repositories and uses the separately distributed InterSystems SCO Community Edition image.
