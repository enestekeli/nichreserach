/**
 * Kanal listesinin HTML sayfası — `exports/kanallar-<tarih>.html`.
 *
 * Paneldeki havuz görünümünün çevrimdışı karşılığı: aynı koyu tema ve kart
 * düzeni, ama tarama değil KARAR için. Arama, durum/görsel tipi/niş/dil
 * filtreleri, sıralama ve kontak tabaka önizlemesi var.
 *
 * Tek dosya, bağımlılıksız: veri, kapaklar ve kontak tabakalar sayfanın içine
 * gömülü (data URI) — dosya tek başına taşınabilir, internetsiz açılır.
 * Gömülü kapağı olmayan kart YouTube'daki kapağa düşer.
 */

import type { EmbeddedImages } from './export-images.mjs';

export interface ChannelCard {
  id: string;
  ad: string;
  durum: 'referans' | 'aday' | 'izlemede' | 'elendi';
  sebep: string;
  kategori: string | null;
  altNis: string | null;
  ur: number | null;
  form: number | null;
  gorsel: string | null;
  tabaka: string | null;
  sure: number | null;
  sureUyum: string | null;
  uyku: boolean;
  ivme: number | null;
  sonuyor: boolean;
  dil: string;
  abone: number | null;
  yas: number | null;
  uzun: number;
  son30: number;
  son10: number | null;
  patlama: number;
  aboneGun: number | null;
  video: { id: string; baslik: string; izlenme: number | null };
  not: string | null;
  yakalanma: number;
}

export function renderChannelsHtml(
  cards: readonly ChannelCard[],
  generatedAt: string,
  images: EmbeddedImages,
): string {
  // `</script>` gömülü veride sayfayı kırmasın.
  const data = JSON.stringify(cards).replace(/</g, '\\u003c');
  // Base64 '<' içermez. Görseller ayrı tutulur ki her filtrede ~20 MB'lık
  // HTML yeniden kurulmasın — kapaklar görünür olunca atanır.
  const thumbs = JSON.stringify(images.thumbs);
  const sheets = JSON.stringify(images.sheets);
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kanal Radarı — Havuz</title>
<style>
:root {
  --bg: #0b0e14; --surface: #11151c; --surface-2: #161b24; --line: #1e2530;
  --ink: #e6edf3; --muted: #8b96a5; --accent: #4ade80; --info: #38bdf8;
  --hot: #f59e0b; --danger: #ef4444; --warm: #34d399;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink);
  font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  -webkit-font-smoothing: antialiased; }
a { color: inherit; text-decoration: none; }
a:hover { text-decoration: underline; }
.tnum { font-variant-numeric: tabular-nums; }
header { position: sticky; top: 0; z-index: 5; background: rgba(11,14,20,.94);
  backdrop-filter: blur(6px); border-bottom: 1px solid var(--line); padding: 12px 16px; }
.top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 16px; }
h1 { margin: 0; font-size: 15px; letter-spacing: .02em; }
h1 span { color: var(--accent); }
.meta { color: var(--muted); font-size: 11.5px; }
.controls { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; align-items: center; }
input[type=search], select { background: var(--surface-2); color: var(--ink); border: 1px solid var(--line);
  border-radius: 6px; padding: 6px 8px; font: inherit; min-height: 32px; }
input[type=search] { min-width: 220px; flex: 1 1 220px; max-width: 360px; }
.chip { border: 1px solid var(--line); background: var(--surface); color: var(--muted); border-radius: 999px;
  padding: 5px 10px; cursor: pointer; font: inherit; min-height: 30px; }
.chip[aria-pressed="true"] { color: var(--ink); border-color: var(--muted); background: var(--surface-2); }
.chip b { font-weight: 600; margin-left: 4px; }
label.check { display: inline-flex; gap: 5px; align-items: center; color: var(--muted); font-size: 12px; cursor: pointer; }
main { padding: 14px 16px 40px; }
.count { color: var(--muted); font-size: 12px; margin: 0 0 10px; }
.grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); }
.card { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; overflow: hidden;
  display: flex; flex-direction: column; }
.card.elendi { opacity: .62; }
.card.referans { border-color: var(--hot); }
.thumb { position: relative; aspect-ratio: 16/9; background: var(--surface-2); display: block; }
.thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.badge { position: absolute; font-size: 10px; padding: 2px 6px; border-radius: 4px;
  background: rgba(11,14,20,.85); border: 1px solid var(--line); }
