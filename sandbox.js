/* sandbox.js - Sandbox (admin): tempat percobaan input realisasi berdasarkan BKM & timesheet.
 * Tahap sekarang (tanpa menyimpan apa pun):
 *   1. pilih WO (pemilihnya di wo.js),
 *   2. tampilkan rencana unit dari WO itu: tanggal, shift, pekerjaan, paddock, unit, implement, jumlah unit, rencana HM/KM/Rit,
 *      plus ringkasan per unit;
 *   3. upload timesheet admin (.xlsx) - hanya baris yang kolom CoA-nya terisi;
 *   4. cocokkan timesheet dengan rencana WO berdasarkan TANGGAL + KODE UNIT, tampil berdampingan dengan kolom
 *      U Jumlah, V UOM, W Hasil, X Satuan dari timesheet (+ jam & keterangan sebagai konteks).
 * Input: dokumen hasil xlDoc() (wo.js). Nama pekerjaan tanpa kode aktivitas. Timesheet terakhir tetap dipakai saat ganti WO. */
import { num, has, okIso, clean } from './util.js?v=22';
import { readSheet } from './xlsx-read.js?v=2';

const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }), fx = x => NF.format(Math.round((x || 0) * 100) / 100);
const DAY = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const dTxt = iso => { if (!okIso(iso)) return '-'; const [y, m, d] = iso.split('-').map(Number); return DAY[new Date(y, m - 1, d).getDay()] + ', ' + d + ' ' + MON[m - 1] + ' ' + y; };

function h(tag, cls, text, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function table(parent, cols) {
  const w = h('div', 'rp-tw', null, parent), t = h('table', 'rp-t sb-t', null, w), tr = h('tr', null, null, h('thead', null, null, t));
  cols.forEach(c => h('th', c[1] || '', c[0], tr));
  return { t, tb: h('tbody', null, null, t) };
}

/* rencana unit per baris operasi (baris tanpa rencana unit dilewati) */
export function unitPlan(X) {
  const out = [];
  (X.rows || []).forEach((r, i) => {
    const us = (r.units || []).filter(u => !u.x && (has(u.code) || has(u.impl) || num(u.est) > 0 || num(u.jlh) > 0));
    if (!us.length) return;
    out.push({
      i, date: okIso(r.date) ? r.date : okIso(X.start) ? X.start : '', shift: String(r.shift || '').trim(),
      job: clean(r.desc) || '-', pad: String(r.paddock || '').trim() || '-',
      units: us.map(u => ({ code: String(u.code || '').trim() || '-', impl: String(u.impl || '').trim() || '-', jlh: num(u.jlh), est: num(u.est), sat: u.estu || 'HM' })),
    });
  });
  return out.sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || (a.shift || '9').localeCompare(b.shift || '9') || a.i - b.i);
}

