/* peta.js - pop-up "Peta Rencana Kerja" di form WO: paddock yang ditandai digambar di atas peta kebun (SVG biasa, tanpa library).
 *
 * Dipakai oleh: wo.js (centang Lampiran "Peta Rencana Kerja" / tombol "Lihat peta"). Dimuat lewat mod('peta').
 * Data: peta-paddock.json, diekstrak dari GPA_Paddock_Interactive_Map_21122026.html (LAYERS_DATA). Diunduh sekali saat
 * pop-up pertama dibuka (file statis GitHub Pages, 0 read Firestore). Koordinat = bilangan bulat 1e-5 derajat dari titik o,
 * tiap cincin/garis = [x0, y0, dx1, dy1, ...] (selisih), sehingga bisa langsung jadi path SVG relatif.
 *  - pad[nama].t 'V' : batas area tanam (lapisan Variety_Planted Area) - penamaan sama dengan master paddock WO.
 *                      Di data sumber satu nama kadang punya potongan berjauhan: g = kelompok yang luasnya cocok dengan master
 *                      paddock (selisih <= 25%, selain itu kelompok terbesar), f = potongan lain bernama sama (fa = luasnya).
 *  - pad[nama].t 'H' : perkiraan: gabungan paddock desain baru (Paddock_Clip_Infra) yang HISTORY-nya = nama itu.
 *  - bg: desain (batas paddock desain baru), jalan, farm (farm road), drain, air (water storage), pads (transloading).
 *
 * Paddock yang ditandai (disimpan wo.js di dokumen WO sebagai peta = {m, p}):
 *  - m 'wo'     : Dari WO       - otomatis dari kolom Paddock di baris operasi.
 *  - m 'pilih'  : Pilih sendiri - hanya paddock p yang dipilih (klik di peta / cari nama).
 *  - m 'gabung' : Gabungan      - paddock WO + paddock p.
 */
import { num, pk } from './util.js?v=22';

const DATA_URL = 'peta-paddock.json?v=1';
const MODES = [
  ['wo', 'Dari WO', 'Paddock diambil otomatis dari kolom Paddock di baris operasi WO.'],
  ['pilih', 'Pilih sendiri', 'Tandai paddock sendiri: klik paddock di peta atau cari namanya. Paddock dari WO tidak ikut.'],
  ['gabung', 'Gabungan', 'Paddock dari WO ditambah paddock yang Anda tandai sendiri (klik di peta atau cari namanya).']];
const C_WO = '#1f3a73', C_ME = '#c2410c';           // navy = dari WO, oranye = dipilih sendiri
let dataP = null, dlg = null, D = null, st = null, S = null;
const load = () => dataP || (dataP = fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).catch(e => { dataP = null; throw e; }));
const NS = 'http://www.w3.org/2000/svg';
const el = (t, a, p) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
const h = (t, c, x, p) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (p) p.appendChild(e); return e; };
const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const path = (rs, close) => rs.map(r => 'M' + r[0] + ' ' + r[1] + (r.length > 2 ? 'l' + r.slice(2).join(' ') : '') + (close ? 'z' : '')).join('');
function bbox(rs) {                                  // [minx, miny, maxx, maxy] dalam satuan data
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  rs.forEach(r => { let x = r[0], y = r[1]; for (let i = 0; ; i += 2) { if (i) { x += r[i]; y += r[i + 1]; } if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; if (i + 2 >= r.length) break; } });
  return b;
}
const union = bs => bs.reduce((u, b) => u ? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])] : b.slice(), null);

