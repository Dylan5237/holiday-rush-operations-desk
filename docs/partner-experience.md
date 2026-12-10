# Operations Partner — experience design (candidate, 2026-12-10)

Status: candidate branch `partner/v0.5`. This document is internal design evidence for the Demo First phase. It is not contest material and must not be merged into `main` before product sign-off.

## 1. The question

If you were Sam, why would you open this product every morning — before email, before the WMS, before the supplier calls?

v0.4.1 answers questions well, but it still behaves like a desk: six parallel workbench tabs, an AI brief that must be read, and no durable connection between a finding, a decision, and the artifact Sam needs to hand to someone else.

The partner version starts from Sam's morning, not from the data model.

## 2. Sam's Monday

| Time | What Sam is doing | What the product must do |
| --- | --- | --- |
| 07:30 | Standup with the floor leads | Give him three sentences he can say out loud, with numbers he can defend |
| 08:00 | Floor huddle and labor plan | Tell him which orders are blocked, which lot is on hold, who is affected |
| 09:00 | Supplier calls | Tell him who to call first, what to ask for, and what a partial arrival buys |
| 11:00 | Customer-service escalations | Give him a ranked at-risk order list with promise dates and shortfalls |
| 14:00 | Inbound receipt | Show the receipt trade-off before he accepts a token delivery |
| 16:30 | Next-day plan | Let him resume the decisions he reviewed and the messages he prepared |

The pressure is not "find a number". It is: decide under time pressure, explain the trade-off, and hand a usable artifact to another team without re-deriving anything.

## 3. Principles

1. **Decision-first, not tab-first.** The first screen contains the situation, the decisions, and the prepared outputs. Workbenches remain available as evidence drill-downs.
2. **The partner does the first pass.** Recommendations and artifacts are prepared before Sam asks. The model explains; the deterministic engine computes.
3. **Every number is traceable.** A recommendation always exposes its tool result, record IDs, and assumptions on demand.
4. **Context travels.** Selecting a decision, order, lot, or shipment becomes the context for the next question. Sam should not repeat a UUID.
5. **Artifacts, not just answers.** Each decision can produce a standup brief, a supplier message, a hold notice, or a customer-impact list.
6. **Progressive disclosure.** Headline, then why, then options, then evidence. The first layer is one screen; the last layer is the raw trace.
7. **Honest modes.** Live AI, recorded replay, and deterministic preview are labelled differently. No fake "sent", "notified", or live-status claims.
8. **First use is a guided morning; daily use is a resume.** The first visit explains the three-layer flow once. Repeat visits restore the morning check and the conversation.

## 4. The Today surface

```
┌─────────────────────────────────────────────────────────────────────┐
│ Holiday Rush · Monday, Dec 14        Snapshot Dec 11 · Read-only    │
│ Good morning, Sam.                                                  │
│ 23 of 140 orders are blocked by one item. One overdue line can      │
│ clear all of them.                                                  │
│ [117 ready] [23 blocked] [50 units short] [59.6% supplier OTD]      │
├───────────────────────────────────────────────┬─────────────────────┤
│ NOW  Clear the Candy Canes blockage           │  Partner            │
│      Chase Cocoa Ridge first                  │  Context: ...       │
│      Why · options · evidence                 │  Suggested asks     │
│      [Prepare supplier message] [Ask why]     │  Conversation       │
│                                               │                     │
│ NEXT  Hold the gingerbread lot?               │                     │
│ WATCH Keep promise-date policy                │                     │
│ WATCH Outdoor humidity signal                 │                     │
├───────────────────────────────────────────────┤                     │
│ Prepared for you: standup · chase · hold · CS │                     │
└───────────────────────────────────────────────┴─────────────────────┘
```

One screen answers: what matters, what I recommend, what I need from you, and what I have already prepared.

## 5. The three decisions

All numbers come from `GET /api/holiday-rush/partner/today`; the frontend never computes a business total.

### NOW — Clear the Candy Canes blockage

- 140 orders due; 117 ready; 23 blocked; the only bottleneck is Candy Canes (12 ct): 120 demanded, 70 eligible, 50 short.
- Six in-transit lines each unlock all 23 blocked orders. Four are past ETA at the snapshot.
- Recommendation: chase **Cocoa Ridge Chocolatiers** line `d9882c88…` first. It unlocks 23, has the best supplier OTD among the candidates (67.0%), and is already past ETA (Dec 8).
- Ask: confirm the full 440-unit line; a 50-unit partial drop already clears all 23. If only 1–2 units can be released, be explicit about the promise swap:
  - 1 unit → rank 98 (Snowcap, commit Dec 12) becomes ready.
  - 2 units → rank 92 (Main Street, commit Dec 11) becomes ready and rank 98 leaves.
  - full line → all 23 become ready; ready goes 117 → 140.
