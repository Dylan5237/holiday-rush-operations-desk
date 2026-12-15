import { escapeHtml, formatInt, renderBadge } from './format.js';

const MODE_META = {
  live: { variant: 'ready', icon: '●', text: 'Live AI' },
  replay: { variant: 'info', icon: '▶', text: 'Recorded walkthrough' },
  disabled: { variant: 'warn', icon: '—', text: 'No live AI' },
};

export const EVIDENCE_ICONS = {
  order: '#',
  item: '▣',
  supplier: '⌂',
  shipment: '↦',
  lot: '◫',
  issue: '⚠',
  policy: '▦',
  decision: '◆',
};

const NAVIGABLE = new Set(['order', 'item', 'supplier', 'shipment', 'issue', 'lot', 'policy']);

export function modeBadge(answer, status) {
  if (answer?.answerSource === 'joint') {
    const zh = document.documentElement.lang === 'zh-CN';
    if (answer.mode === 'live') return renderBadge('ready', '✓', zh ? 'AI 选取证据 · 引擎核算' : 'AI-selected view · engine facts');
    if (answer.mode === 'fallback') return renderBadge('warn', '!', zh ? 'AI 未通过校验 · 仅展示核算结果' : 'AI withheld · verified plan only');
    return renderBadge('info', '✓', zh ? '联合引擎复算' : 'Recomputed plan');
  }
  if (answer?.answerSource === 'simulation') return renderBadge('warn', '!', 'Simulation · AI advice withheld');
  const mode = answer?.mode || status?.mode || 'disabled';
  const meta = MODE_META[mode] || MODE_META.disabled;
  const model = answer?.model || status?.model;
  const label = mode === 'live' && model ? `${meta.text} · ${model}` : meta.text;
  return renderBadge(meta.variant, meta.icon, label);
}

export function groundingBadge(answer) {
  const report = answer?.groundingReport;
  const unmatched = report?.unmatched?.length || 0;
  const failed = report?.failedClaims?.length || 0;
  if (answer?.grounding === 'partial') {
    if (unmatched) return renderBadge('warn', '!', `${unmatched} figure${unmatched === 1 ? '' : 's'} need review`);
    if (failed) return renderBadge('warn', '!', 'Business claim needs review');
    return renderBadge('warn', '!', 'Grounding needs review');
  }
  if (answer?.grounding === 'full') {
    const derived = report?.derived?.length || 0;
    return renderBadge('ready', '✓', derived ? `Figures traced · ${derived} derived` : 'Figures traced to tools');
  }
  return '';
}

export function evidenceBadge(answer) {
  const evidence = answer?.groundingReport?.evidence;
  if (!evidence || !evidence.total) return '';
  if (answer?.evidenceStatus === 'partial') {
    return renderBadge('warn', '!', `${evidence.unverified} of ${evidence.total} records unverified`);
  }
  return renderBadge('ready', '✓', `${evidence.verified}/${evidence.total} records verified`);
}

export function renderGroundingReport(answer) {
  const report = answer?.groundingReport;
  if (!report) return '';
  const unmatched = report.unmatched || [];
  const failed = report.failedClaims || [];
  const evidence = report.evidence || {};
  return `
    <details class="grounding-report">
      <summary>
        Grounding report · ${formatInt(report.checked || 0)} figures checked ·
        ${formatInt(unmatched.length)} unmatched · ${formatInt(evidence.verified || 0)}/${formatInt(evidence.total || 0)} records verified
      </summary>
      <div class="grounding-report-body">
        ${
          unmatched.length
            ? `<div><strong>Unmatched figures</strong><ul>${unmatched
                .map((item) => `<li><span class="mono">${escapeHtml(item.value)}</span> — ${escapeHtml(item.context || '')}</li>`)
                .join('')}</ul></div>`
            : '<p class="cell-secondary">Every cited number appears in a tool field or a documented derived field.</p>'
        }
        ${
          failed.length
            ? `<div><strong>Failed business claims</strong><ul>${failed
                .map((claim) => `<li>${escapeHtml(claim.text || '')} <span class="cell-secondary">(expected ${escapeHtml((claim.expected || []).join(', ') || 'no tool field')})</span></li>`)
                .join('')}</ul></div>`
            : ''
        }
        ${
          report.derived?.length
            ? `<div><strong>Documented derived figures</strong> <span class="mono">${escapeHtml(report.derived.join(', '))}</span></div>`
            : ''
        }
      </div>
    </details>
  `;
}

export function confidenceBadge(answer) {
  const confidence = answer?.confidence;
  if (!confidence) return '';
  const variant = confidence === 'high' ? 'ready' : confidence === 'low' ? 'warn' : 'neutral';
  return renderBadge(variant, '', `${confidence} confidence`);
}

export function evidenceChip(item, { interactive = true } = {}) {
  if (!item || !item.id) return '';
  const type = String(item.type || 'record');
  const label = String(item.label || item.id);
  const verified = item.verified !== false;
  const mark = `<span class="evidence-mark ${verified ? 'is-ok' : 'is-warn'}" aria-hidden="true">${verified ? '✓' : '!'}</span>`;
  const text = `<span class="evidence-label">${escapeHtml(label)}</span>`;
  const title = `${verified ? 'Verified' : 'Unverified'} ${type}: ${label}`;
  if (interactive && NAVIGABLE.has(type) && verified) {
    return `<button type="button" class="evidence-chip${verified ? '' : ' is-unverified'}" title="${escapeHtml(title)}" data-evidence-type="${escapeHtml(type)}" data-evidence-id="${escapeHtml(String(item.id))}" data-evidence-item="${escapeHtml(String(item.itemId || ''))}" data-evidence-label="${escapeHtml(label)}">${mark}${text}</button>`;
  }
  return `<span class="evidence-chip is-static${verified ? '' : ' is-unverified'}" title="${escapeHtml(title)}">${mark}${text}</span>`;
}

