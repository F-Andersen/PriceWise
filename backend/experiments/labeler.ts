/**
 * A self-contained page for labeling pairs by hand. It shows no method output.
 * Styled like the PriceWise app (mobile/src/utils/theme.ts): white, hairlines, black
 * buttons, IBM Plex Sans, colour only where it means something.
 */
export type Card = { stores: string; name: string; brand: string; volume: string; category: string; url: string; image: string | null };
export type LabelRow = { id: string; left: Card; right: Card };

export function labelerHtml(datasetId: string, rows: LabelRow[]): string {
  const data = JSON.stringify({ datasetId, rows }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PriceWise — розмітка пар</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  :root {
    --bg:#FFFFFF; --muted-bg:#F2F2F2; --text:#1A1A1A; --soft:#444444; --muted:#6B6B6B;
    --border:#E2E2E2; --strong:#8C8C8C; --primary:#1A1A1A; --positive:#1B7A3D; --caution:#8A5200; --danger:#B3261E;
  }
  * { box-sizing:border-box; }
  html, body { margin:0; background:var(--bg); color:var(--text); }
  body { font:15px/23px "IBM Plex Sans", "Segoe UI", Arial, sans-serif; padding-bottom:96px; }
  button, input { font-family:inherit; }
  :focus-visible { outline:2px solid var(--primary); outline-offset:2px; }
  .wrap { max-width:1120px; margin:0 auto; padding:0 16px; }

  header { position:sticky; top:0; z-index:2; background:var(--bg); border-bottom:1px solid var(--border); }
  .bar { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:60px; }
  .brand { font-weight:700; font-size:21px; line-height:27px; }
  .brand small { display:block; font-weight:500; font-size:13px; line-height:18px; color:var(--muted); }
  .count { font-weight:600; font-size:13px; color:var(--soft); font-variant-numeric:tabular-nums; text-align:right; }
  .count span { display:block; font-weight:500; color:var(--muted); }
  .progress { height:3px; background:var(--muted-bg); }
  .progress i { display:block; height:100%; width:0; background:var(--primary); }

  details { border-bottom:1px solid var(--border); padding:12px 0; }
  summary { cursor:pointer; font-weight:700; font-size:16px; line-height:22px; }
  details ul { margin:8px 0 0; padding-left:18px; color:var(--soft); }
  details li { margin:4px 0; }

  .head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:16px 0 8px; }
  .head h1 { margin:0; font-weight:700; font-size:16px; line-height:22px; }
  .status { font-weight:600; font-size:12px; line-height:16px; padding:3px 8px; border-radius:4px; border:1px solid var(--border); color:var(--muted); }
  .status.s1 { background:var(--positive); border-color:var(--positive); color:#fff; }
  .status.s0 { background:var(--text); border-color:var(--text); color:#fff; }
  .status.sq { background:var(--caution); border-color:var(--caution); color:#fff; }

  .pair { display:grid; grid-template-columns:1fr 1fr; border-top:1px solid var(--border); border-bottom:1px solid var(--border); }
  .cell { padding:16px; min-width:0; }
  .cell + .cell { border-left:1px solid var(--border); }
  .photo { position:relative; aspect-ratio:4 / 3; max-height:260px; width:100%; display:flex; align-items:center; justify-content:center; background:var(--bg); }
  .photo img { max-width:100%; max-height:100%; object-fit:contain; }
  .photo .none { font-weight:500; font-size:13px; color:var(--muted); }
  .tag { position:absolute; left:0; bottom:0; padding:2px 6px; border-radius:4px; background:var(--text); color:#fff; font-weight:700; font-size:11px; line-height:15px; }
  .store { margin-top:12px; font-weight:500; font-size:12px; line-height:16px; color:var(--soft); }
  .title { margin:2px 0 0; overflow-wrap:anywhere; }
  .title b { font-weight:700; font-size:16px; line-height:22px; }
  .title span { display:block; font-size:15px; line-height:21px; color:var(--soft); }
  dl { display:grid; grid-template-columns:96px 1fr; gap:6px 12px; margin:12px 0 0; padding-top:12px; border-top:1px solid var(--border); font-size:14px; line-height:20px; }
  dt { font-weight:600; font-size:12px; color:var(--muted); }
  dd { margin:0; overflow-wrap:anywhere; }
  a { color:var(--text); font-weight:600; }

  .note { padding:12px 0 0; }
  .note label { display:block; font-weight:600; font-size:12px; color:var(--muted); margin-bottom:4px; }
  .note input { width:100%; min-height:48px; padding:0 12px; font-size:15px; color:var(--text); background:var(--muted-bg); border:1px solid var(--muted-bg); border-radius:8px; }
  .note input:focus { background:var(--bg); border-color:var(--primary); outline:none; }

  .files { display:flex; flex-wrap:wrap; align-items:center; gap:12px; padding:24px 0; color:var(--muted); font-size:13px; }
  .files label { font-weight:600; color:var(--text); cursor:pointer; }
  .files input { font-size:13px; }

  .dock { position:fixed; left:0; right:0; bottom:0; z-index:2; background:var(--bg); border-top:1px solid var(--border); }
  .actions { display:flex; gap:8px; align-items:center; padding:12px 0; }
  .btn { min-height:52px; padding:0 16px; border-radius:8px; border:1px solid var(--primary); background:var(--bg); color:var(--primary); font-weight:600; font-size:15px; cursor:pointer; white-space:nowrap; }
  .btn.primary { background:var(--primary); color:#fff; }
  .btn.ghost { border-color:var(--border); }
  .btn[aria-pressed="true"] { outline:2px solid var(--primary); outline-offset:2px; }
  .btn:hover { border-color:#000; }
  .key { margin-left:6px; font-weight:500; font-size:12px; opacity:.7; }
  .spacer { flex:1; }

  @media (max-width:720px) {
    .pair { grid-template-columns:1fr; }
    .cell + .cell { border-left:0; border-top:1px solid var(--border); }
    .photo { max-height:180px; }
    .actions { flex-wrap:wrap; }
    .actions .judge { flex:1 1 30%; padding:0 8px; }
    .actions .nav { flex:1 1 45%; }
    .spacer, .key, #skip { display:none; }
    body { padding-bottom:150px; }
  }
</style>
</head>
<body>
<header>
  <div class="wrap bar">
    <div class="brand">PriceWise<small>Розмітка пар товарів · набір <span id="ds"></span></small></div>
    <div class="count" aria-live="polite"><span id="pos"></span><b id="done"></b></div>
  </div>
  <div class="progress" aria-hidden="true"><i id="progress"></i></div>
</header>

<main class="wrap">
  <details>
    <summary>Як розмічати</summary>
    <ul>
      <li><b>Той самий</b> — покупець отримав би ту саму торговельну одиницю: той самий виробник або бренд, різновид (смак, жирність, сорт, стан) і фасування. Порядок слів і скорочення не важливі.</li>
      <li>Вагові овочі, фрукти й м'ясо: той самий вид, сорт або частина туші, той самий стан і продаж на вагу. Країну походження не враховуйте.</li>
      <li><b>Різні</b> — інше фасування, смак, жирність, сорт, стан або інший виробник.</li>
      <li><b>Не можу визначити</b> — даних не досить навіть після відкриття сторінок магазинів.</li>
    </ul>
  </details>

  <div class="head"><h1 id="pid"></h1><span class="status" id="state">Не розмічено</span></div>
  <section class="pair" aria-label="Пара товарів"><div class="cell" id="left"></div><div class="cell" id="right"></div></section>

  <div class="note"><label for="comment">Коментар</label><input type="text" id="comment" autocomplete="off" placeholder="Необов'язково"></div>

  <div class="files">
    <button type="button" class="btn primary" id="export">Зберегти labels.csv</button>
    <label for="import">Продовжити з файлу</label><input type="file" id="import" accept=".csv">
    <span>Відповіді також зберігаються в цьому браузері.</span>
  </div>
</main>

<div class="dock">
  <div class="wrap actions">
    <button type="button" class="btn primary judge" data-label="1">Той самий<span class="key">1</span></button>
    <button type="button" class="btn judge" data-label="0">Різні<span class="key">0</span></button>
    <button type="button" class="btn judge" data-label="?">Не знаю<span class="key">?</span></button>
    <span class="spacer"></span>
    <button type="button" class="btn ghost nav" id="prev" aria-label="Попередня пара">← Назад</button>
    <button type="button" class="btn ghost nav" id="next" aria-label="Наступна пара">Далі →</button>
    <button type="button" class="btn ghost nav" id="skip">Нерозмічена</button>
  </div>
</div>

<script>
const DATA = ${data};
const KEY = 'pricewise-labels-' + DATA.datasetId;
let state = {};
try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }
let index = 0;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };
const names = { '1': ['Той самий', 's1'], '0': ['Різні', 's0'], '?': ['Не визначено', 'sq'] };

function cell(card) {
  const photo = card.image ? '<img alt="" src="' + esc(card.image) + '" loading="lazy">' : '<span class="none">Немає фото</span>';
  const tag = card.volume ? '<span class="tag">' + esc(card.volume) + '</span>' : '';
  const link = card.url ? '<a href="' + esc(card.url) + '" target="_blank" rel="noopener noreferrer">Відкрити ↗</a>' : '—';
  // The name is what the store wrote; the brand field in the catalogue is often wrong, so it is only a detail.
  return '<div class="photo">' + photo + tag + '</div>' +
    '<div class="store">' + esc(card.stores) + '</div>' +
    '<p class="title"><b>' + esc(card.name) + '</b></p>' +
    '<dl><dt>Бренд</dt><dd>' + (esc(card.brand) || '—') + '</dd>' +
    '<dt>Фасування</dt><dd>' + (esc(card.volume) || '—') + '</dd>' +
    '<dt>Категорія</dt><dd>' + esc(card.category) + '</dd>' +
    '<dt>Сторінка</dt><dd>' + link + '</dd></dl>';
}

function render() {
  const row = DATA.rows[index];
  const entry = state[row.id] || {};
  const done = DATA.rows.filter((r) => state[r.id] && state[r.id].label).length;
  $('pos').textContent = 'Пара ' + (index + 1) + ' з ' + DATA.rows.length;
  $('done').textContent = 'Розмічено ' + done;
  $('progress').style.width = (done / DATA.rows.length * 100) + '%';
  $('ds').textContent = DATA.datasetId;
  $('pid').textContent = 'Пара ' + (index + 1);
  const s = names[entry.label] || ['Не розмічено', ''];
  $('state').textContent = s[0]; $('state').className = 'status ' + s[1];
  $('left').innerHTML = cell(row.left); $('right').innerHTML = cell(row.right);
  $('comment').value = entry.comment || '';
  document.querySelectorAll('[data-label]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.label === entry.label)));
}

function setLabel(value) {
  const row = DATA.rows[index];
  state[row.id] = { label: value, comment: $('comment').value.trim() };
  save();
  if (index < DATA.rows.length - 1) index++;
  render();
}
function go(step) { index = Math.min(DATA.rows.length - 1, Math.max(0, index + step)); render(); }

document.querySelectorAll('[data-label]').forEach((b) => b.addEventListener('click', () => setLabel(b.dataset.label)));
$('prev').addEventListener('click', () => go(-1));
$('next').addEventListener('click', () => go(1));
$('skip').addEventListener('click', () => {
  const next = DATA.rows.findIndex((r, i) => i > index && !(state[r.id] && state[r.id].label));
  const first = DATA.rows.findIndex((r) => !(state[r.id] && state[r.id].label));
  index = next >= 0 ? next : first >= 0 ? first : index; render();
});
$('comment').addEventListener('change', () => {
  const row = DATA.rows[index];
  if (state[row.id]) { state[row.id].comment = $('comment').value.trim(); save(); }
});
document.addEventListener('keydown', (e) => {
  if (e.target === $('comment') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '1') setLabel('1');
  else if (e.key === '0') setLabel('0');
  else if (e.key === '?' || e.key === '/') setLabel('?');
  else if (e.key === 'ArrowLeft') go(-1);
  else if (e.key === 'ArrowRight') go(1);
});

const csvCell = (s) => /[;"\\r\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
$('export').addEventListener('click', () => {
  const lines = ['id;label;comment'].concat(DATA.rows.map((r) => {
    const e = state[r.id] || {};
    return [r.id, e.label || '', csvCell(e.comment || '')].join(';');
  }));
  const blob = new Blob(['\\uFEFF' + lines.join('\\r\\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'labels.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('import').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const lines = (await file.text()).replace(/^\\uFEFF/, '').split(/\\r?\\n/).slice(1);
  for (const line of lines) {
    const [id, label] = line.split(';');
    if (id && ['0', '1', '?'].includes(label)) state[id] = { label, comment: (state[id] && state[id].comment) || '' };
  }
  save(); render();
});
render();
</script>
</body>
</html>
`;
}
