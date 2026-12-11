import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, metrics, scores, type Item } from './matching';
const item: Item = { id: 'a', name: 'Йогурт Молокія', brand: 'Молокія', volume: '300 г', variant: 'полуниця', category: 'йогурти', barcode: '', storeIds: ['a'] };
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
test('a deferred true pair counts against automatic recall', () => {
  const m = metrics([{ id: 'x', group: 'x', label: 1, a: item, b: item }], () => 'review');
  assert.equal(m.fn, 1); assert.equal(m.recall, 0); assert.equal(m.precision, null); assert.equal(m.reviewRate, 1);
});