export function renderSandbox(el, X) {
  el.textContent = '';
  const tail = () => {                                   // bagian 3 & 4 (digambar ulang setelah upload timesheet)
    up.textContent = ''; cmp.textContent = '';
    renderUpload(up, X, tail); renderCompare(cmp, X);
  };
  let up, cmp;
  // info WO
  const info = h('div', 'sb-info', null, el);
  const kv = (k, v) => { const d = h('div', null, null, info); h('span', null, k, d); h('b', null, v || '-', d); };
  const jobs = [...new Set((X.rows || []).map(r => clean(r.desc)).filter(Boolean))];
  kv('No WO', X.no); kv('Department', X.dept); kv('Status', X.closed ? 'Closed' : 'Open');
  kv('Pekerjaan', jobs.join(', ')); kv('Mandor Shift 1', X.m1); kv('Mandor Shift 2', X.m2);
  kv('Forecast', okIso(X.start) ? dTxt(X.start) + (okIso(X.end) && X.end !== X.start ? '  s/d  ' + dTxt(X.end) : '') : '-');

  const P = unitPlan(X);
  const sec = h('section', 'rp-sec', null, el);
  h('h3', null, '2. Rencana unit & HM', sec);
  const fin = () => { up = h('section', 'rp-sec', null, el); cmp = h('section', 'rp-sec', null, el); tail(); };
  if (!P.length) { h('p', 'rp-empty', 'WO ini belum punya rencana unit (kolom Kode Unit / Est HM masih kosong).', sec); fin(); return; }
  h('p', 'rp-sub', P.reduce((n, r) => n + r.units.length, 0) + ' rencana unit di ' + new Set(P.map(r => r.date)).size + ' tanggal. Diurutkan per tanggal lalu shift.', sec);

  const { tb } = table(sec, [['Tanggal'], ['Shift', 'sb-c'], ['Pekerjaan'], ['Paddock'], ['Kode Unit'], ['Implement'], ['Jlh Unit', 'rn'], ['Rencana', 'rn'], ['Satuan', 'sb-c']]);
  const tot = new Map();
  let prevDate = null;
  P.forEach(r => {
    r.units.forEach((u, k) => {
      const tr = h('tr', k === r.units.length - 1 ? 'sb-last' : '', null, tb);
      if (!k) {
        const span = n => { n.rowSpan = r.units.length; return n; };
        const dc = span(h('td', 'sb-d', r.date === prevDate ? '' : dTxt(r.date), tr));
        if (r.date !== prevDate) dc.classList.add('sb-new');
        span(h('td', 'sb-c', r.shift ? 'Shift ' + r.shift : '-', tr));
        span(h('td', 'rnm', r.job, tr));
        span(h('td', null, r.pad, tr));
        if (r.date !== prevDate) tr.classList.add('sb-day');
        prevDate = r.date;
      }
      h('td', 'sb-u', u.code, tr); h('td', null, u.impl, tr);
      h('td', 'rn', u.jlh ? fx(u.jlh) : '-', tr); h('td', 'rn', u.est ? fx(u.est) : '-', tr); h('td', 'sb-c', u.sat, tr);
      tot.set(u.sat, (tot.get(u.sat) || 0) + u.est);
    });
  });
  const tf = h('tfoot', null, null, tb.parentNode);
  [...tot].forEach(([sat, v], i) => {
    const tr = h('tr', 'tot', null, tf), c = h('td', 'rnm', i ? '' : 'Total rencana', tr); c.colSpan = 7;
    h('td', 'rn', fx(v), tr); h('td', 'sb-c', sat, tr);
  });

  // ringkasan per unit
  const sec2 = h('section', 'rp-sec', null, el);
  h('h3', null, 'Ringkasan per unit', sec2);
  h('p', 'rp-sub', 'Total rencana tiap unit di WO ini, untuk dicocokkan dengan timesheet.', sec2);
  const U = new Map();
  P.forEach(r => r.units.forEach(u => {
    const k = u.code + '|' + u.impl + '|' + u.sat;
    let e = U.get(k); if (!e) U.set(k, e = { ...u, est: 0, days: new Set(), shifts: new Set() });
    e.est += u.est; e.days.add(r.date); if (r.shift) e.shifts.add(r.shift);
  }));
  const s2 = table(sec2, [['Kode Unit'], ['Implement'], ['Shift', 'sb-c'], ['Hari kerja', 'rn'], ['Total rencana', 'rn'], ['Satuan', 'sb-c']]);
  [...U.values()].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }) || a.impl.localeCompare(b.impl)).forEach(e => {
    const tr = h('tr', null, null, s2.tb);
    h('td', 'sb-u', e.code, tr); h('td', null, e.impl, tr); h('td', 'sb-c', [...e.shifts].sort().join(', ') || '-', tr);
    h('td', 'rn', String([...e.days].filter(Boolean).length), tr); h('td', 'rn', fx(e.est), tr); h('td', 'sb-c', e.sat, tr);
  });
  fin();
}

/* ---------- 3. timesheet ---------- */
let TS = null;                                          // {name, rows, stat, cols} - timesheet terakhir yang diupload
const key = v => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, '');
export const unitKey = v => String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '');
// kolom dicari dari judulnya (2 baris judul: baris bawah diutamakan); bila judul tidak ketemu, pakai letak kolom template timesheet
const COLS = { date: ['tanggal'], shift: ['shift'], opr: ['namaoperator'], unit: ['kodeunit'], pad: ['paddock'], jam1: ['jamawal'], jam2: ['jamakhir'],
  qty: ['jumlah'], uom: ['uom'], hasil: ['hasil'], sat: ['satuan'], ket: ['keteranganpekerjaan'], op: ['operation'], coa: ['coa'] };
