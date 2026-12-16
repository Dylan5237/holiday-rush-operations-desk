# Native SCO analytics and dashboard evidence

Start in **Warehouse Overview** and choose **Verify in SCO**. The workbench reads operational APIs. The separate native dashboard is verified by opening its definition and executing its data sources in SCO Community Edition `2026.1-1.7.3`. This image has no DeepSee Web Portal at `/csp/sys/bi`.

## Data integration and issue management

[HolidayRush.WeatherService](../iris/HolidayRush/WeatherService.cls) extends `Ens.BusinessService`. Setup registers and enables `HolidayRushWeatherPoll` in the running SCO default interoperability production (`SC.Core.BP.SCDefaultProduction`). Its pool size is zero. A caller invokes `CreateBusinessService` and `ProcessInput` explicitly. This integration uses a custom service registered in code.

- On a clean local installation, setup seeds the [authored replay](../data/humidity-replay.csv). The last two readings are 86% and 88%. Replaying the same episode reuses its inspection issue.
- Run `python scripts/poll_weather.py --once` to fetch external KCXY observations from the US National Weather Service through Embedded Python. Check `GET /api/holiday-rush/weather/production` for poll results and error counts. Live readings and the replay have separate histories. The default installer does not schedule live polling.
- The [weather rules](../rush/weather.py) require two consecutive hourly readings at or above 85% with a fresh signal. [WeatherJob](../iris/HolidayRush/WeatherJob.cls) calls `SC.Core.API.Data.IssueApiImpl.CreateIssue` for a sustained signal. The [KPI](../iris/kpi/outdoor-humidity.json) exposes the data with `issueKpi` set to false. Its unfiltered value takes the maximum across the latest source readings. A live poll may change that value.
- The next step is an indoor inspection. [Native Scenario Analysis](joint-planning.md#optional-local-sco-rehearsal) can compare a possible hold. A confirmed exercise records a decision while the inspection stays open.

## Native objects

| Object | Class / name | Runtime evidence |
| --- | --- | --- |
| Supplier Analytics Cube | `HolidayRush.SupplierCube` (`HolidayRushSupplier`) | Successful cube build and MDX outcome axis size `2` |
| Humidity Analytics Cube | `HolidayRush.HumidityCube` (`HolidayRushHumidity`) | MDX humidity measure axis size `1` |
| Supplier OTD Business KPI | `HolidayRushSupplierOTD` | `KpiApiImpl.GetKpiValue` returns `rawValue=994`, `baseValue=1667` |
| Outdoor Humidity Business KPI | `HolidayRushOutdoorHumidity` | registered and read by the native verifier |
| Warehouse Dashboard | `HolidayRushWarehouse.dashboard` | opens in `%DeepSee.Dashboard.Utils` with 4 widgets |

`HolidayRush.Install.SetupDashboard()` creates the dashboard definition with:

- Supplier OTD KPI scorecard (`HolidayRushSupplierOTD`)
- Outdoor Humidity KPI scorecard (`HolidayRushOutdoorHumidity`)
- Supplier cube pivot (`HolidayRushSupplier`)
- Humidity cube pivot (`HolidayRushHumidity`)

`HolidayRush.Install.DashboardEvidence()` opens the definition and returns:

```json
{
  "exists": 1,
  "title": "Holiday Rush Warehouse Dashboard",
  "widgets": [
    {"name": "supplierOtd", "type": "scoreCardWidget", "dataSource": "HolidayRushSupplierOTD"},
    {"name": "outdoorHumidity", "type": "scoreCardWidget", "dataSource": "HolidayRushOutdoorHumidity"},
    {"name": "supplierCube", "type": "pivot", "dataSource": "HolidayRushSupplier"},
    {"name": "humidityCube", "type": "pivot", "dataSource": "HolidayRushHumidity"}
  ],
  "supplierAxisSize": 2,
  "humidityAxisSize": 1
}
```

## Verification

From the matching source checkout, run `python -m scripts.verify http://127.0.0.1:58174 --source sco --native` against a local exercise instance. This repeats the synthetic episode. It checks both KPI values, the four widget names, both MDX axis sizes, the persistent inspection issue, Production error counts and unchanged warehouse lot quantity.

In an IRIS terminal in namespace `SC`, read the definition and the KPI details directly.

```objectscript
write ##class(HolidayRush.Install).DashboardEvidence(),!
write ##class(SC.Core.API.KPI.KpiApiImpl).GetKpiValue("HolidayRushSupplierOTD").%ToJSON(),!
write ##class(SC.Core.API.KPI.KpiApiImpl).GetKpiValue("HolidayRushOutdoorHumidity").%ToJSON(),!
```

The supplier commitment KPI counts 994 on-time and 673 late deliveries. It excludes 110 shipments still in transit. A whole-percent card can show 60% where Warehouse Overview shows 59.6%. The PO request date is a separate comparison. See [supplier ranking](chase-priorities.md) and the [REST contract](api.md).
