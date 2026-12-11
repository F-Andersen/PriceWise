import fs from 'node:fs';
import crypto from 'node:crypto';
import { candidate, decide, gtinDecision, metrics, type Pair, type Parameters } from './matching';

const [calibrationPath, testPath, outputPath] = process.argv.slice(2);
if (!outputPath) throw new Error('Usage: node --import tsx experiments/evaluate.ts calibration.json test.json report.json');
function read(path: string): Pair[] {
  const rows: Pair[] = JSON.parse(fs.readFileSync(path, 'utf8'));
  if (!Array.isArray(rows) || !rows.length) throw new Error('Empty dataset');
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row.id || !row.group || ![0, 1].includes(row.label) || !row.a || !row.b || ids.has(row.id)) throw new Error('Invalid/duplicate pair');
    ids.add(row.id);
  }
  if (!rows.some(r => r.label === 1) || !rows.some(r => r.label === 0)) throw new Error('Both labels required');
  return rows;
}
const calibration = read(calibrationPath), test = read(testPath);
const groups = new Set(calibration.map(r => r.group));
const ids = new Set(calibration.flatMap(r => [r.a.id, r.b.id]));
if (test.some(r => groups.has(r.group) || ids.has(r.a.id) || ids.has(r.b.id))) throw new Error('Product/group leakage between calibration and test');
const predict = (p: Parameters) => (r: Pair) => candidate(r.a, r.b) ? decide(r.a, r.b, p) : 'different' as const;
const trials = [];
for (const weights of [[1, 1, 1, 1], [2, 1, 2, 2]] as Parameters['weights'][])
  for (const low of [0.3, 0.5]) for (const high of [0.75, 0.85, 0.95]) for (const minCoverage of [0.5, 0.75, 1]) {
    const parameters = { weights, low, high, minCoverage };
    trials.push({ parameters, metrics: metrics(calibration, predict(parameters)) });
  }
// Fixed selection rule: highest F1, then fewer FP, then fewer deferred decisions.
trials.sort((a, b) => (b.metrics.f1 ?? -1) - (a.metrics.f1 ?? -1) || a.metrics.fp - b.metrics.fp || a.metrics.review - b.metrics.review);
const selected = trials[0].parameters;
const positives = test.filter(r => r.label === 1);
const byCategory = Object.fromEntries([...new Set(test.map(r => r.a.category))].map(c => [c, metrics(test.filter(r => r.a.category === c), predict(selected))]));
const report = {
  dataset: { calibration: calibration.length, test: test.length, calibrationSha256: crypto.createHash('sha256').update(fs.readFileSync(calibrationPath)).digest('hex'), testSha256: crypto.createHash('sha256').update(fs.readFileSync(testPath)).digest('hex') },
  selected, calibrationTrials: trials, baseline: metrics(test, r => gtinDecision(r.a, r.b)),
  model: metrics(test, predict(selected)), byCategory,
  blockingRecall: positives.filter(r => candidate(r.a, r.b)).length / positives.length,
  candidateFraction: test.filter(r => candidate(r.a, r.b)).length / test.length,
  note: 'These results describe labelled pairs only; GTIN baseline is not the full production matcher. Non-positive review decisions are included in TN for binary automatic-merge evaluation; review count reported separately.'
};
fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ selected, model: report.model, baseline: report.baseline }));
