# Holiday Rush AI Operations Desk

**TL;DR** — On Monday morning, Sam has 140 orders due and can fill 117. The other 23 need the same ingredient. Start in **Warehouse Overview** to see who is waiting, which supplier to call and what to inspect. **Open joint plan** shows what happens if the shipment arrives and quality control holds a second ingredient. All four contest tasks and the planner work locally without an AI key.

[Open the live SCO demo](https://43.139.159.100/holiday-rush/) · [Watch the v0.6.0 demo · Which orders can we fill?](https://www.youtube.com/watch?v=w3Rcw6BL3_g) · [Download v0.6.0](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.6.0) · [Open Exchange](https://openexchange.intersystems.com/package/Holiday-Rush-AI-Operations-Desk-1)

![Monday morning in Warehouse Overview. The shipment, blocked customers, inspection, shelf life and supplier performance are visible together.](https://raw.githubusercontent.com/Dylan5237/holiday-rush-operations-desk/v0.6.0/docs/warehouse-0.6.0.png)

## Four contest tasks to try

Keep the December 11 ERP snapshot, December 14 pick day and **Synthetic replay**. Warehouse Overview opens first. See [native SCO evidence](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/native-dashboard.md) for the underlying objects and checks.

| Task | What Sam can verify | Implementation |
| --- | --- | --- |
| Supplier performance | In **Suppliers & OTD**, 994 of 1,667 delivered shipments met their supplier commitment (59.6%). Track the 110 still in transit separately. Switch to the PO request date to compare. | [Analytics Cube](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/HolidayRush/SupplierCube.cls) and [Business KPI](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/kpi/supplier-otd.json) |
| Next lot to expire | Open **Gingerbread lots** or [call the FEFO REST API](https://43.139.159.100/holiday-rush/api/holiday-rush/inventory/fefo?itemId=PART004&pickDay=2026-12-14). The 93 units expiring January 4 have exactly 21 days left. Pick the 50 expiring January 14. | [SCO inventory](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/rush/sco_data.py), [IRIS REST](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/HolidayRush/Dispatch.cls) and [lot rules](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/rush/dispatch.py) |
| Humidity alerts | In **Humidity & Alerts**, 86% then 88% outdoor humidity triggers an inspection. Check indoor conditions and the lot before deciding on a hold. The replay and live weather have separate histories. | [Business Service in the SCO Production](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/HolidayRush/WeatherService.cls), [humidity KPI](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/kpi/outdoor-humidity.json) and [Issue API integration](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/HolidayRush/WeatherJob.cls) |
| Warehouse dashboard | **Warehouse Overview** links the earliest blocked orders to stock, shipments and quality checks. Choose **Verify in SCO**. The native dashboard has two KPI cards and two cube pivots. This CE image has no DeepSee Web Portal. | [Dashboard definition and MDX checks](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/HolidayRush/Install.cls) and [operating view](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/web/views/overview.js) |

## One call and one inspection

1. **Review delivery**. Ask Cocoa Ridge Chocolatiers for **50** eligible Candy Canes from the 440 in transit. If they arrive by December 14, all 140 orders could be filled before any hold.
2. Back in **Warehouse Overview**, choose **Open joint plan**. A conditional hold on the gingerbread lot leaves **131** ready. Open **Lost after hold** to see the nine orders affected. Adding the two separate effects predicts 139 ready. Reallocating every component together gives 131.
3. Set a goal of **135**. Protecting all 82 previously covered overdue promises caps coverage at 134 with no extra stock. Ask Golden Oven Bakery whether **one** eligible unit can arrive three days early. This plan retains 130 orders, adds five and displaces #113 Main Street Market.
4. Choose **Keep the current orders**. Retaining all 131 and reaching 135 takes **four** extra units. Reaching 140 takes **19**. Check each order list before choosing **Use in standup**.

![Joint plan comparing the order lists, minimum additional quantity and affected customers](https://raw.githubusercontent.com/Dylan5237/holiday-rush-operations-desk/v0.6.0/docs/joint-0.6.0.png)

**Today → Start Morning Review** walks through purchasing, inspection and the picking policy. **Action Kit** prepares drafts. Change the shipment and the old instruction drops out of the current brief. **Ask Partner** can explain a plan using read-only tools. Without a provider, use the built-in queries. The desk never sends a message, books a receipt or places a stock hold.

On an enabled HTTPS site, **SCO review → Run in SCO** requests a native Scenario Analysis. Confirming a validated plan records a handover for the next shift. The inspection stays open. Keep one-use codes private. See [joint planning](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/joint-planning.md), [shift handover](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/handover.md) and [the review workflow](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/today-workspace.md).

## Run locally with SCO

Start from a clean checkout of v0.6.0. Install Python 3.10+, Git and Docker with Compose v2. Docker needs access to the InterSystems container registry. From the repository root run

```shell
python scripts/setup.py --serve
```

Setup fetches the pinned CrunchCo dataset and gateway configuration, starts SCO Community Edition `2026.1-1.7.3` and imports 30,938 rows. Wait for `HOLIDAY_RUSH_INSTALL_OK` and the web server. Open [the local desk](http://127.0.0.1:58174/) and look for **Live SCO**. The gateway listens on loopback at port 58173. In a second terminal in the same folder run

```shell
python -m scripts.verify http://127.0.0.1:58174 --source sco --native
python -m scripts.verify_joint --origin http://127.0.0.1:58174
python -m unittest discover -s tests -q
```

The native check repeats the inspection replay in this local instance. The solver check compares order identities as well as totals. For an independent cross-check, install SciPy with HiGHS and add `--oracle` to the joint check. The default installation keeps the planner read-only. [Enable the isolated HTTPS exercise](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/handover.md) only to test native reviews and handover. Stop the default project with `docker compose stop`. No model key, IPM installation or access to the hosted demo is required.

To check an external observation in your own SCO instance, run `python scripts/poll_weather.py --once`. The custom service requests data from the US National Weather Service for station KCXY and can create an inspection issue. Setup uses the replay by default.

### Install the backend with IPM

For an archive install in a separate, fresh SCO instance, [download holiday-rush-sco 0.6.0](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.6.0/holiday-rush-sco-0.6.0.tgz). With IPM enabled in `SC`, use a path visible to IRIS.

```objectscript
zpm "load /path/to/holiday-rush-sco-0.6.0.tgz"
zpm "list holiday-rush-sco"
```

Confirm `0.6.0`. Follow the [IPM guide](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/ipm.md) to initialize data, analytics, REST and the Production. Serve the UI from the matching source. Community registry availability depends on Open Exchange approval.

[What changed](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/release-notes-0.6.0.md) · [Verification](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/final-validation.md) · [API](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/api.md) · [Reporting scope](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/analytics.md) · [Contest](https://community.intersystems.com/post/intersystems-programming-contest-holiday-rush-supply-chain)

### Development with the pinned CSV files

After setup has fetched the official files, run `python serve.py --dataset .local/official-template/dataset` on a free workbench port. In another terminal run `python -m scripts.verify http://127.0.0.1:58174 --source official-csv`. This mode lacks the native issue, KPIs and cube checks. The [SCO installation](#run-locally-with-sco) is the contest path.

## Bonus Table

A plus indicates submitted evidence. The organizers determine eligibility. Links to the released version document the features available in that build.

| Bonus Title | Proof | Added |
| --- | --- | --- |
| Build Your Own Dataset | [Authored humidity shift CSV](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/data/humidity-replay.csv) and [replay checks](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/evaluation.md#authored-shift-replay). Open Humidity & Alerts → Synthetic Demo Replay. | + |
| Business Intelligence Visualization | [Power BI project, refresh and Desktop filter verification](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/bi/README.md). Verified Golden Oven Bakery at 63.7% (PO request) and 56.5% (supplier commitment), plus the overdue Ribbon & Box shipment. | + |
| Embedded Python | [IRIS REST bridge](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/HolidayRush/Dispatch.cls) and [allocation logic](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/rush/dispatch.py). Open the joint plan and compare the order lists. | + |
| Docker Container Usage | [Compose configuration](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/compose.yaml) and [local setup](https://github.com/Dylan5237/holiday-rush-operations-desk#run-locally-with-sco). Check that health reports `source: sco`. | + |
| IPM Package Deployment | [`holiday-rush-sco` 0.6.0 archive](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.6.0/holiday-rush-sco-0.6.0.tgz) · [IPM guide](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/ipm.md). Load the archive in SC and verify all 30,938 rows. | + |
| Online Demo | [SCO demo](https://43.139.159.100/holiday-rush/) opens on Warehouse Overview. Follow a blocked order or choose Open joint plan. No sign-in required. | + |
| Implement an InterSystems Community Idea | [DPI-I-772](https://ideas.intersystems.com/ideas/DPI-I-772). Open Humidity & Alerts → Weather Poll Reliability to see error types and counts from the [IRIS Production business service](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/iris/HolidayRush/WeatherService.cls). | + |
| Find a Bug in Supply Chain Orchestrator | | |
| Complete the Survey | [Official SCO contest survey](https://forms.cloud.microsoft/r/AGuRKF5Jpn) completed and submitted on December 9, 2026. | + |
| First Article on Developer Community | [From Data to Decisions](https://community.intersystems.com/post/data-decisions-ai-native-supply-chain-operations-desk-intersystems-sco) · [中文版](https://cn.community.intersystems.com/node/591493). Business walkthrough and allocation trade-offs. | + |
| Second Article on Developer Community | [Beyond Q&A](https://community.intersystems.com/post/beyond-qa-building-tool-calling-supply-chain-decision-agent-intersystems-sco). Tool calls, bounded context and evidence checks. | + |
| Video | [Which orders can we fill?](https://www.youtube.com/watch?v=w3Rcw6BL3_g) (v0.6.0, under four minutes, English narration and captions). Follow the four contest tasks in the public demo, compare customer commitments at 2:12 and ask for the minimum delivery at 2:49. | + |

## License

The application source is available under the [MIT License](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/LICENSE). The official CrunchCo dataset, gateway configuration and SCO Community Edition image are distributed separately.
