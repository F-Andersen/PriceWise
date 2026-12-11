/**
 * Agreement between two people (or a person and an agent) who labelled the same pairs.
 *
 *   npm run experiment:agreement -- experiments/data/2026-12-11/labels.csv experiments/data/2026-12-11/human-review-50.csv
 *   options: --first-column=label --second-column=human_label
 *
 * Only pairs both labelled 1 or 0 are compared; "?" from either side is counted apart.
 * Writes agreement.json and agreement.md next to the second file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { wilson } from './matching';
import { parseLabels } from './sampling';

type Label = 0 | 1 | '?';

/** Cohen's kappa for two binary raters, with the large-sample standard error (Cohen, 1960). */
export function cohenKappa(pairs: Array<[0 | 1, 0 | 1]>) {
  const n = pairs.length;
  if (!n) return null;
  const both1 = pairs.filter(([a, b]) => a === 1 && b === 1).length;
  const both0 = pairs.filter(([a, b]) => a === 0 && b === 0).length;
  const firstOnly = pairs.filter(([a, b]) => a === 1 && b === 0).length;
  const secondOnly = pairs.filter(([a, b]) => a === 0 && b === 1).length;
  const po = (both1 + both0) / n;
  const p1a = (both1 + firstOnly) / n, p1b = (both1 + secondOnly) / n;
  const pe = p1a * p1b + (1 - p1a) * (1 - p1b);
  // Both raters gave one label to everything: kappa is undefined, not 1.
  const kappa = pe === 1 ? null : (po - pe) / (1 - pe);
  const se = pe === 1 ? null : Math.sqrt((po * (1 - po)) / (n * (1 - pe) ** 2));
  const ci: [number, number] | null = kappa === null || se === null ? null : [Math.max(-1, kappa - 1.96 * se), Math.min(1, kappa + 1.96 * se)];
  return { n, both1, both0, firstOnly, secondOnly, observed: po, observedCi: wilson(both1 + both0, n), expected: pe, kappa, kappaCi: ci };
}

/** Landis and Koch (1977) wording, so the number is read the same way each time. */
export function kappaWording(kappa: number | null): string {
  if (kappa === null) return 'не визначено';
  if (kappa < 0) return 'гірше за випадковий збіг';
  if (kappa <= 0.2) return 'незначна';
  if (kappa <= 0.4) return 'слабка';
  if (kappa <= 0.6) return 'помірна';
  if (kappa <= 0.8) return 'значна';
  return 'майже повна';
}

export function compareLabels(first: Map<string, Label>, second: Map<string, Label>) {
  const shared = [...second.keys()].filter((id) => first.has(id));
  const missing = [...second.keys()].filter((id) => !first.has(id));
  const unsure = shared.filter((id) => first.get(id) === '?' || second.get(id) === '?');
  const compared = shared.filter((id) => !unsure.includes(id));
  const pairs = compared.map((id) => [first.get(id), second.get(id)] as [0 | 1, 0 | 1]);
  return {
    shared: shared.length, missing, unsure,
    disagreements: compared.filter((id) => first.get(id) !== second.get(id)),
    stats: cohenKappa(pairs)
  };
}

function main() {
  const [firstPath, secondPath] = process.argv.slice(2).filter((v) => !v.startsWith('--'));
  if (!secondPath) throw new Error('Usage: npm run experiment:agreement -- labels.csv human-review-50.csv');
  const opt = (name: string, fallback: string) => process.argv.find((v) => v.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
  const firstColumn = opt('first-column', 'label'), secondColumn = opt('second-column', 'human_label');
  const first = parseLabels(fs.readFileSync(firstPath, 'utf8'), firstColumn);
  const secondText = fs.readFileSync(secondPath, 'utf8');
  const second = parseLabels(secondText, secondColumn);
  if (!second.size) throw new Error(`No labels in column ${secondColumn} of ${secondPath}`);
  const result = compareLabels(first, second);
  if (result.missing.length) throw new Error(`${result.missing.length} pairs of the second file are not in the first: ${result.missing.slice(0, 3).join(', ')}`);

  // Names for the disagreement list, if the second file carries them.
  const names = new Map<string, string>();
  const lines = secondText.replace(/^﻿/, '').split(/\r?\n/);
  const header = lines[0].split(';').map((h) => h.trim().toLowerCase());
  const [idCol, leftCol, rightCol] = ['id', 'left_name', 'right_name'].map((h) => header.indexOf(h));
  if (leftCol >= 0 && rightCol >= 0) {
    for (const line of lines.slice(1)) {
      const cells = line.split(';');
      if (cells[idCol]) names.set(cells[idCol], `${cells[leftCol]} / ${cells[rightCol]}`.replace(/"/g, ''));
    }
  }

  const s = result.stats;
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(1).replace('.', ',')} %`);
  const dec = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toFixed(2).replace('.', ','));
  const label = (v: Label | undefined) => (v === 1 ? 'той самий' : v === 0 ? 'різні' : 'не визначено');
  const md = [
    '# Узгодженість розмітки', '',
    `Перший файл: ${path.basename(firstPath)} (колонка ${firstColumn}). Другий: ${path.basename(secondPath)} (колонка ${secondColumn}).`, '',
    `Спільних пар з мітками: ${result.shared}. Порівняно: ${s?.n ?? 0}. Виключено, бо хтось поставив «?»: ${result.unsure.length}.`, '',
    '| Показник | Значення |', '|---|---:|',
    `| Обидва «той самий» | ${s?.both1 ?? 0} |`,
    `| Обидва «різні» | ${s?.both0 ?? 0} |`,
    `| Лише перший «той самий» | ${s?.firstOnly ?? 0} |`,
    `| Лише другий «той самий» | ${s?.secondOnly ?? 0} |`,
    `| Частка збігу міток | ${pct(s?.observed)} (95 % ДІ ${s?.observedCi ? `${pct(s.observedCi[0])}–${pct(s.observedCi[1])}` : '—'}) |`,
    `| Каппа Коена | ${dec(s?.kappa)} (95 % ДІ ${s?.kappaCi ? `${dec(s.kappaCi[0])}–${dec(s.kappaCi[1])}` : '—'}) |`,
    `| Оцінка за Landis і Koch | ${kappaWording(s?.kappa ?? null)} |`, '',
    '## Розбіжності', '',
    ...(result.disagreements.length
      ? ['| id | Пара | Перший | Другий |', '|---|---|---|---|', ...result.disagreements.map((id) => `| ${id.slice(0, 18)}… | ${names.get(id) ?? ''} | ${label(first.get(id))} | ${label(second.get(id))} |`)]
      : ['Розбіжностей немає.']),
    '', 'Каппа враховує збіг, який дали б випадкові мітки з тими самими частками. Довірчий інтервал наближений (Cohen, 1960); на 50 парах він широкий.', ''
  ];
  const out = path.dirname(secondPath);
  fs.writeFileSync(path.join(out, 'agreement.json'), JSON.stringify({ firstPath: path.basename(firstPath), secondPath: path.basename(secondPath), firstColumn, secondColumn, ...result }, null, 2));
  fs.writeFileSync(path.join(out, 'agreement.md'), md.join('\n'));
  console.log(md.join('\n'));
}

if (require.main === module) main();
