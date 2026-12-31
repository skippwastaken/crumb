import * as store from './store.js';
import { fromOpenFoodFacts, fromUsda, normalizeBarcode } from './nutrition.js';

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

/** The user's own version first, then a product scanned before, then Open Food Facts. */
export async function lookupBarcode(raw) {
  const code = normalizeBarcode(raw);
  const saved = await store.foodsByBarcode(code);
  const local = saved.find((f) => f.source === 'custom') ?? saved[0];
  if (local) return local;
  const data = await getJson(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`);
  return data?.status === 1 && data.product ? fromOpenFoodFacts({ ...data.product, code }) : null;
}

export async function searchPackaged(query, signal) {
  const params = new URLSearchParams({ q: query, page_size: '25', fields: FIELDS });
  const data = await getJson(`https://search.openfoodfacts.org/search?${params}`, signal);
  return (data?.hits ?? []).map(fromOpenFoodFacts).filter((f) => f.nutr.kcal != null && f.name !== 'Unnamed product');
}
