/* peta.js - pop-up "Peta Rencana Kerja" di form WO: paddock/petak yang ditandai digambar di atas peta kebun (SVG biasa, tanpa library).
 *
 * Dipakai oleh: wo.js (centang Lampiran "Peta Rencana Kerja" / tombol "Lihat peta"). Dimuat lewat mod('peta').
 * Data: peta-paddock.json (v2), diekstrak dari GPA_Paddock_Interactive_Map_21122026.html (LAYERS_DATA). Diunduh sekali saat
 * pop-up pertama dibuka (file statis GitHub Pages, 0 read Firestore). Peta buta: tidak ada nama paddock di peta, hanya warna.
 * Koordinat = bilangan bulat 1e-5 derajat dari titik o; tiap cincin/garis = [x0, y0, dx1, dy1, ...] (selisih) -> path SVG relatif.
 *  - tan : petak area tanam (lapisan Variety_Planted Area). g[i] = cincin (luar + lubang), c = titik acuan di dalam petak [x,y,...].
 *  - des : petak paddock desain (Paddock_Clip_Infra), sama seperti tan, id = ID desain.
 *  - pad[nama] : paddock (penamaan master WO). t 'V' -> i = petak tan kelompok utama (luasnya cocok dengan master, selisih
 *                <= 25%, selain itu kelompok terbesar), f = potongan lain bernama sama, fa = luasnya.
 *                t 'H' -> perkiraan: i = petak des yang HISTORY-nya = nama itu.
 *  - bg  : jalan, farm (farm road), drain, air (water storage), pads (transloading).
 *
 * Yang ditandai (disimpan wo.js di dokumen WO sebagai peta = {m, p}):
 *  - m 'wo' = Dari WO (paddock dari baris operasi), 'pilih' = Pilih sendiri (hanya p), 'gabung' = Gabungan (paddock WO + p).
 *  - p = petak pilihan sendiri, urut sesuai ditandai (ditampilkan "Paddock 1, 2, ..."): 't:x,y' (area tanam) / 'd:x,y' (paddock
 *    desain), x,y = titik acuan petak. Bila file peta diperbarui, titik dicari ulang di petak yang memuatnya.
 *    Data lama (sebelum per petak) berisi nama paddock: dibaca sebagai semua petak kelompok utama paddock itu.
 */
import { num, pk } from './util.js?v=22';

const DATA_URL = 'peta-paddock.json?v=2';
const MODES = [
  ['wo', 'Dari WO', 'Paddock diambil otomatis dari kolom Paddock di baris operasi WO.'],
  ['pilih', 'Pilih sendiri', 'Tandai petak sendiri: klik petak di peta, atau cari nama paddock untuk menandai semua petaknya. Paddock dari WO tidak ikut.'],
  ['gabung', 'Gabungan', 'Paddock dari WO ditambah petak yang Anda tandai sendiri (klik petak di peta atau cari nama paddock).']];
