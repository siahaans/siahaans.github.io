/* laporan.js - Laporan Rencana vs Realisasi: Labor (HK), Machinery (HM/KM/Rit), Material
 *
 * Dipakai oleh: work-order.html (menu Laporan). Input: dokumen WO hasil xlDoc() dari salinan semua WO di browser.
 *  - Acuan tanggal = tanggal BARIS aktivitas (kosong -> Forecast Start WO). Hanya baris di dalam rentang Dari-Sampai yang dihitung.
 *  - Persentase realisasi dibandingkan dengan rencana yang tanggalnya sudah lewat / hari ini ("rencana s/d hari ini");
 *    rencana yang belum jatuh tempo tidak dianggap kurang (bila semua rencana belum jatuh tempo, dibanding rencana periode).
 *  - Kode aktivitas tidak ditampilkan: nama diambil dari Desc baris (kode di belakangnya dibuang) atau master operasi.
 *  - Labor    : Jumlah HK (rencana) vs Jlh Realisasi HK.
 *  - Machinery: Est HM/KM/Rit per unit (rencana) vs Realisasi HM/KM/Rit per unit, dipisah per satuan.
 *  - Material : Total Kebutuhan (rencana) vs Realisasi; material pengganti / di luar rencana dicatat atas nama aktualnya.
 *  - Alokasi Overhead (WO Upkeep): HK & HM/KM/Rit realisasi di Lokasi Overhead (overhead.json, o.oh) dibagi ke paddock sebanding
 *    luas realisasi (Close Ha) Upkeep di hari & PT yang sama. Hari tanpa luas realisasi = belum teralokasi (ditampilkan terpisah).
 */
import { num, has, okIso, pk, clean, matsOf, matAct, satAct } from './util.js?v=22';

export const TOL = 5;                                   // selisih <= 5% dianggap sesuai
const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
export const fx = x => NF.format(Math.round((x || 0) * 100) / 100);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const dd = iso => { const [y, m, d] = iso.split('-').map(Number); return { y, m, d }; };
const dShort = iso => { const a = dd(iso); return a.d + ' ' + MON[a.m - 1]; };
const dLong = iso => { const a = dd(iso); return a.d + ' ' + MONL[a.m - 1] + ' ' + a.y; };
export function period(from, to) {
  if (from === to) return dLong(from);
  const a = dd(from), b = dd(to);
  if (a.y === b.y && a.m === b.m) return a.d + ' - ' + b.d + ' ' + MONL[b.m - 1] + ' ' + b.y;
  if (a.y === b.y) return a.d + ' ' + MONL[a.m - 1] + ' - ' + dLong(to);
  return dLong(from) + ' - ' + dLong(to);
}
const span = (a, b) => a === b ? dShort(a) : dShort(a) + ' - ' + dShort(b);

const z = () => ({ p: 0, pd: 0, r: 0, hr: false });
const getM = (M, k, init) => { let e = M.get(k); if (!e) M.set(k, e = init()); return e; };