const LETTER = { date: 'A', opr: 'E', shift: 'G', unit: 'H', pad: 'M', jam1: 'N', jam2: 'O', qty: 'U', uom: 'V', hasil: 'W', sat: 'X', ket: 'AD', op: 'AI', coa: 'AJ' };
const colNo = L => [...L].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export const colName = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
const MONTH = { jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, mar: 3, maret: 3, march: 3, apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7, agu: 8, agt: 8, agustus: 8, aug: 8, august: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, november: 11, des: 12, desember: 12, dec: 12, december: 12 };
const p2 = n => String(n).padStart(2, '0');
export function toIso(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
  const t = String(v == null ? '' : v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t); if (m) return m[1] + '-' + p2(m[2]) + '-' + p2(m[3]);
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(t); if (m) return m[3] + '-' + p2(m[2]) + '-' + p2(m[1]);          // 23/11/2026 (hari/bulan/tahun)
  m = /(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{4})/.exec(t);                                                            // Senin, 23 November 2026
  if (m && MONTH[m[2].toLowerCase()]) return m[3] + '-' + p2(MONTH[m[2].toLowerCase()]) + '-' + p2(m[1]);
  return '';
}
export function toJam(v) {
  if (typeof v === 'number' && v >= 0 && v < 2) { const n = Math.round((v % 1) * 1440); return p2(Math.floor(n / 60) % 24) + ':' + p2(n % 60); }
  const m = /(\d{1,2})[:.](\d{2})/.exec(String(v == null ? '' : v)); return m ? p2(m[1]) + ':' + m[2] : '';
}
export function parseTimesheet(rows) {
  const hi = rows.slice(0, 15).findIndex(r => r.some(v => key(v) === 'kodeunit'));
  if (hi < 0) throw new Error('Judul kolom "Kode Unit" tidak ditemukan. Pastikan file ini timesheet unit.');
  const h1 = rows[hi], h2 = rows[hi + 1] || [], all = Object.values(COLS).flat();
  const two = h2.some(v => all.includes(key(v)));
  const names = []; for (let c = 0; c < Math.max(h1.length, h2.length); c++) names[c] = (two && key(h2[c])) || key(h1[c]);
  const cols = {}, guessed = [];
  Object.entries(COLS).forEach(([k, al]) => { let i = names.findIndex(n => al.includes(n)); if (i < 0) { i = colNo(LETTER[k]); guessed.push(k); } cols[k] = i; });
  const stat = { all: 0, coa: 0, bad: 0 }, out = [];
  rows.slice(hi + (two ? 2 : 1)).forEach(r => {
    const g = k => r[cols[k]];
    if (!has(g('unit')) && !has(g('date'))) return;
    stat.all++;
    if (!has(g('coa'))) return;
    stat.coa++;
    const date = toIso(g('date')), unit = String(g('unit') || '').trim();
    if (!date || !unit) { stat.bad++; return; }
    out.push({ r: r.r, date, unit, uk: unitKey(unit), shift: String(g('shift') || '').trim(), opr: String(g('opr') || '').trim(), pad: String(g('pad') || '').trim(),
      jam1: toJam(g('jam1')), jam2: toJam(g('jam2')), qty: num(g('qty')), hasQty: has(g('qty')) && String(g('qty')).trim() !== '-', uom: String(g('uom') || '').trim(),
      hasil: num(g('hasil')), hasHasil: has(g('hasil')), sat: String(g('sat') || '').trim(), ket: String(g('ket') || '').trim(), op: String(g('op') || '').trim(), coa: String(g('coa')).trim() });
  });
  return { rows: out, stat, cols, guessed };
}

