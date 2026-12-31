import * as store from './store.js';
import { fromBarcodeRow, fromOpenFoodFacts, fromUsda, normalizeBarcode, shard } from './nutrition.js';

const FIELDS = 'code,product_name,brands,serving_size,serving_quantity,serving_quantity_unit,nutriments';

let everyday;
export function everydayFoods() {
  everyday ??= fetch('data/foods.json')
    .then((r) => { if (!r.ok) throw new Error('foods.json ' + r.status); return r.json(); })
    .then((rows) => rows.map(fromUsda))
    .catch((e) => { everyday = undefined; throw e; });
  return everyday;
}

async function getJson(url, signal) {
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, 12000);
  signal?.addEventListener('abort', () => ctl.abort());
  try {
    return await readJson(await fetch(url, { signal: ctl.signal }));
  } catch (e) {
    if (timedOut) throw new Error('The food database is taking too long to answer.');
    if (e instanceof TypeError) throw new Error('Could not reach the food database. Check your connection.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(res) {
  if (res.status === 404) return null;
  if (res.status === 429) throw new Error('Too many searches at once. Wait a minute and try again.');
  if (!res.ok) throw new Error(`The food database returned an error (${res.status}).`);
  return res.json();
}

async function usProduct(code) {
  const res = await fetch(`data/upc/${shard(code)}.json`);
  if (!res.ok) throw new Error('The barcode list could not be loaded.');
  const row = (await res.json())[code];
  return row ? fromBarcodeRow(code, row) : null;
}

async function openFoodFacts(code) {
  const data = await getJson(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`);
  return data?.status === 1 && data.product ? fromOpenFoodFacts({ ...data.product, code }) : null;
}

/**
 * The user's own version first, then a product scanned before, then the US list (values
 * from the makers), then Open Food Facts. A match without calories is only a last resort.
 */
export async function lookupBarcode(raw) {
  const code = normalizeBarcode(raw);
  const saved = await store.foodsByBarcode(code);
  const local = saved.find((f) => f.source === 'custom') ?? saved[0];
  if (local) return local;
  let failure = null;
  const attempt = (lookup) => lookup(code).catch((e) => { failure = e; return null; });
  const us = await attempt(usProduct);
  if (us?.nutr.kcal != null) return us;
  const off = await attempt(openFoodFacts);
  if (off?.nutr.kcal != null) return off;
  if (us ?? off) return us ?? off;
  // "Not found" is only true if both places could be asked.
  if (failure) throw failure;
  return null;
}

export async function searchPackaged(query, signal) {
  const params = new URLSearchParams({ q: query, page_size: '25', fields: FIELDS });
  const data = await getJson(`https://search.openfoodfacts.org/search?${params}`, signal);
  return (data?.hits ?? []).map(fromOpenFoodFacts).filter((f) => f.nutr.kcal != null && f.name !== 'Unnamed product');
}