export function buildReport(o) {
  const { from, to, today } = o, dept = o.dept || '', nameOf = o.nameOf || (() => '');
  const T = { hk: z(), ha: z(), mac: new Map(), out: new Map(), mat: new Map(), wo: new Set(), rows: 0, due: 0, filled: 0, fut: false };
  const A = new Map();
  (o.docs || []).forEach(d => {
    if (dept && d.dept !== dept) return;
    (d.rows || []).forEach(r => {
      const date = okIso(r.date) ? r.date : okIso(d.start) ? d.start : '';
      if (!date || date < from || date > to) return;
      const us = (r.units || []).filter(u => ['code', 'impl', 'jlh', 'est', 'rcode', 'rimpl', 'rjlh', 'rhm', 'rout'].some(k => has(u[k])));
      const ms = matsOf(r);
      const planned = num(r.open) > 0 || num(r.hk) > 0 || us.some(u => !u.x && num(u.est) > 0) || ms.some(m => !m.x && num(m.keb) > 0);
      const entered = has(r.close) || has(r.uom) || us.some(u => has(u.rhm) || has(u.rjlh) || has(u.rout)) || ms.some(m => has(m.real));
      if (!planned && !entered) return;
      const due = date <= today;
      if (planned && !due) T.fut = true;
      const name = clean(r.desc) || nameOf(r.code) || '(aktivitas tanpa nama)';
      const a = getM(A, pk(name), () => ({ name, hk: z(), ha: z(), mac: new Map(), mat: new Map(), wo: new Map(), pads: new Set(), rows: 0, due: 0, filled: 0, d0: date, d1: date }));
      const both = f => { f(T); f(a); };
      const add = (e, p, rv, hr) => { e.p += p; if (due) e.pd += p; e.r += rv; e.hr = e.hr || hr; };
      both(X => {
        X.rows++; if (planned && due) { X.due++; if (entered) X.filled++; }
        add(X.hk, num(r.hk), num(r.uom), has(r.uom));
        add(X.ha, num(r.open), num(r.close), has(r.close));
      });
      T.wo.add(d.id);
      if (date < a.d0) a.d0 = date; if (date > a.d1) a.d1 = date;
      const pad = String(r.paddock || '').trim();
      if (pad) a.pads.add(pk(pad));
      const w = getM(a.wo, d.id, () => ({ no: d.no || d.id, dept: d.dept, closed: d.closed, d0: date, d1: date, pads: [] }));
      if (date < w.d0) w.d0 = date; if (date > w.d1) w.d1 = date;
      if (pad && !w.pads.some(x => pk(x) === pk(pad))) w.pads.push(pad);
      // Machinery: per satuan, rincian per unit (+ implement)
      us.forEach(u => {
        const unitK = (u.x ? (u.rcode || u.code) : (u.code || u.rcode)) || '(unit)', impl = (u.x ? (u.rimpl || u.impl) : (u.impl || u.rimpl)) || '';
        const put = (sat, p, rv, hr) => {
          add(getM(T.mac, sat, z), p, rv, hr);
          const s = getM(a.mac, sat, () => Object.assign(z(), { sat, units: new Map() }));
          add(s, p, rv, hr);
          const ue = getM(s.units, pk(unitK) + '|' + pk(impl), () => Object.assign(z(), { code: unitK, impl, alt: new Set(), x: !!u.x }));
          add(ue, p, rv, hr);
          if (!u.x && u.rcode && pk(u.rcode) !== pk(u.code)) ue.alt.add(u.rcode);
          if (!u.x) ue.x = false;
        };
        if (!u.x && num(u.est) > 0) put(u.estu || 'HM', num(u.est), 0, false);
        if (has(u.rhm)) put(u.rhmu || 'HM', 0, num(u.rhm), true);
        if (has(u.rout)) { const k = u.ruom || 'Ha'; T.out.set(k, (T.out.get(k) || 0) + num(u.rout)); }
      });
      // Material: rencana atas nama di rencana, realisasi atas nama yang benar-benar dipakai
      ms.forEach(m => {
        const put = (nm, sat, p, rv, hr, x) => {
          const k = pk(nm) + '|' + pk(sat), init = () => Object.assign(z(), { name: nm, sat, x: true, acts: new Set() });
          [getM(T.mat, k, init), getM(a.mat, k, init)].forEach(e => { add(e, p, rv, hr); if (!x) e.x = false; e.acts.add(name); });
          // per WO (untuk popup Detail material: material ini ada di WO mana)
          const tm = T.mat.get(k), w = getM(tm.wo || (tm.wo = new Map()), d.id, () => Object.assign(z(), { no: d.no || d.id, closed: d.closed, acts: new Set(), d0: date, d1: date }));
          add(w, p, rv, hr); w.acts.add(name); if (date < w.d0) w.d0 = date; if (date > w.d1) w.d1 = date;
        };
        if (!m.x && (has(m.mat) || num(m.keb) > 0)) put(String(m.mat || '').trim() || '(material)', m.sat || '', num(m.keb), 0, false, false);
        if (has(m.real)) put(matAct(m) || '(material)', satAct(m), 0, num(m.real), true, !!m.x);
      });
    });
  });
  const acts = [...A.values()].sort((x, y) => y.hk.p - x.hk.p || y.ha.p - x.ha.p || x.name.localeCompare(y.name));
  return { from, to, today, dept, T, acts, oh: !dept || UPK(dept) ? ohAlloc(o.docs || [], from, to, o.oh) : null };
}

