import { fetchWeatherHumidity, isAbortError } from '../api.js';
import {
  escapeHtml,
  formatNumber,
  formatTimestamp,
  normalizeStation,
  renderBadge,
  renderErrorBanner,
  renderSkeletonCards,
  renderSkeletonRows,
} from '../format.js';

const MODE_META = {
  recorded: {
    label: 'Recorded Observation',
    badgeVariant: 'info',
    badgeIcon: '◷',
    badgeText: 'Recorded Demo Fixture',
    description: 'Single historical NWS KCXY observation fixture isolated from the Dec 11 ERP snapshot.',
  },
  demo: {
    label: 'Synthetic Demo Replay',
    badgeVariant: 'warn',
    badgeIcon: '▶',
    badgeText: 'Synthetic Demo Replay',
    description: 'Explicitly labeled synthetic replay input used for two-hour threshold & idempotent issue verification.',
  },
  live: {
    label: 'Live NWS Observation',
    badgeVariant: 'ready',
    badgeIcon: '◉',
    badgeText: 'Live NWS Observation',
    description: 'Live upstream NWS observation for the Harrisburg station.',
  },
};

export function createHumidityView({ panel, onWeatherUpdate }) {
  const state = {
    mode: 'recorded', // 'recorded' | 'demo' | 'live'
    data: null,
    loading: false,
    error: null,
    mounted: false,
  };

  let els = {};

  function mount() {
    if (state.mounted) {
      return;
    }
    panel.innerHTML = `
      <div class="stack-md">
        <div class="alert-box alert-warn" role="note" aria-label="Outdoor weather disclaimer">
          <div class="cell-primary">
            <span aria-hidden="true">⚠</span>
            Outdoor Weather Signal (Advisory Only) — Not an Indoor Warehouse Sensor Reading
          </div>
          <span class="cell-secondary" style="color: inherit;">
            Use high outdoor humidity strictly as an indoor inspection trigger; confirm conditions with warehouse sensors or floor checks.
          </span>
        </div>

        <section class="section-card" aria-label="Humidity signal source controls">
          <div class="sim-row">
            <div>
              <h2 class="section-title">Humidity Signal &amp; Indoor Inspection Alerts</h2>
              <p class="section-subtitle">
                Project Rule: 2 consecutive valid hourly observations &gt;= 85% RH within a 2-hour freshness window.
                Reading status is strictly read-only and never auto-creates an issue.
              </p>
            </div>
            <div class="sim-group">
              <div class="segmented-group" id="humidity-mode-group" role="radiogroup" aria-label="Weather observation source mode">
                <button type="button" role="radio" class="seg-btn is-active" data-weather-mode="recorded" aria-checked="true" tabindex="0">Recorded Observation</button>
                <button type="button" role="radio" class="seg-btn" data-weather-mode="demo" aria-checked="false" tabindex="-1">Synthetic Demo Replay</button>
                <button type="button" role="radio" class="seg-btn" data-weather-mode="live" aria-checked="false" tabindex="-1">Live NWS Observation</button>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="humidity-refresh-btn">↻ Refresh Status</button>
            </div>
          </div>
        </section>

        <div id="humidity-error-mount"></div>
        <div id="humidity-content-mount"></div>
      </div>
    `;

    els = {
      modeGroup: panel.querySelector('#humidity-mode-group'),
      refreshBtn: panel.querySelector('#humidity-refresh-btn'),
      errorMount: panel.querySelector('#humidity-error-mount'),
      contentMount: panel.querySelector('#humidity-content-mount'),
    };

    bindListeners();
    state.mounted = true;
  }

  function bindListeners() {
    els.modeGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-weather-mode]');
      if (!btn) return;
      load({ mode: btn.getAttribute('data-weather-mode') });
    });

    els.modeGroup.addEventListener('keydown', (event) => {
      const buttons = Array.from(els.modeGroup.querySelectorAll('[data-weather-mode]'));
      const idx = buttons.indexOf(document.activeElement);
      if (idx === -1) return;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        const next = buttons[(idx + delta + buttons.length) % buttons.length];
        next.focus();
        load({ mode: next.getAttribute('data-weather-mode') });
      }
    });

    els.refreshBtn.addEventListener('click', () => {
      load({ mode: state.mode });
    });

    els.errorMount.addEventListener('click', (event) => {
      if (event.target.closest('[data-retry-action="humidity"]')) {
        load({ mode: state.mode });
        return;
      }
      const switchBtn = event.target.closest('[data-switch-weather-mode]');
      if (switchBtn) {
        load({ mode: switchBtn.getAttribute('data-switch-weather-mode') });
      }
    });
  }

  async function load({ mode = state.mode } = {}) {
    mount();
    state.mode = ['recorded', 'demo', 'live'].includes(mode) ? mode : 'recorded';
    syncModeToggle();

    state.loading = true;
    state.error = null;
    render();

    try {
      const data = await fetchWeatherHumidity({ mode: state.mode });
      state.data = data;
      state.loading = false;
      state.error = null;
      if (typeof onWeatherUpdate === 'function') {
        onWeatherUpdate(data, null);
      }
      render();
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
      if (typeof onWeatherUpdate === 'function') {
        onWeatherUpdate(null, error);
      }
      render();
    }
  }

  function syncModeToggle() {
    for (const btn of els.modeGroup.querySelectorAll('[data-weather-mode]')) {
      const active = btn.getAttribute('data-weather-mode') === state.mode;
      btn.setAttribute('aria-checked', String(active));
      btn.classList.toggle('is-active', active);
      btn.tabIndex = active ? 0 : -1;
    }
  }

  function render() {
    syncModeToggle();

    if (state.error) {
      const fallbackButtons =
        state.mode === 'live'
          ? `
            <button type="button" class="btn btn-secondary btn-sm" data-switch-weather-mode="recorded">Switch to Recorded Observation</button>
            <button type="button" class="btn btn-secondary btn-sm" data-switch-weather-mode="demo">Switch to Synthetic Demo Replay</button>
          `
          : '';
      els.errorMount.innerHTML = renderErrorBanner({
        title: `Unable to load ${MODE_META[state.mode].label}`,
        error: state.error,
        retryAction: 'humidity',
        extraButtonsHtml: fallbackButtons,
      });
    } else {
      els.errorMount.innerHTML = '';
    }

    if (state.loading && !state.data) {
      els.contentMount.innerHTML = `
        <div class="stack-md">
          ${renderSkeletonCards(2)}
          <section class="section-card">${renderSkeletonRows(4)}</section>
        </div>
      `;
      return;
    }

    if (!state.data) {
      els.contentMount.innerHTML = state.error
        ? `<div class="empty-state">No weather observation data loaded for the selected source mode.</div>`
        : '';
      return;
    }

    const activeMode = state.data.mode || state.mode;
    const meta = MODE_META[activeMode] || MODE_META.recorded;
    const station = normalizeStation(state.data.station);
    const observations = Array.isArray(state.data.observations) ? state.data.observations : [];
    const latestObs = observations.at(-1) || null;
    const evalState = state.data.state || 'Unknown';
    const issueId = state.data.issueId || '';
    const issueState = state.data.issueState || '';

    els.contentMount.innerHTML = `
      <div class="stack-md">
        <section class="section-card" aria-label="Weather observation summary">
          <div class="sim-row">
            <div class="sim-group">
              ${renderBadge(meta.badgeVariant, meta.badgeIcon, meta.badgeText)}
              <span class="badge badge-neutral mono">Station: ${escapeHtml(station.id)}${station.name ? ` (${escapeHtml(station.name)})` : ''}</span>
              ${renderEvaluationBadge(evalState)}
            </div>
            <div class="cell-secondary mono">
              Weather Observation Timeline: ${latestObs ? escapeHtml(formatTimestamp(latestObs.observedAt)) : 'No observations'}
              (Separate from ERP Snapshot)
            </div>
          </div>

          <p class="section-subtitle" style="margin-top: 8px;">${escapeHtml(meta.description)}</p>

          <div class="kpi-grid" style="margin-top: 12px; grid-template-columns: repeat(3, minmax(0, 1fr));">
            <article class="kpi-card">
              <div class="kpi-label"><span>Latest Outdoor Humidity</span><span class="mono">wmoUnit:percent</span></div>
              <div class="kpi-value mono">${latestObs ? `${formatNumber(latestObs.humidity)}% RH` : '—'}</div>
              <div class="kpi-meta mono">${latestObs ? escapeHtml(formatTimestamp(latestObs.observedAt)) : 'Missing observation'}</div>
            </article>

            <article class="kpi-card">
              <div class="kpi-label"><span>Rule Evaluation</span><span class="mono">2 × &gt;= 85% RH</span></div>
              <div class="kpi-value" style="font-size: 18px;">${escapeHtml(evalState)}</div>
              <div class="kpi-meta">${observations.length} observation(s) in current window</div>
            </article>

            <article class="kpi-card">
              <div class="kpi-label"><span>SCO Inspection Issue</span><span class="mono">/scdata/v1/issues</span></div>
              <div class="kpi-value mono" style="font-size: 18px;">${issueId ? escapeHtml(issueId) : 'None Linked'}</div>
              <div class="kpi-meta">${renderIssueStateBadge(issueState, issueId)}</div>
            </article>
          </div>
        </section>

        <div class="two-col-grid">
          <section class="section-card" aria-label="Observations log">
            <h3 class="section-title">Hourly Observation Window</h3>
            <p class="section-subtitle">Freshness &amp; 85% RH rule readback from <code>GET /api/holiday-rush/weather/humidity</code>.</p>
            ${
              observations.length === 0
                ? `<div class="empty-state" style="margin-top: 10px;">No observations returned for this weather source.</div>`
                : `<div class="table-wrap" style="margin-top: 10px;">
                    <table class="data-table data-table-static">
                      <thead>
                        <tr>
                          <th>Observed Timestamp</th>
                          <th>Outdoor Humidity</th>
                          <th>Threshold (&gt;= 85%)</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${observations
                          .map((obs) => {
                            const rh = Number(obs.humidity);
                            const meets = Number.isFinite(rh) && rh >= 85;
                            return `
                              <tr>
                                <td class="mono">${escapeHtml(formatTimestamp(obs.observedAt))}</td>
                                <td class="mono cell-primary">${formatNumber(obs.humidity)}% RH</td>
                                <td>${
                                  meets
                                    ? renderBadge('warn', '▲', '>= 85% High Humidity')
                                    : renderBadge('ready', '✓', 'Below 85%')
                                }</td>
                              </tr>
                            `;
                          })
                          .join('')}
                      </tbody>
                    </table>
                  </div>`
            }
          </section>

          <section class="section-card" aria-label="SCO issue and readback details">
            <h3 class="section-title">SCO Inspection Issue Status</h3>
            <p class="section-subtitle">
              Backend integration registers indoor inspection tasks idempotently per warehouse, rule, source, and episode start.
              This UI check is strictly read-only.
            </p>
            <div class="stack-sm" style="margin-top: 12px;">
              <div class="diff-list-box">
                <div class="kv-grid">
                  <div class="kv-item">
                    <span class="kv-label">Linked SCO Issue ID</span>
                    <span class="kv-value mono">${escapeHtml(issueId || 'No issue created for current state')}</span>
                  </div>
                  <div class="kv-item">
                    <span class="kv-label">Issue State</span>
                    <span class="kv-value">${renderIssueStateBadge(issueState, issueId)}</span>
                  </div>
                  <div class="kv-item">
                    <span class="kv-label">Source Mode</span>
                    <span class="kv-value mono">${escapeHtml(activeMode)} (${escapeHtml(meta.badgeText)})</span>
                  </div>
                  <div class="kv-item">
                    <span class="kv-label">Station</span>
                    <span class="kv-value mono">${escapeHtml(station.id)}</span>
                  </div>
                </div>
              </div>
              ${renderOptionalIssueLists(state.data)}
            </div>
          </section>
        </div>
      </div>
    `;
  }

  function renderEvaluationBadge(evalState) {
    const s = String(evalState || '');
    if (/trigger|alert|created|high/i.test(s)) {
      return renderBadge('warn', '⚠', s);
    }
    if (/awaiting|pending/i.test(s)) {
      return renderBadge('info', '◷', s);
    }
    if (/stale|missing|error/i.test(s)) {
      return renderBadge('blocked', '!', s);
    }
    if (/below|normal|ok|clear/i.test(s)) {
      return renderBadge('ready', '✓', s);
    }
    return renderBadge('neutral', '•', s || 'Unknown');
  }

  function renderIssueStateBadge(issueState, issueId) {
    const raw = String(issueState || '');
    if (raw === 'linked') {
      return renderBadge('info', '≡', 'SCO Inspection Issue Linked');
    }
    if (raw === 'eligible') {
      return renderBadge('warn', '◷', 'Meets Threshold · Awaiting SCO Issue');
    }
    if (raw === 'notTriggered') {
      return renderBadge('neutral', '•', 'No Issue Triggered');
    }
    if (/existing|duplicate|reused|linked/i.test(raw)) {
      return renderBadge('info', '≡', raw.includes('Existing') ? raw : 'Existing Issue Linked (No Duplicate Created)');
    }
    if (/created|open/i.test(raw) || (issueId && !raw)) {
      return renderBadge('warn', '✓', raw || 'Inspection Issue Active');
    }
    return renderBadge('neutral', '•', raw || 'No Issue Created');
  }

  function renderOptionalIssueLists(data) {
    const blocks = [];
    if (Array.isArray(data.issues) && data.issues.length > 0) {
      blocks.push(`
        <div class="diff-list-box">
          <h4>Humidity Inspection Issues (${data.issues.length})</h4>
          <ul class="diff-order-list">
            ${data.issues
              .map(
                (i) => `
              <li class="diff-order-item">
                <span class="mono cell-primary">${escapeHtml(i.issueId || i.id || '—')}</span>
                <span class="cell-secondary">${escapeHtml(i.status || '')} ${escapeHtml(i.episodeStart || i.createdAt || '')}</span>
              </li>
            `,
              )
              .join('')}
          </ul>
        </div>
      `);
    }
    if (Array.isArray(data.nativeExpiredIssues) && data.nativeExpiredIssues.length > 0) {
      blocks.push(`
        <div class="diff-list-box">
          <h4>Native ProductInventoryCube Expired Issues (${data.nativeExpiredIssues.length})</h4>
          <ul class="diff-order-list">
            ${data.nativeExpiredIssues
              .map(
                (i) => `
              <li class="diff-order-item">
                <span class="mono cell-primary">${escapeHtml(i.issueId || i.id || '—')}</span>
                <span class="cell-secondary">${escapeHtml(i.impactedObjectType || 'ProductInventory')} · ${escapeHtml(i.status || '')}</span>
              </li>
            `,
              )
              .join('')}
          </ul>
        </div>
      `);
    }
    return blocks.join('');
  }

  return {
    mount,
    load,
  };
}
