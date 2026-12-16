import { fetchPartnerArtifact, fetchPartnerToday, isAbortError } from '../api.js';
import { evidenceChip } from '../answer.js';
import { tr } from './joint.js';
import { copyText, draftText, escapeHtml, formatInt, formatTimestamp, parseChaseArtifact, renderErrorBanner } from '../format.js';

const CATEGORY = {
  'standup-brief': 'Daily standup',
  'chase-message': 'Supplier chase',
  'hold-notice': 'Quality',
  'customer-impact': 'Customer care',
  'policy-memo': 'Pick policy',
};

const FALLBACK_MATERIALS = [
  { kind: 'standup-brief', title: 'Standup brief', description: 'Review status, decisions and next steps for the floor huddle.' },
  { kind: 'chase-message', title: 'Supplier chase message', description: 'Draft to the selected supplier with the PO, quantity, ETA and the ask.' },
  { kind: 'hold-notice', title: 'Conditional hold notice', description: 'Inspection checklist and prepared hold/reassignment plan; not executed.' },
  { kind: 'customer-impact', title: 'Customer-impact list', description: 'The blocked orders, ranked by promise date, for customer service.' },
  { kind: 'policy-memo', title: 'Policy memo', description: 'Promise-date versus count-first plans, with entered and displaced orders.' },
];

const DECISION_FOR_KIND = {
  'standup-brief': 'candy-canes',
  'chase-message': 'candy-canes',
  'hold-notice': 'gingerbread-hold',
  'customer-impact': 'candy-canes',
  'policy-memo': 'policy',
};

function boundaryOf(artifact) {
  const section = (artifact?.sections || []).find((item) => item.heading === 'Boundary');
  return (section?.blocks || []).find((block) => block.type === 'note')?.text || 'Read-only. No business data was changed and nothing was sent.';
}