const UPK = d => /upkeep/i.test(d || '');
const addM = (a, b, f) => Object.entries(b).forEach(([k, v]) => { a[k] = (a[k] || 0) + v * (f == null ? 1 : f); });
export function ohAlloc(docs, from, to, oh) {
  if (!oh || !oh.size) return null;
  const O = new Map(), B = new Map(), locs = new Map(), sats = new Set();
  docs.forEach(d => {
    if (!UPK(d.dept)) return;
    const pt = String(d.pt || '').trim();
    (d.rows || []).forEach(r => {
      const date = okIso(r.date) ? r.date : okIso(d.start) ? d.start : '', pad = String(r.paddock || '').trim();
      if (!date || date < from || date > to || !pad) return;
      const k = date + '\u0000' + pt;
      if (oh.has(pk(pad))) {
        const mac = {}, hk = num(r.uom);
        (r.units || []).forEach(u => { if (has(u.rhm) && num(u.rhm)) { const sa = u.rhmu || 'HM'; mac[sa] = (mac[sa] || 0) + num(u.rhm); sats.add(sa); } });
        if (!hk && !Object.keys(mac).length) return;
        const e = getM(O, k, () => ({ date, pt, hk: 0, mac: {} })); e.hk += hk; addM(e.mac, mac);
        const l = getM(locs, pk(pad) + '|' + pt, () => ({ name: pad, pt, hk: 0, mac: {}, days: new Set() })); l.hk += hk; addM(l.mac, mac); l.days.add(date);
      } else if (num(r.close) > 0) getM(getM(B, k, () => new Map()), pk(pad), () => ({ name: pad, ha: 0 })).ha += num(r.close);
    });
  });
  if (!O.size) return null;
  const pads = new Map(), un = [], tot = { hk: 0, mac: {}, ha: 0 };
  O.forEach((e, k) => {
    const b = B.get(k), ha = b ? [...b.values()].reduce((a, p) => a + p.ha, 0) : 0;
    if (!(ha > 0)) { un.push(e); return; }
    tot.hk += e.hk; addM(tot.mac, e.mac); tot.ha += ha;
    b.forEach((p, key) => {
      const f = p.ha / ha, a = getM(pads, key + '|' + e.pt, () => ({ name: p.name, pt: e.pt, ha: 0, hk: 0, mac: {}, det: [] }));
      a.ha += p.ha; a.hk += e.hk * f; addM(a.mac, e.mac, f); a.det.push({ date: e.date, ha: p.ha, all: ha, f, hk: e.hk * f, mac: Object.fromEntries(Object.entries(e.mac).map(([sa, v]) => [sa, v * f])) });
    });
  });
  const byName = (x, y) => x.pt.localeCompare(y.pt) || x.name.localeCompare(y.name, undefined, { numeric: true });
  return { sats: [...sats].sort(), locs: [...locs.values()].sort(byName), pads: [...pads.values()].sort(byName), un: un.sort((x, y) => x.date.localeCompare(y.date)), tot, multiPt: new Set([...O.values()].map(e => e.pt)).size > 1 };
}

/* status satu pasangan rencana vs realisasi */
export const ST = {
  ok: ['Sesuai', 'ok'], less: ['Kurang', 'less'], more: ['Lebih', 'more'], miss: ['Belum diisi', 'miss'],
  pend: ['Belum jatuh tempo', 'pend'], extra: ['Di luar rencana', 'extra'], none: ['', 'none']
};
export function judge(e) {
  const ref = e.pd > 0 ? e.pd : e.p;
  if (!e.hr) return { s: e.pd > 0 ? 'miss' : e.p > 0 ? 'pend' : 'none', ref };
  if (ref <= 0) return { s: e.r > 0 ? 'extra' : 'none', ref };
  const pc = e.r / ref * 100, d = pc - 100;
  return { s: Math.abs(d) <= TOL ? 'ok' : d < 0 ? 'less' : 'more', ref, pc };
}

