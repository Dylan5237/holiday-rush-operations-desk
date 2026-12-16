const channels = new Map();

export function getApiBase() {
  const configured = typeof window !== 'undefined' && window.__HOLIDAY_RUSH_API_BASE__
    ? String(window.__HOLIDAY_RUSH_API_BASE__)
    : new URL('./api/holiday-rush', import.meta.url).pathname;
  return configured.replace(/\/+$/, '');
}

export class ApiError extends Error {
  constructor({ status = 0, code = 'UNKNOWN_ERROR', message = 'Request failed.', isNetworkError = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.isNetworkError = isNetworkError;
    this.isContextMismatch = status === 409 || /CONTEXT|VERSION|STALE|MISMATCH/i.test(String(code));
  }
}

export function isAbortError(error) {
  return Boolean(error && error.name === 'AbortError');
}

export function abortChannel(channel) {
  const existing = channels.get(channel);
  if (existing) {
    existing.abort();
    channels.delete(channel);
  }
}

function abortAndCreateSignal(channel) {
  abortChannel(channel);
  const controller = new AbortController();
  channels.set(channel, controller);
  return {
    controller,
    signal: controller.signal,
    cleanup() {
      if (channels.get(channel) === controller) {
        channels.delete(channel);
      }
    },
  };
}

async function readPayload(response) {
  const rawText = await response.text();
  let payload = null;
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const code = payload?.error?.code || `HTTP_${response.status}`;
    const message = payload?.error?.message || response.statusText || `HTTP ${response.status} error`;
    throw new ApiError({ status: response.status, code, message });
  }

  if (!payload || typeof payload !== 'object') {
    throw new ApiError({
      status: response.status,
      code: 'INVALID_JSON',
      message: 'Server returned an empty or non-JSON response.',
    });
  }

  return payload;
}

async function requestJson(path, params = {}, channel = 'default', { timeoutMs = 20000 } = {}) {
  const base = getApiBase();
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') {
      continue;
    }
    query.set(key, String(value));
  }

  const qs = query.toString();
  const url = `${base}${path}${qs ? `?${qs}` : ''}`;
  const { controller, signal, cleanup } = abortAndCreateSignal(channel);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    const payload = await readPayload(response);
    if (path === '/health') payload.localGateway = response.headers.get('X-HR-Local-Gateway');
    return payload;
  } catch (error) {
    if (timedOut) {
      throw new ApiError({
        status: 0,
        code: 'REQUEST_TIMEOUT',
        message: 'The read-only request took too long. The engine may be busy; retry or check the backend.',
        isNetworkError: true,
      });
    }
    if (isAbortError(error) || error instanceof ApiError) {
      throw error;
    }
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: error?.message || 'Unable to reach Holiday Rush REST API.',
      isNetworkError: true,
    });
  } finally {
    clearTimeout(timer);
    cleanup();
  }
}

async function postJson(path, body = {}, channel = 'post', { timeoutMs = 30000 } = {}) {
  const base = getApiBase();
  const url = `${base}${path}`;
  const { controller, signal, cleanup } = abortAndCreateSignal(channel);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });
    return await readPayload(response);
  } catch (error) {
    if (timedOut) {
      throw new ApiError({
        status: 0,
        code: 'REQUEST_TIMEOUT',
        message: 'The read-only request took too long. The engine may be busy; retry or check the backend.',
        isNetworkError: true,
      });
    }
    if (isAbortError(error) || error instanceof ApiError) {
      throw error;
    }
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: error?.message || 'Unable to reach Holiday Rush REST API.',
      isNetworkError: true,
    });
  } finally {
    clearTimeout(timer);
    cleanup();
  }
}

export function fetchHealth(channel = 'health') {
  return requestJson('/health', {}, channel);
}

export function fetchDispatchOverview({ pickDay }, channel = 'dispatch-overview') {
  return requestJson('/dispatch/overview', { pickDay }, channel);
}

export function fetchLotHoldDemoCase() {
  return requestJson('/dispatch/challenge', {}, 'lot-hold-demo-case');
}

