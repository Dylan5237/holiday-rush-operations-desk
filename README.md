# Holiday Rush Operations Desk

**TL;DR** — Holiday Rush Operations Desk helps Sam decide which orders to pack or pause after a batch hold, and which overdue shipment to chase. Read-only SCO simulations show which orders switch lots, become ready or leave the ready queue. Try the [SCO-backed online demo](https://43.139.159.100/holiday-rush/), watch the [application walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/latest/download/Holiday-Rush-Judge-Walkthrough.mp4) or follow [the local setup](#run-locally-with-sco).

## Run locally with SCO

From the repository root, use Python 3.10+, Git, Docker Compose v2 and a running Docker engine with access to the InterSystems container registry. The installer downloads the pinned official data and gateway configuration, pulls missing images and imports the snapshot into an isolated SCO Community Edition `2026.1-1.7.3` container. The gateway and the review UI bind to loopback.

```shell
python scripts/setup.py --serve
```

Setup prints `HOLIDAY_RUSH_INSTALL_OK`. Open [http://127.0.0.1:58174](http://127.0.0.1:58174). The snapshot and synthetic weather demonstration run without API keys. In another terminal, run the verification command from the same repository:

```shell
python scripts/verify.py http://127.0.0.1:58174 --source sco --native
```

The script verifies dispatch, batch holds, FEFO, supplier delivery, humidity, warehouse overview and weather poll statistics through HTTP. The native checks also read SCO KPIs, the original lot quantity and IRIS Production errors, replay the synthetic humidity event twice, and check that SCO still holds one inspection issue for the fixture.

Use `python scripts/setup.py --serve --dataset <path-to-pinned-dataset>` to reuse a local checkout of revision `90f15b90705043aab2cd79092db925acc3604a62`. The Compose volume keeps the imported snapshot and inspection event linkage on restart. The command `docker compose stop` stops only the contest project and retains its data.

For separate terminals, run `python scripts/setup.py` followed by `python serve.py --sco-url http://127.0.0.1:58173`.

## Two-minute review path

1. **See what a batch hold changes.** Select **Run Lot Hold Demo** from the [online demo](https://43.139.159.100/holiday-rush/) or the local workbench. Holding a batch of 50 gingerbread units lowers ready orders from 117 to 116. Expand the results to see the shortage on order rank 139 and the 41 orders that can switch lots. Use **FEFO Lot Picker** to try another lot.
2. **Decide which shipment to chase.** Return to **Monday Dispatch**. The December 11 ERP snapshot supports 117 of 140 orders for December 14. Open order `de9a5575…`, which is missing two candy-cane packs. On shipment `190f9f52…`, select **Use in Read-Only Sim**. Its 150 packs are still listed as shipped after the ETA. **Copy Chase Brief** provides shipment and purchase order references for verification.
3. **See which orders trade places.** Under **Options & Dates**, keep December 14 as the assumed available date and January 14 as the expiry. Select **vs. Previous Step**, then try quantities 1 and 2. Both plans pack 118 orders. Rank 92 enters the ready queue and rank 98 leaves it.

For more review cases, compare the eligible PART004 lots for December 11 and 14 in **FEFO Lot Picker**. **Suppliers & OTD** reports 994 of 1,667 delivered shipments on time against the supplier commitment date.

In **Humidity & Alerts**, select **Synthetic Demo Replay** to see two hourly observations at or above 85% RH and the linked native SCO inspection issue. Open **Weather Poll Reliability** to see four controlled IRIS Production polls, including two missing-input failures and one stale-input failure. The live panel shows the last 24 hours and the last successful poll.

## Where to verify the implementation

| Feature | Evidence |
| --- | --- |
| Promise-date allocation, receipt impact and batch holds | [Allocation and lot trace](rush/dispatch.py), plus order swaps, batch changes and unchanged native inventory in [the verifier](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/scripts/verify.py) |
| Official data and supplier KPI | [Native SCO data adapter](rush/sco_data.py), [SCO Analytics Cube](iris/HolidayRush/SupplierCube.cls), and [KPI definition](iris/kpi/supplier-otd.json) |
| Outdoor humidity and inspection | [Hourly observation rule](rush/weather.py), [native issue job](iris/HolidayRush/WeatherJob.cls), and [humidity KPI definition](iris/kpi/outdoor-humidity.json) |
| Community Idea DPI-I-772 | [Production business service](iris/HolidayRush/WeatherService.cls), [event aggregation](rush/weather_production.py), and [Community Opportunity](https://ideas.intersystems.com/ideas/DPI-I-772) |
| Same-origin application | [IRIS REST dispatch](iris/HolidayRush/Dispatch.cls) and [HTTP contract](docs/api.md) |

[Evaluation](docs/evaluation.md) compares promise-date and smaller-orders-first allocation on equal inputs and provides replay cases with expected outcomes.

[Power BI supplier follow-up](bi/README.md) connects a Desktop report to the same SCO shipment data, with filters for supplier, date basis and exceptions. [IPM component installation](docs/ipm.md) covers a local package load in the SCO `SC` namespace.

## Live weather

The review setup uses an independent synthetic replay. To ingest observations from NWS station KCXY, run one poll or keep the poller running in a separate terminal. It creates a native SCO inspection issue when the live rule qualifies. The UI displays the source and observation timestamps.

```shell
python scripts/poll_weather.py --once
python scripts/poll_weather.py --interval 15
```

## Offline development

```powershell
python serve.py --dataset <path-to-pinned-dataset>
python scripts/verify.py http://127.0.0.1:58174 --source official-csv
```

Offline development runs the same allocation, KPI calculation, selection and API contract against the original public CSVs. The server reports `official-csv` as the data source. A linked SCO issue is verified through the container-backed run.

[HTTP contract](docs/api.md) · [Official task and submission rules](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain)

## Bonus Table

| Bonus Title | Proof | Added |
| --- | --- | --- |
| Build Your Own Dataset | [Authored humidity shift CSV](data/humidity-replay.csv) and [replay checks](docs/evaluation.md#authored-shift-replay). Open Humidity & Alerts → Synthetic Demo Replay. | + |
| Business Intelligence Visualization | [Power BI project and refresh instructions](bi/README.md) | |
| Embedded Python | [IRIS REST bridge](iris/HolidayRush/Dispatch.cls) and [allocation logic](rush/dispatch.py). Run the two-minute dispatch scenario against SCO. | + |
| Docker Container Usage | [Compose configuration](compose.yaml) and [reviewer setup](#run-locally-with-sco). Verify that the API reports source `sco`. | + |
| IPM Package Deployment | [Local package verification](docs/ipm.md) | |
| Online Demo | [SCO-backed online demo](https://43.139.159.100/holiday-rush/). Open the workbench in a browser and follow the two-minute review path. Demo access requires no sign-in. | + |
| Implement an InterSystems Community Idea | [DPI-I-772](https://ideas.intersystems.com/ideas/DPI-I-772). Open Humidity & Alerts → Weather Poll Reliability to see error types and counts from the [IRIS Production business service](iris/HolidayRush/WeatherService.cls). | + |
| Find a Bug in Supply Chain Orchestrator | | |
| Complete the Survey | | |
| First Article on Developer Community | | |
| Second Article on Developer Community | | |
| Video | [Application walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/latest/download/Holiday-Rush-Judge-Walkthrough.mp4). Follow Sam from the blocked order to the overdue receipt and see which orders trade places. | + |

## License

The application source is available under the [MIT License](LICENSE). Setup retrieves the official CrunchCo snapshot and gateway configuration from the pinned upstream repositories and uses the separately distributed InterSystems SCO Community Edition image.
