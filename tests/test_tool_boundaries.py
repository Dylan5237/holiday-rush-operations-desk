"""Read-only boundary tests for the deterministic tool layer."""

import unittest
from pathlib import Path

from rush.api import csv_api
from rush.tools import DeskTools


DATASET = Path(__file__).resolve().parents[1] / ".local" / "official-template" / "dataset"
ORDER = "de9a5575-66ce-4c5f-ba9e-02d317e45ac9"
LINE = "190f9f52-8de6-4678-932d-a945ba701d12-20"


class ToolBoundaryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not DATASET.is_dir():
            raise unittest.SkipTest("pinned dataset is not available")
        cls.api = csv_api(DATASET, Path(__file__).resolve().parents[1] / ".local" / "weather.sqlite3")
        cls.tools = DeskTools(cls.api)

    def stock(self):
        return dict(self.api.dispatch_for({"pickDay": "2026-12-14"}).stock)

    def test_unknown_tool_is_rejected(self):
        result = self.tools.execute("run_sql", {"query": "DELETE FROM SC_Data.SalesOrder"})
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["code"], "UNKNOWN_TOOL")

    def test_unknown_order_is_rejected_without_mutation(self):
        before = self.stock()
        result = self.tools.execute("get_order", {"orderId": "00000000-0000-0000-0000-000000000000", "pickDay": "2026-12-14"})
        self.assertFalse(result["ok"])
        self.assertEqual(result["error"]["code"], "UNKNOWN_ORDER")
        self.assertEqual(before, self.stock())

    def test_receipt_simulation_is_read_only(self):
        before = self.stock()
        result = self.tools.execute("simulate_receipt", {
            "orderId": ORDER, "shipmentLineId": LINE, "sku": "PART001",
            "extraQty": 2, "compareToExtra": 1,
            "availableDate": "2026-12-14", "expirationDate": "2027-01-14",
            "pickDay": "2026-12-14",
        })
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["summary"]["simulatedReady"], 118)
        self.assertEqual(result["comparison"]["comparisonDisplacedCount"], 0)
        self.assertEqual(before, self.stock())


if __name__ == "__main__":
    unittest.main()
