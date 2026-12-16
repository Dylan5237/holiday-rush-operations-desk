# A reviewed plan for the next shift

Sam has one more pack to work with. Can the warehouse cover 135 orders without losing a previously covered overdue order? Could a different customer still lose their place? The joint planner answers both questions. The optional HTTPS site lets another browser recover the exact reviewed scenario with the original evidence.

## Review in two browsers

1. Open **Today → Plan together**. Use December 14, **Synthetic replay**, a goal of 135 and **Protect overdue promises**. Inspect the temporary hold, the two inbound lines and the extra unit. Look at #113 Main Street Market, which loses coverage under this policy.
2. Choose **SCO review → Run in SCO**. This explicit action creates an isolated comparison. The native worker usually checks its queue every 30 seconds. On this CE configuration several concurrent submissions can take multiple cycles. The desk checks status up to eight times while the plan stays visible. Keep the tab open or move the exercise to another device. **Check status** also works manually.
3. SCO should reject zero extra units because they cover at most 134. Compare +1 for 135, +4 for 135 keeping the current list, and +19 for all 140. Each alternative has its own snapshot. Change the goal, policy or individual locks in the planner to explore a different decision. A handover can confirm only the validated choice for its original inputs.
4. Choose **Confirm +1 for next shift**. The next shift still has to verify both arrivals and inspect the lot. **Copy read-only code** gives one recipient up to 15 minutes to redeem it. In a second profile, open **SCO review**, paste the code into the masked field and choose **Open read-only handover**. The client can open the retained, entering and displaced lists. If the conditions differ, select the matching day and weather source and choose **Restore saved inputs** to recompute.
5. On the owner tab, **Move to another device → Copy owner code** creates a separate, private one-use code. Keep it safe before closing the tab. Choose **Resume as owner** on the destination and use **Take over** within an hour. Taking over revokes the old owner, the existing reader and unused read invitations. Generate a fresh read-only invitation if needed.
6. **Withdraw handover → Confirm withdrawal** invalidates the review. The reader sees the withdrawal on the next status check. Changing inputs immediately removes the current handover instructions. Returning to the same inputs requires a new check. Unrefreshed approvals are hidden after one minute or when the page goes into the background. There is no push notification to disconnected clients.

To compare a new set of assumptions while keeping an earlier handover active, open a **new tab** from the desk address and set up the new plan there. Keep the first tab or save its owner recovery code. Do not use the browser’s duplicate-tab feature, which can copy the original tab’s storage. Each independently opened tab has a separate exercise. Reloading the tab and selecting **Check status** restores it. Use distinct browser profiles for independent people. Anyone controlling the same browser profile or holding an unused transfer code could act as that person. No accounts or real names are collected. Access expires eight hours after opening the exercise, even after a transfer. Losing both the owner tab and the owner transfer code means losing access. The service cannot list or recover someone else's plans.

## What SCO checks