export function createActionsView({ panel, getPickDay, getWeatherMode, getPartner, getChaseContext, getReviewMaterial, regenerateReviewBrief, onNavigate, onOpenView, onData }) {
  const state = {
    mounted: false,
    data: null,
    loading: false,
    error: null,
    selectedKind: 'standup-brief',
    cache: {},
    artifactLoading: false,
    artifactError: null,
    confirmRegenerate: false,
  };

  let els = {};

  function mount() {
    if (state.mounted) return;
    panel.innerHTML = `
      <div class="actions-view">
        <header class="actions-head">
          <div class="actions-head-copy">
            <span class="actions-kicker">Prepared materials</span>
            <p>Review before sharing. Nothing is sent or executed.</p>
          </div>
          <div class="actions-head-side" id="actions-head-side"></div>
        </header>
        <div class="actions-context" id="actions-context"></div>
        <div class="actions-layout">
          <aside class="actions-list" id="actions-list" aria-label="Prepared materials"></aside>
          <section class="actions-editor" id="actions-editor" aria-live="polite"></section>
        </div>
      </div>
    `;
    els = {
      headSide: panel.querySelector('#actions-head-side'),
      context: panel.querySelector('#actions-context'),
      list: panel.querySelector('#actions-list'),
      editor: panel.querySelector('#actions-editor'),
    };
    panel.addEventListener('click', onClick);
    panel.addEventListener('input', onInput);
    state.mounted = true;
  }

  // Keep independent, pre-review edits recoverable, but never promote them to
  // the reviewed handoff. Resolve again on export as well as when rendering.
  function material(kind) {
    return getReviewMaterial(kind) || state.cache[kind];
  }

  function materials() {
    const catalog = state.data?.artifacts || [];
    if (!catalog.length) return FALLBACK_MATERIALS;
    return catalog.map((item) => ({
      ...item,
      title: item.title || FALLBACK_MATERIALS.find((row) => row.kind === item.kind)?.title || item.kind,
      // The API catalog describes the default shipment. The review may use a different PO.
      description: FALLBACK_MATERIALS.find((row) => row.kind === item.kind)?.description || item.description || '',
    }));
  }

  async function load(route = {}) {
    mount();
    if (route.kind && materials().some((item) => item.kind === route.kind)) {
      state.selectedKind = route.kind;
    }
    state.confirmRegenerate = false;
    state.loading = !getPartner?.();
    state.error = null;
    render();
    if (getPartner?.()) {
      state.data = getPartner();
      state.loading = false;
      render();
      ensureArtifact(state.selectedKind);
      return;
    }
    try {
      const data = await fetchPartnerToday({ pickDay: getPickDay(), weatherMode: getWeatherMode() });
      state.data = data;
      state.loading = false;
      if (typeof onData === 'function') onData(data);
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
    }
    render();
    if (!state.error) ensureArtifact(state.selectedKind);
  }

  function render() {
    if (!state.mounted) return;
    renderHeader();
    renderList();
    renderEditor();
  }

  function renderHeader() {
    const context = state.data?.context || {};
    els.headSide.innerHTML = `
      <span class="badge badge-neutral">Read-only</span>
    `;
    els.context.innerHTML = `
      <div><span>Pick Day</span><strong class="mono">${escapeHtml(context.pickDay || getPickDay())}</strong></div>
      <div><span>ERP Snapshot</span><strong class="mono">${escapeHtml(context.snapshotDate || '—')}</strong></div>
      <div><span>Weather basis</span><strong>${escapeHtml(state.data?.scenario?.humidityLabel || getWeatherMode())}</strong></div>
      <div><span>Dataset</span><strong class="mono">${escapeHtml(String(context.datasetVersion || '').slice(0, 12) || '—')}</strong></div>
    `;
  }

  function renderList() {
    if (state.loading) {
      els.list.innerHTML = '<div class="actions-skeleton"></div><div class="actions-skeleton"></div><div class="actions-skeleton"></div>';
      return;
    }
    if (state.error) {
      els.list.innerHTML = '';
      return;
    }
    els.list.innerHTML = `
      <div class="actions-list-head"><span>${formatInt(materials().length)} materials</span><span>Generated from engine data</span></div>
      ${materials()
        .map((item) => {
          const selected = item.kind === state.selectedKind;
          const cached = material(item.kind);
          return `
            <button type="button" class="actions-item${selected ? ' is-selected' : ''}" data-artifact-kind="${escapeHtml(item.kind)}" aria-pressed="${selected}">
              <span class="actions-item-top"><span class="actions-category">${escapeHtml(CATEGORY[item.kind] || 'Material')}</span><span class="actions-item-state">${cached?.blocked ? 'On hold' : cached?.previous != null ? 'Re-check' : cached ? (cached.edited ? 'Edited' : 'Prepared') : 'Draft'}</span></span>
              <span class="actions-item-title">${escapeHtml(item.title)}</span>
              <span class="actions-item-desc">${escapeHtml(item.description || '')}</span>
            </button>`;
        })
        .join('')}
    `;
  }

  function currentContext() {
    return state.data?.context || {};
  }

  function staleReason(kind, cache) {
    if (cache?.joint) return cache.blocked || '';
    if (cache?.previous != null) return 'Review status changed after this brief was edited.';
    if (!cache?.artifact || cache.signature || cache.reviewedDraft) return '';
    const artifact = cache.artifact;
    if (artifact.scenario?.pickDay && artifact.scenario.pickDay !== getPickDay()) {
      return `Generated for Pick Day ${artifact.scenario.pickDay}; the workspace is now on ${getPickDay()}.`;
    }
    if (artifact.scenario?.weatherMode && artifact.scenario.weatherMode !== getWeatherMode()) {
      return `Generated with the ${artifact.scenario.weatherMode} weather basis; the workspace now uses ${getWeatherMode()}.`;
    }
    if (kind === 'chase-message' || kind === 'standup-brief') {
      const chase = getChaseContext?.();
      if (chase) {
        const params = artifact.params || {};
        if (params.lineId && chase.lineId && params.lineId !== chase.lineId) {
          return 'The selected chase line changed after this draft was generated.';
        }
        if (Number(params.askQty) !== Number(chase.askQty) || String(params.availableDate) !== String(chase.availableDate)) {
          return 'The chase assumptions changed after this draft was generated.';
        }
      }
    }
    return '';
  }

  function renderEditor() {
    if (state.loading) {
      els.editor.innerHTML = `<div class="today-loading-panel"><span class="today-loading-dot"></span><span>Preparing the action kit…</span></div>`;
      return;
    }
    if (state.error) {
      els.editor.innerHTML = renderErrorBanner({ title: 'The action kit could not load the pinned snapshot', error: state.error, retryAction: 'actions-retry' });
      return;
    }
    const item = materials().find((row) => row.kind === state.selectedKind) || materials()[0];
    if (!item) {
      els.editor.innerHTML = '<div class="today-empty">No prepared materials are available.</div>';
      return;
    }
    const cache = material(item.kind);
    const earlier = cache !== state.cache[item.kind] && state.cache[item.kind]?.edited
      ? `<details class="actions-previous"><summary>Earlier standalone edits · outside this review</summary><pre>${escapeHtml(state.cache[item.kind].body)}</pre></details>` : '';
    if (cache?.blocked) {
      els.editor.innerHTML = `<div class="today-empty">
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(cache.blocked)}</p>
        <button type="button" class="btn btn-secondary btn-sm" data-action="open-decision">Open the decision in Today →</button>
        ${earlier}
      </div>`;
      return;
    }
    if (state.artifactLoading && !cache) {
      els.editor.innerHTML = `<div class="today-loading-panel"><span class="today-loading-dot"></span><span>Preparing ${escapeHtml(item.title)} from the engine…</span></div>`;
      return;
    }
    if (state.artifactError && !cache) {
      els.editor.innerHTML = renderErrorBanner({ title: 'The material could not be prepared', error: state.artifactError, retryAction: 'actions-artifact-retry' });
      return;
    }
    if (!cache) {
      els.editor.innerHTML = `<div class="today-empty">Choose a material to prepare it from the current snapshot.</div>`;
      return;
    }
    const artifact = cache.artifact;
    const lineFacts = artifact.sections?.find(section => section.heading === 'Line facts')?.blocks[0]?.rows;
    const stale = staleReason(item.kind, cache);
    els.editor.innerHTML = `
      <div class="actions-editor-head">
        <div>
          <div class="actions-editor-meta"><span class="actions-category">${escapeHtml(CATEGORY[item.kind] || 'Material')}</span><span class="badge badge-draft">Draft · not sent</span></div>
          <h3>${escapeHtml(artifact.title)}</h3>
          <p>${cache.joint ? `${tr('Joint plan · read only', '联合方案 · 只读')} · ${artifact.decisionId.slice(0,10)}` :
            cache.signature || cache.reviewedDraft ? 'Morning Review · current session' : escapeHtml(item.description || '')}</p>
        </div>
        <div class="actions-editor-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="copy" ${stale || !cache.body ? 'disabled' : ''}>Copy</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="download" ${stale || !cache.body ? 'disabled' : ''}>Download .md</button>
          ${cache.joint ? '' : cache.reviewedDraft
            ? '<button type="button" class="btn btn-ghost btn-sm" data-action="open-draft">Edit in Today →</button>'
            : `<button type="button" class="btn btn-ghost btn-sm" data-action="regenerate">${state.confirmRegenerate ? 'Confirm regenerate' : 'Regenerate'}</button>`}
        </div>
      </div>
      ${cache.previous != null ? `<div class="today-draft-stale is-edited">
        <strong>Review status changed after this brief was edited.</strong>
        <span>Current preview only. Regenerate before sharing.</span>
        <details class="actions-previous"><summary>Previous edits · out of date</summary><pre>${escapeHtml(cache.previous)}</pre></details>
      </div>` : stale ? `<div class="today-draft-stale ${cache.edited ? 'is-edited' : ''}">
        <strong>${cache.edited ? 'Manual edits may not match the current context.' : 'This material is out of date.'}</strong>
        <span>${escapeHtml(stale)} Regenerating replaces the current text${cache.edited ? ' and your manual edits' : ''}.</span>
        <button type="button" class="btn btn-secondary btn-xs" data-action="regenerate">${state.confirmRegenerate ? 'Confirm regenerate' : 'Regenerate'}</button>
      </div>` : ''}
      ${earlier}
      <textarea class="actions-body" id="actions-body" spellcheck="true" ${cache.joint || cache.reviewedDraft || stale ? 'readonly' : ''}>${escapeHtml(cache.body)}</textarea>
      <p class="actions-boundary">${escapeHtml(boundaryOf(artifact))}</p>
      <details class="actions-sources">
        <summary class="actions-sources-head">Verified sources <span>· ${(artifact.sources || []).length}</span></summary>
        <div class="actions-meta-line">
          <span>Prepared <strong>${escapeHtml(formatTimestamp(artifact.generatedAt || ''))}</strong></span>
          <span>Source <strong>${escapeHtml(artifact.scenario?.humidityLabel || getWeatherMode())}</strong></span>
          <span>Pick Day <strong class="mono">${escapeHtml(artifact.scenario?.pickDay || currentContext().pickDay || getPickDay())}</strong></span>
        </div>
        ${lineFacts ? `<dl class="kv-grid">${lineFacts.map(([key, value]) =>
          `<div class="kv-item"><dt class="kv-label">${escapeHtml(key)}</dt><dd class="kv-value">${escapeHtml(value)}</dd></div>`).join('')}</dl>` : ''}
        <div class="brief-evidence">${(artifact.sources || []).map((source) => evidenceChip(source)).join('') || '<span class="cell-secondary">No record links for this material.</span>'}</div>
      </details>
      <div class="actions-footer">
        <button type="button" class="btn btn-secondary btn-sm" data-action="open-decision">Open the decision in Today →</button>
        ${cache.edited ? '<span class="cell-secondary">Edited in this browser</span>' : ''}
      </div>
    `;
  }

  async function ensureArtifact(kind, force = false) {
    if (!kind) return;
    const handoff = getReviewMaterial(kind);
    if (handoff) {
      if (force && handoff.signature) regenerateReviewBrief();
      render();
      return;
    }
    if (state.cache[kind] && !force && (state.cache[kind].edited || !staleReason(kind, state.cache[kind]))) return;
    if (force && state.cache[kind]?.edited && !state.confirmRegenerate) {
      state.confirmRegenerate = true;
      render();
      return;
    }
    state.confirmRegenerate = false;
    // The shared channel cancels the previous request when Sam switches materials.
    // Only the newest choice may clear the loading state or display an error.
    const pending = Symbol(kind);
    state.selectedKind = kind;
    state.artifactLoading = pending;
    state.artifactError = null;
    render();
    try {
      const params = {};
      if (kind === 'chase-message' || kind === 'standup-brief') {
        const chase = getChaseContext?.();
        if (chase) {
          params.lineId = chase.lineId;
          params.askQty = chase.askQty;
          params.availableDate = chase.availableDate;
        }
      }
      const artifact = await fetchPartnerArtifact({
        kind,
        params,
        pickDay: getPickDay(),
        weatherMode: getWeatherMode(),
      }, 'actions-artifact');
      if (state.artifactLoading !== pending) return;
      const body = kind === 'chase-message' ? draftText({ kind, ...parseChaseArtifact(artifact) }) : artifact.body;
      state.cache[kind] = { artifact, body, edited: false };
      state.artifactLoading = false;
    } catch (error) {
      if (state.artifactLoading !== pending) return;
      state.artifactLoading = false;
      state.artifactError = error;
    }
    render();
  }

  function onClick(event) {
    const item = event.target.closest('[data-artifact-kind]');
    if (item) {
      state.selectedKind = item.getAttribute('data-artifact-kind');
      state.confirmRegenerate = false;
      render();
      ensureArtifact(state.selectedKind);
      return;
    }
    const retry = event.target.closest('[data-retry-action]');
    if (retry) {
      const action = retry.getAttribute('data-retry-action');
      if (action === 'actions-retry') load();
      if (action === 'actions-artifact-retry') ensureArtifact(state.selectedKind, true);
      return;
    }
    const evidence = event.target.closest('[data-evidence-type]');
    if (evidence) {
      const type = evidence.getAttribute('data-evidence-type');
      const id = evidence.getAttribute('data-evidence-id');
      const itemId = evidence.getAttribute('data-evidence-item');
      if (type && id && typeof onNavigate === 'function') onNavigate({ type, id, itemId });
      return;
    }
    const action = event.target.closest('[data-action]')?.getAttribute('data-action');
    if (!action) return;
    const cache = material(state.selectedKind);
    if (action === 'copy' || action === 'download') {
      if (!cache?.body || cache.blocked || staleReason(state.selectedKind, cache)) return;
    }
    if (action === 'copy' && cache) {
      copyText(cache.body).then((ok) => {
        const button = els.editor.querySelector('[data-action="copy"]');
        if (button && ok) {
          const previous = button.textContent;
          button.textContent = 'Copied';
          window.setTimeout(() => { if (button.isConnected) button.textContent = previous; }, 1400);
        }
      });
      return;
    }
    if (action === 'download' && cache) {
      const blob = new Blob([cache.body], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = cache.artifact?.filename || 'holiday-rush-material.md';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      return;
    }
    if (action === 'regenerate') {
      ensureArtifact(state.selectedKind, true);
      return;
    }
    if (action === 'open-draft') {
      onOpenView('brief', { decision: DECISION_FOR_KIND[state.selectedKind], tab: 'draft' });
      return;
    }
    if (action === 'open-decision') {
      if (typeof onOpenView === 'function') {
        if (cache?.joint) return onOpenView('brief', { tab: 'joint' });
        onOpenView('brief', { decision: DECISION_FOR_KIND[state.selectedKind] || 'candy-canes' });
      }
    }
  }

  function onInput(event) {
    if (event.target.id !== 'actions-body') return;
    const cache = material(state.selectedKind);
    if (!cache || cache.joint || cache.blocked || cache.reviewedDraft || staleReason(state.selectedKind, cache)) return;
    cache.body = event.target.value;
    els.editor.querySelectorAll('[data-action="copy"], [data-action="download"]').forEach((button) => {
      button.disabled = !cache.body;
    });
    cache.edited = true;
    state.confirmRegenerate = false;
    const stateTag = els.list.querySelector(`[data-artifact-kind="${state.selectedKind}"] .actions-item-state`);
    if (stateTag) stateTag.textContent = 'Edited';
  }

  return {
    load,
    getMaterials: () => materials(),
  };
}