const CSS = `
.pt-dlg{width:min(1180px,96vw);height:min(820px,92vh);padding:0;border:0;border-radius:10px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);background:var(--paper,#fff);color:var(--ink,#111);font:13px/1.35 Arial,Helvetica,sans-serif}
.pt-dlg::backdrop{background:rgba(15,23,42,.45)}
.pt-dlg[open]{display:flex;flex-direction:column}
.pt-hd{display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid var(--tb-bd,#d6dae1)}
.pt-hd b{font-size:15px}.pt-hd span{color:var(--mute,#5b6270);font-size:12px}
.pt-dlg button{font:inherit;color:inherit}
.pt-hd .pt-x,.pt-zm button{border:1px solid var(--tb-bd,#cfd4dc);background:var(--paper,#fff);color:var(--ink,#111);border-radius:6px;cursor:pointer;padding:0}
.pt-hd .pt-x{margin-left:auto;width:32px;height:32px;font-size:18px;line-height:1}
.pt-bd{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 290px}
.pt-map{position:relative;min-width:0;background:#eef0ea;overflow:hidden;touch-action:none;cursor:grab}
.pt-map.drag{cursor:grabbing}
.pt-map svg{display:block;width:100%;height:100%;user-select:none}
.pt-map.pick .pt-bgp path[data-k]{cursor:pointer}.pt-map.pick .pt-bgp path[data-k]:hover{stroke:#c2410c;stroke-width:1.6}
.pt-zm{position:absolute;left:10px;top:10px;display:flex;flex-direction:column;gap:4px}
.pt-zm button{width:32px;height:32px;font-size:17px;box-shadow:0 1px 3px rgba(0,0,0,.15)}
.pt-tip{position:absolute;max-width:calc(100% - 12px);pointer-events:none;background:#fff;color:#111;border:1px solid #c9ced6;border-radius:6px;padding:6px 8px;font-size:12px;box-shadow:0 4px 14px rgba(0,0,0,.18)}
.pt-tip b{display:block;font-size:12.5px}.pt-tip em{display:block;font-style:normal;font-weight:700;color:#c2410c;margin-top:3px}
.pt-msg{position:absolute;inset:0;display:grid;place-items:center;color:#5b6270;font-size:14px;pointer-events:none}
.pt-sd{border-left:1px solid var(--tb-bd,#d6dae1);display:flex;flex-direction:column;min-height:0}
.pt-top{padding:10px 12px 10px;border-bottom:1px solid var(--tb-bd,#d6dae1)}
.pt-top h3{margin:0 0 6px;font-size:13px}
.pt-mode{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid var(--tb-bd,#cfd4dc);border-radius:7px;overflow:hidden}
.pt-mode button{padding:6px 2px;border:0;border-left:1px solid var(--tb-bd,#cfd4dc);background:var(--paper,#fff);cursor:pointer;font-size:12px;font-weight:600;white-space:nowrap}
.pt-mode button:first-child{border-left:0}
.pt-mode button[aria-checked=true]{background:#1f3a73;color:#fff}
.pt-mode button:disabled{cursor:default}.pt-mode button:disabled:not([aria-checked=true]){color:var(--mute,#9aa0aa)}
.pt-mode button:focus-visible{outline:2px solid #1f3a73;outline-offset:-2px}
.pt-help{margin:7px 0 0;font-size:11.5px;color:var(--mute,#5b6270)}
.pt-help.w{color:#b42318}
.pt-find{display:flex;gap:6px;margin-top:8px}
.pt-find input{flex:1;min-width:0;height:30px;padding:0 8px;border:1px solid var(--tb-bd,#cfd4dc);border-radius:6px;background:var(--paper,#fff);color:var(--ink,#111);font:inherit}
.pt-find button{height:30px;padding:0 10px;border:0;border-radius:6px;background:#c2410c;color:#fff!important;cursor:pointer;font-weight:600}
.pt-ls{flex:1;overflow-y:auto;padding:2px 6px 8px}
.pt-sec{padding:8px 6px 2px;font-size:11.5px;font-weight:700;color:var(--mute,#5b6270)}
.pt-none{padding:4px 6px 8px;font-size:12px;color:var(--mute,#5b6270)}
.pt-row{display:flex;align-items:flex-start}
.pt-it{flex:1;min-width:0;display:flex;gap:8px;align-items:flex-start;padding:7px 6px;border:0;border-radius:6px;background:none;text-align:left;cursor:pointer}
.pt-it:hover,.pt-it.on{background:color-mix(in srgb,#1f3a73 10%,transparent)}
.pt-it i{flex:none;width:12px;height:12px;margin-top:2px;border-radius:3px;background:#1f3a73;opacity:.8}
.pt-it.me i{background:#c2410c}
.pt-it.h i{background:repeating-linear-gradient(45deg,#1f3a73 0 2px,#8da2cc 2px 4px)}
.pt-it.me.h i{background:repeating-linear-gradient(45deg,#c2410c 0 2px,#f0b48f 2px 4px)}
.pt-it.x{cursor:default}.pt-it.x i{background:none;border:1.5px dashed #9aa0aa}
.pt-it b{display:block;font-size:12.5px}.pt-it small{display:block;color:var(--mute,#5b6270);font-size:11.5px}
.pt-rm{flex:none;width:26px;height:26px;margin-top:5px;border:0;border-radius:6px;background:none;cursor:pointer;font-size:16px;color:var(--mute,#5b6270)!important}
.pt-rm:hover{background:#fde8e1;color:#b42318!important}
.pt-lg{padding:8px 12px 10px;border-top:1px solid var(--tb-bd,#d6dae1);display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:11.5px;color:var(--mute,#5b6270)}
.pt-lg span{display:flex;align-items:center;gap:6px}.pt-lg i{flex:none;width:14px;height:10px;border-radius:2px}
.pt-src{padding:0 12px 10px;font-size:10.5px;color:var(--mute,#5b6270)}
@media(max-width:760px){.pt-bd{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) 50%}.pt-sd{border-left:0;border-top:1px solid var(--tb-bd,#d6dae1)}.pt-lg,.pt-src{display:none}}
`;

