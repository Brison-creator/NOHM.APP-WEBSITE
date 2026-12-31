// The state picker: a big field that opens a sheet with a search box and
// every state. A combobox with a listbox inside a modal <dialog>, so the
// browser keeps focus in it, closes it on Escape and hides the page behind it.
import { findStates } from './states.js';

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};

/** Puts the picker in the plain select's place. `onPick(state)` runs after the sheet has closed. */
export function makePicker(select, states, onPick) {
  let chosen = null, shown = [], active = -1, then = null, opener = null;

  const value = el('span', { class: 'field__value' }, 'Pick your state');
  const hint = el('span', { class: 'field__change' }, 'Choose');
  const field = el('button', { type: 'button', class: 'field', id: 'state-field', 'aria-haspopup': 'dialog' }, value, hint);
  const label = document.querySelector(`label[for="${select.id}"]`);
  label.id = 'state-label';
  label.htmlFor = field.id;
  value.id = 'state-value';
  hint.id = 'state-hint';
  field.setAttribute('aria-labelledby', 'state-label state-value state-hint');

  const input = el('input', {
    type: 'text', id: 'state-search', class: 'sheet__search', placeholder: 'Search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', autofocus: '',
    role: 'combobox', 'aria-label': 'Search states', 'aria-autocomplete': 'list', 'aria-expanded': 'true', 'aria-controls': 'state-list',
  });
  const list = el('ul', { id: 'state-list', class: 'sheet__list', role: 'listbox', 'aria-label': 'States' });
  const none = el('p', { class: 'sheet__none', role: 'status' });
  const close = el('button', { type: 'button', class: 'sheet__close' }, 'Close');
  const sheet = el('dialog', { class: 'sheet', 'aria-labelledby': 'sheet-title' },
    el('div', { class: 'sheet__top' }, el('h2', { id: 'sheet-title' }, 'Pick your state'), close, input), none, list);

  function mark(i) {
    active = i;
    [...list.children].forEach((row, n) => row.classList.toggle('is-active', n === i));
    if (i < 0) return input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-activedescendant', list.children[i].id);
    list.children[i].scrollIntoView({ block: 'nearest' });
  }
  function draw() {
    shown = findStates(states, input.value);
    list.replaceChildren(...shown.map((s) => el('li', { id: `state-${s.slug}`, role: 'option', 'aria-selected': String(s === chosen) }, s.name)));
    none.textContent = shown.length ? '' : 'No state by that name.';
    list.scrollTop = 0;
    mark(input.value.trim() ? (shown.length ? 0 : -1) : shown.indexOf(chosen));
  }
  function show(state) {
    chosen = state;
    value.textContent = state ? state.name : 'Pick your state';
    hint.textContent = state ? 'Change' : 'Choose';
    field.classList.toggle('field--picked', Boolean(state));
  }
  function open(from = field, after = null) {
    opener = from;
    then = after;
    input.value = '';
    sheet.showModal();
    draw();
  }
  function pick(state) {
    const after = then;
    show(state);
    sheet.close();
    onPick(state);
    after?.(state);
  }

  field.addEventListener('click', () => open());
  close.addEventListener('click', () => sheet.close());
  sheet.addEventListener('close', () => { then = null; opener?.focus(); });
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); }); // the page behind it
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const last = shown.length - 1;
    if (e.key === 'ArrowDown' && last >= 0) mark(active >= last ? 0 : active + 1);
    else if (e.key === 'ArrowUp' && last >= 0) mark(active <= 0 ? last : active - 1);
    else if (e.key === 'Enter') { if (shown[active]) pick(shown[active]); }
    else return;
    e.preventDefault();
  });
  list.addEventListener('click', (e) => {
    const row = e.target.closest('[role="option"]');
    if (row) pick(shown[[...list.children].indexOf(row)]);
  });
  // Dragging the list puts a phone's keyboard away, so the rows under it show.
  list.addEventListener('touchmove', () => input.blur(), { passive: true });

  select.replaceWith(field);
  document.body.append(sheet);
  return { show, open };
}