export function renderMetrics(metrics, { compact = false } = {}) {
  if (!Array.isArray(metrics) || metrics.length === 0) return '';
  return `
    <div class="brief-metrics${compact ? ' is-compact' : ''}">
      ${metrics
        .map(
          (metric) => `
        <div class="brief-metric">
          <span class="brief-metric-label">${escapeHtml(metric.label || 'Metric')}</span>
          <strong class="brief-metric-value">${escapeHtml(metric.value || '—')}</strong>
          ${metric.detail ? `<span class="brief-metric-detail">${escapeHtml(metric.detail)}</span>` : ''}
        </div>`,
        )
        .join('')}
    </div>
  `;
}

// Break long, verified explanations only at sentence boundaries. Keep every word in order.
function actionParagraphs(detail, joint) {
  if (!detail) return '';
  const paragraphs = [];
  if (joint && typeof Intl.Segmenter === 'function') {
    const sentences = new Intl.Segmenter(document.documentElement.lang, { granularity: 'sentence' });
    let group = '';
    let count = 0;
    for (const { segment } of sentences.segment(detail)) {
      group += segment;
      if (++count % 3 === 0) { paragraphs.push(group); group = ''; }
    }
    if (group) paragraphs.push(group);
  } else {
    paragraphs.push(detail);
  }
  return paragraphs.map(text => `<p class="brief-action-detail">${escapeHtml(text)}</p>`).join('');
}

export function renderActions(actions, { compact = false, joint = false } = {}) {
  if (!Array.isArray(actions) || actions.length === 0) return '';
  const priorityMeta = {
    now: { variant: 'blocked', text: 'Now' },
    next: { variant: 'warn', text: 'Next' },
    watch: { variant: 'info', text: 'Watch' },
  };
  return `
    <ol class="brief-actions${compact ? ' is-compact' : ''}">
      ${actions
        .map((action, index) => {
          const priority = priorityMeta[action.priority] || priorityMeta.next;
          const evidence = (action.evidence || []).map((item) => evidenceChip(item)).join('');
          return `
        <li class="brief-action">
          <div class="brief-action-head">
            <span class="brief-action-index mono">${String(index + 1).padStart(2, '0')}</span>
            ${renderBadge(priority.variant, '', priority.text)}
            <h3 class="brief-action-title">${escapeHtml(action.title || 'Recommended action')}</h3>
          </div>
          ${actionParagraphs(action.detail, joint)}
          ${evidence ? `<div class="brief-evidence">${evidence}</div>` : ''}
        </li>`;
        })
        .join('')}
    </ol>
  `;
}

export function renderTrace(trace, { open = false } = {}) {
  if (!Array.isArray(trace) || trace.length === 0) return '';
  return `
    <details class="brief-trace"${open ? ' open' : ''}>
      <summary>Read-only tool trace · ${trace.length} call${trace.length === 1 ? '' : 's'}</summary>
      <ul class="brief-trace-list">
        ${trace
          .map(
            (call) => `
          <li>
            <span class="brief-trace-name mono">${escapeHtml(call.name || 'tool')}</span>
            ${renderBadge(call.ok ? 'ready' : 'blocked', call.ok ? '✓' : '✕', call.ok ? 'ok' : 'error')}
            ${Number.isFinite(call.ms) ? `<span class="cell-secondary mono">${formatInt(call.ms)} ms</span>` : ''}
            <span class="brief-trace-summary">${escapeHtml(call.summary || '')}</span>
          </li>`,
          )
          .join('')}
      </ul>
    </details>
  `;
}

export function renderAnswerCard(answer) {
  const caveats = answer?.caveats || [];
  const joint = answer?.answerSource === 'joint';
  return `
    <article class="ask-answer">
      <div class="ask-answer-meta">
        ${modeBadge(answer)}
        ${joint ? '' : confidenceBadge(answer)}
        ${groundingBadge(answer)}
        ${evidenceBadge(answer)}
        ${answer?.contextUsed ? renderBadge('info', '↺', 'Uses prior turns') : ''}
        ${answer?.scenario?.humidityLabel ? renderBadge('neutral', '', `Humidity: ${answer.scenario.humidityLabel}`) : ''}
      </div>
      ${joint ? `<h4 class="ask-answer-headline">${escapeHtml(answer.headline)} · ${escapeHtml(answer.decisionId.slice(0,10))}</h4>` :
        `<h4 class="ask-answer-headline">${escapeHtml(answer?.headline || 'Answer')}</h4>
        ${answer?.summary ? `<p class="ask-answer-summary">${escapeHtml(answer.summary)}</p>` : ''}`}
      ${renderMetrics(answer?.metrics, { compact: true })}
      ${renderActions(answer?.actions, { compact: true, joint })}
      ${joint ? `<details class="ask-joint-context"><summary>${document.documentElement.lang === 'zh-CN' ? '计算条件与核验记录' : 'Assumptions and verification'}</summary>
        <p>${escapeHtml(answer.summary)}</p>` : ''}
      ${
        caveats.length
          ? `<ul class="ask-caveats">${caveats.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
          : ''
      }
      ${renderGroundingReport(answer)}
      ${renderTrace(answer?.toolTrace)}
      ${joint ? '</details>' : ''}
    </article>
  `;
}