function ui() {
  if (dlg) return dlg;
  if (!document.getElementById('pt-style')) { const s = document.createElement('style'); s.id = 'pt-style'; s.textContent = CSS; document.head.appendChild(s); }
  dlg = h('dialog', 'pt-dlg', null, document.body);
  dlg.innerHTML = '<div class="pt-hd"><b>Peta Rencana Kerja</b><span class="pt-no"></span><button type="button" class="pt-x" aria-label="Tutup">\u00d7</button></div>' +
    '<div class="pt-bd"><div class="pt-map"><div class="pt-msg">Memuat peta\u2026</div><div class="pt-zm" hidden><button type="button" data-z="1" aria-label="Perbesar">+</button><button type="button" data-z="-1" aria-label="Perkecil">\u2212</button><button type="button" data-z="0" aria-label="Kembali ke paddock yang ditandai" title="Kembali ke paddock yang ditandai">\u2922</button></div><div class="pt-tip" hidden></div></div>' +
    '<div class="pt-sd"><div class="pt-top"><h3>Paddock yang ditandai</h3><div class="pt-mode" role="radiogroup" aria-label="Paddock yang ditandai">' +
    MODES.map(m => '<button type="button" role="radio" data-m="' + m[0] + '">' + m[1] + '</button>').join('') + '</div><p class="pt-help"></p>' +
    '<div class="pt-find"><input type="search" list="pt-dl" placeholder="Cari paddock, mis. JAGF-1-B-006" aria-label="Cari paddock"><button type="button">Tandai</button></div><datalist id="pt-dl"></datalist></div>' +
    '<div class="pt-ls"></div>' +
    '<div class="pt-lg"><span><i style="background:#1f3a73;opacity:.75"></i>Paddock dari WO</span><span><i style="background:#c2410c;opacity:.75"></i>Dipilih sendiri</span>' +
    '<span><i style="background:#dfe8d3;border:1px solid #a9b99a"></i>Area tanam lain</span><span><i style="border:1px solid #b9bfb4"></i>Batas paddock desain</span>' +
    '<span><i style="height:3px;background:#9a6b2f"></i>Jalan utama</span><span><i style="height:2px;background:#c8a46a"></i>Farm road</span>' +
    '<span><i style="height:2px;background:#4a90c2"></i>Drainase</span><span><i style="background:#bcd7ec"></i>Water storage</span>' +
    '<span><i style="background:#e0a040"></i>Transloading pads</span></div>' +
    '<div class="pt-src">Sumber: GPA_Paddock_Interactive_Map_21122026</div></div></div>';
  const q = s => dlg.querySelector(s);
  q('.pt-x').onclick = () => dlg.close();
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  q('.pt-zm').onclick = e => { const z = e.target.closest('button'); if (!z || !st) return; const k = +z.dataset.z; if (!k) fit(st.home); else zoomAt(k > 0 ? 0.6 : 1 / 0.6); };
  q('.pt-mode').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled || !S || !st || S.m === b.dataset.m) return; S.m = b.dataset.m; changed(); paint(true); };
  const inp = q('.pt-find input'), add = () => {
    const k = pk(inp.value); if (!k || !S || !st) return;
    if (!D.pad[k]) { help(k + ' tidak ada di peta.', true); return; }
    inp.value = '';
    if (S.m === 'gabung' && S.woSet.has(k)) { help(k + ' sudah termasuk paddock dari WO.', true); goto(k); return; }
    S.p.add(k); changed(); paint(false); goto(k);
  };
  q('.pt-find button').onclick = add;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  inp.addEventListener('change', () => { if (D && D.pad[pk(inp.value)]) add(); });   // dipilih dari daftar saran
  return dlg;
}
function help(msg, warn) { const p = dlg.querySelector('.pt-help'); p.textContent = msg; p.classList.toggle('w', !!warn); }
function changed() { if (S.onSel) S.onSel({ m: S.m, p: [...S.p].sort() }); }