export function fetchDispatchLotHold({ lotId, pickDay, context }, channel = 'fefo-lot-hold') {
  return requestJson(
    '/dispatch/lot-hold',
    {
      ...requestContext(context),
      lotId,
      pickDay,
    },
    channel,
  );
}

export function fetchDispatchOrder({ orderId, pickDay }, channel = 'dispatch-order') {
  return requestJson(`/dispatch/orders/${encodeURIComponent(orderId)}`, { pickDay }, channel);
}

export function fetchDispatchSimulate(
  {
    pickDay,
    orderId,
    shipmentLineId,
    sku,
    extraQty,
    availableDate,
    expirationDate,
    compareToExtra,
    context,
  },
  channel = 'dispatch-simulate',
) {
  const params = {
    ...requestContext(context),
    pickDay,
    orderId,
    shipmentLineId,
    sku,
    extraQty,
    availableDate,
    expirationDate,
  };
  if (compareToExtra !== null && compareToExtra !== undefined && compareToExtra !== '') {
    params.compareToExtra = compareToExtra;
  }
  return requestJson('/dispatch/simulate', params, channel, { timeoutMs: 30000 });
}

export function fetchDispatchUnlockPreview(
  {
    orderId,
    pickDay,
    shipmentLineId,
    sku,
    availableDate,
    expirationDate,
    context,
  },
  channel = 'dispatch-unlock',
) {
  return requestJson(
    `/dispatch/orders/${encodeURIComponent(orderId)}/unlock-preview`,
    {
      ...requestContext(context),
      pickDay,
      shipmentLineId,
      sku,
      availableDate,
      expirationDate,
    },
    channel,
  );
}

function requestContext(context) {
  const { warehouseId, snapshotDate, datasetVersion, ruleVersion } = context || {};
  return { warehouseId, snapshotDate, datasetVersion, ruleVersion };
}

export function fetchInventoryFefo({ itemId, lotId, pickDay }, channel = 'fefo') {
  return requestJson('/inventory/fefo', { itemId, lotId, pickDay }, channel);
}

export function fetchSuppliersOtd({ basis, supplierId }, channel = 'suppliers') {
  return requestJson('/suppliers/otd', { basis, supplierId }, channel);
}

export function fetchWeatherHumidity({ mode }, channel = 'weather') {
  return requestJson('/weather/humidity', { mode }, channel);
}

export function fetchWeatherProduction() {
  return requestJson('/weather/production', {}, 'weather-production');
}

export function fetchWarehouseOverview({ pickDay }, channel = 'warehouse-overview') {
  return requestJson('/warehouse/overview', { pickDay }, channel);
}

export function fetchAgentStatus(channel = 'agent-status') {
  return requestJson('/agent/status', {}, channel);
}

export function fetchAgentBrief({ pickDay, weatherMode } = {}, channel = 'agent-brief') {
  return postJson('/agent/brief', { pickDay, weatherMode }, channel);
}

export function askAgent({ question, pickDay, weatherMode, sessionId } = {}, channel = 'agent-ask') {
  return postJson('/agent/ask', { question, pickDay, weatherMode, sessionId }, channel, { timeoutMs: 75000 });
}

export function fetchPartnerToday({ pickDay, weatherMode } = {}, channel = 'partner-today') {
  return requestJson('/partner/today', { pickDay, weatherMode }, channel);
}

export function fetchJointChoices(context) {
  return requestJson('/dispatch/joint', context, 'joint-choices');
}

export function calculateJoint(scenario) {
  return postJson('/dispatch/joint', scenario, 'joint-plan');
}

export function fetchPartnerArtifact({ kind, params, pickDay, weatherMode } = {}, channel = 'partner-artifact') {
  return postJson('/partner/artifact', { kind, params, pickDay, weatherMode }, channel, { timeoutMs: 30000 });
}

export function askPartner({ question, pickDay, weatherMode, sessionId, focus } = {}, channel = 'partner-ask') {
  return postJson('/partner/ask', { question, pickDay, weatherMode, sessionId, focus }, channel, { timeoutMs: 75000 });
}