.tl { top: 6px; left: 6px; } .tr { top: 6px; right: 6px; } .br { bottom: 6px; right: 6px; }
.st-aday { color: var(--accent); } .st-izlemede { color: var(--info); }
.st-elendi { color: var(--muted); } .st-referans { color: var(--hot); }
.g-sabit_gorsel { color: var(--accent); } .g-2d_animasyon { color: var(--warm); }
.g-ai_video, .g-karisik { color: var(--hot); } .g-gercek_cekim { color: var(--danger); }
.body { padding: 10px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.title { font-size: 12.5px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2;
  -webkit-box-orient: vertical; overflow: hidden; }
.chan { font-size: 11.5px; color: var(--muted); display: flex; gap: 4px; min-width: 0; }
.chan a { color: var(--ink); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.niche { font-size: 11px; color: var(--muted); }
.niche b { color: var(--ink); font-weight: 500; }
.stats { display: grid; grid-template-columns: repeat(4, 1fr); border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line); }
.stats div { padding: 5px 6px; border-right: 1px solid var(--line); min-width: 0; }
.stats div:last-child { border-right: 0; }
.stats small { display: block; font-size: 9px; color: var(--muted); text-transform: uppercase; letter-spacing: .03em; }
.stats span { display: block; font-size: 11.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.scores { display: flex; gap: 12px; font-size: 11px; color: var(--muted); }
.dots { letter-spacing: 1px; color: var(--accent); }
.dots i { font-style: normal; color: var(--line); }
.flags { display: flex; flex-wrap: wrap; gap: 4px; }
.flag { font-size: 10px; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); }
.flag.warn { color: var(--hot); border-color: rgba(245,158,11,.4); }
.flag.bad { color: var(--danger); border-color: rgba(239,68,68,.4); }
.reason { font-size: 10.5px; color: var(--muted); border-left: 2px solid var(--line); padding-left: 6px; }
details { font-size: 11px; color: var(--muted); }
summary { cursor: pointer; text-decoration: underline dotted; text-underline-offset: 2px; }
details p { margin: 4px 0 0; line-height: 1.45; }
.actions { margin-top: auto; display: flex; gap: 6px; padding-top: 4px; }
.btn { flex: 1; text-align: center; border: 1px solid var(--line); background: var(--surface-2); border-radius: 6px;
  padding: 6px; font: inherit; font-size: 12px; color: var(--ink); cursor: pointer; min-height: 32px; }
.btn:hover { border-color: var(--muted); text-decoration: none; }
.btn[disabled] { opacity: .4; cursor: default; }
dialog { background: var(--surface); color: var(--ink); border: 1px solid var(--line); border-radius: 10px;
  padding: 12px; max-width: min(96vw, 1000px); }
dialog::backdrop { background: rgba(0,0,0,.7); }
dialog img { width: 100%; display: block; border-radius: 6px; image-rendering: auto; }
dialog .dh { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 8px; }
.empty { color: var(--muted); padding: 40px 0; text-align: center; }
@media (max-width: 520px) { header, main { padding-left: 12px; padding-right: 12px; } input[type=search] { min-width: 0; } }
</style>
</head>
<body>
<header>
  <div class="top">
    <h1>Kanal <span>Radarı</span> — havuz</h1>
    <span class="meta tnum" id="summary"></span>
    <span class="meta">Oluşturulma: ${generatedAt}</span>
  </div>
  <div class="controls">
    <input type="search" id="q" placeholder="Kanal, video başlığı, niş, not…">
    <span id="statusChips"></span>
    <select id="sort" aria-label="Sıralama">
      <option value="son10">Son-10 medyan</option>
      <option value="form">Formül benzerliği</option>
      <option value="yeni">En yeni yakalanan</option>
      <option value="genc">En genç kanal</option>
      <option value="aboneGun">Abone / gün</option>
      <option value="patlama">Patlama sayısı</option>
    </select>
    <select id="gorsel" aria-label="Görsel tipi"></select>
    <select id="nis" aria-label="Alt niş"></select>
    <select id="dil" aria-label="Dil"></select>
    <label class="check"><input type="checkbox" id="hideFading"> Sönenleri gizle</label>
    <label class="check"><input type="checkbox" id="hideSleep"> Uyku formatını gizle</label>
  </div>
</header>
<main>
  <p class="count tnum" id="count"></p>
  <div class="grid" id="grid"></div>
</main>
<dialog id="sheet">
  <div class="dh"><strong id="sheetTitle"></strong><button class="btn" style="flex:0 0 auto" id="sheetClose">Kapat</button></div>
  <img id="sheetImg" alt="Kontak tabaka">
  <p class="meta">4x4 kontak tabaka: her satır bir videodan ardışık 4 kare (~10 sn arayla). İlk iki satır en çok izlenen video.</p>
</dialog>
<script>
const DATA = ${data};
const THUMBS = ${thumbs};
const SHEETS = ${sheets};
const STATUSES = [['aday','Aday'],['izlemede','İzlemede'],['referans','Bizim'],['elendi','Elendi']];
const GORSEL = { sabit_gorsel: 'sabit görsel', '2d_animasyon': '2D animasyon', ai_video: 'AI video', karisik: 'karışık', gercek_cekim: 'gerçek çekim' };
const active = new Set(['aday','izlemede','referans']);

const fmt = (n) => n == null ? '—' : n >= 1e6 ? (n/1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + ' M'
  : n >= 1e3 ? (n/1e3).toFixed(n >= 1e4 ? 0 : 1).replace('.', ',') + ' B' : String(Math.round(n));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dots = (v) => v == null ? '<i>—</i>' : '●'.repeat(Math.round(v)) + '<i>' + '●'.repeat(5 - Math.round(v)) + '</i>';
const $ = (id) => document.getElementById(id);

function fillSelect(el, label, values) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  el.innerHTML = '<option value="">' + label + ': tümü</option>' +
    [...counts.entries()].sort((a, b) => b[1] - a[1])
      .map(([v, n]) => '<option value="' + esc(v) + '">' + esc(GORSEL[v] || v) + ' (' + n + ')</option>').join('');
}
fillSelect($('gorsel'), 'Görsel', DATA.map((c) => c.gorsel || (c.kategori ? 'ölçülmedi' : 'puanlanmadı')));
fillSelect($('nis'), 'Niş', DATA.map((c) => c.altNis || 'puanlanmadı'));
fillSelect($('dil'), 'Dil', DATA.map((c) => c.dil));

const counts = Object.fromEntries(STATUSES.map(([k]) => [k, DATA.filter((c) => c.durum === k).length]));
$('summary').textContent = DATA.length + ' kanal · ' + STATUSES.map(([k, l]) => l.toLowerCase() + ' ' + counts[k]).join(' · ');
$('statusChips').innerHTML = STATUSES.map(([k, l]) =>
  '<button class="chip" data-st="' + k + '" aria-pressed="' + active.has(k) + '">' + l + '<b class="tnum">' + counts[k] + '</b></button>').join(' ');
$('statusChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-st]'); if (!b) return;
  const k = b.dataset.st; active.has(k) ? active.delete(k) : active.add(k);
  b.setAttribute('aria-pressed', active.has(k)); render();
});

