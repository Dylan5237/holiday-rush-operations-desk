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
