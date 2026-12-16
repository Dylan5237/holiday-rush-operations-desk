# Holiday Rush 0.6.0

**Which supplier should Sam call, and whose delivery would change?** [Open Warehouse Overview](https://43.139.159.100/holiday-rush/) with December 14 selected. Pick **Open joint plan** to test the arrival and a quality hold together.

- **Warehouse Overview opens first.** Follow the first affected orders, check eligible inventory, review the exact shipment and inspect the humidity signal. The proposed delivery quantity and the full shipment quantity are shown separately. [Today](https://43.139.159.100/holiday-rush/#/brief) still opens Morning Review.
- **A joint plan accounts for the whole order.** Monday starts at 117 of 140. A 50-unit delivery followed by a conditional gingerbread hold leaves 131 ready. Protecting 82 previously covered overdue orders and reaching 135 takes one extra unit. Keeping the entire current list takes four. See the displaced and newly covered customers before choosing.
- **The next shift can check the same decision.** On an enabled site, SCO Scenario Analysis checks separate snapshots, including a smaller quantity that fails. A person confirms a reviewed option. The next shift still needs to confirm the deliveries and inspect the lot. The inspection issue stays open.
- **The current plan follows Sam.** Ask Partner, the summary and Action Kit use the selected decision. Changed assumptions invalidate prior instructions. All purchasing and customer messages remain drafts.

[Install and verify](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/README.md#run-locally-with-sco) · [Native SCO evidence](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/native-dashboard.md) · [Reproduce the calculation](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/joint-planning.md) · [Optional handover](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/handover.md) · [Validation](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/v0.6.0/docs/final-validation.md)

The standard installation works without a model key and leaves native exercise writes disabled. Use a fresh, dedicated instance for the optional handover. The package includes the backend. Use the matching source for the UI and setup scripts. The 4:01 [Morning Review video](https://www.youtube.com/watch?v=sep1cCbBQwA) shows the earlier 0.5.0 interface.
