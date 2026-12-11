/**
 * Draws the pairs a person will label. Reads the local database; writes nothing to it.
 *
 *   npm run experiment:sample -- --out=experiments/data/2026-12-11
 *   options: --per-band=70 --gtin=40 --weighed=20 --seed=20261211 --no-fetch
 *
 * Part A: pairs of a record sold by one chain and a record of another chain, an equal
 * number from each name-similarity band. Compares the methods on matches and hard
 * non-matches that GTIN left apart.
 * Part B: random products that PriceWise already merged (by GTIN or by the weighed-goods
 * rule). Both store pages are read again, so the person sees what each store says.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { prisma } from '../src/prisma';
import { nameTokens } from '../src/modules/priceMonitoring/matchCandidates';
import { extractZakazProduct } from '../src/modules/priceMonitoring/zakazCatalogSync';
import { volumeLabel } from '../src/modules/priceMonitoring/zakazCategoryCrawl';
import { BOT_HEADERS, REQUEST_DELAY_MS, sleep } from '../src/modules/priceMonitoring/zakazStores';
import { BANDS, bandOf, variantOf, type Item, type SampledPair } from './matching';
import { type Card, type LabelRow } from './labeler';
import { writeLabeler } from './render';
import { mulberry32, shuffle } from './sampling';

const arg = (name: string, fallback: string) => process.argv.find((v) => v.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const options = {
  out: arg('out', `experiments/data/${new Date().toISOString().slice(0, 10)}`),
  perBand: Number(arg('per-band', '70')),
  gtin: Number(arg('gtin', '40')),
  weighed: Number(arg('weighed', '20')),
  seed: Number(arg('seed', '20261211')),
  fetch: !process.argv.includes('--no-fetch')
};
const random = mulberry32(options.seed);
/** Categories this small are leftovers of the crawl, not a product group. */
const MIN_CATEGORY = 50;

type Source = { storeId: string; sourceUrl: string; store: { name: string } };
type Row = { id: string; name: string; brand: string; category: string; barcode: string; volume: string; imageUrl: string | null; sources: Source[] };

const item = (row: Row, sources: Source[], name = row.name, brand = row.brand, volume = row.volume): Item => ({
  id: `${row.id}@${sources.map((s) => s.storeId).join('+')}`,
  name, brand, volume, barcode: row.barcode, category: row.category,
  variant: variantOf(name), storeIds: sources.map((s) => s.storeId)
});
const card = (row: Row, sources: Source[], name = row.name, brand = row.brand, volume = row.volume): Card => ({
  stores: sources.map((s) => s.store.name).join(', '), name, brand, volume, category: row.category,
  url: sources[0]?.sourceUrl ?? '', image: row.imageUrl
});

/**
 * Part A. A random record sold by one chain is paired with a random record of another
 * chain whose name falls in a similarity band that still needs pairs. Every band gets the
 * same number of pairs, so the sample holds matches and hard non-matches alike; it is
 * enriched, not a picture of the whole catalogue. Each record is used once.
 */
async function partA(rows: Row[]) {
  const tokens = new Map(rows.map((r) => [r.id, new Set(nameTokens(r.name))]));
  const index = new Map<string, Row[]>();
  for (const r of rows) for (const t of tokens.get(r.id)!) index.set(t, [...(index.get(t) ?? []), r]);
  const sizes = new Map<string, number>();
  for (const r of rows) if (r.sources.length === 1) sizes.set(r.category, (sizes.get(r.category) ?? 0) + 1);
  const categories = new Set([...sizes].filter(([, n]) => n >= MIN_CATEGORY).map(([c]) => c));
  const fill = new Map(BANDS.map((band) => [bandOf(band[0])!, 0]));
  const used = new Set<string>();
  const pairs: SampledPair[] = [], cards: Array<[string, Card, Card]> = [];

  for (const seed of shuffle(rows.filter((r) => r.sources.length === 1 && categories.has(r.category)), random)) {
    if ([...fill.values()].every((n) => n >= options.perBand)) break;
    if (used.has(seed.id)) continue;
    const store = seed.sources[0].storeId;
    const own = tokens.get(seed.id)!;
    const byBand = new Map<string, Row[]>();
    const seen = new Set<string>();
    for (const t of own) for (const r of index.get(t) ?? []) {
      if (seen.has(r.id) || r.id === seed.id || used.has(r.id) || r.sources.some((s) => s.storeId === store)) continue;
      seen.add(r.id);
      const other = tokens.get(r.id)!;
      const common = [...own].filter((x) => other.has(x)).length;
      const band = bandOf(common / (own.size + other.size - common));
      if (band && fill.get(band)! < options.perBand) byBand.set(band, [...(byBand.get(band) ?? []), r]);
    }
    // The emptiest band this seed can serve, so the rare high-similarity band fills too.
    const band = [...byBand.keys()].sort((x, y) => fill.get(x)! - fill.get(y)! || y.localeCompare(x))[0];
    if (!band) continue;
    const pool = byBand.get(band)!.sort((x, y) => x.id.localeCompare(y.id));
    const other = pool[Math.floor(random() * pool.length)];
    used.add(seed.id); used.add(other.id);
    fill.set(band, fill.get(band)! + 1);
    const id = `A-${seed.id}-${other.id}`;
    pairs.push({ id, group: id, part: 'A', split: 'calibration', stratum: band, a: item(seed, seed.sources), b: item(other, other.sources) });
    cards.push([id, card(seed, seed.sources), card(other, other.sources)]);
  }
  // Half of each band goes to the test part, in random order.
  for (const band of fill.keys()) {
    shuffle(pairs.filter((p) => p.stratum === band), random).forEach((p, i) => { p.split = i % 2 ? 'test' : 'calibration'; });
  }
  console.log(`A bands: ${JSON.stringify(Object.fromEntries(fill))}`);
  return { pairs, cards };
}

