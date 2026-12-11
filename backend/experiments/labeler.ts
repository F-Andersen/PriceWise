/** A self-contained page for labeling pairs by hand. It shows no method output. */
export type Card = { stores: string; name: string; brand: string; volume: string; category: string; url: string; image: string | null };
export type LabelRow = { id: string; left: Card; right: Card };

export function labelerHtml(datasetId: string, rows: LabelRow[]): string {
  const data = JSON.stringify({ datasetId, rows }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Розмітка пар товарів</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+Condensed:wght@600&family=IBM+Plex+Sans:wght@400;600&display=swap" rel="stylesheet">
<style>
  :root { --ink:#16161a; --paper:#efeee9; --panel:#fafaf7; --line:#c9c8c1; --hair:#e2e1db; --ok:#2c5a3b; --warn:#7a5a12; --err:#9c3320; --muted:#5d5c57; }
  * { box-sizing:border-box; border-radius:0; }
  body { margin:0; background:var(--paper); color:var(--ink); font:15px/1.45 "IBM Plex Sans", "Segoe UI", Arial, sans-serif; }
  main { max-width:1100px; margin:0 auto; padding:16px; }
  h1, h2 { font-family:"IBM Plex Sans Condensed", "Arial Narrow", sans-serif; text-transform:uppercase; letter-spacing:.06em; margin:0; }
  h1 { font-size:18px; } h2 { font-size:13px; }
  .mono, .label, .stat { font-family:"IBM Plex Mono", Consolas, monospace; }
  .label { font-size:11px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); }
  .panel { background:var(--panel); border-top:2px solid var(--ink); padding:12px 16px; margin-top:16px; }
  .rule { border-top:1px solid var(--hair); margin:10px 0; }
  .head { display:flex; justify-content:space-between; align-items:baseline; gap:16px; flex-wrap:wrap; }
  .stats { display:flex; flex-wrap:wrap; }
  .stat { padding:0 12px; border-left:1px solid var(--line); font-size:13px; }
  .stat:first-child { padding-left:0; border-left:0; }
  .pair { display:grid; grid-template-columns:1fr 1fr; gap:0; }
  .side { padding:12px; min-width:0; }
  .side + .side { border-left:1px solid var(--line); }
  .img { height:180px; display:flex; align-items:center; justify-content:center; border:1px solid var(--hair); background:#fff; }
  .img img { max-width:100%; max-height:100%; object-fit:contain; }
  .name { font-size:18px; font-weight:600; margin:10px 0 6px; overflow-wrap:anywhere; }
  dl { display:grid; grid-template-columns:110px 1fr; gap:4px 8px; margin:0; font-size:14px; }
  dt { font-family:"IBM Plex Mono", Consolas, monospace; font-size:11px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); padding-top:2px; }
  dd { margin:0; overflow-wrap:anywhere; }
  a { color:var(--ink); }
  .actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  button { font:600 14px "IBM Plex Sans", "Segoe UI", sans-serif; padding:9px 14px; border:1px solid var(--ink); background:transparent; color:var(--ink); cursor:pointer; }
  button:hover { background:var(--ink); color:var(--panel); }
  button.primary { background:var(--ink); color:var(--panel); }
  button[aria-pressed="true"] { outline:2px solid var(--ink); outline-offset:2px; }
  button:focus-visible, input:focus-visible, a:focus-visible { outline:2px solid var(--ink); outline-offset:2px; }
  .k { font-family:"IBM Plex Mono", Consolas, monospace; font-weight:400; font-size:12px; margin-left:6px; }
  .state { font-family:"IBM Plex Mono", Consolas, monospace; font-size:12px; text-transform:uppercase; padding:2px 6px; border:1px solid currentColor; }
  .s1 { color:var(--ok); } .s0 { color:var(--err); } .sq { color:var(--warn); } .sn { color:var(--muted); }
  input[type=text] { width:100%; font:14px "IBM Plex Sans", sans-serif; padding:8px; border:1px solid var(--line); background:#fff; }
  ul { margin:6px 0 0; padding-left:18px; } li { margin:2px 0; }
  @media (max-width:640px) { .pair { grid-template-columns:1fr; } .side + .side { border-left:0; border-top:1px solid var(--line); } dl { grid-template-columns:90px 1fr; } }
</style>
</head>
<body>
<main>
  <div class="head">
    <h1>Розмітка пар товарів</h1>
    <div class="stats" aria-live="polite">
      <span class="stat" id="pos"></span><span class="stat" id="done"></span><span class="stat">набір <span id="ds"></span></span>
    </div>
  </div>

  <section class="panel">
    <h2>Правило</h2>
    <ul>
      <li><b>1 — той самий товар</b>: покупець отримав би ту саму торговельну одиницю. Збігаються виробник або бренд, різновид (смак, жирність, сорт, стан) і фасування. Порядок слів і скорочення не важливі.</li>
      <li>Для вагових овочів, фруктів і м'яса: той самий вид, сорт або частина туші, той самий стан і продаж на вагу. Країну походження не враховуйте.</li>
      <li><b>0 — різні товари</b>: інше фасування, смак, жирність, сорт, стан або інший виробник.</li>
      <li><b>? — не можу визначити</b>: даних не досить навіть після відкриття сторінок магазинів.</li>
    </ul>
  </section>

  <section class="panel" aria-label="Пара">
    <div class="head"><span class="label" id="pid"></span><span class="state sn" id="state">не розмічено</span></div>
    <div class="rule"></div>
    <div class="pair"><div class="side" id="left"></div><div class="side" id="right"></div></div>
    <div class="rule"></div>
    <label class="label" for="comment">Коментар</label>
    <input type="text" id="comment" autocomplete="off">
    <div class="rule"></div>
    <div class="actions">
      <button type="button" data-label="1">Той самий<span class="k">1</span></button>
      <button type="button" data-label="0">Різні<span class="k">0</span></button>
      <button type="button" data-label="?">Не можу визначити<span class="k">?</span></button>
      <span style="flex:1"></span>
      <button type="button" id="prev">Назад<span class="k">←</span></button>
      <button type="button" id="next">Далі<span class="k">→</span></button>
      <button type="button" id="skip">Наступна нерозмічена</button>
    </div>
  </section>

  <section class="panel">
    <div class="actions">
      <button type="button" class="primary" id="export">Зберегти labels.csv</button>
      <label class="label" for="import">Продовжити з файлу</label>
      <input type="file" id="import" accept=".csv">
    </div>
    <p class="label" style="margin:8px 0 0">Відповіді також зберігаються в цьому браузері автоматично.</p>
  </section>
</main>
<script>
const DATA = ${data};
const KEY = 'pricewise-labels-' + DATA.datasetId;
let state = {};
try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }
let index = 0;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };
const names = { '1': ['той самий', 's1'], '0': ['різні', 's0'], '?': ['не визначено', 'sq'] };

function side(card) {
  const img = card.image ? '<img alt="" src="' + esc(card.image) + '" loading="lazy">' : '<span class="label">немає фото</span>';
  const link = card.url ? '<a href="' + esc(card.url) + '" target="_blank" rel="noopener noreferrer">сторінка магазину</a>' : '—';
  return '<div class="img">' + img + '</div><div class="name">' + esc(card.name) + '</div><dl>' +
    '<dt>Магазин</dt><dd>' + esc(card.stores) + '</dd>' +
    '<dt>Бренд</dt><dd>' + (esc(card.brand) || '—') + '</dd>' +
    '<dt>Фасування</dt><dd class="mono">' + (esc(card.volume) || '—') + '</dd>' +
    '<dt>Категорія</dt><dd>' + esc(card.category) + '</dd>' +
    '<dt>Джерело</dt><dd>' + link + '</dd></dl>';
}

function render() {
  const row = DATA.rows[index];
  const entry = state[row.id] || {};
  $('pos').textContent = 'пара ' + (index + 1) + ' / ' + DATA.rows.length;
  $('done').textContent = 'розмічено ' + Object.values(state).filter((v) => v.label).length;
  $('ds').textContent = DATA.datasetId;
  $('pid').textContent = row.id.replace(/^(A|B)-.*$/, 'id ' + (index + 1));
  const s = names[entry.label] || ['не розмічено', 'sn'];
  $('state').textContent = s[0]; $('state').className = 'state ' + s[1];
  $('left').innerHTML = side(row.left); $('right').innerHTML = side(row.right);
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
