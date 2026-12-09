# Evaluation

## Dispatch policy comparison

Both policies use the same pinned CrunchCo data, eligible inventory and assumed receipt. The default ranks orders by promised ship date, order creation date and order ID. The alternative estimates each order's share of the available material and considers the smallest shares first. Both require all remaining materials for an order before allocating stock.

The sweep uses four pick dates and four candy-cane receipt quantities. The alternative changes at least one previously ready order in **12 of 16** cases. On December 14 with no receipt, it raises the total from **117 to 121**, adding 12 orders and displacing 8. The earliest displaced order ranks 51 and its December 9 ship commitment is already past. On December 11 with no receipt, both policies yield **94** ready orders, but three previously ready orders move out.

```shell
python -m scripts.evaluate_dispatch .local/official-template/dataset
```

This is a deterministic benchmark on the official snapshot with explicitly varied dates and receipts. The application uses the promise-date policy to protect order commitments. The count sweep does not measure warehouse outcomes, another entrant's inputs or out-of-sample performance.

## Authored shift replay

[humidity-replay.csv](../data/humidity-replay.csv) contains 16 hourly outdoor humidity observations authored for a Monday warehouse exercise. Dates are UTC and relative humidity is expressed as a percentage. It is fictional input under the project license. The official CrunchCo tables and the recorded and live NWS observations are kept separate.

The exercise starts below threshold, produces an isolated spike, sustains two high readings, recovers, then produces a second qualifying episode. It includes a reading exactly at 85% and the loss of a fresh reading at the end of the exercise. The default app view processes the first sustained high at 13:00 UTC and links it to one native SCO inspection. The five checkpoint rows apply the same rule to the timeline for review.

```shell
python -m scripts.evaluate_replay
python -m scripts.evaluate_replay --origin http://127.0.0.1:58174
python scripts/verify.py http://127.0.0.1:58174 --source sco --native
```

The first command checks **12 prewritten expected decisions** and **13 persisted event lifecycle steps** across the complete shift and a second run with missing observations. The lifecycle check uses a counting writer to verify two create requests per run. A new episode after the gap must wait for a second high reading and receive its own issue ID. The second command confirms that the running SCO API exposes all five checkpoints and a linked native inspection. The third reads native KPIs and verifies that two replays still leave one persisted issue for the default fixture.

## Workflow efficiency: deterministic path vs agent

The same decision was measured on the pinned snapshot: **does a 2-unit Candy Canes receipt on shipment line `190f9f52-8de6-4678-932d-a945ba701d12-20` clear order rank 92, and does anything displace?** The deterministic sequence mirrors the 0.2.0 workbench: dispatch overview, order detail, unlock preview, then the receipt simulation. The 0.4.0 agent receives one natural-language question and chooses its own read-only tools.

```shell
python -m scripts.compare_workflow_efficiency http://127.0.0.1:58177 --repeat 3
```

Measured on December 9, 2026, three runs against the local CSV-backed server:

| Path | Client operations | Tool calls | Wall time, mean (range) | Response bytes, mean | Business result |
| --- | --- | --- | --- | --- | --- |
| Deterministic workbench (0.2.0 capability) | 4 HTTP requests | 0 | **53.2 ms** (43.1-63.9) | 81,106 | 117 → 118 ready; rank 92 entered; 0 displaced; minimum 2 |
| AI agent (0.4.0) | 1 question | 3-4 read-only tools | **6,702 ms** (6,104-7,309) | 10,152 | 117 → 118 ready; 1 entered; 0 displaced; minimum 2 |

The agent answered with `grounding: full`, `evidenceStatus: full` and no failed business claims in all three runs. The deterministic API is about two orders of magnitude faster in wall time because it omits model latency; the agent reduces the client to one operation and returns a grounded explanation instead of raw JSON. The measurement does not claim human-time savings, because the browser interaction was not instrumented. The reproducible artifact is `.local/artifacts/efficiency-0.4.0.json`.

## First-visit browser check

On December 9, 2026, a fresh Chromium context with no cookies opened the public demo. The AI Briefing loaded in **4.6 s**, reported `Live AI · deepseek-chat`, showed `Humidity basis: Synthetic Demo Replay`, and returned full grounding and 3/3 verified records with no error banner or login prompt. Screenshot: `.local/artifacts/first-visit.png`.

This is a load and first-visit check, not a human-time comparison. The API timing experiment above remains the only measured efficiency claim; request-count reduction is not presented as user-time reduction.