async function readPage(url: string) {
  try {
    const response = await fetch(url, { headers: BOT_HEADERS, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const product = extractZakazProduct(await response.text());
    return product ? { product } : { error: 'no product data on page' };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'fetch failed' };
  } finally {
    await sleep(REQUEST_DELAY_MS);
  }
}

async function partB(rows: Row[], kind: 'gtin' | 'weighed', count: number) {
  const pool = shuffle(rows.filter((r) => r.sources.length > 1 && (kind === 'weighed' ? r.barcode.startsWith('fresh:') : /^\d+$/.test(r.barcode))), random);
  const pairs: SampledPair[] = [], cards: Array<[string, Card, Card]> = [], skipped: Array<{ product: string; reason: string }> = [];
  for (const row of pool) {
    if (pairs.length === count) break;
    const [x, y] = shuffle(row.sources, random);
    const sides: Array<{ source: Source; name: string; brand: string; volume: string; ean: string }> = [];
    for (const source of [x, y]) {
      if (!options.fetch) { sides.push({ source, name: row.name, brand: row.brand, volume: row.volume, ean: row.barcode }); continue; }
      const page = await readPage(source.sourceUrl);
      if (!('product' in page) || !page.product) { skipped.push({ product: row.id, reason: `${source.store.name}: ${page.error}` }); break; }
      const p = page.product;
      sides.push({ source, name: p.title, brand: p.producer?.trademark ?? '', volume: volumeLabel(p), ean: p.ean });
    }
    if (sides.length < 2) continue;
    // A saved link that now leads to another barcode cannot test the merge; the collector skips it too.
    if (kind === 'gtin' && options.fetch && sides[0].ean.padStart(14, '0') !== sides[1].ean.padStart(14, '0')) {
      skipped.push({ product: row.id, reason: `pages show different barcodes: ${sides[0].ean} / ${sides[1].ean}` });
      continue;
    }
    const id = `B-${kind}-${row.id}`;
    const [a, b] = sides.map((s) => ({ ...item(row, [s.source], s.name, s.brand, s.volume), barcode: s.ean }));
    pairs.push({ id, group: id, part: 'B', split: 'check', a, b });
    cards.push([id, card(row, [sides[0].source], sides[0].name, sides[0].brand, sides[0].volume), card(row, [sides[1].source], sides[1].name, sides[1].brand, sides[1].volume)]);
    console.log(`B ${kind} ${pairs.length}/${count}`);
  }
  return { pairs, cards, skipped };
}

async function main() {
  const rows: Row[] = await prisma.product.findMany({
    select: { id: true, name: true, brand: true, category: true, barcode: true, volume: true, imageUrl: true, sources: { select: { storeId: true, sourceUrl: true, store: { select: { name: true } } } } },
    orderBy: { id: 'asc' }
  });
  const a = await partA(rows);
  console.log(`A: ${a.pairs.length} pairs`);
  const gtin = await partB(rows, 'gtin', options.gtin);
  const weighed = await partB(rows, 'weighed', options.weighed);
  const pairs = [...a.pairs, ...gtin.pairs, ...weighed.pairs];

  // The person sees pairs in random order, without part, group, method or barcode.
  const display: LabelRow[] = shuffle([...a.cards, ...gtin.cards, ...weighed.cards], random).map(([id, left, right]) => ({ id, left, right }));
  const datasetId = crypto.createHash('sha256').update(JSON.stringify(pairs)).digest('hex').slice(0, 12);
  let commit = 'unknown';
  try { commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim(); } catch { /* not a git checkout */ }

  fs.mkdirSync(options.out, { recursive: true });
  const meta = { datasetId, createdAt: new Date().toISOString(), commit, options, skipped: [...gtin.skipped, ...weighed.skipped] };
  fs.writeFileSync(path.join(options.out, 'pairs.json'), JSON.stringify({ meta, pairs }, null, 2));
  writeLabeler(options.out, { datasetId, rows: display });
  const csv = ['id;label;comment', ...display.map((r) => `${r.id};;`)].join('\r\n');
  fs.writeFileSync(path.join(options.out, 'labels-blank.csv'), '\uFEFF' + csv);
  console.log(JSON.stringify({ out: options.out, datasetId, partA: a.pairs.length, gtin: gtin.pairs.length, weighed: weighed.pairs.length, skipped: meta.skipped.length }));
}

main().finally(() => prisma.$disconnect());
