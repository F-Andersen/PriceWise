/** Offline research model. Does not merge products or write to the database. */
import { findCandidatePairs, nameTokens, type MatchProduct } from '../src/modules/priceMonitoring/matchCandidates';
import { weighedMatch } from '../src/modules/priceMonitoring/freshProduceMatching';
import { classifyBarcode } from '../src/modules/priceMonitoring/gtin';
import { FLAVOURS, parseQuantity } from '../src/services/productKind';

export type Item = MatchProduct & { barcode: string; variant: string; category: string };
/** A pair as sampled, before a person labels it. */
export type SampledPair = { id: string; group: string; part: 'A' | 'B'; split: 'calibration' | 'test' | 'check'; stratum?: string; a: Item; b: Item };

/** Name-similarity bands used to stratify part A, so that both matches and hard non-matches are present. */
export const BANDS: Array<[number, number]> = [[0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 1.0001]];
export const bandOf = (value: number) => {
  const band = BANDS.find(([lo, hi]) => value >= lo && value < hi);
  return band ? `${band[0].toFixed(1)}–${Math.min(1, band[1]).toFixed(1)}` : null;
};
export type Pair = SampledPair & { label: 0 | 1 };
export type Parameters = { weights: [number, number, number, number]; low: number; high: number; minCoverage: number };
export type Decision = 'same' | 'different' | 'review';
const norm = (s: string) => s.trim().toLocaleLowerCase('uk').replace(/[’ʼ`]/g, "'");
const pack = (s: string) => { const q = parseQuantity(s); return q ? `${q.amount}:${q.unit}` : null; };

/** Words that change the trade unit: flavour, fat share, processing. Read from the name by fixed rules. */
const VARIANT_STEMS = [...FLAVOURS, 'безлактоз', 'нарізан', 'копчен', 'варен', 'заморож', 'охолодж', 'знежир', 'сирокопч'];
export function variantOf(name: string): string {
  const found = nameTokens(name).flatMap((token) => {
    if (/^\d+(?:\.\d+)?%$/.test(token)) return [token];
    const stem = VARIANT_STEMS.find((s) => token.startsWith(s));
    return stem ? [stem] : [];
  });
  return [...new Set(found)].sort().join(' ');
}

/** Share of name words the two records have in common (Jaccard), after the same cleaning the app uses. */
export function nameSimilarity(a: string, b: string): number {
  const x = new Set(nameTokens(a)), y = new Set(nameTokens(b));
  const union = new Set([...x, ...y]).size;
  return union ? [...x].filter((t) => y.has(t)).length / union : 0;
}

/**
 * A merged product whose two store pages now show different barcodes: the saved link
 * leads to another item (the store replaced it). Such a pair says nothing about whether
 * the merge was right, so the merge check leaves it out, as the price collector does.
 */
export function pagesShowDifferentGtin(a: Item, b: Item): boolean {
  const x = classifyBarcode(a.barcode), y = classifyBarcode(b.barcode);
  return x.gtin14 !== null && y.gtin14 !== null && x.gtin14 !== y.gtin14;
}

export function gtinDecision(a: Item, b: Item): Decision {
  const x = classifyBarcode(a.barcode), y = classifyBarcode(b.barcode);
  return x.kind === 'global' && y.kind === 'global' ? (x.gtin14 === y.gtin14 ? 'same' : 'different') : 'review';
}

/** Baseline: the names look alike enough. Nothing else is checked. */
export function nameDecision(a: Item, b: Item, threshold: number): Decision {
  return nameSimilarity(a.name, b.name) >= threshold ? 'same' : 'different';
}

/**
 * What PriceWise does today, for one pair: merge by a verified global GTIN, merge
 * loose produce and counter meat by the strict weighed-goods key, and put look-alike
 * names in the queue for a person. Everything else stays apart.
 */
export function currentDecision(a: Item, b: Item): Decision {
  if (gtinDecision(a, b) === 'same') return 'same';
  const x = weighedMatch(a), y = weighedMatch(b);
  if (x && y && x.kind === y.kind && x.key === y.key) return 'same';
  return findCandidatePairs([a, b]).length ? 'review' : 'different';
}

export function candidate(a: Item, b: Item): boolean {
  if (gtinDecision(a, b) === 'same') return true;
  // Missing category or brand widens retrieval rather than assuming equality.
  return (!a.category || !b.category || norm(a.category) === norm(b.category)) &&
    (!a.brand || !b.brand || norm(a.brand) === norm(b.brand));
}
export function scores(a: Item, b: Item, p: Parameters) {
  const features: (number | null)[] = [
    nameTokens(a.name).length && nameTokens(b.name).length ? nameSimilarity(a.name, b.name) : null,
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

/** 95% Wilson interval for a share; stays inside [0, 1] for small samples. */
export function wilson(successes: number, n: number, z = 1.96): [number, number] | null {
  if (!n) return null;
  const p = successes / n, d = 1 + z * z / n;
  const centre = (p + z * z / (2 * n)) / d;
  const half = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export function metrics(rows: Pair[], predict: (row: Pair) => Decision) {
  let tp = 0, fp = 0, fn = 0, tn = 0, review = 0, reviewPositive = 0;
  for (const row of rows) {
    const d = predict(row);
    review += Number(d === 'review');
    if (d === 'review' && row.label) reviewPositive++;
    if (d === 'same') row.label ? tp++ : fp++;
    else row.label ? fn++ : tn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const f1 = 2 * tp + fp + fn ? 2 * tp / (2 * tp + fp + fn) : null;
  return {
    n: rows.length, tp, fp, fn, tn, precision, recall, f1,
    precisionCi: wilson(tp, tp + fp), recallCi: wilson(tp, tp + fn),
    review, reviewRate: rows.length ? review / rows.length : null,
    // Positives that reach a person or are merged: what an operator could still fix.
    reachRecall: tp + fn ? (tp + reviewPositive) / (tp + fn) : null
  };
}
