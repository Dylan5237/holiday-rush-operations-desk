# Lightweight access and AI usage reporting

The public demo needs honest traffic and AI-health numbers without adding a heavyweight analytics product, a cookie banner or a visitor identity. The implementation has two small inputs:

1. **nginx access log** — page views, unique visitors, sessions, bot/internal/health separation and 5xx counts.
2. **agent metrics SQLite table** — AI route, live/replay/disabled mode, latency, tokens, tool calls, grounding result and failed-claim count.

No question text and no client IP address is written to the agent metrics table. The access report hashes IP + user agent with a local salt for visitor counting and does not print raw addresses. It classifies and excludes bots, health checks and internal test traffic before counting visitors.

## What is recorded

On the SQLite path, `Api.post()` attempts to record metrics for `/partner/ask`, `/agent/ask` and `/agent/brief` in `agent_metric`. The session store separately keeps question text, answer text and associated tools so that a user can ask follow-up questions. A client key is also stored for rate limiting. Restrict access to the database, including exports. The access report only uses the metrics table and access log.

- route, timestamp, status and error code;
- mode (`live`, `replay`, `deterministic`, `disabled`), weather mode and pick day;
- wall latency and model latency;
- total tokens, tool calls, session turn and whether prior context was used;
- grounding status, checked figures, failed claims and unverified records;
- question length only.

The table is best-effort: a metrics write failure never changes the API response.

## Run the report

On the demo server, copy the access log and the SQLite file to local paths, then run:

```shell
python -m scripts.access_report \
  --nginx-log /path/to/access.log \
  --metrics-db /path/to/agent-rate.sqlite3 \
  --hours 72
```

The Markdown report separates page views, salted unique visitors, 30-minute sessions, excluded bots/health/internal requests, AI modes, token use, average latency, grounding partials and HTTP 5xx. Only paths under `/holiday-rush` are counted, so probes against unrelated nginx locations do not appear as demo failures. Validation errors such as `INVALID_QUESTION` are reported separately from service errors, because the verifier sends them intentionally. Use `--json` for the machine-readable form.

## Privacy and scope

This is a reporting script, not a tracking system. It does not set analytics cookies, does not store raw IP addresses in its output, does not collect names or emails, and does not change the anonymous review flow. The model key remains server-side. The report is intended for the maintainer's contest evidence and ordinary stability checks, not for advertising or cross-site profiling.
