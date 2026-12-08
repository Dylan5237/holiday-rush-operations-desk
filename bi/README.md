# Supplier Follow-up in Power BI

This Power BI Desktop report helps Sam decide which supplier and shipment to follow up on. It refreshes from the read-only REST API served by IRIS over the SCO snapshot. The report includes both date bases and one row per shipment per basis.

1. Start the SCO-backed workbench with `python scripts/setup.py --serve` from the repository root.
2. Open [Supplier Follow-up.pbip](Supplier%20Follow-up.pbip) in current Power BI Desktop for Windows. On the first refresh, use Anonymous authentication for `http://127.0.0.1:58174`. No account or API key is needed for the local report.
3. Select **Home → Refresh** and then select a supplier, a **Compare against** date basis and a shipment outcome. Select **Late delivery** to see signed late shipments. Select **Overdue in transit** to see open shipments whose ETA is before the ERP snapshot. The chart keeps the signed-delivery denominator as you change the outcome filter.
4. Select **Golden Oven Bakery**. Its on-time rate is 165/292 (56.5%) against the supplier commitment and 186/292 (63.7%) against the PO request. Select **Ribbon & Box Packaging** and **Overdue in transit** to locate shipment `190f9f52…` with ETA December 10, 2026 and no delivery date.

The two basis requests each return 1,777 unique shipments, including 1,667 signed and classified deliveries and 110 in transit. If the refresh starts with the offline development server, the model returns an error requesting a SCO connection. [Source endpoint](../docs/api.md) · [Microsoft guide to Power BI projects](https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-overview)

To verify the refresh query without opening Desktop, run the following with the SCO-backed workbench running. The script runs the report's M partition with Microsoft's `PQTest.exe` and checks both Golden Oven Bakery rates and the overdue Ribbon & Box shipment. [Microsoft PQTest overview](https://learn.microsoft.com/en-us/power-query/sdk-tools/pqtest-overview)

```powershell
./bi/verify-power-query.ps1 -PqTestPath 'C:\path\to\PQTest.exe'
```
