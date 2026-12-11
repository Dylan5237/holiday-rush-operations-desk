# Native SCO analytics and dashboard evidence

Date: 2026-12-08 · SCO Community Edition `2026.1-1.7.3`

## Native objects

| Object | Class / name | Runtime evidence |
| --- | --- | --- |
| Supplier Analytics Cube | `HolidayRush.SupplierCube` (`HolidayRushSupplier`) | `%DeepSee.Utils.%BuildCube` returns OK; MDX outcome axis size `2` |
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

`python -m scripts.verify <origin> --source sco --native` reads the dashboard evidence, asserts the four widget names and both cube axis sizes, and also reads the native KPIs, persisted inspection issue, Production error counts and unchanged lot quantity.

## Limitation

The SCO Community Edition image does not register the DeepSee web portal (`/csp/sys/bi` is absent), so the dashboard is verified through the native dashboard definition and MDX queries rather than a portal screenshot. The browser workbench remains the operator UI; the native cubes, KPIs and dashboard definition are part of the evidence chain, not a second data copy.


## 2026-12-11 re-validation

- `python -m scripts.verify http://127.0.0.1:58174 --source sco --native --agent` PASS：四项官方任务、原生 KPI、Dashboard 定义、两个 cube、持久化 inspection issue、Production replay 错误计数与库存未变均通过。
- 原生 KPI：`HolidayRushSupplierOTD` rawValue 994 / baseValue 1667；`HolidayRushOutdoorHumidity` value 88。
- 原生 Dashboard：`HolidayRushWarehouse.dashboard` 存在，4 个 widget，supplierAxisSize=2，humidityAxisSize=1。
- 原生库存：lot `258f96f8-0007-4008-9ec4-00623a2778ea` quantity=50；demo issue count=1；WeatherJob replay errors=4。
- `HolidayRush.Dispatch` 新增 `/partner/today`、`/partner/artifact`、`/partner/ask` 三条只读路由，使独立 SCO 环境可承载候选工作台与情境式 Ask；未改业务计算。
- Portal 限制不变：CE 镜像没有 DeepSee Web Portal，因此没有 `/csp/sys/bi` 截图；证据为原生定义 + widget/dataSource + MDX 轴大小 + 原生 KPI 查询，不是自建 UI 冒充。
