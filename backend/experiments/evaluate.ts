/**
 * Scores the methods on labelled pairs.
 *
 *   npm run experiment:evaluate -- experiments/data/2026-12-11/pairs.json experiments/data/2026-12-11/labels.csv
 *
 * Thresholds are chosen on the calibration groups only; the test groups are scored once
 * with the chosen values. Writes report.json and report.md next to the labels.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { candidate, currentDecision, decide, gtinDecision, metrics, nameDecision, pagesShowDifferentGtin, wilson, type Decision, type Pair, type Parameters, type SampledPair } from './matching';
import { parseLabels } from './sampling';
import { assertGroupedSeparation } from './groupedSplit';

const [pairsPath, labelsPath] = process.argv.slice(2).filter((v) => !v.startsWith('--'));
if (!labelsPath) throw new Error('Usage: npm run experiment:evaluate -- pairs.json labels.csv [--allow-partial]');
const outDir = path.dirname(labelsPath);
/** --name=report-v2 writes report-v2.json and report-v2.md, keeping an earlier report. */
const outName = process.argv.find((v) => v.startsWith('--name='))?.split('=')[1] ?? 'report';
const num = (v: number) => String(v).replace('.', ',');
const sha = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const { meta, pairs: sampled } = JSON.parse(fs.readFileSync(pairsPath, 'utf8')) as { meta: Record<string, unknown>; pairs: SampledPair[] };
const labels = parseLabels(fs.readFileSync(labelsPath, 'utf8'));
// Check all sampled rows, including uncertain labels, before fitting any parameter.
assertGroupedSeparation(sampled);
const unknown = [...labels.keys()].filter((id) => !sampled.some((p) => p.id === id));
if (unknown.length) throw new Error(`Labels for pairs that are not in the sample: ${unknown.slice(0, 5).join(', ')}`);
const unlabelled = sampled.filter((p) => !labels.has(p.id));
if (unlabelled.length && !process.argv.includes('--allow-partial')) throw new Error(`${unlabelled.length} pairs have no label; finish labeling or pass --allow-partial`);

const labelled: Pair[] = sampled.flatMap((p) => { const l = labels.get(p.id); return l === 0 || l === 1 ? [{ ...p, label: l }] : []; });
const unsure = sampled.filter((p) => labels.get(p.id) === '?');
const calibration = labelled.filter((p) => p.part === 'A' && p.split === 'calibration');
const test = labelled.filter((p) => p.part === 'A' && p.split === 'test');
const check = labelled.filter((p) => p.part === 'B');
for (const [name, rows] of [['calibration', calibration], ['test', test]] as const) {
  if (!rows.some((r) => r.label === 1) || !rows.some((r) => r.label === 0)) throw new Error(`The ${name} part needs both same and different pairs`);
}
const calibrationIds = new Set(calibration.flatMap((r) => [r.a.id, r.b.id]));
if (test.some((r) => calibrationIds.has(r.a.id) || calibrationIds.has(r.b.id))) throw new Error('A record is in both calibration and test');

// Selection rule, fixed before looking at the test part: highest F1, then fewer false merges, then fewer deferred pairs.
type Trial<P> = { parameters: P; metrics: ReturnType<typeof metrics> };
const best = <P>(trials: Trial<P>[]) => [...trials].sort((a, b) => (b.metrics.f1 ?? -1) - (a.metrics.f1 ?? -1) || a.metrics.fp - b.metrics.fp || a.metrics.review - b.metrics.review)[0];

const nameTrials = Array.from({ length: 14 }, (_, i) => +(0.3 + i * 0.05).toFixed(2)).map((threshold) => ({ parameters: { threshold }, metrics: metrics(calibration, (r) => nameDecision(r.a, r.b, threshold)) }));
const nameChosen = best(nameTrials).parameters.threshold;

const simq = (p: Parameters) => (r: Pair): Decision => (candidate(r.a, r.b) ? decide(r.a, r.b, p) : 'different');
const simqTrials: Trial<Parameters>[] = [];
for (const weights of [[1, 1, 1, 1], [2, 1, 2, 2], [3, 1, 2, 2], [1, 1, 2, 2]] as Parameters['weights'][])
  for (const low of [0.3, 0.4, 0.5]) for (const high of [0.6, 0.7, 0.75, 0.85, 0.95]) for (const minCoverage of [0.5, 0.75, 1]) {
    if (low >= high) continue;
    const parameters = { weights, low, high, minCoverage };
    simqTrials.push({ parameters, metrics: metrics(calibration, simq(parameters)) });
  }
const simqChosen = best(simqTrials).parameters;

