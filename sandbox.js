/* sandbox.js - Sandbox (admin): tempat percobaan input realisasi berdasarkan BKM & timesheet.
 * Tahap sekarang (tanpa menyimpan apa pun):
 *   1. pilih WO (pemilihnya di wo.js),
 *   2. tampilkan rencana unit dari WO itu: tanggal, shift, pekerjaan, paddock, unit, implement, jumlah unit, rencana HM/KM/Rit,
 *      plus ringkasan per unit;
 *   3. upload timesheet admin (.xlsx) - hanya baris yang kolom CoA-nya terisi;
 *   4. cocokkan timesheet dengan rencana WO berdasarkan TANGGAL + KODE UNIT, tampil berdampingan dengan kolom
 *      U Jumlah, V UOM, W Hasil, X Satuan dari timesheet (+ jam & keterangan sebagai konteks); tiap baris timesheet
 *      bisa diarahkan ("Masuk ke") ke baris unit WO tertentu / unit di luar rencana / tidak dipakai;
 *   5. SALINAN WO (trial): salinan rencana WO tanpa realisasi, realisasi unit diisi dari timesheet lalu bisa diedit.
 *      Salinan hanya disimpan di browser ini (localStorage "sbxCopy:<id WO>") - TIDAK tersambung ke WO asli / Firestore.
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
    const us = (r.units || []).map((u, j) => ({ ...u, j })).filter(u => !u.x && (has(u.code) || has(u.impl) || num(u.est) > 0 || num(u.jlh) > 0));
    if (!us.length) return;
    out.push({
      i, date: okIso(r.date) ? r.date : okIso(X.start) ? X.start : '', shift: String(r.shift || '').trim(),
      job: clean(r.desc) || '-', pad: String(r.paddock || '').trim() || '-',
      units: us.map(u => ({ j: u.j, code: String(u.code || '').trim() || '-', impl: String(u.impl || '').trim() || '-', jlh: num(u.jlh), est: num(u.est), sat: u.estu || 'HM' })),
    });
  });
  return out.sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || (a.shift || '9').localeCompare(b.shift || '9') || a.i - b.i);
}

export function renderSandbox(el, X) {
  el.textContent = '';
  const tail = () => {                                   // bagian 3-5 (digambar ulang setelah upload timesheet / ubah salinan)
    up.textContent = ''; cmp.textContent = ''; cp.textContent = '';
    renderUpload(up, X, tail); renderCompare(cmp, X); renderCopy(cp, X, tail);
  };
  let up, cmp, cp;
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
  const fin = () => { up = h('section', 'rp-sec', null, el); cmp = h('section', 'rp-sec', null, el); cp = h('section', 'rp-sec sb-copy', null, el); tail(); };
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
  P.forEach(r => r.units.forEach(u => { if (u.code === '-') return; const uk = unitKey(u.code); units.add(uk); grp(r.date, uk, u.code).plan.push({ i: r.i, j: u.j, shift: r.shift, est: u.est, sat: u.sat, impl: u.impl, job: r.job }); }));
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
      TS = { name: f.name, ...res, alloc: new Map() };
      redraw();
    } catch (e) { st.textContent = 'Gagal membaca file: ' + e.message; st.classList.add('err'); }
  };
}

function renderCompare(sec, X) {
  h('h3', null, '4. Rencana WO vs Timesheet', sec);
  if (!TS) { h('p', 'rp-empty', 'Upload timesheet dulu untuk melihat kecocokannya dengan WO ini.', sec); return; }
  const G = matchTimesheet(X, TS.rows), n = s => G.filter(g => g.st === s).length;
  const hit = G.reduce((a, g) => a + g.ts.length, 0);
  h('p', 'rp-sub', 'Dicocokkan berdasarkan tanggal + kode unit. ' + hit + ' baris timesheet cocok dengan unit WO ini. Kolom "Masuk ke" menentukan baris itu diisikan ke mana di salinan WO (bagian 5); shift awal ditebak dari Jam Awal: 04:00-15:59 = Shift 1, selain itu Shift 2.', sec);
  const chips = h('div', 'rp-kc sb-chips', null, sec);
  ['ok', 'less', 'more', 'uom', 'none', 'extra'].forEach(s => { const c = n(s); if (c) h('span', 'rp-st ' + GST[s][1], c + ' ' + GST[s][0].toLowerCase(), chips); });
  if (!G.length) { h('p', 'rp-empty', 'WO ini belum punya rencana unit untuk dicocokkan.', sec); return; }
  const w = h('div', 'rp-tw', null, sec), t = h('table', 'rp-t sb-t sb-cmp', null, w), th = h('thead', null, null, t);
  const r1 = h('tr', null, null, th), r2 = h('tr', null, null, th);
  const g1 = h('th', 'sb-gw', 'Rencana WO', r1); g1.colSpan = 5;
  const g2 = h('th', 'sb-gt', 'Timesheet', r1); g2.colSpan = 9;
  [['Tanggal'], ['Kode Unit'], ['Shift', 'sb-c'], ['Rencana', 'rn'], ['Cek', 'sb-c'], ['Baris', 'rn'], ['Jam', 'sb-c'], ['Paddock'], ['Keterangan'], ['Jumlah (U)', 'rn'], ['UOM (V)', 'sb-c'], ['Hasil (W)', 'rn'], ['Satuan (X)', 'sb-c'], ['Masuk ke (salinan)', 'sb-to']]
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
    if (!g.ts.length) { const tr = h('tr', 'sb-day', null, tb); left(tr); const e = h('td', 'sb-split sb-no', 'Tidak ada baris timesheet ber-CoA untuk unit ini di tanggal ini.', tr); e.colSpan = 9; return; }
    g.ts.forEach((x, i) => {
      const tr = h('tr', i ? '' : 'sb-day', null, tb);
      if (!i) left(tr);
      h('td', 'rn sb-split sb-dim', String(x.r), tr);
      h('td', 'sb-c', x.jam1 || x.jam2 ? (x.jam1 || '?') + ' - ' + (x.jam2 || '?') : '-', tr);
      h('td', null, x.pad || '-', tr);
      const k = h('td', 'sb-ket', x.ket || x.op || '-', tr); k.title = [x.ket, x.op, x.opr && 'Operator: ' + x.opr, 'CoA ' + x.coa].filter(Boolean).join('\n');
      h('td', 'rn', x.hasQty ? fx(x.qty) : '-', tr); h('td', 'sb-c', x.uom || '-', tr);
      h('td', 'rn', x.hasHasil ? fx(x.hasil) : '-', tr); h('td', 'sb-c', x.sat || '-', tr);
      const sel = h('select', 'sb-sel', null, h('td', 'sb-to', null, tr)); sel.setAttribute('aria-label', 'Baris ' + x.r + ' masuk ke');
      targetsFor(X, x).forEach(o => sel.add(new Option(o.label, o.v)));
      sel.value = allocOf(X, x); sel.onchange = () => TS.alloc.set(x.r, sel.value);
    });
    if (g.ts.length > 1) {
      const tr = h('tr', 'sb-sub', null, tb), a = h('td', 'sb-split', 'Total ' + g.ts.length + ' baris', tr); a.colSpan = 4;
      h('td', 'rn', [...g.qSum].map(([, v]) => fx(v)).join(' + ') || '-', tr); h('td', 'sb-c', [...g.qSum].map(([u]) => u).join(' + ') || '-', tr);
      h('td', 'rn', [...g.hSum].map(([, v]) => fx(v)).join(' + ') || '-', tr); h('td', 'sb-c', [...g.hSum].map(([u]) => u).join(' + ') || '-', tr); h('td', 'sb-to', null, tr);
    }
  });
}

/* ---------- alokasi baris timesheet -> baris unit salinan WO ---------- */
export const shiftOf = jam => !jam ? '' : jam >= '04:00' && jam < '16:00' ? '1' : '2';
const dateOf = (X, r) => okIso(r.date) ? r.date : okIso(X.start) ? X.start : '';
// pilihan "Masuk ke" untuk satu baris timesheet: unit rencana yang sama di tanggal itu, atau tambah sebagai unit di luar rencana
export function targetsFor(X, t) {
  const out = [];
  (X.rows || []).forEach((r, i) => {
    if (dateOf(X, r) !== t.date) return;
    (r.units || []).forEach((u, j) => { if (!u.x && unitKey(u.code) === t.uk) out.push({ v: 'u:' + i + ':' + j, s: String(r.shift || ''), label: 'Shift ' + (r.shift || '-') + ' - rencana ' + fx(num(u.est)) + ' ' + (u.estu || 'HM') }); });
  });
  (X.rows || []).forEach((r, i) => {
    if (dateOf(X, r) === t.date && (has(r.desc) || (r.units || []).length)) out.push({ v: 'x:' + i, label: 'Shift ' + (r.shift || '-') + ' ' + (clean(r.desc) || '') + ' - tambah unit di luar rencana' });
  });
  out.push({ v: '', label: 'Tidak dipakai' });
  return out;
}
export function allocOf(X, t) {
  if (TS && TS.alloc && TS.alloc.has(t.r)) return TS.alloc.get(t.r);
  const pl = targetsFor(X, t).filter(o => o.v.startsWith('u:')), sh = shiftOf(t.jam1);
  return ((sh && pl.find(o => o.s === sh)) || pl[0] || { v: '' }).v;
}

