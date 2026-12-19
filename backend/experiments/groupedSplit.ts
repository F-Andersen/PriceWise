/** Attribute-only grouping for evaluation splits. Never reads reference labels. */
import crypto from 'node:crypto';
import { nameTokens } from '../src/modules/priceMonitoring/matchCandidates';
import { classifyBarcode } from '../src/modules/priceMonitoring/gtin';
import { weighedMatch } from '../src/modules/priceMonitoring/freshProduceMatching';
import { nameSimilarity, type Item, type SampledPair } from './matching';
import { mulberry32, shuffle } from './sampling';

export const GROUPING_PROTOCOL = {
  version: 'attribute-components-v1',
  sameKnownBrandMinJaccard: 0.5,
  description: 'Components connect pair endpoints, repeated product IDs, global GTINs, equal normalised names, strict weighed keys, and same-known-brand names with Jaccard >= 0.5. Pack variants stay together for splitting only; this does not merge products.',
} as const;

const norm = (s: string) => s.trim().toLocaleLowerCase('uk').replace(/[’ʼ`]/g, "'");
const brand = (s: string) => ['без бренду', 'без тм', ''].includes(norm(s)) ? null : norm(s);
const productId = (item: Item) => item.id.split('@')[0];

export function relatedForSplit(a: Item, b: Item): boolean {
  if (productId(a) === productId(b)) return true;
  const x = classifyBarcode(a.barcode), y = classifyBarcode(b.barcode);
  if (x.kind === 'global' && y.kind === 'global' && x.gtin14 === y.gtin14) return true;
  const an = nameTokens(a.name).join(' '), bn = nameTokens(b.name).join(' ');
  if (an && an === bn) return true;
  const aw = weighedMatch(a), bw = weighedMatch(b);
  if (aw && bw && aw.kind === bw.kind && aw.key === bw.key) return true;
  const ab = brand(a.brand), bb = brand(b.brand);
  return ab !== null && ab === bb && nameSimilarity(a.name, b.name) >= GROUPING_PROTOCOL.sameKnownBrandMinJaccard;
}

export function pairComponents(pairs: SampledPair[]): SampledPair[][] {
  const rows = pairs.filter((p) => p.part === 'A').sort((a, b) => a.id.localeCompare(b.id));
  const parent = rows.map((_, i) => i);
  const root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]));
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    if ([rows[i].a, rows[i].b].some((a) => [rows[j].a, rows[j].b].some((b) => relatedForSplit(a, b)))) {
      const x = root(i), y = root(j);
      if (x !== y) parent[Math.max(x, y)] = Math.min(x, y);
    }
  }
  const components = new Map<number, SampledPair[]>();
  rows.forEach((p, i) => { const r = root(i); components.set(r, [...(components.get(r) ?? []), p]); });
  return [...components.values()];
}

export function assertGroupedSeparation(pairs: SampledPair[]): void {
  for (const component of pairComponents(pairs)) {
    if (new Set(component.map((p) => p.split)).size > 1) {
      throw new Error(`Related product records cross calibration/test: ${component.map((p) => p.id).join(', ')}`);
    }
  }
}

/** Greedy balance by band and size, seeded tie breaks. Labels and outcomes are unavailable. */
export function groupedSplit(pairs: SampledPair[], seed: number): { pairs: SampledPair[]; audit: Record<string, unknown> } {
  const random = mulberry32(seed);
  const components = shuffle(pairComponents(pairs), random).sort((a, b) => b.length - a.length);
  if (components.length < 2) throw new Error('Need at least two disconnected product groups');
  const bands = [...new Set(pairs.filter((p) => p.part === 'A').map((p) => p.stratum ?? 'unknown'))].sort();
  const counts = { calibration: new Map<string, number>(), test: new Map<string, number>() };
  const assignments = new Map<string, { split: 'calibration' | 'test'; group: string }>();
  for (const component of components) {
    const added = new Map(bands.map((b) => [b, component.filter((p) => (p.stratum ?? 'unknown') === b).length]));
    const cost = (side: 'calibration' | 'test') => bands.reduce((sum, b) => {
      const delta = (counts.calibration.get(b) ?? 0) - (counts.test.get(b) ?? 0);
      return sum + (delta + (side === 'calibration' ? 1 : -1) * added.get(b)!) ** 2;
    }, 0);
    const c = cost('calibration'), t = cost('test');
    const split = c < t ? 'calibration' : t < c ? 'test' : random() < 0.5 ? 'calibration' : 'test';
    const group = 'G-' + crypto.createHash('sha256').update(component.map((p) => p.id).sort().join('\n')).digest('hex').slice(0, 16);
    component.forEach((p) => assignments.set(p.id, { split, group }));
    for (const b of bands) counts[split].set(b, (counts[split].get(b) ?? 0) + added.get(b)!);
  }
  const result = pairs.map((p) => assignments.has(p.id) ? { ...p, ...assignments.get(p.id)! } : { ...p });
  assertGroupedSeparation(result);
  const audit = {
    protocol: GROUPING_PROTOCOL, seed, groupCount: components.length,
    componentSizes: components.map((c) => c.length),
    folds: Object.fromEntries(['calibration', 'test'].map((s) => [s, {
      pairs: result.filter((p) => p.part === 'A' && p.split === s).length,
      groups: new Set(result.filter((p) => p.part === 'A' && p.split === s).map((p) => p.group)).size,
      bands: Object.fromEntries(counts[s as 'calibration' | 'test']),
    }])),
    crossFoldRelatedComponents: 0,
    limitation: 'Attribute-based groups are not expert-verified product identities. Unknown aliases can remain. Previously observed data: this is a corrective reanalysis, not an untouched prospective holdout.',
  };
  return { pairs: result, audit };
}