The [Scenario Analysis API](https://docs.intersystems.com/supplychain20261/csp/docbook/DocBook.UI.Page.cls?KEY=SCAPI_scenanly) executes the [template](../rehearsal/iris/joint.template.json). A separate inventory snapshot for each transformation isolates the held lot. The two shipment IDs, materials and capacities must match native data. The transformations check arrival dates, strict shelf life, whole BOMs, protected orders and the available budget. Shipment lines and lot quantities come from the native snapshots. Order demands and BOMs use a validated input projection. Each review reads the original source tables again before accepting its results. The [joint engine](joint-planning.md) also replays lot-level FEFO.

The desk reads the completed report back from SCO. It checks the run, the native context, the exact set of alternatives and their order ID digests. It also checks the rejected lower quantity in the native context, which the list of successful options omits. Zero has no smaller nonnegative quantity to test. A sole feasible option can have no recommendation ID. Missing, different or pending evidence blocks confirmation.

The operator's confirmation lives in a separate IRIS exercise record linked to the native run, snapshot, decision revision and still-open humidity issue. The app never calls `ResolveScenarioAnalysis` or [`completeissueworkflow`](https://docs.intersystems.com/supplychain20261/csp/docbook/DocBook.UI.Page.cls?KEY=SCAPI_issue). It keeps the other alternatives for inspection. No inventory hold, shipment, purchase, message or issue closure occurs. Only the reviewed scenario and checklist travel between devices. A failed status request hides actionable evidence and keeps the tab bound. Recheck before retrying. A current owner must withdraw the handover or transfer control before leaving. A later recipient can sign out even after the underlying exercise expires. Local draft edits and chat history stay with their original page.

## Isolated HTTPS setup

Use a fresh project and a private, dedicated SCO Community Edition 2026.1-1.7.3 instance with the pinned contest data. The normal [local setup](../README.md#run-locally-with-sco) remains read-only. Never share a volume, gateway or operator identity with another instance. The optional service needs no AI key or extra Python runtime packages. The shell example uses Python 3.10+, Git, Compose v2, OpenSSL, and the repository root.

### Source backend

```sh
python scripts/setup.py --rehearsal-project hr06site --port 58713 --workbench-port 58714
```

Use the same project name, port and asset folders when running Compose later. Keep the following variables for this project and restore them before recreating any services.

```sh
export SCO_DATASET_DIR="$PWD/.local/official-template/dataset"
export SCO_GATEWAY_CONFIG_DIR="$PWD/.local/hr06site/webgateway"
export SCO_GATEWAY_PORT=58713
```

Do not start `serve.py` for the HTTPS site. Continue with the TLS setup below. To run just the private developer console instead, see [local rehearsal](joint-planning.md#optional-local-sco-rehearsal).

### Archive-only backend

Skip this section when using the source backend. Use Compose 2.24.4+ for the override and a fresh project. The example keeps the checkout on the operator machine for the UI and helper scripts. The database container has only the separate volume and the pinned dataset. Put the matching `holiday-rush-sco-0.6.0.tgz` outside the repository and set `ARCHIVE` to its absolute path.

```sh
python -c "from scripts.setup import LOCAL, prepare_assets; prepare_assets(gateway_folder=LOCAL/'hr06site'/'webgateway')"
export SCO_DATASET_DIR="$PWD/.local/official-template/dataset"
export SCO_GATEWAY_CONFIG_DIR="$PWD/.local/hr06site/webgateway"
export SCO_GATEWAY_PORT=58713
docker compose -p hr06site -f compose.yaml -f rehearsal/ipm-only.yaml up -d --wait
docker cp "$ARCHIVE" hr06site-sco-1:/tmp/holiday-rush-sco-0.6.0.tgz
docker exec -it hr06site-sco-1 iris session IRIS
```

[Enable IPM in SC](ipm.md#enable-ipm-in-the-sc-namespace), then load the archive in that namespace. A bootstrap downgrade warning can leave IPM 0.10.7 installed. Keep 0.10.7 and explicitly run the SC mapping step in the IPM guide even if the version output already lists SC.

```objectscript
zn "SC"
zpm "load /tmp/holiday-rush-sco-0.6.0.tgz"
zpm "list holiday-rush-sco"
```

Verify version 0.6.0 and [initialize SCO](ipm.md#initialize-the-instance) using `/opt/crunchco-dataset`. Leave the terminal with `halt`. Check the ordinary desk on port 58713. At this point the files for the optional review are present, but no handover class, application, role or user has been registered. Use the archive configuration block with `--from-ipm` below. **Keep `-f rehearsal/ipm-only.yaml` on every archive Compose command**, including starts, stops and restarts with the edge. Omitting the override on a full recreation could reintroduce the source mount and silently change the runtime.

### TLS and explicit activation

The example binds both the gateway and HTTPS listener to IPv4 loopback. Keep the generated file, private key and relay credentials in an operator-only directory outside every checkout and the web root. On Windows use a directory restricted to your user and the local system. Do not put them into an archive, shell argument, public report, diagnostic dump or environment file.

```sh
umask 077
export HR_TLS_DIR="$(mktemp -d)"
export HR_TLS_PORT=58715
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' -keyout "$HR_TLS_DIR/desk.key" -out "$HR_TLS_DIR/desk.crt"
```

Use only the block for the backend you prepared. Check for `HANDOVER_CONFIGURED` before starting the edge. For a **source** backend use the base file and the TLS overlay.

```sh
python -m scripts.configure_handover --project hr06site --port 58713 --origin https://localhost:58715 --include "$HR_TLS_DIR/relay.conf" &&
docker compose -p hr06site -f compose.yaml -f rehearsal/https.yaml up -d --no-deps edge
```

For an **archive** backend keep the archive override between them.

```sh
python -m scripts.configure_handover --from-ipm --project hr06site --port 58713 --origin https://localhost:58715 --include "$HR_TLS_DIR/relay.conf" &&
docker compose -p hr06site -f compose.yaml -f rehearsal/ipm-only.yaml -f rehearsal/https.yaml up -d --no-deps edge
```

Provisioning is one-time. For restarts use just the matching Compose command with the original environment and mounts. Preserve the directory for restarts. If provisioning fails, keep the edge off and diagnose the isolated project. Do not replace the relay with an administrator password. The local test certificate is self-signed. The test commands below use its exact file or public key without installing a system-wide trust root.

The [example server](../rehearsal/nginx/example.conf) serves only `web/` at `/holiday-rush/`. On a dedicated host use a trusted certificate, the exact public HTTPS origin and server name, and the private gateway address. Configure those on the new instance before provisioning. Use a dedicated origin with no unrelated applications. Terminate TLS at this proxy and preserve the real client address. If another proxy is unavoidable, accept client address information only from explicitly trusted upstreams.

### Verify and revert

Use only an isolated local HTTPS site. These tests create native analyses and withdraw the test handovers. The optional `--parallel` test checks that another owner can withdraw during 12 concurrent status requests. It uses the same two exercises and prints timings for this instance only. The browser tests use `playwright-core` with an installed Chromium browser (Edge by default). They intercept off-origin traffic and exclude live model requests.

```sh
python -m scripts.verify_handover --port 58715 --certificate "$HR_TLS_DIR/desk.crt" --parallel
export HR_URL=https://localhost:58715
export HR_TEST_CERT="$HR_TLS_DIR/desk.crt"
node tests/warehouse-overview.cjs
node tests/joint-plan.cjs
node tests/shift-site.cjs
```

To disable public handover, omit the `shift.conf` include in the dedicated vhost, test the configuration with `nginx -t` and reload nginx. Reload the desk and verify the two shift methods are unavailable and the joint planner still works. This removes the public route and discovery header. The private application and records stay in the exercise instance. Keep that gateway isolated. An operator can also disable the private application and relay account. For upgrades, prepare and verify a fresh instance. Mixing new files with already loaded Embedded Python workers can invalidate comparisons. Retain the previous verified version during a cutover.

## Exchange contract

The site advertises `X-HR-Handover: shift-v1`. Exact path `/holiday-rush/api/holiday-rush/shift` is forwarded only to `/hr-shift/exchange`. GET checks availability. POST requires the configured HTTPS origin, a JSON body containing an `action`, and `X-HR-Shift: 1`. The edge discards client authorization and forwarding headers, provides a dedicated relay identity and supplies the client address. No query string or public Docker access is allowed. The private developer bridge refuses commands on a provisioned site.

| Action | Required input in addition to the signed tab | Result |
| --- | --- | --- |
| `open` | None, no prior tab | A random public slot plus its Secure, HttpOnly, Strict, path-scoped cookie. This operation starts no analysis. |
| `start` | Full `scenario`, `decisionId` | A new or previously started run for this tab. Only a feasible synthetic exercise can start. |
| `check` | None | The current status and verified evidence for the bound exercise. |
| `confirm` | `scenario`, `decisionId`, current `version` and selected `snapshotId` | A versioned human review. Repeating the identical confirmation returns the same review. |
| `invite`, `recovery` | `decisionId`, `version`, `accessVersion` | A single-use reader or owner ticket. Only confirmed results can be shared for reading. |
| `read`, `takeover` | Matching `ticket` with an unbound tab | Atomically consume the ticket and grant its specific role. |
| `withdraw` | `decisionId`, `version` | Permanent withdrawal for this exercise, visible on recheck. A repeated confirmation cannot revive it. |
| `leave` | None | Release a reader or a withdrawn tab. An active owner receives 409. A still-valid tab can also clean up an expired exercise. |

If the exercise expires before the tab cookie, leaving returns 200 and removes the expired access indexes. If the cookie itself has expired, leaving returns 403. The browser clears its local binding and subsequent `open` requests prune expired access indexes in small batches.

After opening, send the slot in `X-HR-Tab`. The slot, run ID, snapshot ID or order ID alone grants no access. The server derives the exercise scope. Ticket values do not enter links, web storage, analysis inputs or access logs. The browser receives the raw code only on explicit creation and accepts it through a masked field. Treat clipboard history as sensitive. Exercise access and ticket digests expire separately from the native audit history. A bounded cleanup on new sessions removes expired access indexes. The native reports and sample-only exercise records stay with the isolated volume.

The original `HolidayRushRead` role retains database read access. The relay user only has a marker role. Inside the dedicated password-authenticated IRIS application that role receives `HolidayRushRead` and `HRShiftOperator`. The operator has database-level read/write access in this disposable SC instance, plus SELECT on the native SAM metadata it needs. It receives no new SQL INSERT, UPDATE or DELETE grants for contest tables. This is why a separate exercise database is essential. This application accepts only fixed operations and has no arbitrary query interface. The agent has no relay credentials, ticket operation or write tool.

The site verifies a signed grant inside a short [IRIS transaction](https://docs.intersystems.com/irislatest/csp/docbook/DocBook.UI.Page.cls?KEY=GEPYTHON_reference_core). The fresh ERP read and exact planning run outside the lock. Before committing, it verifies the grant again, binds the computation to the original inputs and rechecks the current record, issue, native results and proof. No raw proof is accepted from the browser. Leaving and withdrawing do not wait for a new solution. Failed updates roll back.

At most four native jobs may be waiting or running together. The service counts native jobs under the submission lock, including work that has been withdrawn but has yet to finish. When the queue fills, new submissions return 429 with `SHIFT_QUEUE` without using a run. Check back after a worker cycle. Existing reviews, transfers, withdrawals and the joint planner remain available. A deployment permits up to 128 successful new runs, at most eight per minute across the instance and six per client address per five-minute window. Counters use fixed windows and short-lived keyed address digests. Temporary address or minute limits return 429 with `SHIFT_RATE` and an ISO 8601 UTC `error.retryAt` for the end of the last applicable window. The desk shows that time in the browser’s time zone. A gateway 429 without a known reset time uses a generic retry message. The cumulative cap returns 429 with `SHIFT_LIMIT` and removes the start button while keeping handover recovery available. The per-instance cap persists across restarts to bound snapshot storage. Existing approvals remain accessible up to their deadlines. At the limit use the read-only comparison or prepare another clean exercise instance. The edge separately limits handover traffic to 4 requests per second with a burst allowance of 13 and the ordinary API to 12 per second with a burst allowance of 28. Body caps are 20,000 bytes and 32 KiB respectively. Shared exit addresses share these limits.

An invalid or expired grant returns 403. Changed versions and premature confirmations return 409. A full queue, exhausted run budget or edge rate limit returns 429. Temporary contention or a verification failure may return 503. Recheck before retrying a submission. All of these leave the independent planner usable when its own read-only service is healthy.

See the [IRIS REST guide](https://docs.intersystems.com/irislatest/csp/docbook/DocBook.UI.Page.cls?KEY=GREST_csprest), nginx [proxy](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) and [request limiting](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html) references and the OWASP [session](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [request forgery](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) guides.
