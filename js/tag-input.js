// The chip input of a tags column (Toolkit v2, 0.14.0): chips for the tags a row has, a box to add one (a comma or Enter
// commits, a chip's x removes it) and tags already used as one-tap suggestions. It is one control in forms, the edit sheet
// and My Base. The value travels in a hidden input named after the column, as the JSON array the column stores, so the
// form code never changes. The HTML and the pure helpers come first; the small DOM part at the end is driven by js/app.js
// (clicks, keys, blur and submit) and edits the control in place, so nothing re-renders while the person types.
import { esc } from './render.js';
import { parseTags, formatTags, cellHasTag } from './tags.js';

const SVG_X = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
export const SUGGESTIONS_MAX = 12;

// New tags from a typed text ("work, health"): the old tags plus the text's, cleaned (trimmed, no repeats, length limits).
export function addTags(tags, text) {
  return parseTags([...parseTags(tags), ...String(text ?? '').split(',')]);
}
export function removeTag(tags, tag) {
  const k = String(tag ?? '').trim().toLowerCase();
  return parseTags(tags).filter((t) => t.toLowerCase() !== k);
}
// The suggestions to offer: used tags the row doesn't have yet, most used first, at most SUGGESTIONS_MAX.
export function suggestionsFor(tags, used) {
  const have = parseTags(tags);
  return (used || []).filter((u) => !cellHasTag(have, u)).slice(0, SUGGESTIONS_MAX);
}

const chipHtml = (t) => `<button type="button" class="tchip" data-act="tag-remove" data-tag="${esc(t)}" aria-label="${esc(`Remove tag ${t}`)}"><span class="tchip-t">${esc(t)}</span>${SVG_X}</button>`;
const suggHtml = (t) => `<button type="button" class="tchip sugg" data-act="tag-add" data-tag="${esc(t)}" aria-label="${esc(`Add tag ${t}`)}">+ ${esc(t)}</button>`;

// d: { key, label, placeholder? }; tags: the row's tags (any cell form); used: every tag used in the column, most used first.
// The suggestions are kept in data-used so the control can recompute them as tags come and go.
export function tagsFieldHtml(d, tags, used, id) {
  const list = parseTags(tags);
  const sugg = suggestionsFor(list, used);
  return `<div class="row field choice-field tags-field" data-tagsin data-used="${esc(JSON.stringify((used || []).slice(0, 40)))}">
    <span class="field-label" id="${esc(id)}-l">${esc(d.label)}</span>
    <div class="tagsin" role="group" aria-labelledby="${esc(id)}-l">
      <input type="hidden" name="${esc(d.key)}" value="${esc(formatTags(list) ?? '')}" data-tags-value>
      <span class="tagsin-chips" data-tags-chips>${list.map(chipHtml).join('')}</span>
      <input type="text" class="tagsin-input" id="${esc(id)}" data-tags-input placeholder="${esc(d.placeholder || (list.length ? 'Add another' : 'Add a tag'))}" enterkeyhint="done" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="${esc(`Add a tag to ${d.label}`)}">
    </div>
    <div class="tagsin-sugg" data-tags-sugg role="group" aria-label="Tags you used before"${sugg.length ? '' : ' hidden'}>${sugg.map(suggHtml).join('')}</div>
  </div>`;
}

// ---- the DOM part (js/app.js calls these) ----
const rootOf = (el) => (el && el.closest ? el.closest('[data-tagsin]') : null);
export const tagsOfRoot = (root) => parseTags(root.querySelector('[data-tags-value]').value);

// Redraw the chips, the suggestions and the hidden value from `tags`, and tell the form the value changed.
function setTags(root, tags) {
  const hidden = root.querySelector('[data-tags-value]');
  const next = formatTags(tags) ?? '';
  root.querySelector('[data-tags-chips]').innerHTML = parseTags(tags).map(chipHtml).join('');
  let used = [];
  try { used = JSON.parse(root.dataset.used || '[]'); } catch { used = []; }
  const sugg = root.querySelector('[data-tags-sugg]');
  const list = suggestionsFor(tags, used);
  sugg.innerHTML = list.map(suggHtml).join('');
  sugg.hidden = !list.length;
  const box = root.querySelector('[data-tags-input]');
  box.placeholder = parseTags(tags).length ? 'Add another' : 'Add a tag';
  if (hidden.value !== next) { hidden.value = next; hidden.dispatchEvent(new Event('input', { bubbles: true })); }
}
// Add what is typed in the box (it may hold several, "a, b"). Returns true when something was added.
export function commitTagText(el) {
  const root = rootOf(el);
  if (!root) return false;
  const box = root.querySelector('[data-tags-input]');
  const text = box.value;
  if (!text.trim()) { box.value = ''; return false; }
  box.value = '';
  setTags(root, addTags(tagsOfRoot(root), text));
  return true;
}
export function tagAdd(el) {
  const root = rootOf(el);
  if (!root) return;
  setTags(root, addTags(tagsOfRoot(root), el.dataset.tag));
  const box = root.querySelector('[data-tags-input]');
  if (box) box.focus({ preventScroll: true });
}
export function tagRemove(el) {
  const root = rootOf(el);
  if (!root) return;
  setTags(root, removeTag(tagsOfRoot(root), el.dataset.tag));
  const box = root.querySelector('[data-tags-input]');
  if (box) box.focus({ preventScroll: true });
}
// Keys in the box: a comma or Enter commits (Enter with an empty box keeps its usual job), Backspace on an empty box
// removes the last tag. Returns true when the key was used.
export function tagKey(el, e) {
  const root = rootOf(el);
  if (!root || e.isComposing || e.keyCode === 229) return false;
  if (e.key === ',' || (e.key === 'Enter' && el.value.trim())) { e.preventDefault(); commitTagText(el); return true; }
  if (e.key === 'Backspace' && el.value === '') {
    const tags = tagsOfRoot(root);
    if (tags.length) { e.preventDefault(); setTags(root, tags.slice(0, -1)); return true; }
  }
  return false;
}
// A comma typed through a phone keyboard (no keydown with key ",") arrives as input: commit the text before it.
export function tagInput(el) {
  if (el.value.includes(',')) commitTagText(el);
}
// Before a form is read: commit whatever is typed in its tag boxes.
export function commitPendingTags(form) {
  form.querySelectorAll('[data-tags-input]').forEach((box) => commitTagText(box));
}
