/** Repartition frozen pairs without resampling, fetching pages, or reading labels. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { groupedSplit, GROUPING_PROTOCOL } from './groupedSplit';
import type { SampledPair } from './matching';

const [source, destination] = process.argv.slice(2);
if (!source || !destination) throw new Error('Usage: tsx experiments/resplit.ts frozen-pairs.json new-directory');
const output = path.join(destination, 'pairs.json');
if (fs.existsSync(output)) throw new Error('Refusing to overwrite an existing split');
const raw = fs.readFileSync(source);
const data = JSON.parse(raw.toString('utf8')) as { meta: Record<string, unknown>; pairs: SampledPair[] };
const seed = 20261213;
const { pairs, audit } = groupedSplit(data.pairs, seed);
const parentSha256 = crypto.createHash('sha256').update(raw).digest('hex');
const datasetId = crypto.createHash('sha256').update(JSON.stringify(pairs)).digest('hex').slice(0, 12);
fs.mkdirSync(destination, { recursive: true });
const meta = { ...data.meta, datasetId, createdAt: new Date().toISOString(), parentDatasetId: data.meta.datasetId, parentPairsSha256: parentSha256, splitProtocol: GROUPING_PROTOCOL, splitSeed: seed, study: 'corrective grouped reanalysis of previously observed data; no new labels or samples' };
fs.writeFileSync(output, JSON.stringify({ meta, pairs }, null, 2));
fs.writeFileSync(path.join(destination, 'grouping-audit.json'), JSON.stringify({ ...audit, parentPairsSha256: parentSha256, datasetId }, null, 2));
console.log(JSON.stringify(audit, null, 2));
