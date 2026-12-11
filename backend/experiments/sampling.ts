/** Reproducible random choices: the same seed gives the same sample. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Splits total between groups in proportion to their size (largest remainder), at least one each. */
export function allocate(sizes: Map<string, number>, total: number): Map<string, number> {
  const keys = [...sizes.keys()].sort();
  const sum = keys.reduce((s, k) => s + sizes.get(k)!, 0);
  if (!keys.length || total < keys.length) throw new Error(`Need at least ${keys.length} seeds, one per category`);
  const exact = keys.map((k) => ({ k, value: (sizes.get(k)! / sum) * (total - keys.length) }));
  const result = new Map(exact.map(({ k, value }) => [k, 1 + Math.floor(value)]));
  let left = total - [...result.values()].reduce((s, v) => s + v, 0);
  for (const { k } of [...exact].sort((x, y) => (y.value % 1) - (x.value % 1) || x.k.localeCompare(y.k))) {
    if (left-- <= 0) break;
    result.set(k, result.get(k)! + 1);
  }
  return result;
}

/** Reads the id and label (or another named) columns of a CSV saved by the labeling page or by Excel (; or ,). */
export function parseLabels(text: string, column = 'label'): Map<string, 0 | 1 | '?'> {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw new Error('Empty labels file');
  const delimiter = lines[0].includes(';') ? ';' : ',';
  const cells = (line: string) => {
    const out: string[] = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delimiter) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map((c) => c.trim());
  };
  const header = cells(lines[0]).map((h) => h.toLowerCase());
  const idCol = header.indexOf('id'), labelCol = header.indexOf(column);
  if (idCol < 0 || labelCol < 0) throw new Error(`Labels file needs id and ${column} columns`);
  const labels = new Map<string, 0 | 1 | '?'>();
  for (const line of lines.slice(1)) {
    const row = cells(line);
    const value = row[labelCol];
    if (!value) continue;
    if (value !== '0' && value !== '1' && value !== '?') throw new Error(`Bad label "${value}" for ${row[idCol]}: use 1, 0 or ?`);
    if (labels.has(row[idCol])) throw new Error(`Duplicate label for ${row[idCol]}`);
    labels.set(row[idCol], value === '?' ? '?' : (Number(value) as 0 | 1));
  }
  return labels;
}
