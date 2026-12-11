/**
 * Rebuilds labeler.html for an existing sample without drawing a new one, so labels
 * already saved in the browser (keyed by the dataset id) stay valid.
 *
 *   npm run experiment:render -- experiments/data/2026-12-11
 */
import fs from 'node:fs';
import path from 'node:path';
import { labelerHtml, type LabelRow } from './labeler';

type LabelerData = { datasetId: string; rows: LabelRow[] };

/** Samples made before labeler-data.json existed keep the data only inside the page. */
export function readLabelerData(dir: string): LabelerData {
  const json = path.join(dir, 'labeler-data.json');
  if (fs.existsSync(json)) return JSON.parse(fs.readFileSync(json, 'utf8'));
  const html = fs.readFileSync(path.join(dir, 'labeler.html'), 'utf8');
  const match = html.match(/const DATA = (\{[\s\S]*?\});\nconst KEY/);
  if (!match) throw new Error('No labeler data in labeler.html');
  return JSON.parse(match[1]);
}

export function writeLabeler(dir: string, data: LabelerData) {
  fs.writeFileSync(path.join(dir, 'labeler-data.json'), JSON.stringify(data, null, 2));
  fs.writeFileSync(path.join(dir, 'labeler.html'), labelerHtml(data.datasetId, data.rows));
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) throw new Error('Usage: npm run experiment:render -- <sample folder>');
  const data = readLabelerData(dir);
  writeLabeler(dir, data);
  console.log(`labeler.html rebuilt for dataset ${data.datasetId}, ${data.rows.length} pairs`);
}