const methods: Array<{ key: string; title: string; predict: (r: Pair) => Decision }> = [
  // GTIN alone never defers: a pair without a shared global code simply stays apart.
  { key: 'gtin', title: 'Лише GTIN', predict: (r) => (gtinDecision(r.a, r.b) === 'same' ? 'same' : 'different') },
  { key: 'name', title: `Схожість назви ≥ ${num(nameChosen)}`, predict: (r) => nameDecision(r.a, r.b, nameChosen) },
  { key: 'current', title: 'Чинний алгоритм PriceWise', predict: (r) => currentDecision(r.a, r.b) },
  { key: 'simq', title: 'Модель Sim/Q', predict: simq(simqChosen) }
];
const results = methods.map((m) => ({ ...m, test: metrics(test, m.predict), calibration: metrics(calibration, m.predict) }));
const categories = [...new Set(test.map((r) => r.a.category))].sort();
const byCategory = categories.map((category) => ({
  category,
  ...Object.fromEntries(methods.map((m) => [m.key, metrics(test.filter((r) => r.a.category === category), m.predict)]))
}));

const positivesA = [...calibration, ...test].filter((r) => r.label === 1);
const bands = [...new Set([...calibration, ...test].map((r) => r.stratum ?? '—'))].sort();
const byBand = bands.map((band) => {
  const all = [...calibration, ...test].filter((r) => (r.stratum ?? '—') === band);
  const inTest = test.filter((r) => (r.stratum ?? '—') === band);
  return {
    band, pairs: all.length, positives: all.filter((r) => r.label === 1).length,
    ...Object.fromEntries(methods.map((m) => [m.key, metrics(inTest, m.predict)]))
  };
});
const checkBy = (basis: 'gtin' | 'weighed') => {
  const all = check.filter((r) => r.id.startsWith(`B-${basis}-`));
  // Only GTIN merges are checked this way: weighed goods have different store codes by nature.
  const stale = basis === 'gtin' ? all.filter((r) => pagesShowDifferentGtin(r.a, r.b)) : [];
  const rows = all.filter((r) => !stale.includes(r));
  const ok = rows.filter((r) => r.label === 1).length;
  return { n: rows.length, correct: ok, precision: rows.length ? ok / rows.length : null, ci: wilson(ok, rows.length), unsure: unsure.filter((r) => r.id.startsWith(`B-${basis}-`)).length, stalePages: stale.map((r) => r.id) };
};

const report = {
  evaluationCodeSha256: sha(__filename),
  dataset: {
    sample: meta, pairsSha256: sha(pairsPath), labelsSha256: sha(labelsPath),
    sampled: sampled.length, labelled: labelled.length, unsure: unsure.length, unlabelled: unlabelled.length,
    calibration: { pairs: calibration.length, positives: calibration.filter((r) => r.label === 1).length, groups: new Set(calibration.map((r) => r.group)).size },
    test: { pairs: test.length, positives: test.filter((r) => r.label === 1).length, groups: new Set(test.map((r) => r.group)).size }
  },
  selection: { rule: 'max F1, then min FP, then min review, on calibration only', name: { threshold: nameChosen, trials: nameTrials }, simq: { parameters: simqChosen, trials: simqTrials } },
  test: Object.fromEntries(results.map((r) => [r.key, r.test])),
  calibration: Object.fromEntries(results.map((r) => [r.key, r.calibration])),
  byCategory,
  blockingRecall: { simq: positivesA.length ? positivesA.filter((r) => candidate(r.a, r.b)).length / positivesA.length : null, positives: positivesA.length },
  byBand,
  mergedCheck: { gtin: checkBy('gtin'), weighed: checkBy('weighed') },
  notes: [
    'Калібрування й тест розділено за транзитивними атрибутними групами; перевірка включає всі пари частини A, навіть із невизначеними мітками. Невідомі семантичні дублікати ці правила можуть не розпізнати.',
    'Якщо цей набір отримано повторним розбиттям раніше досліджених пар, результати є корекційним повторним аналізом, а не перевіркою на новому невідомому тесті. Поле sample.commit описує походження вибірки; evaluationCodeSha256 фіксує фактичний оцінювач.',
    'Частина A — збагачений набір: однакова кількість пар у кожній смузі схожості назви, тому частка збігів у ньому вища, ніж у каталозі. Показники описують поведінку методів на таких парах, а не частку помилок у всьому каталозі.',
    'Пари без жодного спільного слова в назві у вибірку не потрапляють.',
    'Пара, яку метод відкладає на перевірку, не вважається злитою (FN або TN). Охоплення з чергою додає збіги, що потрапили до черги ручної перевірки.',
    'Частина B перевіряє злиття, які PriceWise уже виконав; точність тут — частка пар, підтверджених розмітником.',
    'Пари частини B, де сторінки двох магазинів зараз показують різні штрихкоди, виключено: збережене посилання веде на інший товар, тож пара не перевіряє злиття. Так само робить збирач цін.'
  ]
};