/* ---------- tampilan: viewBox digeser/diperbesar; tebal garis & ukuran teks tetap (non-scaling / dihitung ulang) ---------- */
function setVB(vb) {
  const m = st.map, r = m.getBoundingClientRect(), ar = (r.width || 1) / (r.height || 1);
  let [x, y, w, hh] = vb;                             // jaga rasio layar supaya tidak gepeng
  if (w / hh > ar) { const n = w / ar; y -= (n - hh) / 2; hh = n; } else { const n = hh * ar; x -= (n - w) / 2; w = n; }
  st.vb = [x, y, w, hh]; st.svg.setAttribute('viewBox', st.vb.join(' '));
  const px = w / (r.width || 1);                      // satuan data per piksel
  st.lab.setAttribute('font-size', 12 * px); st.lab.setAttribute('stroke-width', 3 * px);
  st.oth.setAttribute('font-size', 10.5 * px); st.oth.setAttribute('stroke-width', 2.5 * px);
  st.oth.style.display = px < 1.3 ? '' : 'none';       // nama paddock lain baru tampil bila cukup dekat
}
function fit(b) { const pw = Math.max((b[2] - b[0]), 800), ph = Math.max((b[3] - b[1]), 800), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; setVB([cx - pw * 0.8, cy - ph * 0.8, pw * 1.6, ph * 1.6]); }
function zoomAt(f, cx, cy) {
  const [x, y, w, hh] = st.vb; if (cx == null) { cx = x + w / 2; cy = y + hh / 2; }
  const nw = Math.min(Math.max(w * f, 300), st.full * 1.2), k = nw / w;
  setVB([cx - (cx - x) * k, cy - (cy - y) * k, w * k, hh * k]);
}
const goto = k => { const b = st.box[k]; if (b) fit(b); };
function toData(ev) { const r = st.map.getBoundingClientRect(), [x, y, w, hh] = st.vb; return [x + (ev.clientX - r.left) / r.width * w, y + (ev.clientY - r.top) / r.height * hh]; }
function wire(map) {
  let drag = null; const pts = new Map();
  map.addEventListener('wheel', e => { if (!st) return; e.preventDefault(); const [cx, cy] = toData(e); zoomAt(e.deltaY > 0 ? 1.25 : 0.8, cx, cy); }, { passive: false });
  map.addEventListener('pointerdown', e => { if (!st || e.target.closest('button')) return; pts.set(e.pointerId, [e.clientX, e.clientY]); map.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, vb: st.vb.slice(), d: 0, moved: pts.size > 1 }; map.classList.add('drag'); });
  map.addEventListener('pointermove', e => {
    if (!st) return;
    if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) {                              // cubit (HP)
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (drag.d) { const r = map.getBoundingClientRect(), [x, y, w, hh] = st.vb, cx = x + ((a[0] + b[0]) / 2 - r.left) / r.width * w, cy = y + ((a[1] + b[1]) / 2 - r.top) / r.height * hh; zoomAt(drag.d / d, cx, cy); }
      drag.d = d; drag.moved = true; return;
    }
    if (drag) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
      if (drag.moved) { const r = map.getBoundingClientRect(), k = drag.vb[2] / r.width; setVB([drag.vb[0] - (e.clientX - drag.x) * k, drag.vb[1] - (e.clientY - drag.y) * k, drag.vb[2], drag.vb[3]]); tip(null); }
      return;
    }
    hover(e);
  });
  const up = e => {
    const click = drag && !drag.moved && pts.size === 1 && e.type === 'pointerup';
    pts.delete(e.pointerId); if (!pts.size) { drag = null; map.classList.remove('drag'); } else if (drag) drag.d = 0;
    if (click) pick(e);
  };
  map.addEventListener('pointerup', up); map.addEventListener('pointercancel', up);
  map.addEventListener('pointerleave', () => tip(null));
}
// paddock di bawah kursor (pointer capture membuat e.target = peta, jadi dicari lewat elementFromPoint)
const padAt = e => { const t = document.elementFromPoint(e.clientX, e.clientY); return t && t.closest && t.closest('.pt-map [data-k]'); };
const canPick = () => S && S.edit && S.m !== 'wo';
function hover(e) {
  const t = S && padAt(e); if (!t) { tip(null); return; }
  const k = t.dataset.k, p = D.pad[k], w = S.wo.find(x => x.k === k);
  const lines = [w ? w.name : k];
  if (w && w.info) lines.push(...w.info); else lines.push(...padInfo(p));
  if (p.t === 'H') lines.push('Dari paddock desain: ' + p.n.join(', ')); else if (p.var) lines.push('Varietas: ' + p.var);
  let hint = '';
  if (canPick()) hint = S.m === 'gabung' && S.woSet.has(k) ? 'Paddock dari WO' : S.p.has(k) ? 'Klik untuk batal tandai' : 'Klik untuk menandai';
  tip(e, lines, hint);
}
function pick(e) {
  if (!canPick()) return; const t = padAt(e); if (!t) return; const k = t.dataset.k;
  if (S.m === 'gabung' && S.woSet.has(k)) return;
  if (S.p.has(k)) S.p.delete(k); else S.p.add(k);
  changed(); paint(false); hover(e);
}
function tip(ev, t, hint) {
  const tp = dlg.querySelector('.pt-tip');
  if (!ev) { tp.hidden = true; return; }
  tp.innerHTML = ''; h('b', null, t[0], tp); t.slice(1).forEach(x => h('div', null, x, tp)); if (hint) h('em', null, hint, tp);
  const r = st.map.getBoundingClientRect(); tp.hidden = false;
  let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
  if (x + tp.offsetWidth > r.width - 6) x = ev.clientX - r.left - tp.offsetWidth - 14;
  if (y + tp.offsetHeight > r.height - 6) y = ev.clientY - r.top - tp.offsetHeight - 14;
  tp.style.left = Math.max(6, x) + 'px'; tp.style.top = Math.max(6, y) + 'px';
}

