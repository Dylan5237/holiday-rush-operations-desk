// The public adapter stores only an opaque tab ID. Its matching cookie is HttpOnly.
// The original owner key is still accepted only by the loopback development console.
export function shiftSession() {
  const secure = location.protocol === 'https:';
  const local = location.protocol === 'http:' && location.hostname === '127.0.0.1';
  const api = new URL('../api/holiday-rush/', import.meta.url);
  const endpoint = secure ? new URL('shift',api) : '/_local/rehearsal';
  const storage = secure ? 'holiday-rush.shift-tab.v1' : 'holiday-rush.sco-exercise.v1';
  let id = '';

  function bind(value) {
    id = value;
    try {
      if (value) sessionStorage.setItem(storage, value);
      else sessionStorage.removeItem(storage);
    } catch { /* A blocked store makes this an in-memory tab only. */ }
  }

  async function discover() {
    if (!local && !secure) return false;
    const options = { cache: 'no-store', redirect: 'error', mode: 'same-origin' };
    if (secure) {
      const health = await fetch(new URL('health',api),options);
      if (!health.ok || health.headers.get('X-HR-Handover') !== 'shift-v1') return false;
    }
    const status = await fetch(endpoint,options);
    if (!status.ok) return false;
    const info = await status.json();
    if (info?.enabled !== true || (secure && info.protocol !== 'shift-v1')) return false;
    // A same-origin popup can inherit a copy of its opener's sessionStorage.
    // A new window must start empty even if this profile has the matching cookie.
    if (secure && window.opener && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
      bind('');
      return true;
    }
    try {
      const prior = sessionStorage.getItem(storage) || '';
      if ((secure ? /^[a-f0-9]{32}$/ : /^(owner|read)_[a-f0-9]{64}$/).test(prior)) id = prior;
    } catch { /* Optional. */ }
    return true;
  }

  async function send(data, slot) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),25000);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (secure) {
        headers['X-HR-Shift'] = '1';
        if (slot) headers['X-HR-Tab'] = slot;
      } else headers['X-HR-Rehearsal'] = 'local';
      const res = await fetch(endpoint, {
        method: 'POST', headers, body: JSON.stringify(data), cache: 'no-store',
        redirect: 'error', mode: 'same-origin', signal: controller.signal,
      });
      const record = await res.json().catch(() => null);
      if (!res.ok || !record?.state) {
        const error = new Error(record?.error?.code || (res.status === 429 ? 'SHIFT_RATE' : 'SHIFT_UNAVAILABLE'));
        error.status = res.status;
        if (res.status === 429 && typeof record?.error?.retryAt === 'string') {
          error.retryAt = Date.parse(record.error.retryAt);
        }
        throw error;
      }
      return record;
    } finally {
      clearTimeout(timer);
    }
  }

  async function request(body) {
    if (body.action === 'leave') {
      if (secure && id) {
        try { await send(body,id); }
        catch (error) { if (error.status !== 403) throw error; }
      }
      bind('');
      return null;
    }
    const redeem = ['read','takeover'].includes(body.action);
    if (secure) {
      const openedHere = !id;
      if (!id) {
        if (body.action !== 'start' && !redeem) throw new Error('SHIFT_DENIED');
        const opened = await send({ action:'open' });
        if (!/^[a-f0-9]{32}$/.test(opened.slot)) throw new Error('SHIFT_UNAVAILABLE');
        bind(opened.slot);
      }
      try { return await send(body,id); }
      catch (error) {
        // Keep the ID after a lost reply. Status can recover a completed submission.
        if (openedHere && [400,403,409,422,429].includes(error.status)) {
          await send({ action:'leave' },id).catch(() => {});
          bind('');
        }
        throw error;
      }
    }
    if (!id && body.action === 'start') {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      bind('owner_' + [...bytes].map(n => n.toString(16).padStart(2,'0')).join(''));
    }
    if (redeem) {
      const record = await send({ action:'check', key:body.ticket });
      bind(body.ticket);
      return record;
    }
    return send({ ...body, key:id });
  }

  return {
    secure, discover, request, bound: () => !!id,
    isOwner: record => secure ? record?.role === 'owner' : id.startsWith('owner_'),
  };
}
