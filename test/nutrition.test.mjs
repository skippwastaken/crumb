import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as n from '../js/nutrition.js';

test('parseNum accepts comma decimals and rejects junk', () => {
  assert.equal(n.parseNum('1,5'), 1.5);
  assert.equal(n.parseNum(' 250 '), 250);
  assert.equal(n.parseNum('.5'), 0.5);
  for (const bad of ['', '-5', 'abc', '1.2.3', null]) assert.equal(n.parseNum(bad), null);
});

test('shiftDay crosses months, years and clock changes', () => {
  assert.equal(n.shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(n.shiftDay('2028-03-01', -1), '2028-02-29');
  assert.equal(n.shiftDay('2026-03-07', 2), '2026-03-09');
});

test('scale and totals', () => {
  const s = n.scale({ kcal: 539, protein: 6.3, carbs: 57.5, fat: null }, 0.15);
  assert.deepEqual(s, { kcal: 81, protein: 0.9, carbs: 8.6, fat: null });
  assert.deepEqual(n.totals([s, { kcal: 100 }]), { kcal: 181, protein: 0.9, carbs: 8.6, fat: 0 });
});

test('barcodes: UPC-A and EAN-13 forms match, check digits are verified', () => {
  assert.equal(n.normalizeBarcode('049000028911'), n.normalizeBarcode('0049000028911'));
  assert.ok(n.validBarcode('3017620422003'));
  assert.ok(n.validBarcode('049000028911'));
  assert.ok(n.validBarcode('96385074'));
  assert.ok(!n.validBarcode('3017620422004'));
  assert.ok(!n.validBarcode('12345'));
});

test('Open Food Facts: per 100 g with a serving', () => {
  const f = n.fromOpenFoodFacts({
    code: '3017620422003', product_name: 'Nutella', brands: 'Ferrero, Nutella', serving_size: '15 g', serving_quantity: '15',
    nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9 },
  });
  assert.equal(f.brand, 'Ferrero');
  assert.equal(n.scale(f.nutr, f.portions[0].mult).kcal, 81);
  assert.equal(n.scale(f.nutr, f.portions[1].mult * 100).kcal, 539);
});

test('Open Food Facts: kJ only, serving only, and missing calories', () => {
  assert.equal(Math.round(n.fromOpenFoodFacts({ code: '1', nutriments: { energy_100g: 418.4 } }).nutr.kcal), 100);
  const s = n.fromOpenFoodFacts({ code: '1', serving_quantity: 50, serving_size: '50 g', nutriments: { 'energy-kcal_serving': 200 } });
  assert.equal(n.scale(s.nutr, s.portions[0].mult).kcal, 200);
  assert.equal(n.scale(s.nutr, s.portions[1].mult * 100).kcal, 400);
  assert.equal(n.fromOpenFoodFacts({ code: '1', product_name: 'x' }).nutr.kcal, null);
});

test('search puts the plain food first', () => {
  const foods = JSON.parse(readFileSync(new URL('../data/foods.json', import.meta.url))).map(n.fromUsda);
  assert.equal(n.searchFoods('banana', foods)[0].name, 'Banana, raw');
  assert.equal(n.searchFoods('whole milk', foods)[0].name, 'Milk, whole');
  assert.match(n.searchFoods('eggs', foods)[0].name, /^Egg/);
  assert.match(n.searchFoods('pizza', foods)[0].name, /^Pizza,/);
  assert.match(n.searchFoods('coke', foods)[0].name, /cola/i);
  assert.match(n.searchFoods('french fries', foods)[0].name, /french fries/i);
  assert.deepEqual(n.searchFoods('zzzz', foods), []);
});

test('US barcode rows keep the label numbers', () => {
  const f = n.fromBarcodeRow('0049000006346', ['Coca-Cola Can', 'Coca-Cola', 140, 0, 39, 0, 355, 1, '1 Can']);
  assert.equal(f.portions[0].label, '1 Can (355 ml)');
  assert.equal(n.scale(f.nutr, f.portions[0].mult).kcal, 140);
  assert.equal(n.scale(f.nutr, f.portions[1].mult * 710).kcal, 280);
  assert.equal(n.fromBarcodeRow('1', ['x', '', null, null, null, null, 30, 0, '']).portions[0].label, '1 serving (30 g)');
});

test('every barcode is valid and in the file the app will look in', () => {
  const dir = new URL('../data/upc/', import.meta.url);
  const files = readdirSync(dir);
  assert.equal(files.length, 1000);
  let count = 0;
  for (const file of files) {
    const rows = JSON.parse(readFileSync(new URL(file, dir)));
    for (const [code, row] of Object.entries(rows)) {
      count++;
      if (!n.validBarcode(code) || n.normalizeBarcode(code) !== code || n.shard(code) + '.json' !== file) assert.fail(`${file}: ${code}`);
      if (!row[0] || !(row[6] > 0) || (row[2] ?? 0) < 0) assert.fail(`${code}: ${JSON.stringify(row)}`);
    }
  }
  assert.ok(count > 400000, `${count} barcodes`);
});

test('fitToWeight always adds up to the weighed total', () => {
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  assert.deepEqual(n.fitToWeight([150, 120, 180], 900), [300, 240, 360]);
  assert.deepEqual(n.fitToWeight([200], 185), [185]);
  for (const [grams, total] of [[[1, 1, 1], 100], [[33, 33, 34], 301], [[500, 1, 1, 1], 50], [[7, 11, 13, 17, 19], 353]]) {
    const out = n.fitToWeight(grams, total);
    assert.equal(sum(out), total);
    assert.ok(out.every((g) => Number.isInteger(g) && g >= 1), String(out));
  }
  assert.deepEqual(n.fitToWeight([5, 5, 5], 2), [5, 5, 5]);
});

test('bundled foods are sane', () => {
  const rows = JSON.parse(readFileSync(new URL('../data/foods.json', import.meta.url)));
  for (const [name, kcal, p, c, f, portions] of rows) {
    assert.ok(name && kcal >= 0 && kcal <= 902, `${name}: ${kcal}`);
    assert.ok(p + c + f <= 101, `${name}: macros over 100 g`);
    for (const [label, g] of portions) assert.ok(label && g > 0, name);
  }
});
