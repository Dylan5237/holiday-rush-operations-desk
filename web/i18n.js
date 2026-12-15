import { chineseMessages } from './messages.zh.js';

const preferenceKey = 'holiday-rush-language';
const attributes = ['aria-label', 'placeholder', 'title', 'alt'];
const normalize = (text) => text.trim().replace(/\s+/g, ' ');
const parameter = /\{(\d+)\}/g;
const exact = new Map();
const parameterized = [];

for (const [source, translation] of chineseMessages) {
  if (!source.includes('{0}')) {
    exact.set(source, translation);
    continue;
  }
  const parts = source.split(/(\{\d+\})/);
  const expression = parts.map((part, index) =>
    index % 2 ? '(.+?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  ).join('');
  const slots = [...source.matchAll(parameter)].map((match) => Number(match[1]));
  const specificity = source.replace(parameter, '').length;
  parameterized.push({ expression: new RegExp(`^${expression}$`), slots, translation, specificity });
}
parameterized.sort((left, right) => right.specificity - left.specificity);

function translate(text) {
  const phrase = normalize(text);
  const direct = exact.get(phrase);
  if (direct) return text.replace(/\S[\s\S]*\S|\S/, () => direct);
  if (!/[A-Za-z]/.test(phrase)) return text;
  for (const { expression, slots, translation } of parameterized) {
    const match = expression.exec(phrase);
    if (!match) continue;
    const values = [];
    slots.forEach((slot, index) => {
      const value = match[index + 1];
      values[slot] = value.length < phrase.length ? translate(value) : value;
    });
    const localized = translation.replace(parameter, (_, slot) => values[slot]);
    return text.replace(/\S[\s\S]*\S|\S/, () => localized);
  }
  return text;
}

const textRecords = new WeakMap();
const attributeRecords = new WeakMap();
const ignored = 'script, style, pre, textarea, svg, [data-language-toggle]';
let locale = 'en';

function localizedRecord(previous, visible) {
  const source = previous?.visible === visible ? previous.source : visible;
  return { source, visible: locale === 'zh-CN' ? translate(source) : source };
}

function localizeNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (!node.parentElement || node.parentElement.closest(ignored)) return;
    const record = localizedRecord(textRecords.get(node), node.data);
    if (record.source !== record.visible || textRecords.has(node)) textRecords.set(node, record);
    if (record.visible !== node.data) node.data = record.visible;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || node.closest(ignored)) return;
  const history = attributeRecords.get(node) || new Map();
  for (const name of attributes) {
    const value = node.getAttribute(name);
    if (value === null) {
      history.delete(name);
      continue;
    }
    const record = localizedRecord(history.get(name), value);
    if (record.source !== record.visible || history.has(name)) history.set(name, record);
    if (record.visible !== value) node.setAttribute(name, record.visible);
  }
  if (history.size) attributeRecords.set(node, history);
}

function localizeTree(root) {
  if (!root.isConnected) return;
  localizeNode(root);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) localizeNode(node);
}

export function originalText(element) {
  return textRecords.get(element.firstChild)?.source ?? element.textContent;
}

export function initializeLanguage(toggle) {
  const root = document.documentElement;
  const options = {
    subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: attributes,
  };
  const observer = new MutationObserver((changes) => {
    if (locale === 'en') return;
    observer.disconnect();
    const added = new Set();
    const changed = new Set();
    for (const change of changes) {
      if (change.type === 'childList') change.addedNodes.forEach((node) => added.add(node));
      else changed.add(change.target);
    }
    for (const node of added) localizeTree(node);
    for (const node of changed) if (node.isConnected) localizeNode(node);
    observer.observe(root, options);
  });

  function setLanguage(next) {
    observer.disconnect();
    locale = next;
    root.lang = next;
    localizeTree(root);
    const chinese = next === 'zh-CN';
    toggle.lang = chinese ? 'en' : 'zh-CN';
    toggle.textContent = chinese ? 'English' : '中文';
    toggle.setAttribute('aria-label', chinese ? 'Switch to English' : '切换为简体中文');
    if (chinese) observer.observe(root, options);
  }

  let saved;
  try { saved = localStorage.getItem(preferenceKey); } catch { /* Use the default when storage is unavailable. */ }
  setLanguage(saved === 'zh-CN' ? 'zh-CN' : 'en');
  toggle.addEventListener('click', () => {
    const next = locale === 'en' ? 'zh-CN' : 'en';
    setLanguage(next);
    document.dispatchEvent(new Event('desk-language'));
    try { localStorage.setItem(preferenceKey, next); } catch { /* Keep the selection for this page. */ }
  });
}
