# Holiday Rush Operations Desk

**TL;DR** — Holiday Rush Operations Desk helps Sam find the inbound shipment behind a blocked gift-basket order and try a qualified receipt without changing SCO stock. It shows the orders that enter or leave the ready queue, alongside supplier on-time delivery, first-expiring eligible lots and outdoor humidity inspections. Watch the [two-minute walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.1.0/Holiday-Rush-Judge-Walkthrough.mp4) or follow [the local setup](#run-locally-with-sco).

## Run locally with SCO

From the repository root, use Python 3.10+, Git, Docker Compose v2 and a running Docker engine with access to the InterSystems container registry. The installer downloads the pinned official data and gateway configuration, pulls missing images and imports the snapshot into an isolated SCO Community Edition `2026.1-1.7.3` container. The gateway and the review UI bind to loopback.

```shell
python scripts/setup.py
python serve.py --sco-url http://127.0.0.1:58173
```

Setup prints `HOLIDAY_RUSH_INSTALL_OK`. Open [http://127.0.0.1:58174](http://127.0.0.1:58174). The snapshot and synthetic weather demonstration run without API keys. In another terminal, run the verification command from the same repository:

```shell
python scripts/verify.py http://127.0.0.1:58174 --source sco --native
```

The script verifies dispatch, FEFO, supplier delivery, humidity and warehouse overview through HTTP. It also reads both native SCO KPIs, replays the synthetic humidity event twice, and checks that SCO still holds one inspection issue for the fixture.

Use `scripts/setup.py --dataset <path-to-pinned-dataset>` to reuse a local checkout of revision `90f15b90705043aab2cd79092db925acc3604a62`. The Compose volume keeps the imported snapshot and inspection event linkage on restart. The command `docker compose stop` stops only the contest project and retains its data.

## Two-minute review path

1. **Find the shortage.** Open Monday Dispatch. The ERP snapshot is December 11, 2026, the planning day is December 14, and 117 of 140 orders can be packed. Open order `de9a5575…`, which is missing two candy-cane packs.
2. **Decide what to verify.** In the order panel, select **Use in Read-Only Sim** on shipment `190f9f52…`. It lists 150 packs as shipped and its ETA has passed. Use **Copy Chase Brief** to give the carrier or supplier the shipment and purchase order references.
3. **Compare order impact.** Keep the assumed date available December 14 and expiry January 14. Select **Compare vs. Previous Step**, then enter 1 and 2 in the quantity field. Both plans pack 118 orders. The earlier order enters the ready queue and the page identifies the later order that leaves it.
4. **Check the other warehouse decisions.** FEFO Lot Picker shows different eligible PART004 lots on December 11 and 14. Suppliers & OTD shows 994 of 1,667 delivered shipments on time against the supplier commitment date.
5. **Check the inspection.** In Humidity & Alerts choose **Synthetic Demo Replay**. Two hourly observations at or above 85% RH trigger one native SCO inspection issue. The page labels the observations as outdoor humidity and shows the issue ID.

## Where to verify the implementation

| Feature | Evidence |
| --- | --- |
| Promise-date allocation and receipt impact | [Allocation and lot trace](rush/dispatch.py), plus the zero-net-change and 21-day assertions in [the verifier](scripts/verify.py) |
| Official data and supplier KPI | [Native SCO data adapter](rush/sco_data.py), [SCO Analytics Cube](iris/HolidayRush/SupplierCube.cls), and [KPI definition](iris/kpi/supplier-otd.json) |
| Outdoor humidity and inspection | [Hourly observation rule](rush/weather.py), [native issue job](iris/HolidayRush/WeatherJob.cls), and [humidity KPI definition](iris/kpi/outdoor-humidity.json) |
| Same-origin application | [IRIS REST dispatch](iris/HolidayRush/Dispatch.cls) and [HTTP contract](docs/api.md) |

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

| Technology bonus | Evidence | How to verify |
| --- | --- | --- |
| Embedded Python | [IRIS REST bridge](iris/HolidayRush/Dispatch.cls) and [allocation logic](rush/dispatch.py) | Run the two-minute dispatch scenario or `scripts/verify.py` against the SCO-backed app. |
| Docker Container Usage | [Compose configuration](compose.yaml) and [installer](scripts/setup.py) | Follow [the reviewer setup](#run-locally-with-sco) and verify that the API reports source `sco`. |
| Video | [1 minute 48 second application walkthrough](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.1.0/Holiday-Rush-Judge-Walkthrough.mp4) | Follow Sam from the blocked order to the overdue receipt and see the order swap in the working application. |

## License

The application source is available under the [MIT License](LICENSE). Setup retrieves the official CrunchCo snapshot and gateway configuration from the pinned upstream repositories and uses the separately distributed InterSystems SCO Community Edition image.