/* ---------- tampilan ---------- */
function h(tag, cls, text, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
const chip = (s, parent) => { const t = ST[s]; return t[0] ? h('span', 'rp-st ' + t[1], t[0], parent) : null; };
function meter(parent, pc, s) {
  const m = h('span', 'rp-m ' + s, null, parent), b = h('i', null, null, m);
  b.style.width = Math.min(100, Math.max(0, pc || 0)) + '%';
  if (pc > 100) m.classList.add('over');
  return m;
}
function pctCell(td, j) {
  if (j.pc == null) { td.textContent = '-'; return; }
  meter(td, j.pc, ST[j.s][1]);
  h('b', null, Math.round(j.pc) + '%', td);
}
function table(parent, cols, cls) {
  const wrap = h('div', 'rp-tw', null, parent), t = h('table', 'rp-t ' + (cls || ''), null, wrap), tr = h('tr', null, null, h('thead', null, null, t));
  cols.forEach(c => { const th = h('th', c[1] || '', c[0], tr); if (c[2]) th.title = c[2]; });
  return h('tbody', null, null, t);
}
const cell = (tr, text, cls) => h('td', cls || '', text, tr);
function section(root, title, sub) {
  const s = h('section', 'rp-sec', null, root);
  h('h3', null, title, s);
  if (sub) h('p', 'rp-sub', sub, s);
  return s;
}
// tombol buka/tutup rincian di bawah baris
function toggler(tr, detail, label) {
  const td = h('td', 'rp-tg', null, tr), b = h('button', null, null, td);
  b.type = 'button'; b.setAttribute('aria-expanded', 'false'); b.title = label; b.setAttribute('aria-label', label);
  detail.hidden = true;
  const flip = () => { detail.hidden = !detail.hidden; b.setAttribute('aria-expanded', String(!detail.hidden)); tr.classList.toggle('open', !detail.hidden); };
  b.onclick = e => { e.stopPropagation(); flip(); };
  tr.classList.add('can'); tr.onclick = flip;
}
// baris rencana vs realisasi (+ kolom rencana periode bila ada rencana yang belum jatuh tempo)
function pvRow(tr, e, fut) {
  const j = judge(e);
  cell(tr, fx(e.pd), 'rn'); cell(tr, e.hr ? fx(e.r) : '-', 'rn');
  cell(tr, e.hr && j.ref > 0 ? (e.r - j.ref > 0 ? '+' : '') + fx(e.r - j.ref) : '-', 'rn');
  pctCell(cell(tr, '', 'rpc'), j);
  chip(j.s, cell(tr, '', 'rs'));
  if (fut) cell(tr, fx(e.p), 'rn rd');
  return j;
}
const PV = fut => [['Rencana s/d hari ini', 'rn', 'Rencana dari tanggal yang sudah lewat / hari ini'], ['Realisasi', 'rn'], ['Selisih', 'rn'], ['%', 'rpc'], ['Status', 'rs']]
  .concat(fut ? [['Rencana periode', 'rn rd', 'Seluruh rencana dalam rentang tanggal, termasuk yang belum jatuh tempo']] : []);

// kotak ringkasan: kolom Rencana (s/d hari ini) | Realisasi | %, satu baris per satuan (Machinery / Material bisa beberapa satuan)
function kbox(grid, title, rows, empty, foot) {
  const k = h('div', 'rp-k', null, grid), multi = rows.some(r => r.u);
  h('div', 'rp-kt', title, k);
  if (!rows.length) h('div', 'rp-kl', empty, k);
  else {
    const t = h('table', 'rp-kn' + (multi ? '' : ' big'), null, k), hr = h('tr', null, null, h('thead', null, null, t)), tb = h('tbody', null, null, t);
    if (multi) h('th', 'u', '', hr);
    h('th', null, 'Rencana', hr).title = 'Rencana yang sudah jatuh tempo s/d hari ini'; h('th', null, 'Realisasi', hr); h('th', null, '%', hr);
    rows.forEach(({ u, e }) => {
      const j = judge(e), tr = h('tr', null, null, tb);
      if (multi) h('td', 'u', u, tr);
      h('td', null, fx(e.pd), tr); h('td', null, e.hr ? fx(e.r) : '-', tr);
      const c = h('td', 'pc ' + ST[j.s][1], j.pc != null ? Math.round(j.pc) + '%' : '-', tr); if (ST[j.s][0]) c.title = ST[j.s][0];
    });
  }
  if (foot) foot(k);
  return k;
}
// popup Detail material: semua material dengan Rencana (s/d hari ini), Realisasi, %; urut rencana terbanyak, di luar rencana paling bawah
function matDialog(el, mats) {
  const d = h('dialog', 'rp-dlg', null, el), hd = h('div', 'rp-dh', null, d), x = h('button', 'rp-dx', '\u00d7', hd);
  h('h3', null, 'Detail material', hd).id = 'rpMatT'; hd.appendChild(x);
  d.setAttribute('aria-labelledby', 'rpMatT'); x.type = 'button'; x.setAttribute('aria-label', 'Tutup'); x.onclick = () => d.close();
  d.onclick = e => { if (e.target === d) d.close(); };                    // klik di luar kotak = tutup
  h('p', 'rp-sub', mats.length + ' jenis material. Klik baris untuk melihat WO yang memakai material itu. Rencana = yang sudah jatuh tempo s/d hari ini; Sesuai = selisih paling banyak ' + TOL + '%.', d);
  const tb = table(h('div', 'rp-dsc', null, d), [['No', 'rn'], ['Material'], ['Satuan'], ['Rencana', 'rn'], ['Realisasi', 'rn'], ['%', 'rn'], ['WO', 'rn', 'Jumlah Work Order yang memakai material ini'], ['', 'tg']], 'mdet');
  const rank = e => e.pd > 0 ? 0 : e.p > 0 ? 1 : 2, pc = (tr, j) => { const c = cell(tr, j.pc != null ? Math.round(j.pc) + '%' : '', 'rn pc ' + ST[j.s][1]); if (j.pc == null) chip(j.s, c); else if (ST[j.s][0]) c.title = ST[j.s][0]; };
  mats.slice().sort((a, b) => rank(a) - rank(b) || b.pd - a.pd || b.p - a.p || b.r - a.r || a.name.localeCompare(b.name)).forEach((e, i) => {
    const tr = h('tr', null, null, tb), ws = [...(e.wo || new Map()).values()].sort((x, y) => x.d0.localeCompare(y.d0) || String(x.no).localeCompare(String(y.no)));
    cell(tr, String(i + 1), 'rn rd'); cell(tr, e.name, 'rnm'); cell(tr, e.sat || '-', 'rd');
    cell(tr, e.pd > 0 ? fx(e.pd) : '-', 'rn'); cell(tr, e.hr ? fx(e.r) : '-', 'rn'); pc(tr, e.j); cell(tr, String(ws.length), 'rn');
    // rincian: WO yang memakai material ini, dengan rencana & realisasi per WO
    const dt = h('tr', 'rp-det', null, tb), td = h('td', null, null, dt); td.colSpan = 8;
    const wb = table(td, [['No WO'], ['Aktivitas'], ['Tanggal'], ['Rencana', 'rn'], ['Realisasi', 'rn'], ['%', 'rn'], ['Status WO']], 'units');
    ws.forEach(w => {
      const r = h('tr', null, null, wb);
      cell(r, w.no, 'rnm'); cell(r, [...w.acts].join(', '), 'rac'); cell(r, span(w.d0, w.d1));
      cell(r, w.pd > 0 ? fx(w.pd) : '-', 'rn'); cell(r, w.hr ? fx(w.r) : '-', 'rn'); pc(r, judge(w));
      h('span', 'rp-wst ' + (w.closed ? 'c' : 'o'), w.closed ? 'Closed' : 'Open', cell(r, ''));
    });
    toggler(tr, dt, 'Lihat WO yang memakai ' + e.name);
  });
  return d;
}
// gabung per satuan (Map berisi {p, pd, r, hr})
const bySat = (M, satOf) => { const o = new Map(); M.forEach((e, k) => { const sa = satOf(e, k); add2(getM(o, pk(sa), () => Object.assign(z(), { sat: sa })), e); }); return [...o.values()].sort((a, b) => b.pd - a.pd || b.r - a.r).map(e => ({ u: e.sat, e })); };
const add2 = (a, e) => { a.p += e.p; a.pd += e.pd; a.r += e.r; a.hr = a.hr || e.hr; };

export function renderReport(el, R) {
  el.textContent = '';
  const { T, acts } = R, fut = T.fut;
  const head = h('div', 'rp-head', null, el);
  h('div', 'rp-per', period(R.from, R.to), head);
  h('div', 'rp-meta', [R.dept || 'Semua department', T.wo.size + ' WO', acts.length + ' aktivitas', 'dibuat ' + dLong(R.today)].join(' | '), head);
  if (!acts.length) { h('p', 'rp-empty', 'Tidak ada aktivitas Work Order pada rentang tanggal ini. Coba ubah tanggal Dari / Sampai atau department.', el); return; }
  if (T.due) h('p', 'rp-fill' + (T.filled < T.due ? ' warn' : ''), 'Realisasi sudah diisi pada ' + T.filled + ' dari ' + T.due + ' baris rencana yang sudah jatuh tempo (' + Math.round(T.filled / T.due * 100) + '%).' + (T.filled < T.due ? ' Baris yang belum diisi membuat realisasi terlihat kurang.' : ''), el);

  // 1. ringkasan: Area, Labor, Machinery, Material
  let matDlg = null;
  const grid = h('div', 'rp-kg', null, el), per = (e, u) => fut && e.p !== e.pd ? k => h('div', 'rp-kx', 'Rencana seluruh periode: ' + fx(e.p) + ' ' + u, k) : null;
  kbox(grid, 'Area (Ha)', [{ e: T.ha }], '', per(T.ha, 'Ha'));
  kbox(grid, 'Labor (HK)', [{ e: T.hk }], '', per(T.hk, 'HK'));
  kbox(grid, 'Machinery', bySat(T.mac, (e, k) => k), 'Tidak ada rencana / realisasi unit.', T.out.size ? k => h('div', 'rp-kx', 'Output tercatat: ' + [...T.out].map(([u, v]) => fx(v) + ' ' + u).join(', '), k) : null);
  const mats = [...T.mat.values()].map(e => Object.assign(e, { j: judge(e) })).filter(e => e.j.s !== 'none');
  kbox(grid, 'Material', bySat(new Map(mats.map((e, i) => [i, e])), e => e.sat || 'Tanpa satuan'), 'Tidak ada rencana / realisasi material.', mats.length ? k => {
    // rincian per material (rencana, realisasi, %) lewat tombol Detail
    const b = h('button', 'rp-kd', 'Detail', h('div', 'rp-kmf', null, k));
    b.type = 'button'; b.setAttribute('aria-haspopup', 'dialog'); b.onclick = () => (matDlg || (matDlg = matDialog(el, mats))).showModal();
    const cl = h('div', 'rp-kx rp-kc', mats.length + ' jenis material: ', k);
    ['ok', 'less', 'more', 'miss', 'extra', 'pend'].forEach(st => { const n = mats.filter(e => e.j.s === st).length; if (n) chip(st, cl).textContent = n + ' ' + ST[st][0].toLowerCase(); });
  } : null);

  // 2. daftar aktivitas & WO
  let s = section(el, 'Aktivitas dalam periode', 'Klik baris untuk melihat Work Order-nya.');
  let tb = table(s, [['Aktivitas'], ['Tanggal'], ['WO', 'rn'], ['Paddock', 'rn'], ['Luas rencana (Ha)', 'rn'], ['Luas realisasi (Ha)', 'rn'], ['Realisasi diisi', 'rn', 'Baris rencana yang sudah jatuh tempo dan sudah diisi realisasinya'], ['', 'tg']], 'acts');
  acts.forEach(a => {
    const tr = h('tr', null, null, tb);
    cell(tr, a.name, 'rnm'); cell(tr, span(a.d0, a.d1)); cell(tr, String(a.wo.size), 'rn'); cell(tr, String(a.pads.size), 'rn');
    cell(tr, fx(a.ha.p), 'rn'); cell(tr, a.ha.hr ? fx(a.ha.r) : '-', 'rn');
    cell(tr, a.due ? a.filled + '/' + a.due : '-', 'rn' + (a.filled < a.due ? ' rw' : ''));
    const dt = h('tr', 'rp-det', null, tb), td = h('td', null, null, dt); td.colSpan = 8;
    const ul = h('ul', 'rp-wo', null, td);
    [...a.wo.values()].sort((x, y) => x.d0.localeCompare(y.d0) || String(x.no).localeCompare(String(y.no))).forEach(w => {
      const li = h('li', null, null, ul);
      h('b', null, w.no, li);
      h('span', null, span(w.d0, w.d1), li);
      h('span', 'rd', w.dept || '-', li);
      h('span', null, w.pads.length ? w.pads.join(', ') : '(tanpa paddock)', li);
      h('span', 'rp-wst ' + (w.closed ? 'c' : 'o'), w.closed ? 'Closed' : 'Open', li);
    });
    toggler(tr, dt, 'Lihat Work Order ' + a.name);
  });

  // 3. labor
  s = section(el, 'Labor (HK)', 'Rencana = Jumlah HK, realisasi = Jlh Realisasi HK.');
  tb = table(s, [['Aktivitas']].concat(PV(fut)));
  acts.filter(a => a.hk.p > 0 || a.hk.hr).forEach(a => { const tr = h('tr', null, null, tb); cell(tr, a.name, 'rnm'); pvRow(tr, a.hk, fut); });
  { const tr = h('tr', 'tot', null, tb); cell(tr, 'Total', 'rnm'); pvRow(tr, T.hk, fut); }

  // 4. machinery
  s = section(el, 'Machinery', 'Rencana = Est HM/KM/Rit, realisasi = Realisasi HM/KM/Rit, dipisah per satuan. Klik baris untuk rincian per unit.');
  tb = table(s, [['Aktivitas'], ['Satuan']].concat(PV(fut), [['', 'tg']]));
  let anyM = false;
  acts.forEach(a => [...a.mac.values()].sort((x, y) => y.p - x.p).forEach(m => {
    anyM = true;
    const tr = h('tr', null, null, tb);
    cell(tr, a.name, 'rnm'); cell(tr, m.sat); pvRow(tr, m, fut);
    const dt = h('tr', 'rp-det', null, tb), td = h('td', null, null, dt); td.colSpan = 8 + (fut ? 1 : 0);
    const ub = table(td, [['Unit'], ['Implement']].concat(PV(fut)), 'units');
    [...m.units.values()].sort((x, y) => y.p - x.p || x.code.localeCompare(y.code)).forEach(u => {
      const r = h('tr', null, null, ub);
      cell(r, u.code + (u.alt.size ? ' (realisasi: ' + [...u.alt].join(', ') + ')' : '') + (u.x ? ' - di luar rencana' : ''), 'rnm');
      cell(r, u.impl || '-'); pvRow(r, u, fut);
    });
    toggler(tr, dt, 'Rincian unit ' + a.name + ' ' + m.sat);
  }));
  if (!anyM) { const tr = h('tr', null, null, tb), td = cell(tr, 'Tidak ada rencana / realisasi unit pada periode ini.', 'rem'); td.colSpan = 8 + (fut ? 1 : 0); }

  // 5. material
  s = section(el, 'Material', 'Rencana = Total Kebutuhan, realisasi = Realisasi. Material pengganti dicatat atas nama material yang dipakai.');
  tb = table(s, [['Material'], ['Satuan']].concat(PV(fut), [['Dipakai di']]));
  mats.sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })).forEach(m => {
    const tr = h('tr', null, null, tb);
    cell(tr, m.name, 'rnm'); cell(tr, m.sat || '-'); pvRow(tr, m, fut); cell(tr, [...m.acts].join(', '), 'rac');
  });
  if (!mats.length) { const tr = h('tr', null, null, tb), td = cell(tr, 'Tidak ada rencana / realisasi material pada periode ini.', 'rem'); td.colSpan = 8 + (fut ? 1 : 0); }
  if (R.oh) renderOh(el, R.oh);
  h('p', 'rp-foot', 'Sesuai = selisih paling banyak ' + TOL + '% dari rencana s/d hari ini. Belum diisi = rencana sudah jatuh tempo tetapi realisasinya kosong. Belum jatuh tempo = semua rencananya setelah hari ini.', el);
}

