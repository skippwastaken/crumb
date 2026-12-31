// Pure functions only: no DOM, no storage. Covered by test/nutrition.test.mjs.

export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat'];
export const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];

export const round1 = (n) => Math.round(n * 10) / 10;

/** Parse what someone typed. Accepts a comma decimal. Returns null for blank or invalid. */
export function parseNum(text) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return Number(s);
}

/** Scales whole-gram amounts so they add up to exactly `total`, keeping each at 1 g or more. */
export function fitToWeight(grams, total) {
  const sum = grams.reduce((a, b) => a + b, 0);
  if (!sum || total < grams.length) return grams;
  const out = grams.map((g) => Math.max(1, Math.round((g * total) / sum)));
  // Rounding can leave it a gram or two off; the heaviest food notices that least.
  out[out.indexOf(Math.max(...out))] += total - out.reduce((a, b) => a + b, 0);
  return out;
}

// ---- dates: always the phone's local calendar day, as YYYY-MM-DD ----

export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function shiftDay(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + days));
}

export function mealForHour(hour) {
  if (hour >= 4 && hour < 11) return 'Breakfast';
  if (hour >= 11 && hour < 15) return 'Lunch';
  if (hour >= 17 && hour < 22) return 'Dinner';
  return 'Snacks';
}

// ---- foods ----
// A food's `nutr` is the nutrition in one base unit (100 g for database foods, one
// serving for foods typed from a label). Each portion's `mult` converts to that unit.

export function scale(nutr, mult) {
  const out = {};
  for (const n of NUTRIENTS) out[n] = nutr[n] == null ? null : round1(nutr[n] * mult);
  out.kcal = Math.round((nutr.kcal ?? 0) * mult);
  return out;
}

export function totals(entries) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const e of entries) for (const n of NUTRIENTS) t[n] += e[n] ?? 0;
  for (const n of NUTRIENTS) t[n] = n === 'kcal' ? Math.round(t[n]) : round1(t[n]);
  return t;
}

// ---- barcodes ----

/** UPC-A is EAN-13 with a leading zero; store one form so both match. */
export function normalizeBarcode(raw) {
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length === 8) return digits;
  return digits.length > 0 && digits.length <= 13 ? digits.padStart(13, '0') : digits;
}

export function validBarcode(raw) {
  const digits = String(raw).replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(digits)) return false;
  let sum = 0;
  [...digits].reverse().forEach((c, i) => { if (i > 0) sum += Number(c) * (i % 2 ? 3 : 1); });
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

// ---- Open Food Facts -> food ----

const num = (v) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
};

function kcalFrom(n, suffix) {
  const kcal = num(n['energy-kcal' + suffix]);
  if (kcal != null) return kcal;
  const kj = num(n['energy-kj' + suffix]) ?? num(n['energy' + suffix]);
  return kj == null ? null : kj / 4.184;
}

function nutrFrom(n, suffix) {
  return {
    kcal: kcalFrom(n, suffix),
    protein: num(n['proteins' + suffix]),
    carbs: num(n['carbohydrates' + suffix]),
    fat: num(n['fat' + suffix]),
  };
}

/** `nutr.kcal` is null when the database has the product but not its calories. */
export function fromOpenFoodFacts(p) {
  const barcode = normalizeBarcode(p.code ?? '');
  const brands = Array.isArray(p.brands) ? p.brands : String(p.brands ?? '').split(',');
  const n = p.nutriments ?? {};
  const servingQty = num(p.serving_quantity);
  const servingText = String(p.serving_size ?? '').trim();
  const unit = p.serving_quantity_unit === 'ml' || /\d\s*ml\b/i.test(servingText) ? 'ml' : 'g';

  let nutr = nutrFrom(n, '_100g');
  const portions = [];
  if (nutr.kcal == null && kcalFrom(n, '_serving') != null) {
    nutr = nutrFrom(n, '_serving');
    portions.push({ label: servingText || '1 serving', mult: 1 });
    if (servingQty) portions.push({ label: unit, mult: 1 / servingQty });
  } else {
    if (servingQty) portions.push({ label: servingText || `1 serving (${servingQty} ${unit})`, mult: servingQty / 100 });
    portions.push({ label: unit, mult: 0.01 });
  }
  return {
    id: 'off:' + barcode,
    source: 'off',
    barcode,
    name: String(p.product_name ?? '').trim() || 'Unnamed product',
    brand: (brands[0] ?? '').replace(/^xx:/, '').trim(),
    nutr,
    portions,
  };
}

// ---- data/upc (US packaged foods, by barcode) -> food ----

/** `shard` picks the file a barcode is in; see tools/build-barcodes.py. */
export const shard = (code) => code.slice(-4, -1);

export function fromBarcodeRow(code, [name, brand, kcal, protein, carbs, fat, size, isMl, serving]) {
  const unit = isMl ? 'ml' : 'g';
  return {
    id: 'upc:' + code,
    source: 'upc',
    barcode: code,
    name,
    brand,
    nutr: { kcal, protein, carbs, fat },
    portions: [
      { label: `${/\d/.test(serving) ? serving : '1 serving'} (${size} ${unit})`, mult: 1 },
      { label: unit, mult: 1 / size },
    ],
  };
}

// ---- bundled USDA foods -> food, and searching them ----

export function fromUsda([name, kcal, protein, carbs, fat, portions]) {
  return {
    id: 'usda:' + name,
    source: 'usda',
    name,
    brand: '',
    nutr: { kcal, protein, carbs, fat },
    portions: [...portions.map(([label, g]) => ({ label: `${label} (${g} g)`, mult: g / 100 })), { label: 'g', mult: 0.01 }],
  };
}

const words = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9%]+/).filter(Boolean);
const singular = (w) => (/[^aeiou]ies$/.test(w) && w.length > 4 ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

// Words that mark the plain version of a food, so they should not push it down the list.
const PLAIN = new Set(['raw', 'whole', 'plain', 'cooked', 'brewed', 'regular', 'no', 'added', 'fat']);
const ALSO = { coke: 'cola', soda: 'soft', pop: 'soft' }; // the list says "Soft drink, cola"

/** Lower is better; null means no match. Every typed word must start some word in the name. */
export function matchScore(query, name) {
  const q = words(query).map(singular);
  if (!q.length) return null;
  const w = words(name).map(singular);
  const first = words(name.split(',')[0]).map(singular);
  let score = first.length === q.length && q.every((t) => first.includes(t)) ? -3 : 0;
  score += w.filter((x) => !PLAIN.has(x)).length + w.length / 100;
  for (const token of q) {
    const at = w.findIndex((x) => x.startsWith(token) || x === ALSO[token]);
    if (at < 0) return null;
    score += at * 2 + (w[at] === token || w[at] === ALSO[token] ? 0 : 3);
  }
  return score;
}

export function searchFoods(query, foods, limit = 25) {
  return foods
    .map((f) => [matchScore(query, f.brand ? `${f.name} ${f.brand}` : f.name), f])
    .filter(([s]) => s != null)
    .sort((a, b) => a[0] - b[0])
    .slice(0, limit)
    .map(([, f]) => f);
}