/* ---------- lapisan tetap (dibuat sekali, dipakai ulang setiap pop-up dibuka) ---------- */
function build() {
  const m = dlg.querySelector('.pt-map'), kx = Math.cos((D.o[1] + D.h * D.q / 2) * Math.PI / 180), H = D.h;
  const svg = el('svg', { 'aria-label': 'Peta paddock' }); m.insertBefore(svg, m.firstChild);
  const g = el('g', { transform: 'translate(0 ' + H + ') scale(' + kx + ' -1)' }, svg);   // data: y ke utara -> SVG: y ke bawah
  const lay = (rs, a, close, p) => rs.length && el('path', Object.assign({ d: path(rs, close), 'vector-effect': 'non-scaling-stroke', 'fill-rule': 'evenodd' }, a), p || g);
  const B = D.bg || {}, pt = ([x, y]) => [x * kx, H - y], box = {}, oth = [];
  const bgp = el('g', { class: 'pt-bgp', fill: '#dfe8d3', stroke: '#a9b99a', 'stroke-width': .6 }, g);   // satu path per paddock: bisa diklik
  lay(B.desain || [], { fill: 'none', stroke: '#b9bfb4', 'stroke-width': .5, 'pointer-events': 'none' }, true);
  lay(B.air || [], { fill: '#bcd7ec', stroke: '#7fb0d6', 'stroke-width': .8, 'pointer-events': 'none' }, true);
  lay(B.drain || [], { fill: 'none', stroke: '#4a90c2', 'stroke-width': 1, 'pointer-events': 'none' });
  lay(B.farm || [], { fill: 'none', stroke: '#c8a46a', 'stroke-width': 1.2, 'pointer-events': 'none' });
  lay(B.jalan || [], { fill: 'none', stroke: '#9a6b2f', 'stroke-width': 2, 'pointer-events': 'none' });
  lay(B.pads || [], { fill: '#e0a040', stroke: '#b57a1c', 'stroke-width': .6, 'pointer-events': 'none' }, true);
  const hot = el('g', {}, g);
  const og = el('g', { class: 'pt-oth', 'pointer-events': 'none', 'text-anchor': 'middle', fill: '#5d6b55', stroke: '#eef0ea', 'paint-order': 'stroke', 'font-family': 'Arial,Helvetica,sans-serif' }, svg);
  const lab = el('g', { 'pointer-events': 'none', 'text-anchor': 'middle', 'font-weight': 700, 'paint-order': 'stroke', stroke: '#fff', 'font-family': 'Arial,Helvetica,sans-serif' }, svg);
  const dl = dlg.querySelector('#pt-dl');
  Object.keys(D.pad).sort().forEach(k => {
    const p = D.pad[k], b = bbox(p.g), a = pt([b[0], b[3]]), c = pt([b[2], b[1]]);
    box[k] = [a[0], a[1], c[0], c[1]];
    if (p.t === 'V') { lay(p.g, { 'data-k': k }, true, bgp); if (p.f) lay(p.f, { 'pointer-events': 'none' }, true, bgp); }
    const t = el('text', { x: (a[0] + c[0]) / 2, y: (a[1] + c[1]) / 2, dy: '.35em' }, og); t.textContent = k.replace(/^JAGF-/, ''); oth.push([k, t]);
    h('option', null, null, dl).value = k;
  });
  st = { map: m, svg, hot, lab, oth: og, othT: oth, box, vb: [0, 0, 1, 1], full: Math.max(D.w * kx, D.h), home: [0, 0, D.w * kx, D.h] };
  m.querySelector('.pt-zm').hidden = false;
}