const SORTS = {
  son10: (a, b) => (b.son10 ?? -1) - (a.son10 ?? -1),
  form: (a, b) => (b.form ?? -1) - (a.form ?? -1) || (b.son10 ?? -1) - (a.son10 ?? -1),
  yeni: (a, b) => b.yakalanma - a.yakalanma,
  genc: (a, b) => (a.yas ?? 1e9) - (b.yas ?? 1e9),
  aboneGun: (a, b) => (b.aboneGun ?? -1) - (a.aboneGun ?? -1),
  patlama: (a, b) => b.patlama - a.patlama || (b.son10 ?? -1) - (a.son10 ?? -1),
};

function card(c) {
  const g = c.gorsel;
  const flags = [];
  if (!c.kategori && c.durum !== 'referans') flags.push('<span class="flag warn">puanlanmadı</span>');
  if (c.sonuyor) flags.push('<span class="flag bad">sönüyor</span>');
  if (c.uyku) flags.push('<span class="flag warn">uyku/arka plan</span>');
  if (c.sureUyum) flags.push('<span class="flag' + (c.sureUyum === 'tam' ? '' : ' warn') + '">süre ' + esc(c.sureUyum) + '</span>');
  if (c.kategori) flags.push('<span class="flag">' + esc(c.kategori.replace(/_/g, ' ')) + '</span>');
  return '<article class="card ' + c.durum + '">' +
    '<a class="thumb" href="https://www.youtube.com/watch?v=' + esc(c.video.id) + '" target="_blank" rel="noopener">' +
      '<img alt="" data-v="' + esc(c.video.id) + '">' +
      '<span class="badge tl st-' + c.durum + '">' + esc(STATUSES.find(([k]) => k === c.durum)[1]) + '</span>' +
      (g ? '<span class="badge tr g-' + g + '">' + esc(GORSEL[g] || g) + '</span>' : '') +
      '<span class="badge br tnum">' + fmt(c.video.izlenme) + ' izlenme</span>' +
    '</a>' +
    '<div class="body">' +
      '<div class="title" title="' + esc(c.video.baslik) + '">' + esc(c.video.baslik) + '</div>' +
      '<div class="chan"><a href="https://www.youtube.com/channel/' + esc(c.id) + '" target="_blank" rel="noopener">' + esc(c.ad) + '</a>' +
        '<span class="tnum">· ' + (c.abone == null ? 'gizli' : fmt(c.abone)) + ' abone · ' + esc(c.dil) + '</span></div>' +
      (c.altNis ? '<div class="niche">Niş: <b>' + esc(c.altNis) + '</b></div>' : '') +
      '<div class="stats tnum">' +
        '<div><small>Yaş</small><span>' + (c.yas == null ? '—' : c.yas + ' g') + '</span></div>' +
        '<div><small>Son-10</small><span>' + fmt(c.son10) + '</span></div>' +
        '<div><small>Patlama</small><span>' + c.patlama + '</span></div>' +
        '<div><small>İvme</small><span>' + (c.ivme == null ? '—' : String(c.ivme).replace('.', ',')) + '</span></div>' +
        '<div><small>Süre</small><span>' + (c.sure == null ? '—' : c.sure + ' dk') + '</span></div>' +
        '<div><small>30 g yük.</small><span>' + c.son30 + '</span></div>' +
        '<div><small>Abone/gün</small><span>' + fmt(c.aboneGun) + '</span></div>' +
        '<div><small>Uzun video</small><span>' + c.uzun + '</span></div>' +
      '</div>' +
      '<div class="scores"><span>Üretilebilirlik <span class="dots">' + dots(c.ur) + '</span></span>' +
        '<span>Formül <span class="dots">' + dots(c.form) + '</span></span></div>' +
      (flags.length ? '<div class="flags">' + flags.join('') + '</div>' : '') +
      (c.sebep ? '<div class="reason">' + esc(c.sebep) + '</div>' : '') +
      (c.not ? '<details><summary>Not</summary><p>' + esc(c.not) + '</p></details>' : '') +
      '<div class="actions">' +
        '<button class="btn" data-sheet="' + esc(c.id) + '" data-name="' + esc(c.ad) + '"' + (SHEETS[c.id] ? '' : ' disabled') + '>Kontak tabaka</button>' +
        '<a class="btn" href="https://www.youtube.com/channel/' + esc(c.id) + '/videos" target="_blank" rel="noopener">Kanal</a>' +
      '</div>' +
    '</div></article>';
}

