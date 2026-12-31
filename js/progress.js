import * as store from './store.js';
import { dayKey, parseNum, round1, shiftDay, totals } from './nutrition.js';
import { closeSheet, h, openSheet, svg, toast } from './dom.js';

const LB = 2.2046226218;
const fmt = (n) => Math.round(n).toLocaleString();
const date = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const short = (key) => date(key).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const long = (key) => date(key).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });

export async function renderProgress(state, rerender) {
  const from = shiftDay(state.today, -6);
  const [entries, weights] = await Promise.all([store.entriesBetween(from, state.today), store.all('weights')]);
  const days = Array.from({ length: 7 }, (_, i) => {
    const key = shiftDay(from, i);
    return { key, ...totals(entries.filter((e) => e.date === key)) };
  });
  return [h('h1', { class: 'title' }, 'Progress'), caloriesCard(days, state.settings.kcalGoal), weightCard(state, weights, rerender)];
}

function caloriesCard(days, goal) {
  const logged = days.filter((d) => d.kcal > 0);
  const card = h('section', { class: 'card stack' }, h('h2', null, 'Calories, last 7 days'));
  if (!logged.length) {
    card.append(h('p', { class: 'muted' }, 'Log some food and your week will show up here.'));
    return card;
  }
  const average = logged.reduce((s, d) => s + d.kcal, 0) / logged.length;
  const resting = `Average ${fmt(average)} over ${logged.length} logged ${logged.length === 1 ? 'day' : 'days'}`;
  const max = Math.max(goal ?? 0, ...days.map((d) => d.kcal)) * 1.05;
  const readout = h('p', { class: 'readout muted', 'aria-live': 'polite' }, resting);
  const buttons = days.map((d) => h('button', {
    type: 'button',
    'aria-label': `${long(d.key)}: ${d.kcal ? fmt(d.kcal) + ' calories' : 'nothing logged'}`,
    onclick: () => pick(d), onpointerenter: (e) => { if (e.pointerType === 'mouse') pick(d, true); },
  }, h('i', { style: { height: (d.kcal / max) * 100 + '%' } })));
  let picked = null;
  function pick(d, hover) {
    picked = picked === d && !hover ? null : d;
    buttons.forEach((b, i) => (picked ? b.setAttribute('aria-pressed', String(days[i] === picked)) : b.removeAttribute('aria-pressed')));
    readout.textContent = picked ? `${long(d.key)}: ${d.kcal ? fmt(d.kcal) + ' calories' : 'nothing logged'}` : resting;
  }
  card.append(
    readout,
    h('div', { class: 'bars' }, buttons, goal ? h('div', { class: 'goal', style: { bottom: (goal / max) * 100 + '%' } }, h('span', null, `Goal ${fmt(goal)}`)) : null),
    h('div', { class: 'days', 'aria-hidden': true }, days.map((d) => h('span', null, date(d.key).toLocaleDateString(undefined, { weekday: 'short' })))),
    h('details', null, h('summary', null, 'Show as a table'),
      h('table', null,
        h('thead', null, h('tr', null, ['Day', 'Calories', 'Protein', 'Carbs', 'Fat'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, days.map((d) => h('tr', null, h('td', null, short(d.key)), h('td', null, fmt(d.kcal)), ['protein', 'carbs', 'fat'].map((k) => h('td', null, `${Math.round(d[k])} g`))))))));
  return card;
}

function weightCard(state, all, rerender) {
  const unit = state.settings.weightUnit;
  const show = (kg) => round1(unit === 'lb' ? kg * LB : kg);
  const since = shiftDay(state.today, -89);
  const rows = all.filter((w) => w.date >= since).sort((a, b) => (a.date < b.date ? -1 : 1));
  const latest = all.reduce((a, w) => (!a || w.date > a.date ? w : a), null);

  const card = h('section', { class: 'card stack' },
    h('div', { class: 'split' }, h('h2', null, 'Weight'),
      h('button', { type: 'button', class: 'btn', onclick: () => weightSheet(state, unit, latest && show(latest.kg), rerender) }, 'Log weight')));
  if (!latest) {
    card.append(h('p', { class: 'muted' }, 'No weights logged yet.'));
    return card;
  }
  const change = rows.length > 1 ? round1(show(rows.at(-1).kg) - show(rows[0].kg)) : null;
  const resting = `${show(latest.kg)} ${unit} on ${short(latest.date)}` + (change != null ? `, ${change === 0 ? 'no change' : `${change > 0 ? 'up' : 'down'} ${Math.abs(change)} ${unit}`} since ${short(rows[0].date)}` : '');
  const readout = h('p', { class: 'readout muted', 'aria-live': 'polite' }, resting);
  card.append(readout);
  if (rows.length > 1) card.append(weightChart(rows, show, unit, readout, resting));
  if (rows.length) {
    card.append(h('details', null, h('summary', null, 'Show as a table'),
      h('table', null,
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Day'), h('th', { scope: 'col' }, unit), h('th', null, h('span', { class: 'sr' }, 'Delete')))),
        h('tbody', null, rows.toReversed().map((w) => h('tr', null, h('td', null, short(w.date)), h('td', null, show(w.kg)),
          h('td', null, h('button', {
            type: 'button', class: 'link', 'aria-label': `Delete ${short(w.date)}`,
            onclick: async () => {
              await store.remove('weights', w.date);
              await rerender();
              toast('Deleted', { label: 'Undo', run: async () => { await store.put('weights', w); await rerender(); } });
            },
          }, 'Delete'))))))));
  }
  return card;
}

function weightChart(rows, show, unit, readout, resting) {
  const W = 340, H = 180, L = 38, R = 12, T = 10, B = 24;
  const xs = rows.map((r) => date(r.date).getTime()), ys = rows.map((r) => show(r.kg));
  const span = Math.max(...ys) - Math.min(...ys);
  const step = [1, 2, 5, 10, 20, 50].find((s) => span / s <= 3) ?? 100;
  const lo = Math.floor(Math.min(...ys) / step) * step;
  const hi = Math.max(lo + step, Math.ceil(Math.max(...ys) / step) * step);
  const x = (t) => L + ((t - xs[0]) / (xs.at(-1) - xs[0])) * (W - L - R);
  const y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);

  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `Weight: ${resting}` });
  for (let v = lo; v <= hi; v += step) {
    const tick = svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' });
    tick.textContent = v;
    chart.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: 'var(--line)' }), tick);
  }
  const first = svg('text', { x: L, y: H - 5 }), last = svg('text', { x: W - R, y: H - 5, 'text-anchor': 'end' });
  first.textContent = short(rows[0].date);
  last.textContent = short(rows.at(-1).date);
  const cross = svg('line', { y1: T, y2: H - B, stroke: 'var(--ink-2)', visibility: 'hidden' });
  const dot = svg('circle', { r: 5, fill: 'var(--accent)', stroke: 'var(--card)', 'stroke-width': 2 });
  const place = (i) => { dot.setAttribute('cx', x(xs[i])); dot.setAttribute('cy', y(ys[i])); cross.setAttribute('x1', x(xs[i])); cross.setAttribute('x2', x(xs[i])); };
  place(rows.length - 1);
  chart.append(first, last, cross,
    svg('polyline', { points: rows.map((_, i) => `${x(xs[i])},${y(ys[i])}`).join(' '), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), dot);

  const track = (e) => {
    const box = chart.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let near = 0;
    xs.forEach((t, i) => { if (Math.abs(x(t) - px) < Math.abs(x(xs[near]) - px)) near = i; });
    place(near);
    cross.setAttribute('visibility', 'visible');
    readout.textContent = `${long(rows[near].date)}: ${ys[near]} ${unit}`;
  };
  const reset = () => { place(rows.length - 1); cross.setAttribute('visibility', 'hidden'); readout.textContent = resting; };
  chart.addEventListener('pointerdown', track);
  chart.addEventListener('pointermove', track);
  chart.addEventListener('pointerleave', reset);
  chart.addEventListener('pointercancel', reset);
  return chart;
}

function weightSheet(state, unit, previous, rerender) {
  const err = h('p', { class: 'err', role: 'alert' });
  openSheet({
    title: 'Log weight',
    body: h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        const f = e.target.elements;
        const value = parseNum(f.weight.value);
        if (!value) { err.textContent = 'Enter your weight as a number.'; f.weight.focus(); return; }
        try {
          await store.put('weights', { date: f.date.value || dayKey(), kg: unit === 'lb' ? value / LB : value });
          closeSheet();
          await rerender();
          toast('Weight saved');
        } catch (x) { err.textContent = 'Could not save. ' + (x.message ?? ''); }
      },
    },
    h('label', { class: 'bigfield' },
      h('input', { name: 'weight', inputmode: 'decimal', autocomplete: 'off', maxlength: 5, placeholder: previous ?? '0', autofocus: true, 'aria-label': `Weight in ${unit}` }),
      h('span', { class: 'muted' }, unit)),
    h('label', { class: 'field' }, h('span', null, 'Day'), h('input', { class: 'datein', type: 'date', name: 'date', value: state.today, max: state.today })),
    err,
    h('button', { class: 'btn primary wide' }, 'Save')),
  });
}