/* ---------- 5. salinan WO (trial, localStorage saja) ----------
 * Bentuk sama dengan lembar WO: kepala WO, tabel Operation (Jlh Realisasi & Close bisa diisi) dan Unit Kerja
 * (Realisasi Unit x Jlh, Realisasi HM/Rit · Output, Total Realisasi material bisa diisi). Urutan baris = urutan di WO. */
const CK = id => 'sbxCopy:' + id;
const loadCopy = id => { try { return JSON.parse(localStorage.getItem(CK(id)) || 'null'); } catch (e) { return null; } };
const saveCopy = (id, c) => { c.at = Date.now(); try { localStorage.setItem(CK(id), JSON.stringify(c)); } catch (e) { } };
const RF = ['rcode', 'rimpl', 'rjlh', 'rhm', 'rhmu', 'rout', 'ruom'];
const unitHas = u => has(u.code) || has(u.impl) || num(u.est) > 0 || num(u.jlh) > 0;
export function makeCopy(X) {
  return { v: 2, no: X.no, rows: (X.rows || []).map((r, i) => ({
    i, date: dateOf(X, r), shift: String(r.shift || ''), code: String(r.code || '').trim(), desc: String(r.desc || '').trim(), pad: String(r.paddock || '').trim(),
    luas: String(r.luas || ''), hk: String(r.hk || ''), open: String(r.open || ''), uom: '', close: '',
    units: (r.units || []).map((u, j) => ({ j, x: !!u.x, code: String(u.code || '').trim(), impl: String(u.impl || '').trim(), jlh: String(u.jlh || ''), est: String(u.est || ''), estu: u.estu || 'HM' }))
      .filter(u => !u.x && unitHas(u)).map(u => ({ ...u, rcode: '', rimpl: '', rjlh: '', rhm: '', rhmu: '', rout: '', ruom: '', src: [] })),
    mats: (Array.isArray(r.mats) ? r.mats : []).map((m, k) => ({ k, x: !!m.x, mat: String(m.mat || '').trim(), dosis: String(m.dosis || ''), keb: String(m.keb || ''), sat: m.sat || '' }))
      .filter(m => !m.x && (has(m.mat) || has(m.keb))).map(m => ({ ...m, real: '' })),
  })).filter(r => r.code || r.desc || r.units.length || r.mats.length) };
}
// salinan versi lama (tabel sederhana): susun ulang dari WO, pertahankan realisasi unit yang sudah diisi
function upgrade(C, X) {
  if (C && C.v === 2) return C;
  const N = makeCopy(X);
  (C && C.rows || []).forEach(o => { const r = N.rows.find(x => x.i === o.i); if (!r) return;
    (o.units || []).forEach(u => { if (u.x) r.units.push({ ...u }); else { const t = r.units.find(x => x.j === u.j); if (t) RF.concat('src').forEach(k => { t[k] = u[k] || (k === 'src' ? [] : ''); }); } }); });
  N.at = C && C.at; return N;
}
const n2 = v => v ? String(Math.round(v * 100) / 100).replace('.', ',') : '';
const SATU = u => { const k = key(u); return k === 'hm' ? 'HM' : k === 'km' ? 'KM' : k === 'rit' ? 'Rit' : String(u || '').trim(); };
// isi realisasi UNIT salinan dari baris timesheet sesuai pilihan "Masuk ke" (realisasi operation & material tidak disentuh)
export function fillCopy(C, X, rows) {
  const by = new Map();
  rows.forEach(t => { const v = allocOf(X, t); if (v) { if (!by.has(v)) by.set(v, []); by.get(v).push(t); } });
  const put = (u, ts) => {
    const q = ts.filter(t => t.hasQty), hs = ts.filter(t => t.hasHasil);
    u.rcode = ts[0].unit; u.rimpl = u.x ? '' : u.impl; u.rjlh = u.x ? '1' : (u.jlh || '1');
    u.rhm = n2(q.reduce((a, t) => a + t.qty, 0)); u.rhmu = SATU((q[0] || ts[0]).uom) || 'HM';
    u.rout = n2(hs.reduce((a, t) => a + t.hasil, 0)); u.ruom = (hs[0] || {}).sat || '';
    u.src = ts.map(t => t.r);
  };
  C.rows.forEach(r => {
    r.units = r.units.filter(u => !u.x);
    r.units.forEach(u => { RF.forEach(k => { u[k] = ''; }); u.src = []; const ts = by.get('u:' + r.i + ':' + u.j); if (ts) put(u, ts); });
    const xs = by.get('x:' + r.i) || [], per = new Map();
    xs.forEach(t => { if (!per.has(t.uk)) per.set(t.uk, []); per.get(t.uk).push(t); });
    per.forEach(ts => { const u = { j: -1, code: '', impl: '', jlh: '', est: '', estu: '', x: true }; put(u, ts); r.units.push(u); });
  });
  return C;
}
const MONL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const dLong = iso => { if (!okIso(iso)) return ''; const [y, m, d] = iso.split('-').map(Number); return d + ' ' + MONL[m - 1] + ' ' + y; };
const dShort = iso => { if (!okIso(iso)) return ''; const [, m, d] = iso.split('-').map(Number); return d + ' ' + MON[m - 1]; };
const dSlash = iso => okIso(iso) ? iso.split('-').reverse().join('/') : '';
const nTxt = v => { const t = String(v == null ? '' : v).trim(); return t === '' ? '' : fx(num(t)); };
const totals = (list, kv, ku) => { const m = new Map(); list.forEach(x => { if (has(x[kv])) { const u = x[ku] || '-'; m.set(u, (m.get(u) || 0) + num(x[kv])); } }); return [...m].map(([u, v]) => fx(v) + ' ' + u).join('\n'); };

