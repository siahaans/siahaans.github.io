/* peta.js - pop-up "Peta Rencana Kerja" di form WO: paddock WO disorot di atas peta kebun (SVG biasa, tanpa library).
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
 */
import { num, pk } from './util.js?v=22';

const DATA_URL = 'peta-paddock.json?v=1';
let dataP = null, dlg = null, st = null;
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

const CSS = `
.pt-dlg{width:min(1180px,96vw);height:min(820px,92vh);padding:0;border:0;border-radius:10px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);background:var(--paper,#fff);color:var(--ink,#111);font:13px/1.35 Arial,Helvetica,sans-serif}
.pt-dlg::backdrop{background:rgba(15,23,42,.45)}
.pt-dlg[open]{display:flex;flex-direction:column}
.pt-hd{display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid var(--tb-bd,#d6dae1)}
.pt-hd b{font-size:15px}.pt-hd span{color:var(--mute,#5b6270);font-size:12px}
.pt-hd button,.pt-zm button{border:1px solid var(--tb-bd,#cfd4dc);background:var(--paper,#fff);color:var(--ink,#111);border-radius:6px;cursor:pointer;font:inherit}
.pt-hd .pt-x{margin-left:auto;width:32px;height:32px;font-size:18px;line-height:1}
.pt-bd{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 270px}
.pt-map{position:relative;min-width:0;background:#eef0ea;overflow:hidden;touch-action:none;cursor:grab}
.pt-map.drag{cursor:grabbing}
.pt-map svg{display:block;width:100%;height:100%;user-select:none}
.pt-zm{position:absolute;left:10px;top:10px;display:flex;flex-direction:column;gap:4px}
.pt-zm button{width:32px;height:32px;font-size:17px;box-shadow:0 1px 3px rgba(0,0,0,.15)}
.pt-tip{position:absolute;max-width:calc(100% - 12px);white-space:normal!important;pointer-events:none;background:#fff;color:#111;border:1px solid #c9ced6;border-radius:6px;padding:6px 8px;font-size:12px;box-shadow:0 4px 14px rgba(0,0,0,.18);white-space:nowrap}
.pt-tip b{display:block;font-size:12.5px}
.pt-msg{position:absolute;inset:0;display:grid;place-items:center;color:#5b6270;font-size:14px}
.pt-sd{border-left:1px solid var(--tb-bd,#d6dae1);display:flex;flex-direction:column;min-height:0}
.pt-sd h3{margin:0;padding:10px 12px 6px;font-size:13px}
.pt-ls{flex:1;overflow-y:auto;padding:0 6px 8px}
.pt-it{display:flex;gap:8px;align-items:flex-start;width:100%;padding:7px 6px;border:0;border-radius:6px;background:none;color:inherit;text-align:left;cursor:pointer;font:inherit}
.pt-it:hover,.pt-it.on{background:color-mix(in srgb,#1f3a73 10%,transparent)}
.pt-it i{flex:none;width:12px;height:12px;margin-top:2px;border-radius:3px;background:#1f3a73;opacity:.8}
.pt-it.h i{background:repeating-linear-gradient(45deg,#1f3a73 0 2px,#8da2cc 2px 4px)}
.pt-it.x{cursor:default}.pt-it.x i{background:none;border:1.5px dashed #9aa0aa}
.pt-it b{display:block;font-size:12.5px}.pt-it small{display:block;color:var(--mute,#5b6270);font-size:11.5px}
.pt-lg{padding:8px 12px 10px;border-top:1px solid var(--tb-bd,#d6dae1);display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:11.5px;color:var(--mute,#5b6270)}
.pt-lg span{display:flex;align-items:center;gap:6px}.pt-lg i{flex:none;width:14px;height:10px;border-radius:2px}
.pt-src{padding:0 12px 10px;font-size:10.5px;color:var(--mute,#5b6270)}
@media(max-width:760px){.pt-bd{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) 38%}.pt-sd{border-left:0;border-top:1px solid var(--tb-bd,#d6dae1)}}
`;

