# ADR 0001: Custom read-only agent over the SCO native AI Assistant

- Status: Accepted
- Date: 2026-12-08
- Context: Holiday Rush AI Operations Desk, InterSystems Supply Chain Orchestrator Community Edition `2026.1-1.7.3`

## Context

The SCO image contains a native AI assistant surface:

- Web application `/api/SC/scai/v1` (dispatch `scaiAPI.disp`) is enabled.
- Namespace `SC` contains 23 `SC.Core.AI.*` classes, including `API.AssistantAPIImpl`, `Data.Credentials`, `Data.ModelDeployment`, `Data.Session`, and vector/memory helpers.
- The assistant request object `SC.Core.AI.API.Messages.ChatRequest` exposes only `question`, `sessionUid`, and `additionalContext`.
- `SC.Core.AI.Data.Credentials.vendor` accepts `openai` or `azure`; `llmDeployment` and `embeddingDeployment` are Azure-oriented deployment objects.
- The image contains no `%AI.*` classes: there is no AI Hub `%AI.Agent`, `%AI.Tool`, or `%AI.ToolSet`.

The native assistant is a fixed SCO Q&A feature. It has no API for registering the Holiday Rush deterministic tools, overriding the system prompt, or enforcing our evidence and read-only policy. Using it would require an OpenAI/Azure credential and would still leave the agent unable to call dispatch, FEFO, receipt, supplier, policy and humidity tools.

## Decision

Keep the native SCO integration surface (data tables, Analytics Cubes, Business KPIs, Issue API, REST dispatch and Embedded Python) and build a domain-specific `AgentService` in `rush/agent.py`:

- 14 read-only tools in `rush/tools.py`, each wrapping an existing deterministic engine.
- A bounded tool loop (4 rounds, 6 calls) with complete `tool_call_id` responses, provider-error repair, and no SQL or write path.
- Evidence alignment (`verified` only when a record ID matches a tool result).
- Server-side model key, per-client rate limits, daily token budget, deterministic brief and recorded replay fallback.
- Scenario context (`pickDay`, humidity basis) shared by the Briefing, Ask and Humidity views.

## Consequences

Positive:

- The model only plans and explains; every number is computed by the deterministic engine.
- The product can expose its own decision brief, tool trace, evidence links and guardrails.
- No extra Azure/OpenAI resource is required for the contest demo; the existing server-side DeepSeek configuration remains private.
- The native SCO Cubes, KPIs and Issues stay part of the evidence chain.

Negative:

- We own the agent loop, prompt, rate limiting and fallback code.
- We do not reuse the native assistant's UI or its built-in SCO question coverage.
- If SCO later exposes a supported custom-tool registration API, this decision should be revisited.

## Verification

- `python -m unittest discover -s tests` covers tool-call completeness, session isolation, and grounding.
- `python -m scripts.verify <origin> --source sco --agent` exercises status, brief, one-shot answer and input validation.
- Live multi-turn verification uses the same `sessionId` across turns and asserts `contextUsed: true` and a repeated tool call with the prior order and shipment line.
- Native classes/endpoints were inspected in the running image, not inferred from documentation alone.

## Related

- [Chase-priority counting audit](../chase-priorities.md)
- [Protected Promise Optimization](../protected-policy.md)
- [API contract](../api.md)