const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1).replace('.', ',')} %`);
const ci = (v: [number, number] | null) => (v ? `${pct(v[0])}–${pct(v[1])}` : '—');
const md: string[] = [];
md.push('# Результати перевірки зіставлення', '');
md.push(`Набір ${String(meta.datasetId)}, дата підготовки ${String(meta.createdAt).slice(0, 10)}, SHA-256 коду оцінювання ${report.evaluationCodeSha256}. Розмічено ${labelled.length} пар, «не можу визначити» — ${unsure.length}, без мітки — ${unlabelled.length}.`, '');
md.push(`Частина для налаштування: пар — ${report.dataset.calibration.pairs}, з них збігів — ${report.dataset.calibration.positives}. Тестова частина: пар — ${report.dataset.test.pairs}, з них збігів — ${report.dataset.test.positives}.`, '');
md.push('## Тестова частина', '');
md.push('| Метод | TP | FP | FN | TN | P | 95 % ДІ P | R | 95 % ДІ R | F1 | На перевірку |', '|---|---:|---:|---:|---:|---:|---|---:|---|---:|---:|');
for (const r of results) {
  const m = r.test;
  md.push(`| ${r.title} | ${m.tp} | ${m.fp} | ${m.fn} | ${m.tn} | ${pct(m.precision)} | ${ci(m.precisionCi)} | ${pct(m.recall)} | ${ci(m.recallCi)} | ${pct(m.f1)} | ${m.review} |`);
}
md.push('', `Чинний алгоритм разом із чергою ручної перевірки охоплює ${pct(report.test.current.reachRecall)} справжніх збігів тестової частини.`);
md.push(`Обрані на налаштуванні параметри: поріг назви ${num(nameChosen)}; Sim/Q — ваги ${simqChosen.weights.join(' / ')}, τ₋ = ${num(simqChosen.low)}, τ₊ = ${num(simqChosen.high)}, c_min = ${num(simqChosen.minCoverage)}.`);
md.push(`Повнота відбору кандидатів Sim/Q на всіх розмічених збігах частини A: ${pct(report.blockingRecall.simq)} (${positivesA.length} збігів).`, '');
md.push('## За смугами схожості назви', '');
md.push('| Схожість назви | Пар | Збігів | Частка збігів | F1 назва (тест) | F1 чинний (тест) | F1 Sim/Q (тест) |', '|---|---:|---:|---:|---:|---:|---:|');
for (const row of byBand) {
  const r = row as unknown as Record<string, ReturnType<typeof metrics>>;
  md.push(`| ${row.band.replace(/\./g, ',')} | ${row.pairs} | ${row.positives} | ${pct(row.pairs ? row.positives / row.pairs : null)} | ${pct(r.name.f1)} | ${pct(r.current.f1)} | ${pct(r.simq.f1)} |`);
}
md.push('', 'Усі збіги в частині A — пари записів, які GTIN не об’єднав: різні внутрішні коди магазинів або відсутній глобальний штрихкод.', '');
md.push('## Перевірка вже виконаних злиттів', '');
md.push('| Підстава злиття | Пар | Підтверджено | Точність | 95 % ДІ | Не визначено |', '|---|---:|---:|---:|---|---:|');
for (const [title, c] of [['Однаковий GTIN', report.mergedCheck.gtin], ['Правило вагових товарів', report.mergedCheck.weighed]] as const) {
  md.push(`| ${title} | ${c.n} | ${c.correct} | ${pct(c.precision)} | ${ci(c.ci)} | ${c.unsure} |`);
}
const stale = report.mergedCheck.gtin.stalePages.length;
if (stale) md.push('', `Виключено пар зі злиттям за GTIN: ${stale}. Сторінка одного з магазинів тепер показує товар з іншим штрихкодом.`);
md.push('', '## За категоріями (тест)', '');
md.push('| Категорія | Пар | Збігів | F1 назва | F1 чинний | F1 Sim/Q |', '|---|---:|---:|---:|---:|---:|');
for (const row of byCategory) {
  const r = row as unknown as Record<string, ReturnType<typeof metrics>> & { category: string };
  md.push(`| ${row.category} | ${r.current.n} | ${r.current.tp + r.current.fn} | ${pct(r.name.f1)} | ${pct(r.current.f1)} | ${pct(r.simq.f1)} |`);
}
md.push('', '## Обмеження', '', ...report.notes.map((n) => `- ${n}`), '');

fs.writeFileSync(path.join(outDir, `${outName}.json`), JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(outDir, `${outName}.md`), md.join('\n'));
console.log(md.join('\n'));