function render() {
  const q = $('q').value.trim().toLocaleLowerCase('tr');
  const gorsel = $('gorsel').value, nis = $('nis').value, dil = $('dil').value;
  const list = DATA.filter((c) => active.has(c.durum)
    && (!gorsel || (c.gorsel || (c.kategori ? 'ölçülmedi' : 'puanlanmadı')) === gorsel)
    && (!nis || (c.altNis || 'puanlanmadı') === nis)
    && (!dil || c.dil === dil)
    && (!$('hideFading').checked || !c.sonuyor)
    && (!$('hideSleep').checked || !c.uyku)
    && (!q || [c.ad, c.video.baslik, c.altNis, c.kategori, c.not, c.sebep].join(' ').toLocaleLowerCase('tr').includes(q)))
    .sort(SORTS[$('sort').value]);
  $('count').textContent = list.length + ' kanal gösteriliyor';
  $('grid').innerHTML = list.length ? list.map(card).join('') : '<div class="empty">Filtreye uyan kanal yok.</div>';
  for (const img of $('grid').querySelectorAll('img[data-v]')) lazy.observe(img);
}

const lazy = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const id = e.target.dataset.v;
    e.target.src = THUMBS[id] || 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg';
    lazy.unobserve(e.target);
  }
}, { rootMargin: '600px' });

for (const id of ['q', 'sort', 'gorsel', 'nis', 'dil', 'hideFading', 'hideSleep']) $(id).addEventListener('input', render);
$('grid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sheet]'); if (!b || !b.dataset.sheet) return;
  $('sheetTitle').textContent = b.dataset.name; $('sheetImg').src = SHEETS[b.dataset.sheet]; $('sheet').showModal();
});
$('sheetClose').addEventListener('click', () => $('sheet').close());
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) $('sheet').close(); });
render();
</script>
</body>
</html>
`;
}