function renderCopy(sec, X, redraw) {
  h('h3', null, '5. Salinan WO (trial)', sec);
  h('p', 'sb-warn', 'SALINAN - tidak tersambung ke WO asli. Isinya hanya disimpan di browser ini; WO ' + X.no + ' yang asli tidak berubah.', sec);
  let C = loadCopy(X.id);
  const bar = h('div', 'sb-up', null, sec), btn = (txt, fn, cls) => { const b = h('button', 'flt-xl' + (cls ? ' ' + cls : ''), txt, bar); b.type = 'button'; b.onclick = fn; return b; };
  if (!C) {
    h('p', 'rp-sub', 'Buat salinan dari WO ini (tanpa realisasi), lalu isi realisasinya dari timesheet dan edit sesuai kebutuhan.', sec);
    btn('Buat salinan WO', () => { saveCopy(X.id, makeCopy(X)); redraw(); }, 'sb-pri');
    return;
  }
  if (C.v !== 2) { C = upgrade(C, X); saveCopy(X.id, C); }
  const save = () => { saveCopy(X.id, C); stamp(); };
  let calcUk = () => {};
  const unitReal = () => C.rows.some(r => r.units.some(u => RF.some(k => has(u[k]))));
  const fill = btn('Isi realisasi unit dari timesheet', () => {
    if (unitReal() && !confirm('Realisasi unit di salinan akan diganti dengan isi timesheet (sesuai kolom "Masuk ke"). Jlh Realisasi, Close, dan realisasi material tidak berubah. Lanjut?')) return;
    saveCopy(X.id, fillCopy(C, X, TS.rows)); redraw();
  }, 'sb-pri');
  fill.disabled = !TS; if (!TS) fill.title = 'Upload timesheet dulu (bagian 3)';
  btn('Kosongkan realisasi', () => {
    if (!confirm('Kosongkan semua realisasi di salinan (unit, Jlh Realisasi, Close, material)?')) return;
    C.rows.forEach(r => { r.uom = ''; r.close = ''; r.units = r.units.filter(u => !u.x); r.units.forEach(u => { RF.forEach(k => { u[k] = ''; }); u.src = []; }); r.mats.forEach(m => { m.real = ''; }); });
    saveCopy(X.id, C); redraw();
  });
  btn('Hapus salinan', () => { if (!confirm('Hapus salinan WO ini dari browser?')) return; try { localStorage.removeItem(CK(X.id)); } catch (e) { } redraw(); }, 'sb-del');
  const info = h('span', 'sb-fst', null, bar);
  const stamp = () => { info.textContent = 'Tersimpan di browser ' + new Date(C.at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) + '.'; };
  stamp();

  // lembar WO
  const paper = h('div', 'paper sbw', null, h('div', 'sbw-wrap', null, sec));
  const hd = h('div', 'hd', null, paper), kv = h('div', 'kv', null, hd);
  const pair = (box, k, v) => { h('b', null, k, box); box.append(':'); const e = h('input', null, null, box); e.type = 'text'; e.readOnly = true; e.tabIndex = -1; e.value = v || ''; };
  [['No', X.no], ['PT', X.pt], ['Department', X.dept], ['Front', X.front], ['Mandor Shift 1', X.m1], ['Mandor Shift 2', X.m2]].forEach(([k, v]) => pair(kv, k, v));
  const ctr = h('div', 'ctr', null, hd); const t1 = h('h1', null, 'Work Order ', ctr); h('span', 'sbw-badge', 'SALINAN', t1);
  const kf = h('div', 'kv f', null, ctr); pair(kf, 'Forecast Start', dSlash(X.start)); pair(kf, 'Forecast End', dSlash(X.end));
  h('div', null, null, hd);
  const edit = (td, o, k, cls, opts) => {
    const e = h(opts ? 'select' : 'input', 'sbw-in' + (cls ? ' ' + cls : ''), null, td);
    if (opts) { opts.forEach(v => e.add(new Option(v || '-', v))); if (o[k] && !opts.includes(o[k])) e.add(new Option(o[k], o[k])); }
    else { e.type = 'text'; if (/num/.test(cls || '')) e.inputMode = 'decimal'; }
    e.value = o[k] || ''; e.setAttribute('aria-label', k);
    e.oninput = e.onchange = () => { o[k] = e.value.trim(); save(); if (k === 'close' || k === 'uom') calcOp(); else calcUk(); };
    return e;
  };
  // Operation
  const op = h('table', 'sbw-op', null, paper);
  const cg = h('colgroup', null, null, op); ['3%', '8%', '19.5%', '11%', '5.5%', '7.5%', '7%', '5.5%', '5.5%', '4.5%', '23%'].forEach(w => { h('col', null, null, cg).style.width = w; });
  op.insertAdjacentHTML('beforeend', '<thead><tr><th colspan="11">Operation</th></tr><tr><th rowspan="3">No</th><th colspan="2">Pekerjaan</th><th colspan="2">Field</th><th rowspan="3">Jumlah HK</th><th rowspan="3">Jlh Realisasi</th><th colspan="3">Target Kerja</th><th rowspan="3">Keterangan</th></tr><tr><th rowspan="2">Op Code</th><th rowspan="2">Desc</th><th rowspan="2">Paddock / Block</th><th rowspan="2">Luas Area</th><th rowspan="2">Open</th><th colspan="2">Luas Area</th></tr><tr><th>Close</th><th>%</th></tr></thead>');
  const ob = h('tbody', null, null, op), pcts = [];
  C.rows.forEach((r, n) => {
    const tr = h('tr', null, null, ob), td = (t, c) => h('td', 'sbw-c' + (c ? ' ' + c : ''), t, tr);
    td(String(n + 1), 'n'); td(r.code); td(r.desc); td(r.pad); td(nTxt(r.luas), 'r'); td(nTxt(r.hk), 'r');
    edit(h('td', null, null, tr), r, 'uom', 'num'); td(nTxt(r.open), 'r'); edit(h('td', null, null, tr), r, 'close', 'num');
    pcts.push([td('', 'pct'), r]); td(r.shift || r.date ? ('Shift ' + (r.shift || '-') + (r.date ? ' - ' + dLong(r.date) : '')) : '');
  });
  const of = h('tfoot', null, null, op), ft = h('tr', null, null, of), fc = (t, c) => h('td', c || '', t, ft);
  fc(''); fc(''); fc('Total', 't'); fc('');
  const sumOf = k => { let t = 0, any = false; C.rows.forEach(r => { if (has(r[k])) { t += num(r[k]); any = true; } }); return any ? fx(t) : ''; };
  fc(sumOf('luas'), 't'); fc(sumOf('hk'), 't'); const tU = fc('', 't'); fc(sumOf('open'), 't'); const tC = fc('', 't'), tP = fc('', 't'); fc('');
  const pc = (c, o) => num(o) > 0 && has(c) ? Math.round(num(c) / num(o) * 100) + '%' : (num(o) > 0 ? '0%' : '');
  const calcOp = () => { pcts.forEach(([e, r]) => { e.textContent = pc(r.close, r.open); }); tU.textContent = sumOf('uom'); tC.textContent = sumOf('close'); tP.textContent = pc(sumOf('close').replace(/\./g, '').replace(',', '.'), sumOf('open').replace(/\./g, '').replace(',', '.')); };
  calcOp();
  h('div', 'gap', null, paper);
  // Unit Kerja (+ material)
  const uk = h('table', 'sbw-uk', null, paper);
  const cg2 = h('colgroup', null, null, uk); ['3%', '11%', '6%', '15%', '6.5%', '15.5%', '3%', '9%', '6%', '12%', '7%', '6%'].forEach(w => { h('col', null, null, cg2).style.width = w; });
  uk.insertAdjacentHTML('beforeend', '<thead><tr><th colspan="12">Unit Kerja</th></tr><tr><th rowspan="2">No</th><th rowspan="2">Unit Kerja<br>Kode Unit / Implement</th><th colspan="2">Data Unit/Opt</th><th rowspan="2">Est<br>HM/KM/Rit</th><th rowspan="2">Realisasi<br>HM/Rit &middot; Output</th><th rowspan="2">No</th><th rowspan="2">Shift</th><th colspan="2">Data Material</th><th rowspan="2">Total<br>Kebutuhan</th><th rowspan="2">Total<br>Realisasi</th></tr><tr><th>Jlh Unit/Opt</th><th>Realisasi<br>Unit &times; Jlh</th><th>Dosis</th><th>Material</th></tr></thead>');
  const ub = h('tbody', null, null, uk);
  C.rows.forEach((r, n) => {
    const rows = Math.max(r.units.length, r.mats.length, 1);
    for (let k = 0; k < rows; k++) {
      const tr = h('tr', k ? '' : 'sbw-first', null, ub), u = r.units[k], m = r.mats[k];
      const span = e => { e.rowSpan = rows; return e; };
      if (!k) span(h('td', 'sbw-c n', String(n + 1), tr));
      if (u) {
        const c1 = h('td', 'sbw-c sbw-ml', null, tr);
        if (u.x) { h('i', null, '(luar rencana)', c1); const del = h('button', 'sb-delx', 'Hapus', c1); del.type = 'button'; del.title = 'Hapus unit di luar rencana ini'; del.onclick = () => { r.units.splice(k, 1); saveCopy(X.id, C); redraw(); }; }
        else { h('b', null, u.code || '-', c1); if (u.impl) h('div', 'sbw-sub', '↳ ' + u.impl, c1); }
        h('td', 'sbw-c r', u.x ? '' : nTxt(u.jlh), tr);
        const c3 = h('td', 'sbw-e', null, tr), l1 = h('div', 'sbw-l', null, c3);
        edit(l1, u, 'rcode', 'code'); h('span', null, '×', l1); edit(l1, u, 'rjlh', 'num sm');
        const l2 = h('div', 'sbw-l', null, c3); h('span', null, '↳', l2); edit(l2, u, 'rimpl');
        h('td', 'sbw-c r', u.x || !has(u.est) ? '' : nTxt(u.est) + ' ' + (u.estu || 'HM'), tr);
        const c5 = h('td', 'sbw-e', null, tr), m1 = h('div', 'sbw-l', null, c5);
        edit(m1, u, 'rhm', 'num'); edit(m1, u, 'rhmu', 'sat', ['', 'HM', 'KM', 'Rit']);
        const m2 = h('div', 'sbw-l', null, c5); h('span', null, '·', m2); edit(m2, u, 'rout', 'num'); edit(m2, u, 'ruom', 'sat');
        if (u.src && u.src.length) h('div', 'sbw-src', 'timesheet baris ' + u.src.join(', '), c5);
      } else { for (let q = 0; q < 5; q++) h('td', null, null, tr); }
      if (!k) { span(h('td', 'sbw-c n', String(n + 1), tr)); span(h('td', 'sbw-c', (r.shift ? 'Shift ' + r.shift : '') + (r.date ? ' - ' + dShort(r.date) : ''), tr)); }
      if (m) {
        h('td', 'sbw-c r', nTxt(m.dosis), tr); h('td', 'sbw-c', m.mat, tr); h('td', 'sbw-c r', has(m.keb) ? nTxt(m.keb) + ' ' + m.sat : '', tr);
        const c = h('td', 'sbw-e', null, tr), l = h('div', 'sbw-l', null, c); edit(l, m, 'real', 'num'); if (m.sat) h('span', 'sbw-u', m.sat, l);
      } else { for (let q = 0; q < 4; q++) h('td', null, null, tr); }
    }
  });
  const uf = h('tfoot', null, null, uk), fr = h('tr', null, null, uf), F = [];
  for (let q = 0; q < 12; q++) F.push(h('td', 'sbw-c sbw-t' + ([2, 3, 4, 5, 10, 11].includes(q) ? ' r' : ''), null, fr));
  const sumN = (list, k) => { let t = 0, a = false; list.forEach(x => { if (has(x[k])) { t += num(x[k]); a = true; } }); return a ? fx(t) : ''; };
  calcUk = () => {
    const allU = C.rows.flatMap(r => r.units), allM = C.rows.flatMap(r => r.mats), plan = allU.filter(u => !u.x);
    F[1].textContent = [...new Set(allU.map(u => u.code || u.rcode).filter(Boolean))].join(' + ');
    F[2].textContent = sumN(plan, 'jlh'); F[3].textContent = sumN(allU, 'rjlh');
    F[4].textContent = totals(plan, 'est', 'estu'); F[5].textContent = totals(allU, 'rhm', 'rhmu');
    F[9].textContent = [...new Set(allM.map(m => m.mat).filter(Boolean))].join('\n'); F[10].textContent = totals(allM, 'keb', 'sat'); F[11].textContent = totals(allM, 'real', 'sat');
  };
  calcUk();
  h('p', 'rp-sub', 'Kotak kuning bisa diisi / diedit; total ikut terhitung. Perubahan tersimpan otomatis di browser ini.', sec);
}