- Prepared artifact: supplier chase message with PO, shipment line, quantity, ETA, impact, and a specific ask.

### NEXT — Hold the gingerbread lot?

- Hold 50 units of Gingerbread Cookies (10 ct), lot `258f96f8…`, expiring 2027-01-14.
- Impact: ready 117 → 116; 41 orders reassigned to other lots; one order (rank 139, Riverbend Pharmacy) becomes blocked.
- Recommendation: hold the lot for quality, execute the reassignment, and tell customer service about rank 139. Native stock is unchanged because this is a read-only simulation.
- Prepared artifact: floor/quality hold notice with lot, quantity, affected orders, and the reassignment instruction.

### WATCH — Keep promise-date policy

- Promise-date: 117 ready, 0 overdue displaced.
- Smaller-first: 121 ready but 4 overdue promises displaced; net ready +4.
- Maximum: 121 ready, 1 overdue displaced.
- Protected: 120 ready, 0 overdue displaced.
- Recommendation: keep promise-date as the default. If a count-first push is required, use Protected Promise Optimization, not the unprotected maximum.
- Prepared artifact: a one-paragraph policy memo for the standup.

### WATCH — Outdoor humidity signal

- Synthetic replay: two consecutive readings at 86% and 88% RH; the inspection rule qualifies.
- In SCO mode a linked issue is shown; in the offline CSV preview there is no native issue, and the UI says so instead of inventing one.
- This is an outdoor inspection trigger, never an indoor sensor reading.

## 6. Prepared artifacts

| Artifact | Audience | Content source | Safety |
| --- | --- | --- | --- |
| Standup brief | Floor leads, site lead | today endpoint | Markdown, three bullets, numbers + decisions needed |
| Supplier chase message | Supplier contact | chase decision, inbound line, shipment | Draft only; no send action; explicit "read-only simulation" note |
| Hold notice | Quality + floor | lot hold simulation | Draft only; native stock unchanged |
| Customer-impact list | Customer service | blocked order rows | Ranked table with promise date and shortfall |

Artifacts are deterministic templates filled from engine fields. They can be copied or downloaded as `.md`; there is no "send" or "mark done" state that would imply a write to SCO.

## 7. Conversation

- The right-hand partner panel keeps one session per `pickDay|weatherMode` (existing agent session, 4 turns / 30 minutes).
- Expanding a decision sets the panel context: order, shipment line, lot, or policy. The context chip is visible above the input.
- Each context supplies three suggested asks. The canonical questions are the five recorded replay entries so the offline demo still shows the loop:
  - Which supplier should we chase first, and which orders does it unlock?
  - Can a 25-unit receipt clear our earliest blocked order?
  - Would smaller-orders-first improve fulfillment without hurting overdue promises?
  - Which soft-goods lots are exposed if humidity stays high?
  - What is the single most important action for Monday?
- With a live key, free-form questions use the same 14 read-only tools and receive the focus as a system context line. Without a key, the UI labels the answer `Recorded walkthrough` or `Deterministic preview`, never `Live AI`.
- The existing evidence chips and grounding report are rendered as-is; the partner does not invent record IDs.

## 8. First use vs daily use

First use:
- A dismissible three-step strip: "Read the situation → open a decision → take the prepared artifact."
- The page is fully populated; no setup, no login, no empty state.
- The evidence layer starts collapsed.

Daily use:
- "Morning check" progress persists per pick day and weather mode: reviewed 0/3, 1/3, etc.
- The last expanded decision and chat session ID are restored.
- Keyboard: `J/K` move between decisions, `Enter` expands, `/` focuses the ask box, `Esc` closes a dialog.
- One-click "Copy standup brief" from the first viewport.

## 9. What stays from v0.4.1

- Deterministic engine computes every business number.
- Pinned SCO snapshot, read-only simulations, native SCO evidence chain.
- 14-tool agent, bounded sessions, grounding, evidence verification, rate limits.
- Existing workbench views remain reachable as "Explore the workbench" drill-downs.
- No write path, no fake live business state, no fabricated dashboard or screenshot.

## 10. Evaluation tasks (old vs new)

1. **Risk scan** — "What are today's top operational risks?" Measure first-viewport answer presence and interaction steps.
2. **Standup** — "Prepare three sentences for the 07:30 standup." Measure whether a copyable artifact exists and how many steps produce it.
3. **Continuous decision** — "The 2-unit receipt: what changes?" Ask without restating the order or line; measure whether context is retained.
4. **Supplier action** — "Prepare the message to the supplier we should chase first." Measure artifact presence and required steps.
5. **Daily repeat** — "I reviewed the hold yesterday; where was I?" Measure resume state and steps to the open decision.

Report instrumented browser operations and scripted wall time, not human-time savings. Label replay/deterministic modes in every screenshot.