function ui() {
  if (dlg) return dlg;
  if (!document.getElementById('pt-style')) { const s = document.createElement('style'); s.id = 'pt-style'; s.textContent = CSS; document.head.appendChild(s); }
  dlg = h('dialog', 'pt-dlg', null, document.body);
  dlg.innerHTML = '<div class="pt-hd"><b>Peta Rencana Kerja</b><span class="pt-no"></span><button type="button" class="pt-x" aria-label="Tutup">\u00d7</button></div>' +
    '<div class="pt-bd"><div class="pt-map"><div class="pt-msg">Memuat peta\u2026</div><div class="pt-zm" hidden><button type="button" data-z="1" aria-label="Perbesar">+</button><button type="button" data-z="-1" aria-label="Perkecil">\u2212</button><button type="button" data-z="0" aria-label="Kembali ke paddock WO" title="Kembali ke paddock WO">\u2922</button></div><div class="pt-tip" hidden></div></div>' +
    '<div class="pt-sd"><h3 class="pt-lt">Paddock di WO ini</h3><div class="pt-ls"></div>' +
    '<div class="pt-lg"><span><i style="background:#1f3a73;opacity:.75"></i>Paddock WO</span><span><i style="background:#dfe8d3;border:1px solid #a9b99a"></i>Area tanam lain</span>' +
    '<span><i style="border:1px solid #b9bfb4"></i>Batas paddock desain</span><span><i style="background:#bcd7ec"></i>Water storage</span>' +
    '<span><i style="height:3px;background:#9a6b2f"></i>Jalan utama</span><span><i style="height:2px;background:#c8a46a"></i>Farm road</span>' +
    '<span><i style="height:2px;background:#4a90c2"></i>Drainase</span><span><i style="background:#e0a040"></i>Transloading pads</span></div>' +
    '<div class="pt-src">Sumber: GPA_Paddock_Interactive_Map_21122026</div></div></div>';
  dlg.querySelector('.pt-x').onclick = () => dlg.close();
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  dlg.querySelector('.pt-zm').onclick = e => { const z = e.target.closest('button'); if (!z || !st) return; const k = +z.dataset.z; if (!k) fit(st.home); else zoomAt(k > 0 ? 0.6 : 1 / 0.6); };
  return dlg;
}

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
function toData(ev) { const r = st.map.getBoundingClientRect(), [x, y, w, hh] = st.vb; return [x + (ev.clientX - r.left) / r.width * w, y + (ev.clientY - r.top) / r.height * hh]; }
function wire(map) {
  let drag = null; const pts = new Map();
  map.addEventListener('wheel', e => { if (!st) return; e.preventDefault(); const [cx, cy] = toData(e); zoomAt(e.deltaY > 0 ? 1.25 : 0.8, cx, cy); }, { passive: false });
  map.addEventListener('pointerdown', e => { if (!st || e.target.closest('button')) return; pts.set(e.pointerId, [e.clientX, e.clientY]); map.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, vb: st.vb.slice(), d: 0 }; map.classList.add('drag'); });
  map.addEventListener('pointermove', e => {
    if (!st) return;
    if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) {                              // cubit (HP)
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (drag.d) { const r = map.getBoundingClientRect(), [x, y, w, hh] = st.vb, cx = x + ((a[0] + b[0]) / 2 - r.left) / r.width * w, cy = y + ((a[1] + b[1]) / 2 - r.top) / r.height * hh; zoomAt(drag.d / d, cx, cy); }
      drag.d = d; return;
    }
    if (drag) { const r = map.getBoundingClientRect(), k = drag.vb[2] / r.width; setVB([drag.vb[0] - (e.clientX - drag.x) * k, drag.vb[1] - (e.clientY - drag.y) * k, drag.vb[2], drag.vb[3]]); tip(null); return; }
  });
  const up = e => { pts.delete(e.pointerId); if (!pts.size) { drag = null; map.classList.remove('drag'); } else if (drag) drag.d = 0; };
  map.addEventListener('pointerup', up); map.addEventListener('pointercancel', up);
}
function tip(ev, t) {
  const tp = dlg.querySelector('.pt-tip');
  if (!ev) { tp.hidden = true; return; }
  tp.innerHTML = ''; h('b', null, t[0], tp); t.slice(1).forEach(x => h('div', null, x, tp));
  const r = st.map.getBoundingClientRect(); tp.hidden = false;
  let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
  if (x + tp.offsetWidth > r.width - 6) x = ev.clientX - r.left - tp.offsetWidth - 14;
  if (y + tp.offsetHeight > r.height - 6) y = ev.clientY - r.top - tp.offsetHeight - 14;
  tp.style.left = Math.max(6, x) + 'px'; tp.style.top = Math.max(6, y) + 'px';
}