const LAYS = [['t', 'Area tanam'], ['d', 'Paddock desain']];
const C_WO = '#1f3a73', C_ME = '#c2410c';           // navy = dari WO, oranye = dipilih sendiri
let dataP = null, dlg = null, D = null, st = null, S = null;
const load = () => dataP || (dataP = fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).catch(e => { dataP = null; throw e; }));
const NS = 'http://www.w3.org/2000/svg';
const el = (t, a, p) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
const h = (t, c, x, p) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (p) p.appendChild(e); return e; };
const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const path = (rs, close) => rs.map(r => 'M' + r[0] + ' ' + r[1] + (r.length > 2 ? 'l' + r.slice(2).join(' ') : '') + (close ? 'z' : '')).join('');
const abs = r => { const o = [[r[0], r[1]]]; for (let i = 2; i < r.length; i += 2) { const p = o[o.length - 1]; o.push([p[0] + r[i], p[1] + r[i + 1]]); } return o; };
function bbox(rs) {                                  // [minx, miny, maxx, maxy] dalam satuan data
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  rs.forEach(r => abs(r).forEach(([x, y]) => { if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; }));
  return b;
}
function inside(x, y, rs) {                          // ganjil-genap (sama dengan fill-rule evenodd)
  let c = false;
  rs.forEach(r => { const p = abs(r); for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [ax, ay] = p[i], [bx, by] = p[j]; if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) c = !c; } });
  return c;
}
const union = bs => bs.reduce((u, b) => !b ? u : u ? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])] : b.slice(), null);
const L = l => l === 'd' ? D.des : D.tan;
const keyOf = (l, i) => l + ':' + L(l).c[2 * i] + ',' + L(l).c[2 * i + 1];
const padRings = p => p.i.flatMap(i => (p.t === 'H' ? D.des : D.tan).g[i]);
const padKeys = p => p.i.map(i => keyOf(p.t === 'H' ? 'd' : 't', i));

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
.pt-map.drag{cursor:grabbing}.pt-map.boxing,.pt-map.boxon{cursor:crosshair}
.pt-map svg{display:block;width:100%;height:100%;user-select:none}
.pt-tan path,.pt-des path{pointer-events:none}
.pt-map.pl-t .pt-tan path{pointer-events:visiblePainted;cursor:pointer}.pt-map.pl-t .pt-tan path:hover{stroke:#c2410c;stroke-width:1.6}
.pt-map.pl-d .pt-des path{pointer-events:all;cursor:pointer;stroke:#8a9184}.pt-map.pl-d .pt-des path:hover{stroke:#c2410c;stroke-width:1.6}
.pt-map.pick .pt-hot *{pointer-events:none}
.pt-zm{position:absolute;left:10px;top:10px;display:flex;flex-direction:column;gap:4px}
.pt-zm button{width:32px;height:32px;font-size:17px;box-shadow:0 1px 3px rgba(0,0,0,.15)}
.pt-zm button[aria-pressed=true]{background:#c2410c;border-color:#c2410c;color:#fff}
.pt-zm svg{width:18px;height:18px;vertical-align:middle;fill:none;stroke:currentColor;stroke-width:2;stroke-dasharray:3 2}
.pt-sel{position:absolute;border:1.5px dashed #c2410c;background:rgba(194,65,12,.12);pointer-events:none}
.pt-tip{position:absolute;max-width:calc(100% - 12px);pointer-events:none;background:#fff;color:#111;border:1px solid #c9ced6;border-radius:6px;padding:6px 8px;font-size:12px;box-shadow:0 4px 14px rgba(0,0,0,.18)}
.pt-tip b{display:block;font-size:12.5px}.pt-tip em{display:block;font-style:normal;font-weight:700;color:#c2410c;margin-top:3px}.pt-tip.hint{padding:4px 8px}.pt-tip.hint em{margin:0}
.pt-msg{position:absolute;inset:0;display:grid;place-items:center;color:#5b6270;font-size:14px;pointer-events:none}
.pt-sd{border-left:1px solid var(--tb-bd,#d6dae1);display:flex;flex-direction:column;min-height:0}
.pt-top{padding:10px 12px 10px;border-bottom:1px solid var(--tb-bd,#d6dae1)}
.pt-top h3{margin:0 0 6px;font-size:13px}
.pt-seg{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid var(--tb-bd,#cfd4dc);border-radius:7px;overflow:hidden}
.pt-seg.two{grid-template-columns:1fr 1fr}
.pt-seg button{padding:6px 2px;border:0;border-left:1px solid var(--tb-bd,#cfd4dc);background:var(--paper,#fff);cursor:pointer;font-size:12px;font-weight:600;white-space:nowrap}
.pt-seg button:first-child{border-left:0}
.pt-seg button[aria-checked=true]{background:#1f3a73;color:#fff}
.pt-seg.two button[aria-checked=true]{background:#c2410c}
.pt-seg button:disabled{cursor:default}.pt-seg button:disabled:not([aria-checked=true]){color:var(--mute,#9aa0aa)}
.pt-seg button:focus-visible{outline:2px solid #1f3a73;outline-offset:-2px}
.pt-help{margin:7px 0 0;font-size:11.5px;color:var(--mute,#5b6270)}
.pt-help.w{color:#b42318}
.pt-pk{margin-top:9px;padding-top:9px;border-top:1px dashed var(--tb-bd,#d6dae1)}
.pt-pk label{display:block;margin-bottom:5px;font-size:11.5px;font-weight:700;color:var(--mute,#5b6270)}
.pt-pk p{margin:6px 0 0;font-size:11px;color:var(--mute,#5b6270)}
.pt-find{display:flex;gap:6px;margin-top:8px}
.pt-find input{flex:1;min-width:0;height:30px;padding:0 8px;border:1px solid var(--tb-bd,#cfd4dc);border-radius:6px;background:var(--paper,#fff);color:var(--ink,#111);font:inherit}
.pt-find button{height:30px;padding:0 10px;border:0;border-radius:6px;background:#c2410c;color:#fff!important;cursor:pointer;font-weight:600}
.pt-ls{flex:1;overflow-y:auto;padding:2px 6px 8px}
.pt-sec{display:flex;align-items:center;padding:8px 6px 2px;font-size:11.5px;font-weight:700;color:var(--mute,#5b6270)}
.pt-sec button{margin-left:auto;padding:0;border:0;background:none;color:#b42318!important;cursor:pointer;font-size:11.5px;font-weight:600;text-decoration:underline}
.pt-none{padding:4px 6px 8px;font-size:12px;color:var(--mute,#5b6270)}
.pt-row{display:flex;align-items:flex-start}
.pt-it{flex:1;min-width:0;display:flex;gap:8px;align-items:flex-start;padding:7px 6px;border:0;border-radius:6px;background:none;text-align:left;cursor:pointer}
.pt-it:hover,.pt-it.on{background:color-mix(in srgb,#1f3a73 10%,transparent)}
.pt-it i{flex:none;width:12px;height:12px;margin-top:2px;border-radius:3px;background:#1f3a73;opacity:.8}
.pt-it.me{align-items:center}.pt-it.me i{margin-top:0;background:#c2410c}
.pt-it.h i{background:repeating-linear-gradient(45deg,#1f3a73 0 2px,#8da2cc 2px 4px)}
.pt-it.x{cursor:default}.pt-it.x i{background:none;border:1.5px dashed #9aa0aa}
.pt-it b{display:block;font-size:12.5px}.pt-it small{display:block;color:var(--mute,#5b6270);font-size:11.5px}
.pt-rm{flex:none;width:26px;height:26px;margin-top:5px;border:0;border-radius:6px;background:none;cursor:pointer;font-size:16px;color:var(--mute,#5b6270)!important}
.pt-rm:hover{background:#fde8e1;color:#b42318!important}
.pt-it.me~.pt-rm{margin-top:2px}
.pt-lg{padding:8px 12px 10px;border-top:1px solid var(--tb-bd,#d6dae1);display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:11.5px;color:var(--mute,#5b6270)}
.pt-lg span{display:flex;align-items:center;gap:6px}.pt-lg i{flex:none;width:14px;height:10px;border-radius:2px}
.pt-src{padding:0 12px 10px;font-size:10.5px;color:var(--mute,#5b6270)}
@media(max-width:760px){.pt-bd{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) 50%}.pt-sd{border-left:0;border-top:1px solid var(--tb-bd,#d6dae1);overflow-y:auto}.pt-ls{flex:none;overflow:visible}.pt-lg,.pt-src{display:none}}   /* HP: seluruh panel digulir */
`;

function ui() {
  if (dlg) return dlg;
  if (!document.getElementById('pt-style')) { const s = document.createElement('style'); s.id = 'pt-style'; s.textContent = CSS; document.head.appendChild(s); }
  dlg = h('dialog', 'pt-dlg', null, document.body);
  dlg.innerHTML = '<div class="pt-hd"><b>Peta Rencana Kerja</b><span class="pt-no"></span><button type="button" class="pt-x" aria-label="Tutup">\u00d7</button></div>' +
    '<div class="pt-bd"><div class="pt-map"><div class="pt-msg">Memuat peta\u2026</div><div class="pt-zm" hidden><button type="button" data-z="1" aria-label="Perbesar">+</button><button type="button" data-z="-1" aria-label="Perkecil">\u2212</button><button type="button" data-z="0" aria-label="Kembali ke yang ditandai" title="Kembali ke yang ditandai">\u2922</button>' +
    '<button type="button" data-z="b" aria-pressed="false" title="Seret kotak untuk menandai banyak petak (di laptop: tahan Shift lalu seret)" aria-label="Seret kotak untuk menandai banyak petak"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="1"/></svg></button></div><div class="pt-sel" hidden></div><div class="pt-tip" hidden></div></div>' +
    '<div class="pt-sd"><div class="pt-top"><h3>Paddock yang ditandai</h3><div class="pt-seg pt-mode" role="radiogroup" aria-label="Paddock yang ditandai">' +
    MODES.map(m => '<button type="button" role="radio" data-m="' + m[0] + '">' + m[1] + '</button>').join('') + '</div><p class="pt-help"></p>' +
    '<div class="pt-pk"><label id="pt-ll">Pilih petak dari</label><div class="pt-seg two pt-lay" role="radiogroup" aria-labelledby="pt-ll">' +
    LAYS.map(l => '<button type="button" role="radio" data-l="' + l[0] + '">' + l[1] + '</button>').join('') + '</div>' +
    '<p>Banyak petak sekaligus: tahan Shift lalu seret di peta, atau pakai tombol kotak di kiri atas peta.</p>' +
    '<div class="pt-find"><input type="search" list="pt-dl" placeholder="Cari paddock, mis. JAGF-1-B-006" aria-label="Cari paddock"><button type="button">Tandai</button></div><datalist id="pt-dl"></datalist></div></div>' +
    '<div class="pt-ls"></div>' +
    '<div class="pt-lg"><span><i style="background:#1f3a73;opacity:.75"></i>Paddock dari WO</span><span><i style="background:#c2410c;opacity:.75"></i>Dipilih sendiri</span>' +
    '<span><i style="background:#dfe8d3;border:1px solid #a9b99a"></i>Area tanam</span><span><i style="border:1px solid #8a9184"></i>Batas paddock desain</span>' +
    '<span><i style="height:3px;background:#9a6b2f"></i>Jalan utama</span><span><i style="height:2px;background:#c8a46a"></i>Farm road</span>' +
    '<span><i style="height:2px;background:#4a90c2"></i>Drainase</span><span><i style="background:#bcd7ec"></i>Water storage</span>' +
    '<span><i style="background:#e0a040"></i>Transloading pads</span></div>' +
    '<div class="pt-src">Sumber: GPA_Paddock_Interactive_Map_21122026</div></div></div>';
  const q = s => dlg.querySelector(s);
  q('.pt-x').onclick = () => dlg.close();
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  q('.pt-zm').onclick = e => {
    const z = e.target.closest('button'); if (!z || !st) return;
    if (z.dataset.z === 'b') { S.boxOn = !S.boxOn; paint(false); return; }
    const k = +z.dataset.z; if (!k) fit(st.home); else zoomAt(k > 0 ? 0.6 : 1 / 0.6);
  };
  q('.pt-mode').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled || !S || !st || S.m === b.dataset.m) return; S.m = b.dataset.m; changed(); paint(true); };
  q('.pt-lay').onclick = e => { const b = e.target.closest('button'); if (!b || !S || !st) return; S.lay = b.dataset.l; paint(false); };
  const inp = q('.pt-find input'), add = () => {
    const k = pk(inp.value); if (!k || !S || !st) return;
    const p = D.pad[k]; if (!p) { help(k + ' tidak ada di peta.', true); return; }
    inp.value = '';
    if (S.m === 'gabung' && S.woSet.has(k)) { help(k + ' sudah termasuk paddock dari WO.', true); fit(padBox(p)); return; }
    const l = p.t === 'H' ? 'd' : 't', ks = p.i.map(i => [keyOf(l, i), i]).filter(([x]) => !S.p.has(x)); ks.forEach(([x, i]) => { S.p.add(x); S.res.set(x, [l, i]); });
    changed(); paint(false); fit(padBox(p)); help(ks.length ? k + ': ' + ks.length + ' petak ditandai.' : 'Semua petak ' + k + ' sudah ditandai.');
  };
  q('.pt-find button').onclick = add;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  inp.addEventListener('change', () => { if (D && D.pad[pk(inp.value)]) add(); });   // dipilih dari daftar saran
  return dlg;
}
function help(msg, warn) { const p = dlg.querySelector('.pt-help'); p.textContent = msg; p.classList.toggle('w', !!warn); }
function changed() { if (S.onSel) S.onSel({ m: S.m, p: [...S.p] }); }

/* ---------- tampilan: viewBox digeser/diperbesar; tebal garis tetap (non-scaling) ---------- */
function setVB(vb) {
  const r = st.map.getBoundingClientRect(), ar = (r.width || 1) / (r.height || 1);
  let [x, y, w, hh] = vb;                             // jaga rasio layar supaya tidak gepeng
  if (w / hh > ar) { const n = w / ar; y -= (n - hh) / 2; hh = n; } else { const n = hh * ar; x -= (n - w) / 2; w = n; }
  st.vb = [x, y, w, hh]; st.svg.setAttribute('viewBox', st.vb.join(' '));
}
function fit(b) { if (!b) return; const pw = Math.max((b[2] - b[0]), 600), ph = Math.max((b[3] - b[1]), 600), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; setVB([cx - pw * 0.8, cy - ph * 0.8, pw * 1.6, ph * 1.6]); }
function zoomAt(f, cx, cy) {
  const [x, y, w, hh] = st.vb; if (cx == null) { cx = x + w / 2; cy = y + hh / 2; }
  const nw = Math.min(Math.max(w * f, 150), st.full * 1.2), k = nw / w;
  setVB([cx - (cx - x) * k, cy - (cy - y) * k, w * k, hh * k]);
}
const toSvg = b => { const a = st.pt([b[0], b[3]]), c = st.pt([b[2], b[1]]); return [a[0], a[1], c[0], c[1]]; };
const petBox = (l, i) => toSvg(bbox(L(l).g[i]));
const padBox = p => p._b || (p._b = toSvg(bbox(padRings(p))));
const keyBox = k => { const r = S.res.get(k); return r ? petBox(r[0], r[1]) : null; };
function toData(cx, cy) { const r = st.map.getBoundingClientRect(), [x, y, w, hh] = st.vb; return [x + (cx - r.left) / r.width * w, y + (cy - r.top) / r.height * hh]; }
function wire(map) {
  let drag = null, box = null; const pts = new Map(), sel = dlg.querySelector('.pt-sel');
  map.addEventListener('wheel', e => { if (!st) return; e.preventDefault(); const [cx, cy] = toData(e.clientX, e.clientY); zoomAt(e.deltaY > 0 ? 1.25 : 0.8, cx, cy); }, { passive: false });
  map.addEventListener('pointerdown', e => {
    if (!st || e.target.closest('button')) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]); map.setPointerCapture(e.pointerId);
    if (pts.size === 1 && canPick() && (e.shiftKey || S.boxOn)) { box = { x: e.clientX, y: e.clientY }; map.classList.add('boxing'); tip(null); return; }
    box = null; sel.hidden = true;
    drag = { x: e.clientX, y: e.clientY, vb: st.vb.slice(), d: 0, moved: pts.size > 1 }; map.classList.add('drag');
  });
  map.addEventListener('pointermove', e => {
    if (!st) return;
    if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (box) {                                         // kotak pilihan
      const r = map.getBoundingClientRect(), x = Math.min(box.x, e.clientX) - r.left, y = Math.min(box.y, e.clientY) - r.top;
      Object.assign(sel.style, { left: x + 'px', top: y + 'px', width: Math.abs(e.clientX - box.x) + 'px', height: Math.abs(e.clientY - box.y) + 'px' }); sel.hidden = false; return;
    }
    if (pts.size === 2 && drag) {                      // cubit (HP)
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (drag.d) { const [cx, cy] = toData((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); zoomAt(drag.d / d, cx, cy); }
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
    if (box) {
      const b = box; box = null; sel.hidden = true; map.classList.remove('boxing'); pts.delete(e.pointerId);
      if (e.type === 'pointerup') { if (Math.hypot(e.clientX - b.x, e.clientY - b.y) < 5) pick(e); else boxPick(b, e); }
      return;
    }
    const click = drag && !drag.moved && pts.size === 1 && e.type === 'pointerup';
    pts.delete(e.pointerId); if (!pts.size) { drag = null; map.classList.remove('drag'); } else if (drag) drag.d = 0;
    if (click) pick(e);
  };
  map.addEventListener('pointerup', up); map.addEventListener('pointercancel', up);
  map.addEventListener('pointerleave', () => tip(null));
}

/* ---------- memilih ---------- */
// elemen di bawah kursor (pointer capture membuat e.target = peta, jadi dicari lewat elementFromPoint)
const hitAt = e => { const t = document.elementFromPoint(e.clientX, e.clientY); return t && t.closest && t.closest('.pt-map [data-l],.pt-map [data-k],.pt-map [data-s]'); };
const canPick = () => S && S.edit && S.m !== 'wo';
const inWo = (l, i) => S.m === 'gabung' && l === 't' && S.woPet.has(i);   // petak area tanam milik paddock WO (sudah navy)
function hover(e) {
  const t = S && hitAt(e); if (!t) { tip(null); return; }
  if (canPick()) {                                     // peta buta: hanya petunjuk, tanpa nama & luas
    if (!t.dataset.l) { tip(null); return; }
    const l = t.dataset.l, i = +t.dataset.i;
    tip(e, [], inWo(l, i) ? 'Sudah termasuk paddock dari WO' : S.p.has(keyOf(l, i)) ? 'Klik untuk batal tandai' : 'Klik untuk menandai'); return;
  }
  if (t.dataset.s) { tip(e, ['Paddock ' + ([...S.p].indexOf(t.dataset.s) + 1)]); return; }
  const k = t.dataset.k; if (!k) { tip(null); return; }
  const p = D.pad[k], w = S.wo.find(x => x.k === k), lines = [w.name].concat(w.info);
  if (p.t === 'H') lines.push('Dari paddock desain: ' + p.n.join(', ')); else if (p.var) lines.push('Varietas: ' + p.var);
  tip(e, lines);
}
function pick(e) {
  if (!canPick()) return; const t = hitAt(e); if (!t || !t.dataset.l) return;
  const l = t.dataset.l, i = +t.dataset.i, k = keyOf(l, i);
  if (inWo(l, i)) return;
  if (S.p.has(k)) S.p.delete(k); else { S.p.add(k); S.res.set(k, [l, i]); }
  changed(); paint(false); hover(e);
}
function boxPick(a, e) {                             // semua petak di lapisan aktif yang titik acuannya di dalam kotak
  const [x0, y0] = toData(Math.min(a.x, e.clientX), Math.min(a.y, e.clientY)), [x1, y1] = toData(Math.max(a.x, e.clientX), Math.max(a.y, e.clientY));
  const l = S.lay, c = L(l).c, ks = [];
  for (let i = 0; i < c.length / 2; i++) { const [x, y] = st.pt([c[2 * i], c[2 * i + 1]]); if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && !inWo(l, i)) ks.push([keyOf(l, i), i]); }
  if (!ks.length) { help('Tidak ada petak ' + LAYS.find(x => x[0] === l)[1].toLowerCase() + ' di dalam kotak.', true); return; }
  const all = ks.every(([k]) => S.p.has(k));          // semua sudah ditandai -> kotak membatalkan
  ks.forEach(([k, i]) => { if (all) S.p.delete(k); else if (!S.p.has(k)) { S.p.add(k); S.res.set(k, [l, i]); } });
  changed(); paint(false); help(ks.length + ' petak ' + (all ? 'dibatalkan.' : 'ditandai.'));
}
function tip(ev, t, hint) {
  const tp = dlg.querySelector('.pt-tip');
  if (!ev) { tp.hidden = true; return; }
  tp.innerHTML = ''; if (t.length) { h('b', null, t[0], tp); t.slice(1).forEach(x => h('div', null, x, tp)); } if (hint) h('em', null, hint, tp);
  tp.classList.toggle('hint', !t.length);
  const r = st.map.getBoundingClientRect(); tp.hidden = false;
  let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
  if (x + tp.offsetWidth > r.width - 6) x = ev.clientX - r.left - tp.offsetWidth - 14;
  if (y + tp.offsetHeight > r.height - 6) y = ev.clientY - r.top - tp.offsetHeight - 14;
  tp.style.left = Math.max(6, x) + 'px'; tp.style.top = Math.max(6, y) + 'px';
}
// isi p tersimpan -> petak di data sekarang: cocok persis lewat titik acuan; bila tidak (peta diperbarui), petak yang memuat titik itu
function resolve(list) {
  const out = [], res = new Map();
  list.forEach(s => {
    s = String(s);
    const m = /^([td]):(-?\d+),(-?\d+)$/.exec(s);
    if (!m) { const p = D.pad[pk(s)]; if (p) padKeys(p).forEach((k, j) => { out.push(k); res.set(k, [p.t === 'H' ? 'd' : 't', p.i[j]]); }); return; }   // data lama: nama paddock
    const l = m[1], x = +m[2], y = +m[3], ix = st.idx[l].get(x + ',' + y);
    if (ix != null) { out.push(s); res.set(s, [l, ix]); return; }
    const g = L(l).g, i = g.findIndex(rs => { const b = bbox(rs); return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inside(x, y, rs); });
    if (i >= 0) { const k = keyOf(l, i); out.push(k); res.set(k, [l, i]); } else out.push(s);   // tidak ketemu: tetap disimpan, tampil "tidak ada di peta"
  });
  return { p: new Set(out), res };
}

/* ---------- lapisan tetap (dibuat sekali, dipakai ulang setiap pop-up dibuka) ---------- */
function build() {
  const m = dlg.querySelector('.pt-map'), kx = Math.cos((D.o[1] + D.h * D.q / 2) * Math.PI / 180), H = D.h;
  const svg = el('svg', { 'aria-label': 'Peta paddock' }); m.insertBefore(svg, m.firstChild);
  const g = el('g', { transform: 'translate(0 ' + H + ') scale(' + kx + ' -1)' }, svg);   // data: y ke utara -> SVG: y ke bawah
  const lay = (rs, a, close, p) => rs.length && el('path', Object.assign({ d: path(rs, close), 'vector-effect': 'non-scaling-stroke', 'fill-rule': 'evenodd' }, a), p || g);
  const B = D.bg || {}, idx = { t: new Map(), d: new Map() };
  const tg = el('g', { class: 'pt-tan', fill: '#dfe8d3', stroke: '#a9b99a', 'stroke-width': .6 }, g);        // satu path per petak: bisa diklik
  D.tan.g.forEach((rs, i) => { lay(rs, { 'data-l': 't', 'data-i': i }, true, tg); idx.t.set(D.tan.c[2 * i] + ',' + D.tan.c[2 * i + 1], i); });
  const dg = el('g', { class: 'pt-des', fill: 'transparent', stroke: '#b9bfb4', 'stroke-width': .5 }, g);
  D.des.g.forEach((rs, i) => { lay(rs, { 'data-l': 'd', 'data-i': i }, true, dg); idx.d.set(D.des.c[2 * i] + ',' + D.des.c[2 * i + 1], i); });
  const np = { 'pointer-events': 'none' };
  lay(B.air || [], Object.assign({ fill: '#bcd7ec', stroke: '#7fb0d6', 'stroke-width': .8 }, np), true);
  lay(B.drain || [], Object.assign({ fill: 'none', stroke: '#4a90c2', 'stroke-width': 1 }, np));
  lay(B.farm || [], Object.assign({ fill: 'none', stroke: '#c8a46a', 'stroke-width': 1.2 }, np));
  lay(B.jalan || [], Object.assign({ fill: 'none', stroke: '#9a6b2f', 'stroke-width': 2 }, np));
  lay(B.pads || [], Object.assign({ fill: '#e0a040', stroke: '#b57a1c', 'stroke-width': .6 }, np), true);
  const hot = el('g', { class: 'pt-hot' }, g);         // peta buta: tidak ada nama paddock di peta, hanya warna
  const dl = dlg.querySelector('#pt-dl'); Object.keys(D.pad).sort().forEach(k => { h('option', null, null, dl).value = k; });
  st = { map: m, svg, hot, idx, pt: ([x, y]) => [x * kx, H - y], vb: [0, 0, 1, 1], full: Math.max(D.w * kx, D.h), home: [0, 0, D.w * kx, D.h] };
  m.querySelector('.pt-zm').hidden = false;
}

/* ---------- sorotan + daftar, digambar ulang setiap pilihan berubah ---------- */
const woShown = () => S.m === 'pilih' ? [] : S.wo.filter(w => D.pad[w.k]);
const mine = () => S.m === 'wo' ? [] : [...S.p];
const padInfo = p => ['Luas di peta ' + NF.format(p.a) + ' Ha' + (p.t === 'H' ? ' (perkiraan)' : '')].concat(p.f ? ['+ ' + p.f.length + ' potongan bernama sama di tempat lain (' + NF.format(p.fa) + ' Ha), garis putus-putus'] : []);
function paint(refit) {
  const map = dlg.querySelector('.pt-map'), pick = canPick();
  if (!pick) S.boxOn = false;
  map.classList.toggle('pick', pick); map.classList.toggle('pl-t', pick && S.lay === 't'); map.classList.toggle('pl-d', pick && S.lay === 'd'); map.classList.toggle('boxon', !!S.boxOn);
  const bb = dlg.querySelector('.pt-zm [data-z=b]'); bb.hidden = !pick; bb.setAttribute('aria-pressed', String(!!S.boxOn));
  dlg.querySelectorAll('.pt-mode button').forEach(b => { b.setAttribute('aria-checked', String(b.dataset.m === S.m)); b.disabled = !S.edit; });
  dlg.querySelectorAll('.pt-lay button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.l === S.lay)));
  help(MODES.find(m => m[0] === S.m)[2] + (S.edit ? (S.m === 'wo' ? '' : ' Tekan Simpan di form supaya pilihan ini tersimpan.') : ' Mode lihat: pilihan tidak bisa diubah.'));
  dlg.querySelector('.pt-pk').hidden = !pick;
  // sorotan
  st.hot.textContent = ''; const boxes = [];
  woShown().forEach(w => {
    const p = D.pad[w.k], sh = el('path', { d: path(padRings(p), true), fill: C_WO, 'fill-opacity': p.t === 'H' ? .3 : .55, stroke: C_WO, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'fill-rule': 'evenodd', 'data-k': w.k }, st.hot);
    if (p.t === 'H') sh.setAttribute('stroke-dasharray', '6 3');
    if (p.f) el('path', { d: path(p.f.flatMap(i => D.tan.g[i]), true), fill: 'none', stroke: C_WO, 'stroke-width': 1.5, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }, st.hot);
    boxes.push(padBox(p));
  });
  mine().forEach(k => {
    const r = S.res.get(k); if (!r) return;
    el('path', { d: path(L(r[0]).g[r[1]], true), fill: C_ME, 'fill-opacity': .55, stroke: C_ME, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', 'fill-rule': 'evenodd', 'data-s': k }, st.hot);
    boxes.push(keyBox(k));
  });
  // daftar samping
  const ls = dlg.querySelector('.pt-ls'); ls.textContent = '';
  const item = (name, info, cls, go, rm) => {
    const row = h('div', 'pt-row', null, ls), it = h('button', 'pt-it ' + cls, null, row); it.type = 'button';
    h('i', null, null, it); const tx = h('span', null, null, it); h('b', null, name, tx); info.forEach(x => h('small', null, x, tx));
    if (go) it.onclick = () => { ls.querySelectorAll('.pt-it').forEach(x => x.classList.toggle('on', x === it)); fit(go()); };
    if (rm) { const x = h('button', 'pt-rm', '\u00d7', row); x.type = 'button'; x.title = 'Batal tandai ' + name; x.setAttribute('aria-label', x.title); x.onclick = rm; }
  };
  if (S.m !== 'pilih') {
    h('div', 'pt-sec', 'Dari WO (' + S.wo.length + ')', ls);
    if (!S.wo.length) h('div', 'pt-none', 'Belum ada paddock di baris operasi WO.', ls);
    S.wo.forEach(w => { const p = D.pad[w.k]; item(w.name, w.info, p ? (p.t === 'H' ? 'h' : '') : 'x', p && (() => padBox(p)), null); });
  }
  if (S.m !== 'wo') {                                  // peta buta: pilihan sendiri sebagai nomor urut, tanpa kode & luas
    const ks = mine(), sec = h('div', 'pt-sec', 'Dipilih sendiri (' + ks.length + ')', ls);
    if (S.edit && ks.length) { const b = h('button', null, 'Batal semua', sec); b.type = 'button'; b.onclick = () => { if (confirm('Batalkan semua ' + ks.length + ' petak yang dipilih sendiri?')) { S.p.clear(); changed(); paint(false); } }; }
    if (!ks.length) h('div', 'pt-none', S.edit ? 'Belum ada. Klik petak di peta atau cari nama paddock di atas.' : 'Belum ada petak yang dipilih.', ls);
    ks.forEach((k, n) => item('Paddock ' + (n + 1), S.res.has(k) ? [] : ['Tidak ada di peta'], 'me', S.res.has(k) && (() => keyBox(k)), S.edit && (() => { S.p.delete(k); changed(); paint(false); })));
  }
  const msg = dlg.querySelector('.pt-msg'); msg.hidden = !!boxes.length;
  msg.textContent = S.m === 'pilih' ? 'Klik petak di peta untuk menandai.' : S.wo.length ? 'Paddock WO ini belum ada di peta.' : 'Belum ada paddock di WO ini.';
  const u = union(boxes);
  if (refit) { st.home = u || union(S.wo.filter(w => D.pad[w.k]).map(w => padBox(D.pad[w.k]))) || [0, 0, st.full, D.h]; requestAnimationFrame(() => fit(st.home)); }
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
  S = { wo: [...g.values()], m: MODES.some(m => m[0] === sel.m) ? sel.m : 'wo', lay: 't', boxOn: false, edit: !!o.edit, onSel: o.onSel, p: new Set(), res: new Map() };
  S.woSet = new Set(S.wo.map(w => w.k));
  try {
    D = await load(); if (!d.open) return;
    if (!st) build();
    Object.assign(S, resolve(sel.p || []));
    S.woPet = new Set(S.wo.flatMap(w => { const p = D.pad[w.k]; return p && p.t === 'V' ? p.i : []; }));
    S.wo.forEach(w => {
      const p = D.pad[w.k], info = [];
      if (w.open) info.push('Rencana ' + NF.format(w.open) + ' Ha' + (w.close ? ', realisasi ' + NF.format(w.close) + ' Ha' : ''));
      if (p) info.push(...padInfo(p)); else info.push(w.oh ? 'Lokasi overhead, tidak dipetakan' : 'Tidak ada di peta');
      w.info = info;
    });
    paint(true);
  } catch (e) { msg.textContent = 'Gagal memuat data peta: ' + (e.message || e); }
}
