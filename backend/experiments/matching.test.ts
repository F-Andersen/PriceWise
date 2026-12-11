import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentDecision, decide, metrics, nameDecision, pagesShowDifferentGtin, scores, variantOf, wilson, type Item } from './matching';
import { allocate, mulberry32, parseLabels, shuffle } from './sampling';
import { labelerHtml } from './labeler';

const item: Item = { id: 'a', name: 'Йогурт Молокія', brand: 'Молокія', volume: '300 г', variant: 'полуниц', category: 'йогурти', barcode: '', storeIds: ['a'] };
const parameters = { weights: [1, 1, 1, 1] as [number, number, number, number], low: .3, high: .85, minCoverage: .75 };

test('missing attributes reduce Q instead of manufacturing agreement', () => {
  const s = scores(item, { ...item, brand: '', variant: '', volume: '' }, parameters);
  assert.equal(s.sim, 1); assert.equal(s.coverage, .25);
  assert.equal(decide(item, { ...item, brand: '', variant: '', volume: '' }, parameters), 'review');
});
test('different pack/variant blocks merge despite a perfect name', () => {
  assert.equal(decide(item, { ...item, volume: '770 г' }, parameters), 'different');
  assert.equal(decide(item, { ...item, variant: 'абрикос' }, parameters), 'different');
});
test('a deferred true pair counts against automatic recall but reaches the queue', () => {
  const m = metrics([{ id: 'x', group: 'x', part: 'A', split: 'test', label: 1, a: item, b: item }], () => 'review');
  assert.equal(m.fn, 1); assert.equal(m.recall, 0); assert.equal(m.precision, null); assert.equal(m.reviewRate, 1); assert.equal(m.reachRecall, 1);
});
test('variant reads flavour and fat share from the name', () => {
  assert.equal(variantOf('Йогурт Молокія полуниця 2,5% 300г'), '2.5% полуниц');
  assert.equal(variantOf('Хліб білий'), '');
});
test('name baseline ignores pack size, which is why it merges different packs', () => {
  const a = { ...item, name: 'Йогурт Молокія абрикос 250г' }, b = { ...item, name: 'Йогурт Молокія абрикос 770г', storeIds: ['b'] };
  assert.equal(nameDecision(a, b, 0.9), 'same');
});
test('current algorithm: same global GTIN merges, look-alike names go to review', () => {
  const a = { ...item, barcode: '4820000000000' };
  assert.equal(currentDecision(a, { ...a, storeIds: ['b'] }), 'same');
  assert.equal(currentDecision({ ...item, barcode: 'x:1' }, { ...item, id: 'b', barcode: 'y:2', storeIds: ['b'] }), 'review');
  assert.equal(currentDecision({ ...item, barcode: 'x:1' }, { ...item, id: 'b', barcode: 'y:2', volume: '770 г', storeIds: ['b'] }), 'different');
});
test('current algorithm merges loose produce by the weighed-goods key', () => {
  const a = { ...item, name: 'Капуста цвітна вагова', volume: 'за 1 кг', barcode: 'novus:1', brand: '' };
  assert.equal(currentDecision(a, { ...a, name: 'Капуста цвітна Україна', barcode: 'metro:2', storeIds: ['b'] }), 'same');
});
test('a merged product whose store page now shows another barcode is recognised', () => {
  assert.equal(pagesShowDifferentGtin({ ...item, barcode: '8711000625804' }, { ...item, barcode: '8711000567005' }), true);
  assert.equal(pagesShowDifferentGtin({ ...item, barcode: '8711000567005' }, { ...item, barcode: '08711000567005' }), false);
  assert.equal(pagesShowDifferentGtin({ ...item, barcode: 'novus:1' }, { ...item, barcode: 'metro:2' }), false);
});
test('wilson interval stays inside [0, 1]', () => {
  const [lo, hi] = wilson(10, 10)!;
  assert.ok(lo > 0.65 && lo < 0.75); assert.equal(hi, 1);
  assert.equal(wilson(0, 0), null);
});
test('sampling is reproducible and allocation keeps the total', () => {
  assert.deepEqual(shuffle([1, 2, 3, 4, 5], mulberry32(7)), shuffle([1, 2, 3, 4, 5], mulberry32(7)));
  const quota = allocate(new Map([['a', 100], ['b', 50], ['c', 10]]), 20);
  assert.equal([...quota.values()].reduce((s, v) => s + v, 0), 20);
  assert.ok(quota.get('c')! >= 1 && quota.get('a')! > quota.get('b')!);
});
test('labels parse from the page export and from Excel', () => {
  const labels = parseLabels('﻿id;label;comment\r\nA-1;1;\r\nA-2;0;"інший смак; 2%"\r\nB-1;?;\r\nB-2;;\r\n');
  assert.deepEqual([...labels], [['A-1', 1], ['A-2', 0], ['B-1', '?']]);
  assert.throws(() => parseLabels('id,label\nA-1,так\n'), /Bad label/);
});
test('labeler page escapes data so a product name cannot close the script', () => {
  const html = labelerHtml('x', [{ id: 'A-1', left: { stores: 'S', name: '</script><b>', brand: '', volume: '', category: '', url: '', image: null }, right: { stores: 'T', name: 'n', brand: '', volume: '', category: '', url: '', image: null } }]);
  assert.ok(!html.includes('</script><b>'));
});

test('labeler data survives a rebuild from the old page', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const { readLabelerData, writeLabeler } = await import('./render');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labeler-'));
  const rows = [{ id: 'A-1', left: { stores: 'S', name: 'Йогурт <b>', brand: 'B', volume: '300 г', category: 'c', url: '', image: null }, right: { stores: 'T', name: 'n', brand: '', volume: '', category: '', url: '', image: null } }];
  fs.writeFileSync(path.join(dir, 'labeler.html'), labelerHtml('ds1', rows));
  assert.deepEqual(readLabelerData(dir), { datasetId: 'ds1', rows });
  writeLabeler(dir, { datasetId: 'ds1', rows });
  assert.ok(fs.existsSync(path.join(dir, 'labeler-data.json')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cohen kappa matches a worked example and handles one-label raters', async () => {
  const { cohenKappa, compareLabels, kappaWording } = await import('./agreement');
  const pairs: Array<[0 | 1, 0 | 1]> = [
    ...Array.from({ length: 20 }, () => [1, 1] as [0 | 1, 0 | 1]), ...Array.from({ length: 15 }, () => [0, 0] as [0 | 1, 0 | 1]),
    ...Array.from({ length: 5 }, () => [1, 0] as [0 | 1, 0 | 1]), ...Array.from({ length: 10 }, () => [0, 1] as [0 | 1, 0 | 1])
  ];
  const k = cohenKappa(pairs)!;
  assert.equal(k.observed, 0.7); assert.equal(k.expected, 0.5); assert.ok(Math.abs(k.kappa! - 0.4) < 1e-12);
  assert.equal(kappaWording(k.kappa), 'слабка');
  assert.equal(cohenKappa([[1, 1], [1, 1]])!.kappa, null);
  type L = 0 | 1 | '?';
  const r = compareLabels(new Map<string, L>([['a', 1], ['b', 0], ['c', '?']]), new Map<string, L>([['a', 1], ['b', 1], ['c', 0]]));
  assert.deepEqual(r.unsure, ['c']); assert.deepEqual(r.disagreements, ['b']); assert.equal(r.stats!.n, 2);
});
