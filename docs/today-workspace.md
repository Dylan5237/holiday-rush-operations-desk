# A Monday shift with Sam

Open the [desk](../README.md#run-locally-with-sco) on the December 11, 2026 snapshot with December 14 as the pick day. **Warehouse Overview** (`#/overview`) is the starting point. **Today** (`#/brief`) is the decision workspace. Both use the same pick day and weather source.

## Choose the next call

The warehouse can assemble 117 of 140 orders. Select **#92 Main Street Market** to inspect the missing Candy Canes. **View all 23** opens the queue. Open the 440-unit shipment to check the supplier and ETA. Four of ten lines for this ingredient are past ETA. Multiple shipments could cover the same orders, so count each order only once.

**Review delivery** takes the recommended line to Today. A partial delivery of **one** eligible unit or **two** can each bring the total to 118. In the two-unit case #92 enters and #98 Snowcap Outfitters leaves relative to the one-unit case. Check the names before drafting the request. Compare an arrival after December 14 to see why timing matters.

## Check quality before promising the stock

**Synthetic replay** shows 88% outdoor relative humidity. From **View SCO issue**, check the source and time. Measure indoor conditions and inspect the gingerbread. Outdoor weather alone cannot establish damage.

Open **Gingerbread lots**. Stock must last strictly beyond the pick day plus 21 days. Inspect the January 4 exclusion and the selected January 14 expiry. A conditional hold here is a planning input. Inventory stays unchanged.

## Decide which orders to protect

Choose **Open joint plan**, also available as **Today → Plan together**. The default arrival and hold together leave 131 orders ready. The [worked example](joint-planning.md#follow-one-shift) checks customer IDs and the minimum extra quantity. Review the displaced customer and the new supplier deadline. Use **Use in standup** only after choosing the plan.

Try December 18. The proposed request is 104 units from a 440-unit line. Even if those 104 arrive on time, 12 orders remain blocked by the other shortage. The ERP snapshot still says December 11.

## Prepare the standup

For a separate three-step review, choose **Today → Start Morning Review**. Review the supplier request, conditional inspection notice and picking policy. The standup brief uses the decisions Sam has reviewed. Change a supplier and the prior purchasing instruction drops out pending review. A manual edit can still be inspected. Keep a copy before reloading the page.

**Action Kit** offers five drafts. A selected joint plan binds the drafts and summary to its decision ID. Changing an input makes the prior instructions stale. **Ask Partner** can check the same decision and link to its records. Review the tool evidence for customer IDs and timing. A model cannot approve a plan or send a message.

## Leave a reviewed plan

On an enabled HTTPS exercise site, **SCO review** opens the [native comparison and handover](handover.md#review-in-two-browsers). Confirming a reviewed option records the conditional plan for another shift. Only a person can take this step. The warehouse must still confirm both arrivals and inspect the lot. Keep the inspection issue open until the field work is complete.