/* ---------- 4. cocokkan rencana WO vs timesheet (tanggal + kode unit) ---------- */
export function matchTimesheet(X, ts) {
  const P = unitPlan(X), G = new Map(), units = new Set();
  const grp = (date, uk, unit) => { const k = date + '|' + uk; let g = G.get(k); if (!g) G.set(k, g = { date, unit, uk, plan: [], ts: [] }); return g; };
  P.forEach(r => r.units.forEach(u => { if (u.code === '-') return; const uk = unitKey(u.code); units.add(uk); grp(r.date, uk, u.code).plan.push({ shift: r.shift, est: u.est, sat: u.sat, impl: u.impl }); }));
  const from = okIso(X.start) ? X.start : '', to = okIso(X.end) ? X.end : from;
  (ts || []).forEach(t => {
    const g = G.get(t.date + '|' + t.uk);
    if (g) g.ts.push(t);
    else if (units.has(t.uk) && from && t.date >= from && t.date <= to) grp(t.date, t.uk, t.unit).ts.push(t);      // unit WO dipakai di tanggal tanpa rencana
  });
  const groups = [...G.values()].sort((a, b) => a.date.localeCompare(b.date) || a.unit.localeCompare(b.unit, undefined, { numeric: true }));
  groups.forEach(g => {
    g.ts.sort((a, b) => (a.jam1 || '99').localeCompare(b.jam1 || '99') || a.r - b.r);
    const sum = (arr, kv, ku) => { const m = new Map(); arr.forEach(x => { const u = x[ku] || '-'; m.set(u, (m.get(u) || 0) + x[kv]); }); return m; };
    g.pSum = sum(g.plan, 'est', 'sat'); g.qSum = sum(g.ts.filter(t => t.hasQty), 'qty', 'uom'); g.hSum = sum(g.ts.filter(t => t.hasHasil), 'hasil', 'sat');
    if (!g.plan.length) g.st = 'extra';
    else if (!g.ts.length) g.st = 'none';
    else {
      const [sat, p] = [...g.pSum][0], q = [...g.qSum].find(([u]) => key(u) === key(sat));
      if (!q) g.st = 'uom';
      else { const d = p > 0 ? (q[1] - p) / p * 100 : 0; g.st = p <= 0 ? 'ok' : Math.abs(d) <= 5 ? 'ok' : d < 0 ? 'less' : 'more'; g.pc = p > 0 ? q[1] / p * 100 : null; }
    }
  });
  return groups;
}
const GST = { ok: ['Sesuai', 'ok'], less: ['Kurang', 'less'], more: ['Lebih', 'more'], none: ['Tidak ada di timesheet', 'miss'], extra: ['Tidak ada di rencana', 'extra'], uom: ['Satuan beda', 'pend'] };
const sums = m => [...m].map(([u, v]) => fx(v) + ' ' + u).join(' + ') || '-';

function renderUpload(sec, X, redraw) {
  h('h3', null, '3. Upload timesheet', sec);
  h('p', 'rp-sub', 'File Excel (.xlsx) timesheet dari admin. Hanya baris yang kolom CoA-nya terisi yang dipakai. File tetap dipakai saat Anda ganti WO.', sec);
  const bar = h('div', 'sb-up', null, sec), lab = h('label', 'flt-xl sb-file', null, bar), inp = h('input', null, null, lab);
  inp.type = 'file'; inp.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; inp.id = 'sbFile';
  h('span', 'lb', TS ? 'Ganti file timesheet' : 'Pilih file timesheet', lab);
  const st = h('span', 'sb-fst', null, bar);
  if (TS) {
    st.textContent = TS.name + ': ' + TS.stat.all + ' baris data, ' + TS.stat.coa + ' ber-CoA' + (TS.stat.bad ? ', ' + TS.stat.bad + ' tanpa tanggal/unit yang terbaca' : '') + '.';
    const used = ['date', 'unit', 'jam1', 'qty', 'uom', 'hasil', 'sat', 'coa'].map(k => ({ date: 'Tanggal', unit: 'Kode Unit', jam1: 'Jam Awal', qty: 'Jumlah', uom: 'UOM', hasil: 'Hasil', sat: 'Satuan', coa: 'CoA' }[k] + ' ' + colName(TS.cols[k]) + (TS.guessed.includes(k) ? '*' : '')));
    h('p', 'sb-cols', 'Kolom terbaca: ' + used.join(', ') + (TS.guessed.length ? '. * = judul tidak ditemukan, memakai letak kolom template.' : '.'), sec);
  }
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    st.textContent = 'Membaca ' + f.name + '...'; st.classList.remove('err');
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('Gunakan file .xlsx (Excel). File .xls lama: buka di Excel lalu Simpan Sebagai .xlsx.');
      const res = parseTimesheet(await readSheet(await f.arrayBuffer()));
      TS = { name: f.name, ...res };
      redraw();
    } catch (e) { st.textContent = 'Gagal membaca file: ' + e.message; st.classList.add('err'); }
  };
}

