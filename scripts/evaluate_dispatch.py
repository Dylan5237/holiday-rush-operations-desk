"""Compare two allocation policies with equal inventory and order inputs."""

import argparse
from collections import Counter
from datetime import date
from pathlib import Path

from rush.data import load_csv
from rush.dispatch import Dispatch


PICK_DAYS = ("2026-12-11", "2026-12-14", "2026-12-15", "2026-12-18")
RECEIPTS = (0, 10, 25, 50)


def small_orders_first(dispatch, stock):
    def share(order):
        return sum(quantity / max(stock[item], 1) for item, quantity in dispatch.demand[order].items())

    remaining = stock.copy()
    ready = set()
    for order in sorted(dispatch.ids, key=share):
        need = dispatch.demand[order]
        if not need - remaining:
            remaining.subtract(need)
            ready.add(order)
    return ready


def run(dataset):
    tables = load_csv(dataset)
    print("| Pick day | Eligible receipt | Promise-date ready | Smaller-orders ready | Promise-date orders lost by switching |")
    print("| --- | ---: | ---: | ---: | ---: |")
    losses = []
    monday = None
    for pick_day in PICK_DAYS:
        dispatch = Dispatch(tables, date.fromisoformat(pick_day))
        for quantity in RECEIPTS:
            stock = dispatch.stock + Counter(PART001=quantity)
            promise, _ = dispatch.allocate(stock)
            smaller = small_orders_first(dispatch, stock)
            displaced = promise - smaller
            losses.append(len(displaced))
            print(f"| {pick_day} | {quantity} | {len(promise)} | {len(smaller)} | {len(displaced)} |")
            if pick_day == "2026-12-14" and quantity == 0:
                oldest = min(displaced, key=dispatch.rank.__getitem__)
                monday = (len(smaller - promise), len(displaced), dispatch.rank[oldest], oldest[:8])
    if monday:
        added, removed, rank, order = monday
        print(f"\nMonday: +{added} previously blocked, -{removed} previously ready; earliest removed order #{rank}, {order}.")
    print(f"\nScenarios with displaced orders: {sum(count > 0 for count in losses)}/{len(losses)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="pinned official CrunchCo dataset folder")
    run(parser.parse_args().dataset)