/* ---------- gambar ---------- */
function draw(D, wo) {
  const m = dlg.querySelector('.pt-map'), kx = Math.cos((D.o[1] + D.h * D.q / 2) * Math.PI / 180);
  m.querySelectorAll('svg').forEach(s => s.remove());
  const svg = el('svg', { 'aria-label': 'Peta paddock' });
  m.insertBefore(svg, m.firstChild);
  const H = D.h, g = el('g', { transform: 'translate(0 ' + H + ') scale(' + kx + ' -1)' }, svg);   // data: y ke utara -> SVG: y ke bawah
  const lay = (rs, a, close) => rs.length && el('path', Object.assign({ d: path(rs, close), 'vector-effect': 'non-scaling-stroke', 'fill-rule': 'evenodd' }, a), g);
  const B = D.bg || {};
  lay(Object.values(D.pad).flatMap(p => p.t === 'V' ? p.g.concat(p.f || []) : []), { fill: '#dfe8d3', stroke: '#a9b99a', 'stroke-width': .6 }, true);
  lay(B.desain || [], { fill: 'none', stroke: '#b9bfb4', 'stroke-width': .5 }, true);
  lay(B.air || [], { fill: '#bcd7ec', stroke: '#7fb0d6', 'stroke-width': .8 }, true);
  lay(B.drain || [], { fill: 'none', stroke: '#4a90c2', 'stroke-width': 1 });
  lay(B.farm || [], { fill: 'none', stroke: '#c8a46a', 'stroke-width': 1.2 });
  lay(B.jalan || [], { fill: 'none', stroke: '#9a6b2f', 'stroke-width': 2 });
  lay(B.pads || [], { fill: '#e0a040', stroke: '#b57a1c', 'stroke-width': .6 }, true);
  const pt = ([x, y]) => [x * kx, H - y];            // titik data -> titik SVG (untuk label & viewBox)
  const oth = el('g', { class: 'pt-oth', 'pointer-events': 'none', 'text-anchor': 'middle', fill: '#5d6b55', stroke: '#eef0ea', 'paint-order': 'stroke', 'font-family': 'Arial,Helvetica,sans-serif' }, svg);
  const hot = el('g', {}, g);
  const lab = el('g', { 'pointer-events': 'none', 'text-anchor': 'middle', 'font-weight': 700, fill: '#10224a', stroke: '#fff', 'paint-order': 'stroke', 'font-family': 'Arial,Helvetica,sans-serif' }, svg);
  const woSet = new Set(wo.map(w => w.k)), all = [];
  for (const k in D.pad) {                            // nama paddock lain (tampil saat diperbesar)
    if (woSet.has(k)) continue; const b = bbox(D.pad[k].g), [cx, cy] = pt([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
    el('text', { x: cx, y: cy, dy: '.35em' }, oth).textContent = k.replace(/^JAGF-/, '');
  }
  const items = dlg.querySelector('.pt-ls'); items.innerHTML = '';
  let U = null;
  wo.forEach(w => {
    const p = D.pad[w.k], it = h('button', 'pt-it' + (p ? (p.t === 'H' ? ' h' : '') : ' x'), null, items); it.type = 'button';
    h('i', null, null, it); const tx = h('span', null, null, it); h('b', null, w.name, tx);
    const info = [];
    if (w.open) info.push('Rencana ' + NF.format(w.open) + ' Ha' + (w.close ? ', realisasi ' + NF.format(w.close) + ' Ha' : ''));
    if (!p) info.push(w.oh ? 'Lokasi overhead, tidak dipetakan' : 'Tidak ada di peta');
    else {
      info.push('Luas di peta ' + NF.format(p.a) + ' Ha' + (p.t === 'H' ? ' (perkiraan)' : ''));
      if (p.f) info.push('+ ' + p.f.length + ' potongan bernama sama di tempat lain (' + NF.format(p.fa) + ' Ha), garis putus-putus');
    }
    info.forEach(x => h('small', null, x, tx));
    if (!p) return;
    const b = bbox(p.g), sb = [pt([b[0], b[3]]), pt([b[2], b[1]])], box = [sb[0][0], sb[0][1], sb[1][0], sb[1][1]];
    U = U ? [Math.min(U[0], box[0]), Math.min(U[1], box[1]), Math.max(U[2], box[2]), Math.max(U[3], box[3])] : box.slice();
    const sh = el('path', { d: path(p.g, true), fill: '#1f3a73', 'fill-opacity': .55, stroke: '#1f3a73', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'fill-rule': 'evenodd', style: 'cursor:pointer' }, hot);
    if (p.t === 'H') { sh.setAttribute('fill-opacity', .3); sh.setAttribute('stroke-dasharray', '6 3'); }
    if (p.f) el('path', { d: path(p.f, true), fill: 'none', stroke: '#1f3a73', 'stroke-width': 1.5, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }, hot);
    const t = [w.name].concat(info, p.t === 'H' ? ['Dari paddock desain: ' + p.n.join(', ')] : p.var ? ['Varietas: ' + p.var] : []);
    sh.addEventListener('pointermove', e => { if (!e.buttons) tip(e, t); });
    sh.addEventListener('pointerleave', () => tip(null));
    el('text', { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, dy: '.35em' }, lab).textContent = w.name;
    all.push({ it, box, sh });
    it.onclick = () => { all.forEach(a => { a.it.classList.toggle('on', a.it === it); a.sh.setAttribute('stroke-width', a.it === it ? 4 : 2); }); fit(box); };
  });
  dlg.querySelector('.pt-lt').textContent = 'Paddock di WO ini (' + wo.length + ')';
  st = { map: m, svg, lab, oth, vb: [0, 0, 1, 1], full: Math.max(D.w * kx, D.h), home: U || [0, 0, D.w * kx, D.h] };
  m.querySelector('.pt-zm').hidden = false;
  if (!U) dlg.querySelector('.pt-msg').textContent = wo.length ? 'Paddock WO ini belum ada di peta.' : 'Belum ada paddock di WO ini.';
  dlg.querySelector('.pt-msg').hidden = !!U;
  requestAnimationFrame(() => fit(st.home));
}

/* o: {no, rows:[{paddock, open, close}], isOh(nama)} - dipanggil wo.js */
export async function openPeta(o) {
  const d = ui(); dlg.querySelector('.pt-no').textContent = o.no || '';
  const map = d.querySelector('.pt-map');
  if (!map.dataset.w) { wire(map); map.dataset.w = 1; }
  const msg = d.querySelector('.pt-msg'); msg.hidden = false; msg.textContent = 'Memuat peta\u2026';
  if (!d.open) d.showModal();
  const g = new Map();                                 // satu entri per paddock, luas rencana/realisasi dijumlah
  (o.rows || []).forEach(r => { const n = String(r.paddock || '').trim(); if (!n) return; const k = pk(n); const e = g.get(k) || { k, name: n, open: 0, close: 0, oh: !!(o.isOh && o.isOh(n)) }; e.open += num(r.open); e.close += num(r.close); g.set(k, e); });
  try { const D = await load(); if (d.open) draw(D, [...g.values()]); }
  catch (e) { msg.textContent = 'Gagal memuat data peta: ' + (e.message || e); }
}