/* ---------- sorotan + daftar, digambar ulang setiap pilihan berubah ---------- */
function shown() {                                    // nama paddock yang sedang ditandai -> warna
  const o = new Map();
  if (S.m !== 'pilih') S.wo.forEach(w => { if (D.pad[w.k]) o.set(w.k, C_WO); });
  if (S.m !== 'wo') S.p.forEach(k => { if (!o.has(k) && D.pad[k]) o.set(k, C_ME); });
  return o;
}
const padInfo = p => ['Luas di peta ' + NF.format(p.a) + ' Ha' + (p.t === 'H' ? ' (perkiraan)' : '')].concat(p.f ? ['+ ' + p.f.length + ' potongan bernama sama di tempat lain (' + NF.format(p.fa) + ' Ha), garis putus-putus'] : []);
function paint(refit) {
  const on = shown();
  dlg.querySelector('.pt-map').classList.toggle('pick', canPick());
  dlg.querySelectorAll('.pt-mode button').forEach(b => { b.setAttribute('aria-checked', String(b.dataset.m === S.m)); b.disabled = !S.edit; });
  help(MODES.find(m => m[0] === S.m)[2] + (S.edit ? (S.m === 'wo' ? '' : ' Tekan Simpan di form supaya pilihan ini tersimpan.') : ' Mode lihat: pilihan tidak bisa diubah.'));
  dlg.querySelector('.pt-find').hidden = !canPick();
  st.hot.textContent = ''; st.lab.textContent = '';
  st.othT.forEach(([k, t]) => { t.style.display = on.has(k) ? 'none' : ''; });
  on.forEach((c, k) => {
    const p = D.pad[k], sh = el('path', { d: path(p.g, true), fill: c, 'fill-opacity': p.t === 'H' ? .3 : .55, stroke: c, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'fill-rule': 'evenodd', 'data-k': k, style: 'cursor:pointer' }, st.hot);
    if (p.t === 'H') sh.setAttribute('stroke-dasharray', '6 3');
    if (p.f) el('path', { d: path(p.f, true), fill: 'none', stroke: c, 'stroke-width': 1.5, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }, st.hot);
    const b = st.box[k], w = S.wo.find(x => x.k === k);
    el('text', { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, dy: '.35em', fill: c === C_WO ? '#10224a' : '#7a2608' }, st.lab).textContent = w ? w.name : k;
  });
  // daftar samping
  const ls = dlg.querySelector('.pt-ls'); ls.textContent = '';
  const item = (k, name, info, me, rm) => {
    const p = D.pad[k], row = h('div', 'pt-row', null, ls), it = h('button', 'pt-it' + (me ? ' me' : '') + (p ? (p.t === 'H' ? ' h' : '') : ' x'), null, row); it.type = 'button';
    h('i', null, null, it); const tx = h('span', null, null, it); h('b', null, name, tx); info.forEach(x => h('small', null, x, tx));
    if (p) it.onclick = () => { ls.querySelectorAll('.pt-it').forEach(x => x.classList.toggle('on', x === it)); goto(k); };
    if (rm) { const x = h('button', 'pt-rm', '\u00d7', row); x.type = 'button'; x.title = 'Batal tandai ' + k; x.setAttribute('aria-label', x.title); x.onclick = () => { S.p.delete(k); changed(); paint(false); }; }
  };
  if (S.m !== 'pilih') {
    h('div', 'pt-sec', 'Dari WO (' + S.wo.length + ')', ls);
    if (!S.wo.length) h('div', 'pt-none', 'Belum ada paddock di baris operasi WO.', ls);
    S.wo.forEach(w => item(w.k, w.name, w.info, false, false));
  }
  if (S.m !== 'wo') {
    const mine = [...S.p].filter(k => !(S.m === 'gabung' && S.woSet.has(k))).sort();
    h('div', 'pt-sec', 'Dipilih sendiri (' + mine.length + ')', ls);
    if (!mine.length) h('div', 'pt-none', S.edit ? 'Belum ada. Klik paddock di peta atau cari namanya di atas.' : 'Belum ada paddock yang dipilih.', ls);
    mine.forEach(k => { const p = D.pad[k]; item(k, k, p ? padInfo(p) : ['Tidak ada di peta'], true, S.edit); });
  }
  const msg = dlg.querySelector('.pt-msg'); msg.hidden = !!on.size;
  msg.textContent = S.m === 'pilih' ? 'Klik paddock di peta untuk menandai.' : S.wo.length ? 'Paddock WO ini belum ada di peta.' : 'Belum ada paddock di WO ini.';
  const u = union([...on.keys()].map(k => st.box[k]));
  if (refit) { st.home = u || union(S.wo.filter(w => st.box[w.k]).map(w => st.box[w.k])) || [0, 0, st.full, D.h]; requestAnimationFrame(() => fit(st.home)); }
  else if (u) st.home = u;
}

