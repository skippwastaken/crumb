import * as store from './store.js';
import { MEALS, dayKey, mealForHour, normalizeBarcode, parseNum, round1, scale, searchFoods, shiftDay, totals, validBarcode } from './nutrition.js';
import { everydayFoods, lookupBarcode, searchPackaged } from './foods.js';
import { decodePhoto, startScanner } from './scanner.js';
import { closeSheet, h, icon, openSheet, toast } from './dom.js';
import { renderProgress } from './progress.js';

const main = document.getElementById('main');
const tabs = document.getElementById('tabs');
const state = { tab: 'diary', date: dayKey(), today: dayKey(), settings: null };

const fmt = (n) => Math.round(n).toLocaleString();
const grams = (n) => (n == null ? '–' : `${round1(n)} g`);
const keyToDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };

function dayName(key) {
  if (key === state.today) return 'Today';
  if (key === shiftDay(state.today, -1)) return 'Yesterday';
  if (key === shiftDay(state.today, 1)) return 'Tomorrow';
  return keyToDate(key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Wraps an event handler so a storage failure is shown, not swallowed. */
const guard = (fn) => async (...args) => {
  try { await fn(...args); } catch (e) { console.error(e); toast(e?.message || 'Something went wrong. Nothing was saved.'); }
};

// ---- main screens ----

let renderId = 0;
async function render() {
  const id = ++renderId;
  const view = { diary: diaryView, progress: () => renderProgress(state, render), settings: settingsView }[state.tab];
  const content = await view();
  if (id !== renderId) return; // a newer render has started
  main.classList.toggle('no-dock', state.tab !== 'diary');
  main.replaceChildren(...content.filter(Boolean));
  const tab = (key, label) => h('button', { type: 'button', 'aria-current': state.tab === key ? 'page' : null, onclick: () => { state.tab = key; scrollTo(0, 0); refresh(); } }, label);
  tabs.replaceChildren(
    ...(state.tab === 'diary' ? [h('div', { class: 'dock' },
      h('button', { type: 'button', class: 'btn', onclick: () => findFood() }, icon('search'), 'Search'),
      h('button', { type: 'button', class: 'btn', onclick: () => scan() }, icon('scan'), 'Scan'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => quickAdd() }, icon('bolt'), 'Quick'))] : []),
    h('div', { class: 'tabs' }, tab('diary', 'Diary'), tab('progress', 'Progress'), tab('settings', 'Settings')));
}
const refresh = guard(render);

function goToDay(key) {
  state.date = key || state.today;
  refresh();
}

function meter(value, goal) {
  const pct = goal ? Math.min(100, (value / goal) * 100) : 0;
  return h('div', { class: 'meter' + (goal && value > goal ? ' over' : ''), 'aria-hidden': true }, h('i', { style: { width: pct + '%' } }));
}

async function diaryView() {
  const [entries, previous] = await Promise.all([
    store.entriesBetween(state.date, state.date),
    store.entriesBetween(shiftDay(state.date, -1), shiftDay(state.date, -1)),
  ]);
  entries.sort((a, b) => a.createdAt - b.createdAt);
  const { kcalGoal, proteinGoal, carbsGoal, fatGoal } = state.settings;
  const sum = totals(entries);
  const left = kcalGoal - sum.kcal;

  const macro = (label, value, goal) => h('div', null,
    h('span', null, label),
    h('b', null, `${Math.round(value)}${goal ? ` / ${goal}` : ''} g`),
    goal ? meter(value, goal) : null);

  return [
    h('div', { class: 'datebar' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous day', onclick: () => goToDay(shiftDay(state.date, -1)) }, icon('back')),
      h('label', { class: 'date' }, dayName(state.date),
        h('input', { type: 'date', 'aria-label': 'Choose a day', value: state.date, onchange: (e) => goToDay(e.target.value) })),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next day', onclick: () => goToDay(shiftDay(state.date, 1)) }, icon('next'))),
    installHint(),
    h('section', { class: 'card summary', 'aria-label': 'Day total' },
      kcalGoal
        ? [h('p', { class: 'hero' }, fmt(Math.abs(left)), h('small', null, left >= 0 ? 'calories left' : 'calories over')),
          meter(sum.kcal, kcalGoal),
          h('p', { class: 'muted' }, `${fmt(sum.kcal)} eaten of ${fmt(kcalGoal)}`)]
        : [h('p', { class: 'hero' }, fmt(sum.kcal), h('small', null, 'calories eaten')),
          h('button', { type: 'button', class: 'link', onclick: () => { state.tab = 'settings'; refresh(); } }, 'Set a daily goal')],
      h('div', { class: 'macros' }, macro('Protein', sum.protein, proteinGoal), macro('Carbs', sum.carbs, carbsGoal), macro('Fat', sum.fat, fatGoal))),
    ...MEALS.map((meal) => {
      const own = entries.filter((e) => e.meal === meal);
      const before = previous.filter((e) => e.meal === meal);
      return h('section', { class: 'card meal' },
        h('header', null,
          h('h2', null, meal),
          own.length ? h('span', { class: 'num muted' }, fmt(totals(own).kcal)) : null,
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Add food to ${meal}`, onclick: () => findFood({ meal }) }, icon('plus'))),
        own.length ? h('ul', { class: 'rows' }, own.map((e) => h('li', null, entryRow(e)))) : null,
        !own.length && before.length
          ? h('button', { type: 'button', class: 'link', onclick: guard(() => copyMeal(before)) }, `Copy ${dayName(shiftDay(state.date, -1)).toLowerCase()}’s ${meal.toLowerCase()} (${fmt(totals(before).kcal)})`)
          : null);
    }),
  ];
}

const entryRow = (e) => h('button', { type: 'button', class: 'row', onclick: () => (e.food ? foodDetail(e.food, { entry: e }) : quickAdd({ entry: e })) },
  h('span', null, h('b', null, e.name), e.detail ? h('small', null, e.detail) : null),
  h('span', { class: 'kcal' }, fmt(e.kcal)));

async function copyMeal(entries) {
  const now = Date.now();
  const copies = entries.map((e, i) => ({ ...e, id: crypto.randomUUID(), date: state.date, createdAt: now + i }));
  for (const c of copies) await store.put('entries', c);
  await render();
  toast('Copied', { label: 'Undo', run: guard(async () => { for (const c of copies) await store.remove('entries', c.id); await render(); }) });
}

function installHint() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (!ios || navigator.standalone || matchMedia('(display-mode: standalone)').matches) return null;
  return h('section', { class: 'card' },
    h('h2', null, 'Put Crumb on your Home Screen first'),
    h('p', { class: 'muted' }, 'In Safari, tap Share, then Add to Home Screen. Do this before you start logging: the Home Screen app keeps its own diary, separate from this page.'));
}

// ---- saving entries ----

async function saveEntry(fields, existing) {
  const entry = { id: crypto.randomUUID(), date: state.date, createdAt: Date.now(), ...existing, ...fields };
  await store.put('entries', entry);
  closeSheet();
  await render();
  toast(existing ? 'Saved' : `Added ${fmt(entry.kcal)} calories to ${entry.meal}`,
    existing ? null : { label: 'Undo', run: guard(async () => { await store.remove('entries', entry.id); await render(); }) });
  navigator.storage?.persist?.().catch(() => {});
}

const deleteEntry = guard(async (entry) => {
  await store.remove('entries', entry.id);
  closeSheet();
  await render();
  toast('Deleted', { label: 'Undo', run: guard(async () => { await store.put('entries', entry); await render(); }) });
});

const defaultMeal = () => mealForHour(new Date().getHours());

function mealPicker(selected) {
  return h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, 'Meal'),
    MEALS.map((m) => h('label', null, h('input', { type: 'radio', name: 'meal', value: m, checked: m === selected }), h('span', null, m))));
}

const numField = (label, name, value, extra) => h('label', { class: 'field' }, h('span', null, label),
  h('input', { name, inputmode: 'decimal', autocomplete: 'off', value: value ?? '', placeholder: '–', ...extra }));

/** Reads a number field. Blank gives null; anything unreadable stops the save and points at the field. */
function readNum(form, name, { required, positive } = {}) {
  const input = form.elements[name];
  const value = parseNum(input.value);
  const bad = value == null ? required || input.value.trim() !== '' : positive && value === 0;
  if (bad) {
    input.focus();
    throw new Error(input.value.trim() ? 'That number doesn’t look right.' : 'Enter a number first.');
  }
  return value;
}

function sheetForm(onSave, ...children) {
  const err = h('p', { class: 'err', role: 'alert' });
  return h('form', {
    novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      try { await onSave(e.currentTarget ?? e.target); } catch (x) { err.textContent = x.message || 'Could not save.'; }
    },
  }, children, err);
}

// ---- quick add ----

function quickAdd({ entry, meal } = {}) {
  openSheet({
    title: entry ? 'Edit quick add' : 'Quick add',
    body: sheetForm(async (form) => {
      const kcal = Math.round(readNum(form, 'kcal', { required: true, positive: true }));
      await saveEntry({
        kcal,
        protein: readNum(form, 'protein'), carbs: readNum(form, 'carbs'), fat: readNum(form, 'fat'),
        meal: form.elements.meal.value,
        name: form.elements.name.value.trim() || 'Quick add',
        food: null,
      }, entry);
    },
    h('label', { class: 'bigfield' },
      h('input', { name: 'kcal', inputmode: 'numeric', autocomplete: 'off', maxlength: 5, value: entry?.kcal ?? '', placeholder: '0', autofocus: true, 'aria-label': 'Calories' }),
      h('span', { class: 'muted' }, 'calories')),
    mealPicker(entry?.meal ?? meal ?? defaultMeal()),
    h('button', { class: 'btn primary wide' }, entry ? 'Save' : 'Add'),
    h('label', { class: 'field' }, h('span', null, 'Name (optional)'),
      h('input', { name: 'name', autocomplete: 'off', maxlength: 80, value: entry && entry.name !== 'Quick add' ? entry.name : '' })),
    h('div', { class: 'grid3' }, numField('Protein, g', 'protein', entry?.protein), numField('Carbs, g', 'carbs', entry?.carbs), numField('Fat, g', 'fat', entry?.fat)),
    entry && h('button', { type: 'button', class: 'btn danger wide', onclick: () => deleteEntry(entry) }, 'Delete')),
  });
}

// ---- find food ----

function foodRow(food, onclick) {
  const p = food.portions[0];
  const unit = p.mult === 0.01;
  const kcal = scale(food.nutr, unit ? 1 : p.mult).kcal;
  return h('li', null, h('button', { type: 'button', class: 'row', onclick },
    h('span', null, h('b', null, food.name), h('small', null, [food.brand, unit ? `100 ${p.label}` : p.label].filter(Boolean).join(' · '))),
    h('span', { class: 'kcal' }, fmt(kcal))));
}

function findFood({ meal, query = '' } = {}) {
  const results = h('div', { class: 'results' });
  let timer, controller, turn = 0;

  const open = (food) => foodDetail(food, { meal, back: () => findFood({ meal, query: input.value }) });
  const section = (title, foods) => foods.length ? [h('h3', null, title), h('ul', { class: 'rows' }, foods.map((f) => foodRow(f, () => open(f))))] : [];

  const update = guard(async () => {
    const q = input.value.trim();
    const id = ++turn;
    clearTimeout(timer);
    controller?.abort();
    const mine = (await store.all('foods')).sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0));
    if (id !== turn) return;
    if (!q) {
      results.replaceChildren(...(mine.length ? section('Your foods', mine.slice(0, 40)) : [h('p', { class: 'muted' }, 'Foods you log will show up here for next time.')]));
      return;
    }
    const known = searchFoods(q, mine, 10);
    const usda = await everydayFoods().catch(() => []);
    if (id !== turn) return;
    const ids = new Set(known.map((f) => f.id));
    const status = h('p', { class: 'muted' });
    const online = h('div', null, h('h3', null, 'Packaged foods'), status);
    results.replaceChildren(...section('Your foods', known), ...section('Everyday foods', searchFoods(q, usda, 12).filter((f) => !ids.has(f.id))), online);
    if (q.length < 3) { status.textContent = 'Keep typing to search brands.'; return; }
    status.textContent = 'Searching…';
    timer = setTimeout(async () => {
      controller = new AbortController();
      try {
        const found = (await searchPackaged(q, controller.signal)).filter((f) => !ids.has(f.id));
        if (id !== turn) return;
        if (found.length) online.replaceChildren(...section('Packaged foods', found));
        else status.textContent = 'No packaged foods found.';
      } catch (e) {
        if (id === turn) status.textContent = e.message;
      }
    }, 500);
  });

  const input = h('input', { type: 'search', enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', placeholder: 'Banana, greek yogurt, a brand…', 'aria-label': 'Search foods', value: query, autofocus: true, oninput: update });
  openSheet({
    title: meal ? `Add to ${meal}` : 'Search',
    tall: true,
    onLeave: () => { turn++; clearTimeout(timer); controller?.abort(); },
    body: [
      h('form', { onsubmit: (e) => { e.preventDefault(); input.blur(); } }, input),
      h('div', { class: 'grid3' },
        h('button', { type: 'button', class: 'btn', onclick: () => scan({ meal }) }, 'Scan'),
        h('button', { type: 'button', class: 'btn', onclick: () => quickAdd({ meal }) }, 'Quick'),
        h('button', { type: 'button', class: 'btn', onclick: () => editFood(null, { back: () => findFood({ meal, query: input.value }), done: (f) => foodDetail(f, { meal }) }) }, 'New food')),
      results,
    ],
  });
  update();
}

// ---- food detail: choose how much ----

const isUnit = (p) => p.label === 'g' || p.label === 'ml';

function foodDetail(food, { entry, meal, back } = {}) {
  const again = () => foodDetail(food, { entry, meal, back });
  if (food.nutr.kcal == null) {
    editFood(food, { back, note: 'This product is in the database, but its calories are missing. Copy them from the label and Crumb will remember.', done: (f) => foodDetail(f, { entry, meal, back }) });
    return;
  }
  let index = Math.min(entry?.portion ?? food.lastPortion ?? 0, food.portions.length - 1);
  const start = entry?.amount ?? food.lastAmount ?? (isUnit(food.portions[index]) ? 100 : 1);

  const facts = h('div', { class: 'facts', 'aria-live': 'polite' });
  const amount = h('input', { name: 'amount', inputmode: 'decimal', autocomplete: 'off', value: start, 'aria-label': 'Amount', oninput: () => preview(), onfocus: (e) => e.target.select() });
  const select = h('select', {
    'aria-label': 'Portion',
    onchange: () => {
      const was = isUnit(food.portions[index]);
      index = Number(select.value);
      const now = isUnit(food.portions[index]);
      if (was !== now) amount.value = now ? 100 : 1;
      preview();
    },
  }, food.portions.map((p, i) => h('option', { value: i }, p.label === 'g' ? 'grams' : p.label)));
  select.value = index;

  const current = () => scale(food.nutr, (parseNum(amount.value) ?? 0) * food.portions[index].mult);
  function preview() {
    const n = current();
    facts.replaceChildren(
      h('div', null, h('b', null, fmt(n.kcal)), h('span', null, 'calories')),
      ...['protein', 'carbs', 'fat'].map((k) => h('div', null, h('b', null, grams(n[k])), h('span', null, k[0].toUpperCase() + k.slice(1)))));
  }
  preview();

  openSheet({
    title: food.name,
    back,
    body: sheetForm(async (form) => {
      const qty = readNum(form, 'amount', { required: true, positive: true });
      const portion = food.portions[index];
      // The entry keeps its own copy, so later edits to the food never rewrite past days.
      const { lastUsed, lastAmount, lastPortion, ...snapshot } = food;
      await store.put('foods', { ...food, lastUsed: Date.now(), lastAmount: qty, lastPortion: index });
      await saveEntry({
        ...current(), name: food.name, meal: form.elements.meal.value, amount: qty, portion: index, food: snapshot,
        detail: [food.brand, isUnit(portion) ? `${qty} ${portion.label}` : qty === 1 ? portion.label : `${qty} × ${portion.label}`].filter(Boolean).join(' · '),
      }, entry);
    },
    food.brand ? h('p', { class: 'muted' }, food.brand) : null,
    facts,
    h('div', { class: 'grid2' }, amount, select),
    mealPicker(entry?.meal ?? meal ?? defaultMeal()),
    h('button', { class: 'btn primary wide' }, entry ? 'Save' : 'Add'),
    h('div', { class: 'split' },
      h('button', { type: 'button', class: 'link', onclick: () => editFood(food, { back: again, done: (f) => foodDetail(f, { entry: entry && { ...entry, portion: 0, amount: 1 }, meal, back }) }) }, 'Fix nutrition'),
      entry && h('button', { type: 'button', class: 'btn danger', onclick: () => deleteEntry(entry) }, 'Delete')),
    food.source === 'custom' ? null : h('p', { class: 'muted' }, food.source === 'off' ? 'From Open Food Facts, which anyone can edit. Check it against the label.' : 'From USDA FoodData Central.')),
  });
}

// ---- create or correct a food ----

function editFood(food, { barcode, back, note, done }) {
  const p = food?.portions[0];
  const unit = food?.portions.find(isUnit)?.label ?? 'g';
  const perUnit = food?.portions.find(isUnit)?.mult;
  const servingMult = p ? (isUnit(p) ? p.mult * 100 : p.mult) : 1;
  const n = food ? scale(food.nutr, servingMult) : {};
  const code = barcode ?? food?.barcode;

  openSheet({
    title: food ? 'Fix nutrition' : 'New food',
    back,
    tall: true,
    body: sheetForm(async (form) => {
      const name = form.elements.name.value.trim();
      if (!name) { form.elements.name.focus(); throw new Error('Give the food a name.'); }
      const label = form.elements.serving.value.trim() || '1 serving';
      const weight = readNum(form, 'weight', { positive: true });
      const saved = {
        ...(food?.source === 'custom' ? food : {}),
        id: food?.source === 'custom' ? food.id : 'custom:' + crypto.randomUUID(),
        source: 'custom',
        name,
        brand: form.elements.brand.value.trim(),
        nutr: { kcal: readNum(form, 'kcal', { required: true }), protein: readNum(form, 'protein'), carbs: readNum(form, 'carbs'), fat: readNum(form, 'fat') },
        portions: [{ label, mult: 1 }, ...(weight ? [{ label: unit, mult: 1 / weight }] : [])],
        lastUsed: Date.now(),
        lastPortion: 0,
        lastAmount: 1,
      };
      if (code) saved.barcode = code; // left out otherwise, so it stays out of the barcode index
      await store.put('foods', saved);
      if (food && food.id !== saved.id) await store.remove('foods', food.id);
      done(saved);
    },
    note && h('p', { class: 'muted' }, note),
    h('label', { class: 'field' }, h('span', null, 'Name'), h('input', { name: 'name', maxlength: 80, autocomplete: 'off', value: food?.name === 'Unnamed product' ? '' : food?.name ?? '' })),
    h('label', { class: 'field' }, h('span', null, 'Brand (optional)'), h('input', { name: 'brand', maxlength: 60, autocomplete: 'off', value: food?.brand ?? '' })),
    h('div', { class: 'grid2' },
      numField(`Serving, ${unit}`, 'weight', perUnit ? round1(servingMult / perUnit) : null),
      h('label', { class: 'field' }, h('span', null, 'Serving name'), h('input', { name: 'serving', maxlength: 60, autocomplete: 'off', placeholder: '1 serving', value: p ? (isUnit(p) ? `100 ${unit}` : p.label) : '' }))),
    numField('Calories per serving', 'kcal', food?.nutr.kcal == null ? null : n.kcal),
    h('div', { class: 'grid3' }, numField('Protein, g', 'protein', n.protein), numField('Carbs, g', 'carbs', n.carbs), numField('Fat, g', 'fat', n.fat)),
    code ? h('p', { class: 'muted' }, `Saved with barcode ${code}, so the next scan finds it.`) : null,
    h('button', { class: 'btn primary wide' }, 'Save food')),
  });
}

// ---- scan ----

function scan({ meal } = {}) {
  let scanner = null, left = false, busy = false;
  const again = () => scan({ meal });
  const status = h('p', { class: 'muted', role: 'status' }, 'Starting the camera…');
  const video = h('video', { playsinline: true, muted: true });
  video.muted = true;
  const torch = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Light', 'aria-pressed': 'false', hidden: true }, icon('light'));
  const cam = h('div', { class: 'cam' }, video, h('div', { class: 'guide' }), torch);

  async function found(code) {
    if (busy || left) return;
    busy = true;
    scanner?.stop();
    status.textContent = `Looking up ${code}…`;
    try {
      const food = await lookupBarcode(code);
      if (left) return;
      if (food) foodDetail(food, { meal, back: again });
      else editFood(null, { barcode: normalizeBarcode(code), back: again, note: 'This barcode isn’t in the database yet. Copy the label once and Crumb will remember it.', done: (f) => foodDetail(f, { meal }) });
    } catch (e) {
      if (left) return;
      busy = false;
      status.replaceChildren(e.message + ' ', h('button', { type: 'button', class: 'link', onclick: () => found(code) }, 'Try again'));
    }
  }

  const manual = h('form', {
    novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      const code = e.target.elements.code.value;
      if (!validBarcode(code)) { status.textContent = 'That barcode has a wrong digit. Check it and try again.'; return; }
      found(code);
    },
  }, h('div', { class: 'split' },
    h('input', { name: 'code', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Or type the barcode', 'aria-label': 'Barcode number' }),
    h('button', { class: 'btn' }, 'Look up')));

  const photo = h('label', { class: 'btn wide filebtn' }, 'Use a photo instead',
    h('input', {
      type: 'file', accept: 'image/*',
      onchange: async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        status.textContent = 'Reading the photo…';
        const code = await decodePhoto(file).catch((x) => { console.error(x); return null; });
        if (code) found(code);
        else if (!left) status.textContent = 'No barcode found in that photo. Try one that is closer and sharp.';
      },
    }));

  openSheet({
    title: 'Scan a barcode',
    onLeave: () => { left = true; scanner?.stop(); },
    body: [cam, status, manual, photo],
  });

  const failed = (e) => {
    console.error(e);
    cam.hidden = true;
    status.textContent = e?.name === 'NotAllowedError'
      ? 'Crumb can’t use the camera. Allow it in Settings > Apps > Safari > Camera, or type the barcode below.'
      : e?.name === 'NotFoundError' ? 'No camera found. Type the barcode or use a photo.'
        : `${e?.message || 'The camera could not start.'} You can still type the barcode.`;
  };
  startScanner(video, found, failed).then((s) => {
    scanner = s;
    if (left || busy) { s.stop(); return; }
    status.textContent = 'Hold the barcode inside the frame, about a hand’s length away.';
    if (s.torch) {
      torch.hidden = false;
      torch.onclick = () => {
        const on = torch.getAttribute('aria-pressed') !== 'true';
        s.torch(on).then(() => torch.setAttribute('aria-pressed', String(on))).catch(() => { torch.hidden = true; });
      };
    }
  }, (e) => { if (!left) failed(e); });
}

// ---- settings ----

async function settingsView() {
  const s = state.settings;
  const custom = (await store.all('foods')).filter((f) => f.source === 'custom').sort((a, b) => a.name.localeCompare(b.name));

  const goal = (label, key) => numField(label, key, s[key], {
    onchange: guard(async (e) => {
      const text = e.target.value.trim();
      const value = parseNum(text);
      if (text && value == null) { e.target.value = s[key] ?? ''; throw new Error('That number doesn’t look right.'); }
      s[key] = value ? Math.round(value) : null;
      e.target.value = s[key] ?? '';
      await store.setSetting(key, s[key]);
      toast('Goal saved');
    }),
  });

  return [
    h('h1', { class: 'title' }, 'Settings'),
    h('section', { class: 'card stack' },
      h('h2', null, 'Daily goals'),
      goal('Calories', 'kcalGoal'),
      h('div', { class: 'grid3' }, goal('Protein, g', 'proteinGoal'), goal('Carbs, g', 'carbsGoal'), goal('Fat, g', 'fatGoal')),
      h('p', { class: 'muted' }, 'Leave any of these blank to track without a goal.')),
    h('section', { class: 'card stack' },
      h('h2', null, 'Weight unit'),
      h('fieldset', { class: 'seg' }, h('legend', { class: 'sr' }, 'Weight unit'),
        ['lb', 'kg'].map((u) => h('label', null,
          h('input', { type: 'radio', name: 'unit', value: u, checked: s.weightUnit === u, onchange: guard(async () => { s.weightUnit = u; await store.setSetting('weightUnit', u); }) }),
          h('span', null, u))))),
    h('section', { class: 'card stack' },
      h('h2', null, 'Foods you added'),
      custom.length
        ? h('ul', { class: 'rows' }, custom.map((f) => h('li', { class: 'split' },
          h('span', null, f.name, h('br'), h('small', { class: 'muted' }, `${fmt(f.nutr.kcal)} per ${f.portions[0].label}`)),
          h('span', null,
            h('button', { type: 'button', class: 'link', 'aria-label': `Edit ${f.name}`, onclick: () => editFood(f, { done: () => { closeSheet(); refresh(); } }) }, 'Edit'), '\u2003',
            h('button', {
              type: 'button', class: 'link', 'aria-label': `Delete ${f.name}`,
              onclick: guard(async () => {
                await store.remove('foods', f.id);
                await render();
                toast('Deleted', { label: 'Undo', run: guard(async () => { await store.put('foods', f); await render(); }) });
              }),
            }, 'Delete')))))
        : h('p', { class: 'muted' }, 'Foods you create or correct are listed here.')),
    h('section', { class: 'card stack' },
      h('h2', null, 'Backup'),
      h('p', { class: 'muted' }, 'Your diary is stored only on this phone. If you delete the app, it is gone, so save a backup now and then.'),
      h('button', { type: 'button', class: 'btn wide', onclick: guard(saveBackup) }, 'Save a backup'),
      h('label', { class: 'btn wide filebtn' }, 'Restore a backup', h('input', { type: 'file', accept: 'application/json,.json', onchange: guard(restoreBackup) }))),
    h('section', { class: 'card stack' },
      h('h2', null, 'About'),
      h('p', { class: 'muted' }, 'Crumb is open source under the MIT license.'),
      h('p', { class: 'muted' }, 'Packaged foods: ', h('a', { href: 'https://world.openfoodfacts.org', target: '_blank', rel: 'noopener' }, 'Open Food Facts'), ' (Open Database License). Everyday foods: USDA FoodData Central. When you search or scan, only the search words or barcode are sent to Open Food Facts.')),
  ];
}

async function saveBackup() {
  const file = new File([JSON.stringify(await store.exportAll())], `crumb-backup-${dayKey()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function restoreBackup(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('This is not a Crumb backup file.'); }
  const count = await store.importAll(data);
  state.settings = await store.getSettings();
  await render();
  toast(`Restored ${count} diary ${count === 1 ? 'entry' : 'entries'}`);
}

// ---- start ----

// iPhones keep the app alive for days: when it comes back on a new day, move to that day.
document.addEventListener('visibilitychange', () => {
  const now = dayKey();
  if (document.hidden || now === state.today) return;
  if (state.date === state.today) state.date = now;
  state.today = now;
  refresh();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));

try {
  state.settings = await store.getSettings();
  await render();
} catch (e) {
  console.error(e);
  main.replaceChildren(h('p', { class: 'card' }, 'Crumb could not open its storage. If you are in Private Browsing, switch to a normal tab.'));
}
