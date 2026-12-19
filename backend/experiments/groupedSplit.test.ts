import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertGroupedSeparation, groupedSplit, pairComponents, relatedForSplit } from './groupedSplit';
import type { Item, SampledPair } from './matching';

const item = (id: string, name: string, brand = '', volume = 'за 1 кг'): Item => ({ id, name, brand, volume, barcode: 'bad', variant: '', category: 'Овочі', storeIds: [id] });
const pair = (id: string, a: Item, b: Item, split: 'calibration' | 'test' = 'calibration'): SampledPair => ({ id, a, b, group: id, part: 'A', split, stratum: '0.4–0.6' });

test('same weighed trade unit with different record IDs cannot cross folds', () => {
  const a = pair('p1', item('1@s1', 'Помідор сливка', 'без тм'), item('2@s2', 'Перець червоний'));
  const b = pair('p2', item('3@s3', 'Помідор Сливка', 'Помідор'), item('4@s4', 'Капуста біла'), 'test');
  assert.throws(() => assertGroupedSeparation([a, b]), /cross calibration\/test/);
});

test('pack variants are grouped for splitting without declaring identical products', () => {
  assert.equal(relatedForSplit(item('1', 'Йогурт Дольче вишня 290г', 'Дольче', '290 г'), item('2', 'Йогурт Дольче вишня 400г', 'Дольче', '400 г')), true);
});

test('transitive related pairs stay together and assignment is deterministic', () => {
  const a = pair('a', item('a1', 'Помідор сливка'), item('a2', 'Огірок довгий'));
  const b = pair('b', item('b1', 'Помідор сливка'), item('b2', 'Морква мита'));
  const c = pair('c', item('c1', 'Морква мита'), item('c2', 'Яблуко голден'));
  const d = pair('d', item('d1', 'Шоколад чорний 100г', 'Шоколадко', '100 г'), item('d2', 'Цукор білий 1кг', 'Цукорко', '1 кг'));
  const input = [a, b, c, d];
  assert.equal(pairComponents(input).length, 2);
  const original = JSON.stringify(input);
  const first = groupedSplit(input, 20261213);
  const second = groupedSplit(input, 20261213);
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(input), original);
  assertGroupedSeparation(first.pairs);
  assert.equal(new Set(first.pairs.slice(0, 3).map((p) => p.group)).size, 1);
  assert.equal(new Set(first.pairs.map((p) => p.split)).size, 2);
});

test('single connected group fails rather than leaking it across folds', () => {
  assert.throws(() => groupedSplit([pair('a', item('a', 'Помідор'), item('b', 'Капуста'))], 1), /two disconnected/);
});

test('part B and pair identities are preserved by repartitioning', () => {
  const a = pair('a', item('a1', 'Помідор'), item('a2', 'Огірок'));
  const b = pair('b', item('b1', 'Молоко', 'Ферма', '900 г'), item('b2', 'Сир', 'Ферма', '200 г'));
  const check: SampledPair = { ...a, id: 'B-check', part: 'B', split: 'check' };
  const result = groupedSplit([a, b, check], 2).pairs;
  assert.deepEqual(result.map((p) => [p.id, p.a, p.b]), [a, b, check].map((p) => [p.id, p.a, p.b]));
  assert.deepEqual(result[2], check);
});
