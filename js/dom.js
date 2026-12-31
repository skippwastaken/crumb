/** h('button', { class: 'btn', onclick }, 'Save'). Text is always inserted as text, never as HTML. */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false));
  return el;
}

const PATHS = {
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8v8M12 8v8M16 8v8',
  bolt: 'M13 3 5 14h6l-1 7 8-11h-6z',
  photo: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  light: 'M9 21h6M10 17h4M8 14a6 6 0 1 1 8 0c-1 1-1.5 1.5-1.5 3h-5c0-1.5-.5-2-1.5-3Z',
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true })) svg.setAttribute(k, v);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}

export function svg(tag, attrs, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

// ---- bottom sheet ----

const dialog = document.getElementById('sheet');
let cleanup = null;

/** Shows (or replaces) the sheet. `back` adds a back button; `onLeave` runs when this content goes away. */
export function openSheet({ title, body, back, tall, onLeave }) {
  leave();
  cleanup = onLeave ?? null;
  dialog.classList.toggle('tall', !!tall);
  dialog.replaceChildren(
    h('div', { class: 'sheet-head' },
      back && h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Back', onclick: back }, icon('back')),
      h('h2', { id: 'sheet-title', tabindex: -1 }, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: closeSheet }, icon('close'))),
    h('div', { class: 'sheet-body' }, body));
  if (!dialog.open) dialog.showModal();
  (dialog.querySelector('[autofocus]') ?? dialog.querySelector('h2')).focus();
}

function leave() {
  const fn = cleanup;
  cleanup = null;
  fn?.();
}
export function closeSheet() {
  if (!dialog.open) return;
  dialog.close();
  leave();
  dialog.replaceChildren();
}
// The close event arrives late, so skip it if another sheet has opened since.
dialog.addEventListener('close', () => { if (!dialog.open) { leave(); dialog.replaceChildren(); } });
dialog.addEventListener('click', (e) => { if (e.target === dialog) closeSheet(); });

// Keep the sheet above the iPhone keyboard, which otherwise covers it.
const vv = window.visualViewport;
function fitKeyboard() {
  const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  document.documentElement.style.setProperty('--kb', (kb > 80 ? kb : 0) + 'px');
}
vv?.addEventListener('resize', fitKeyboard);
vv?.addEventListener('scroll', fitKeyboard);

// ---- toast ----

const toastEl = document.getElementById('toast');
let toastTimer;
export function toast(message, action) {
  clearTimeout(toastTimer);
  toastEl.replaceChildren(message);
  if (action) {
    toastEl.append(h('button', { type: 'button', onclick: () => { toastEl.replaceChildren(); action.run(); } }, action.label));
  }
  toastTimer = setTimeout(() => toastEl.replaceChildren(), action ? 6000 : 3000);
}
