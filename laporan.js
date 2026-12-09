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
        };
        if (!m.x && (has(m.mat) || num(m.keb) > 0)) put(String(m.mat || '').trim() || '(material)', m.sat || '', num(m.keb), 0, false, false);
        if (has(m.real)) put(matAct(m) || '(material)', satAct(m), 0, num(m.real), true, !!m.x);
      });
    });
  });
  const acts = [...A.values()].sort((x, y) => y.hk.p - x.hk.p || y.ha.p - x.ha.p || x.name.localeCompare(y.name));
  return { from, to, today, dept, T, acts };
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

function kpi(grid, title, unit, e, extra) {
  const k = h('div', 'rp-k', null, grid), j = judge(e);
  h('div', 'rp-kt', title, k);
  const big = h('div', 'rp-kb', null, k);
  h('b', null, j.pc != null ? Math.round(j.pc) + '%' : '-', big);
  chip(j.s, big);
  h('div', 'rp-kl', (e.hr ? fx(e.r) : '-') + ' dari ' + fx(e.pd) + ' ' + unit + ' rencana s/d hari ini', k);
  if (j.pc != null) meter(k, j.pc, ST[j.s][1]);
  if (extra) extra(k);
  return k;
}

export function renderReport(el, R) {
  el.textContent = '';
  const { T, acts } = R, fut = T.fut;
  const head = h('div', 'rp-head', null, el);
  h('div', 'rp-per', period(R.from, R.to), head);
  h('div', 'rp-meta', [R.dept || 'Semua department', T.wo.size + ' WO', acts.length + ' aktivitas', 'dibuat ' + dLong(R.today)].join(' | '), head);
  if (!acts.length) { h('p', 'rp-empty', 'Tidak ada aktivitas Work Order pada rentang tanggal ini. Coba ubah tanggal Dari / Sampai atau department.', el); return; }
  if (T.due) h('p', 'rp-fill' + (T.filled < T.due ? ' warn' : ''), 'Realisasi sudah diisi pada ' + T.filled + ' dari ' + T.due + ' baris rencana yang sudah jatuh tempo (' + Math.round(T.filled / T.due * 100) + '%).' + (T.filled < T.due ? ' Baris yang belum diisi membuat realisasi terlihat kurang.' : ''), el);

  // 1. ringkasan
  const grid = h('div', 'rp-kg', null, el);
  kpi(grid, 'Labor', 'HK', T.hk, k => { if (fut) h('div', 'rp-kx', 'Rencana periode: ' + fx(T.hk.p) + ' HK', k); });
  const km = h('div', 'rp-k', null, grid);
  h('div', 'rp-kt', 'Machinery', km);
  if (!T.mac.size) h('div', 'rp-kl', 'Tidak ada rencana / realisasi unit.', km);
  [...T.mac.entries()].sort((a, b) => b[1].p - a[1].p).forEach(([sat, e]) => {
    const j = judge(e), ln = h('div', 'rp-kr', null, km);
    h('span', 'u', sat, ln); h('span', 'v', (e.hr ? fx(e.r) : '-') + ' / ' + fx(e.pd), ln);
    meter(ln, j.pc, ST[j.s][1]); h('b', null, j.pc != null ? Math.round(j.pc) + '%' : '-', ln);
  });
  if (T.out.size) h('div', 'rp-kx', 'Output tercatat: ' + [...T.out].map(([u, v]) => fx(v) + ' ' + u).join(', '), km);
  const kt = h('div', 'rp-k', null, grid);
  h('div', 'rp-kt', 'Material', kt);
  const mats = [...T.mat.values()].map(e => Object.assign(e, { j: judge(e) })).filter(e => e.j.s !== 'none');
  const cnt = s => mats.filter(e => e.j.s === s).length;
  const kb = h('div', 'rp-kb', null, kt); h('b', null, String(mats.length), kb); kb.append(' jenis material');
  const cl = h('div', 'rp-kc', null, kt);
  ['ok', 'less', 'more', 'miss', 'extra', 'pend'].forEach(s => { const n = cnt(s); if (n) { const c = chip(s, cl); c.textContent = n + ' ' + ST[s][0].toLowerCase(); } });
  if (!mats.length) h('div', 'rp-kl', 'Tidak ada rencana / realisasi material.', kt);
  const ha = judge(T.ha);
  h('p', 'rp-note', 'Luas dikerjakan: ' + (T.ha.hr ? fx(T.ha.r) : '-') + ' dari ' + fx(T.ha.pd) + ' Ha rencana s/d hari ini' + (ha.pc != null ? ' (' + Math.round(ha.pc) + '%)' : '') + (fut ? ', rencana periode ' + fx(T.ha.p) + ' Ha.' : '.'), el);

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
  h('p', 'rp-foot', 'Sesuai = selisih paling banyak ' + TOL + '% dari rencana s/d hari ini. Belum diisi = rencana sudah jatuh tempo tetapi realisasinya kosong. Belum jatuh tempo = semua rencananya setelah hari ini.', el);
}
