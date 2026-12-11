/** Offline research model. Does not merge products or write to the database. */
import { nameTokens, type MatchProduct } from '../src/modules/priceMonitoring/matchCandidates';
import { classifyBarcode } from '../src/modules/priceMonitoring/gtin';
import { parseQuantity } from '../src/services/productKind';

export type Item = MatchProduct & { barcode: string; variant: string; category: string };
export type Pair = { id: string; group: string; label: 0 | 1; a: Item; b: Item };
export type Parameters = { weights: [number, number, number, number]; low: number; high: number; minCoverage: number };
export type Decision = 'same' | 'different' | 'review';
const norm = (s: string) => s.trim().toLocaleLowerCase('uk').replace(/[’ʼ`]/g, "'");
const pack = (s: string) => { const q = parseQuantity(s); return q ? `${q.amount}:${q.unit}` : null; };
export function gtinDecision(a: Item, b: Item): Decision {
  const x = classifyBarcode(a.barcode), y = classifyBarcode(b.barcode);
  return x.kind === 'global' && y.kind === 'global' ? (x.gtin14 === y.gtin14 ? 'same' : 'different') : 'review';
}
export function candidate(a: Item, b: Item): boolean {
  if (gtinDecision(a, b) === 'same') return true;
  // Missing category or brand widens retrieval rather than assuming equality.
  return (!a.category || !b.category || norm(a.category) === norm(b.category)) &&
    (!a.brand || !b.brand || norm(a.brand) === norm(b.brand));
}
export function scores(a: Item, b: Item, p: Parameters) {
  const x = new Set(nameTokens(a.name)), y = new Set(nameTokens(b.name));
  const union = new Set([...x, ...y]).size;
  const features: (number | null)[] = [
    x.size && y.size ? [...x].filter(t => y.has(t)).length / union : null,
    a.brand && b.brand ? Number(norm(a.brand) === norm(b.brand)) : null,
    a.variant && b.variant ? Number(norm(a.variant) === norm(b.variant)) : null,
    pack(a.volume) && pack(b.volume) ? Number(pack(a.volume) === pack(b.volume)) : null
  ];
  const total = p.weights.reduce((s, w) => s + w, 0);
  const available = features.reduce<number>((s, f, i) => s + (f === null ? 0 : p.weights[i]), 0);
  const sim = available ? features.reduce<number>((s, f, i) => s + (f ?? 0) * p.weights[i], 0) / available : null;
  return { sim, coverage: available / total, conflict: features.slice(1).includes(0) };
}
export function decide(a: Item, b: Item, p: Parameters): Decision {
  const gtin = gtinDecision(a, b);
  if (gtin !== 'review') return gtin;
  if (a.category && b.category && norm(a.category) !== norm(b.category)) return 'different';
  const s = scores(a, b, p);
  if (s.conflict) return 'different';
  if (s.sim === null || s.coverage < p.minCoverage) return 'review';
  if (s.sim >= p.high) return 'same';
  if (s.sim <= p.low) return 'different';
  return 'review';
}
export function metrics(rows: Pair[], predict: (row: Pair) => Decision) {
  let tp = 0, fp = 0, fn = 0, tn = 0, review = 0;
  for (const row of rows) {
    const d = predict(row);
    review += Number(d === 'review');
    if (d === 'same') row.label ? tp++ : fp++;
    else row.label ? fn++ : tn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const f1 = 2 * tp + fp + fn ? 2 * tp / (2 * tp + fp + fn) : null;
  return { n: rows.length, tp, fp, fn, tn, precision, recall, f1, review, reviewRate: rows.length ? review / rows.length : null };
}