function renderCompare(sec, X) {
  h('h3', null, '4. Rencana WO vs Timesheet', sec);
  if (!TS) { h('p', 'rp-empty', 'Upload timesheet dulu untuk melihat kecocokannya dengan WO ini.', sec); return; }
  const G = matchTimesheet(X, TS.rows), n = s => G.filter(g => g.st === s).length;
  const hit = G.reduce((a, g) => a + g.ts.length, 0);
  h('p', 'rp-sub', 'Dicocokkan berdasarkan tanggal + kode unit. ' + hit + ' baris timesheet cocok dengan unit WO ini.', sec);
  const chips = h('div', 'rp-kc sb-chips', null, sec);
  ['ok', 'less', 'more', 'uom', 'none', 'extra'].forEach(s => { const c = n(s); if (c) h('span', 'rp-st ' + GST[s][1], c + ' ' + GST[s][0].toLowerCase(), chips); });
  if (!G.length) { h('p', 'rp-empty', 'WO ini belum punya rencana unit untuk dicocokkan.', sec); return; }
  const w = h('div', 'rp-tw', null, sec), t = h('table', 'rp-t sb-t sb-cmp', null, w), th = h('thead', null, null, t);
  const r1 = h('tr', null, null, th), r2 = h('tr', null, null, th);
  const g1 = h('th', 'sb-gw', 'Rencana WO', r1); g1.colSpan = 5;
  const g2 = h('th', 'sb-gt', 'Timesheet', r1); g2.colSpan = 8;
  [['Tanggal'], ['Kode Unit'], ['Shift', 'sb-c'], ['Rencana', 'rn'], ['Cek', 'sb-c'], ['Baris', 'rn'], ['Jam', 'sb-c'], ['Paddock'], ['Keterangan'], ['Jumlah (U)', 'rn'], ['UOM (V)', 'sb-c'], ['Hasil (W)', 'rn'], ['Satuan (X)', 'sb-c']]
    .forEach(c => h('th', (c[1] || '') + (r2.children.length === 5 ? ' sb-split' : ''), c[0], r2));
  const tb = h('tbody', null, null, t);
  G.forEach(g => {
    const rs = g.ts.length ? g.ts.length + (g.ts.length > 1 ? 1 : 0) : 1;
    const left = tr => {
      const c = (txt, cls) => { const e = h('td', cls, txt, tr); e.rowSpan = rs; return e; };
      c(dTxt(g.date), 'sb-d'); c(g.unit, 'sb-u'); c([...new Set(g.plan.map(p => p.shift).filter(Boolean))].join(', ') || '-', 'sb-c');
      c(g.plan.length ? sums(g.pSum) : '-', 'rn');
      const ck = c(null, 'sb-c'); h('span', 'rp-st ' + GST[g.st][1], GST[g.st][0] + (g.pc != null && g.st !== 'ok' ? ' (' + Math.round(g.pc) + '%)' : ''), ck);
    };
    if (!g.ts.length) { const tr = h('tr', 'sb-day', null, tb); left(tr); const e = h('td', 'sb-split sb-no', 'Tidak ada baris timesheet ber-CoA untuk unit ini di tanggal ini.', tr); e.colSpan = 8; return; }
    g.ts.forEach((x, i) => {
      const tr = h('tr', i ? '' : 'sb-day', null, tb);
      if (!i) left(tr);
      h('td', 'rn sb-split sb-dim', String(x.r), tr);
      h('td', 'sb-c', x.jam1 || x.jam2 ? (x.jam1 || '?') + ' - ' + (x.jam2 || '?') : '-', tr);
      h('td', null, x.pad || '-', tr);
      const k = h('td', 'sb-ket', x.ket || x.op || '-', tr); k.title = [x.ket, x.op, x.opr && 'Operator: ' + x.opr, 'CoA ' + x.coa].filter(Boolean).join('\n');
      h('td', 'rn', x.hasQty ? fx(x.qty) : '-', tr); h('td', 'sb-c', x.uom || '-', tr);
      h('td', 'rn', x.hasHasil ? fx(x.hasil) : '-', tr); h('td', 'sb-c', x.sat || '-', tr);
    });
    if (g.ts.length > 1) {
      const tr = h('tr', 'sb-sub', null, tb), a = h('td', 'sb-split', 'Total ' + g.ts.length + ' baris', tr); a.colSpan = 4;
      h('td', 'rn', [...g.qSum].map(([, v]) => fx(v)).join(' + ') || '-', tr); h('td', 'sb-c', [...g.qSum].map(([u]) => u).join(' + ') || '-', tr);
      h('td', 'rn', [...g.hSum].map(([, v]) => fx(v)).join(' + ') || '-', tr); h('td', 'sb-c', [...g.hSum].map(([u]) => u).join(' + ') || '-', tr);
    }
  });
}