// 6. alokasi overhead (Upkeep)
function renderOh(el, H) {
  const s = section(el, 'Alokasi Overhead (Upkeep)', 'HK dan HM/KM/Rit realisasi di Lokasi Overhead dibagi ke paddock sebanding luas realisasi (Close) Upkeep di hari dan PT yang sama. Angka ini sudah termasuk di Labor dan Machinery di atas; bagian ini hanya menunjukkan pembebanannya ke paddock.');
  const pt = H.multiPt ? [['PT']] : [], sat = H.sats.map(x => [x, 'rn']), mv = (m, x) => m[x] ? fx(m[x]) : '-';
  const sum = (L, f) => L.reduce((a, x) => a + f(x), 0);
  let tb = table(s, [['Lokasi overhead']].concat(pt, [['Hari', 'rn', 'Jumlah hari ada kegiatan'], ['HK', 'rn']], sat), 'oh');
  H.locs.forEach(l => { const tr = h('tr', null, null, tb); cell(tr, l.name, 'rnm'); if (H.multiPt) cell(tr, l.pt || '-'); cell(tr, String(l.days.size), 'rn'); cell(tr, fx(l.hk), 'rn'); H.sats.forEach(x => cell(tr, mv(l.mac, x), 'rn')); });
  { const tr = h('tr', 'tot', null, tb); cell(tr, 'Total', 'rnm'); if (H.multiPt) cell(tr, ''); cell(tr, '', 'rn'); cell(tr, fx(sum(H.locs, l => l.hk)), 'rn'); H.sats.forEach(x => cell(tr, fx(sum(H.locs, l => l.mac[x] || 0)), 'rn')); }
  h('h4', 'rp-h4', 'Dibagi ke paddock', s);
  if (!H.pads.length) h('p', 'rp-sub', 'Belum ada yang bisa dibagi: tidak ada luas realisasi Upkeep di hari-hari tersebut.', s);
  else {
    tb = table(s, [['Paddock']].concat(pt, [['Luas realisasi (Ha)', 'rn', 'Luas realisasi (Close) Upkeep pada hari-hari yang ada kegiatan overhead; dasar pembagian'], ['Bagian HK', 'rn']], H.sats.map(x => ['Bagian ' + x, 'rn']), [['', 'tg']]), 'oh');
    H.pads.forEach(p => {
      const tr = h('tr', null, null, tb); cell(tr, p.name, 'rnm'); if (H.multiPt) cell(tr, p.pt || '-');
      cell(tr, fx(p.ha), 'rn'); cell(tr, fx(p.hk), 'rn'); H.sats.forEach(x => cell(tr, mv(p.mac, x), 'rn'));
      const dt = h('tr', 'rp-det', null, tb), td = h('td', null, null, dt); td.colSpan = 3 + pt.length + H.sats.length;
      const db = table(td, [['Tanggal'], ['Luas paddock (Ha)', 'rn'], ['Luas semua paddock (Ha)', 'rn'], ['Porsi', 'rn'], ['Bagian HK', 'rn']].concat(H.sats.map(x => ['Bagian ' + x, 'rn'])), 'units');
      p.det.forEach(d => { const r = h('tr', null, null, db); cell(r, dLong(d.date)); cell(r, fx(d.ha), 'rn'); cell(r, fx(d.all), 'rn'); cell(r, Math.round(d.f * 1000) / 10 + '%', 'rn'); cell(r, fx(d.hk), 'rn'); H.sats.forEach(x => cell(r, mv(d.mac, x), 'rn')); });
      toggler(tr, dt, 'Rincian per hari ' + p.name);
    });
    const tr = h('tr', 'tot', null, tb); cell(tr, 'Total', 'rnm'); if (H.multiPt) cell(tr, '');
    cell(tr, fx(sum(H.pads, p => p.ha)), 'rn'); cell(tr, fx(H.tot.hk), 'rn'); H.sats.forEach(x => cell(tr, fx(H.tot.mac[x] || 0), 'rn')); cell(tr, '');
  }
  if (H.un.length) {
    const hk = sum(H.un, e => e.hk), m = {}; H.un.forEach(e => addM(m, e.mac));
    h('p', 'rp-fill warn', 'Belum teralokasi: ' + [fx(hk) + ' HK'].concat(Object.entries(m).map(([x, v]) => fx(v) + ' ' + x)).join(', ') + ' pada ' + H.un.map(e => dShort(e.date) + (H.multiPt && e.pt ? ' (' + e.pt + ')' : '')).join(', ') + ', karena tidak ada luas realisasi Upkeep di hari itu.', s);
  }
}