/* o: {no, rows:[{paddock, open, close}], isOh(nama), sel:{m, p[]}, edit, onSel(sel)} - dipanggil wo.js */
export async function openPeta(o) {
  const d = ui(); d.querySelector('.pt-no').textContent = o.no || '';
  const map = d.querySelector('.pt-map');
  if (!map.dataset.w) { wire(map); map.dataset.w = 1; }
  const msg = d.querySelector('.pt-msg'); msg.hidden = false; msg.textContent = 'Memuat peta\u2026';
  if (!d.open) d.showModal();
  const g = new Map();                                 // satu entri per paddock WO, luas rencana/realisasi dijumlah
  (o.rows || []).forEach(r => { const n = String(r.paddock || '').trim(); if (!n) return; const k = pk(n); const e = g.get(k) || { k, name: n, open: 0, close: 0, oh: !!(o.isOh && o.isOh(n)) }; e.open += num(r.open); e.close += num(r.close); g.set(k, e); });
  const sel = o.sel || {};
  S = { wo: [...g.values()], m: MODES.some(m => m[0] === sel.m) ? sel.m : 'wo', p: new Set((sel.p || []).map(pk)), edit: !!o.edit, onSel: o.onSel };
  S.woSet = new Set(S.wo.map(w => w.k));
  try {
    D = await load(); if (!d.open) return;
    if (!st) build();
    S.wo.forEach(w => {
      const p = D.pad[w.k], info = [];
      if (w.open) info.push('Rencana ' + NF.format(w.open) + ' Ha' + (w.close ? ', realisasi ' + NF.format(w.close) + ' Ha' : ''));
      if (p) info.push(...padInfo(p)); else info.push(w.oh ? 'Lokasi overhead, tidak dipetakan' : 'Tidak ada di peta');
      w.info = info;
    });
    paint(true);
  } catch (e) { msg.textContent = 'Gagal memuat data peta: ' + (e.message || e); }
}
