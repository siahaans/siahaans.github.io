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

/* ---------- 5. salinan WO (trial, localStorage saja) ---------- */
const CK = id => 'sbxCopy:' + id;
const loadCopy = id => { try { return JSON.parse(localStorage.getItem(CK(id)) || 'null'); } catch (e) { return null; } };
const saveCopy = (id, c) => { c.at = Date.now(); try { localStorage.setItem(CK(id), JSON.stringify(c)); } catch (e) { } };
const RF = ['rcode', 'rimpl', 'rjlh', 'rhm', 'rhmu', 'rout', 'ruom'];
export function makeCopy(X) {
  return { no: X.no, rows: (X.rows || []).map((r, i) => ({
    i, date: dateOf(X, r), shift: String(r.shift || ''), job: clean(r.desc) || '-', pad: String(r.paddock || '').trim() || '-',
    units: (r.units || []).map((u, j) => ({ j, code: String(u.code || '').trim(), impl: String(u.impl || '').trim(), jlh: String(u.jlh || ''), est: String(u.est || ''), estu: u.estu || 'HM', x: !!u.x }))
      .filter(u => !u.x && (has(u.code) || has(u.impl) || num(u.est) > 0 || num(u.jlh) > 0))
      .map(u => ({ ...u, x: false, rcode: '', rimpl: '', rjlh: '', rhm: '', rhmu: '', rout: '', ruom: '', src: [] })),
  })).filter(r => r.units.length || r.job !== '-').sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || (a.shift || '9').localeCompare(b.shift || '9') || a.i - b.i) };
}
const n2 = v => v ? String(Math.round(v * 100) / 100).replace('.', ',') : '';
const SATU = u => { const k = key(u); return k === 'hm' ? 'HM' : k === 'km' ? 'KM' : k === 'rit' ? 'Rit' : String(u || '').trim(); };
// isi realisasi unit salinan dari baris timesheet sesuai pilihan "Masuk ke"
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
function renderCopy(sec, X, redraw) {
  h('h3', null, '5. Salinan WO (trial)', sec);
  h('p', 'sb-warn', 'SALINAN - tidak tersambung ke WO asli. Isinya hanya disimpan di browser ini; WO ' + X.no + ' yang asli tidak berubah.', sec);
  let C = loadCopy(X.id);
  const bar = h('div', 'sb-up', null, sec), btn = (txt, fn, cls) => { const b = h('button', 'flt-xl' + (cls ? ' ' + cls : ''), txt, bar); b.type = 'button'; b.onclick = fn; return b; };
  if (!C) {
    h('p', 'rp-sub', 'Buat salinan dari rencana WO ini (realisasi kosong), lalu isi realisasi unitnya dari timesheet dan edit sesuai kebutuhan.', sec);
    btn('Buat salinan WO', () => { saveCopy(X.id, makeCopy(X)); redraw(); }, 'sb-pri');
    return;
  }
  const hasReal = () => C.rows.some(r => r.units.some(u => RF.some(k => has(u[k]))));
  const fill = btn('Isi realisasi dari timesheet', () => {
    if (hasReal() && !confirm('Realisasi unit di salinan akan diganti dengan isi timesheet (sesuai kolom "Masuk ke"). Lanjut?')) return;
    saveCopy(X.id, fillCopy(C, X, TS.rows)); redraw();
  }, 'sb-pri');
  fill.disabled = !TS; if (!TS) fill.title = 'Upload timesheet dulu (bagian 3)';
  btn('Kosongkan realisasi', () => { if (!confirm('Kosongkan semua realisasi di salinan?')) return; C.rows.forEach(r => { r.units = r.units.filter(u => !u.x); r.units.forEach(u => { RF.forEach(k => { u[k] = ''; }); u.src = []; }); }); saveCopy(X.id, C); redraw(); });
  btn('Hapus salinan', () => { if (!confirm('Hapus salinan WO ini dari browser?')) return; try { localStorage.removeItem(CK(X.id)); } catch (e) { } redraw(); }, 'sb-del');
  const info = h('span', 'sb-fst', null, bar);
  const stamp = () => { info.textContent = 'Tersimpan di browser ' + new Date(C.at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) + '.'; };
  stamp();
  if (!C.rows.some(r => r.units.length)) { h('p', 'rp-empty', 'Salinan ini belum punya baris unit.', sec); return; }

  const w = h('div', 'rp-tw', null, sec), t = h('table', 'rp-t sb-t sb-cmp sb-ed', null, w), th = h('thead', null, null, t);
  const r1 = h('tr', null, null, th), r2 = h('tr', null, null, th);
  [['', 4, ''], ['Rencana unit', 5, 'sb-gw'], ['Realisasi unit (bisa diedit)', 8, 'sb-gt']].forEach(([txt, n, c]) => { const e = h('th', c, txt, r1); e.colSpan = n; });
  [['Tanggal'], ['Shift', 'sb-c'], ['Pekerjaan'], ['Paddock'], ['Kode Unit', 'sb-split'], ['Implement'], ['Jlh', 'rn'], ['Est', 'rn'], ['Sat', 'sb-c'],
   ['Kode Unit', 'sb-split'], ['Implement'], ['Jlh', 'rn'], ['HM/KM/Rit', 'rn'], ['Sat', 'sb-c'], ['Output', 'rn'], ['Sat output', 'sb-c'], ['Sumber']].forEach(c => h('th', c[1] || '', c[0], r2));
  const tb = h('tbody', null, null, t);
  const inp = (td, u, k, cls, list) => {
    const e = h(list ? 'select' : 'input', 'sb-in' + (cls ? ' ' + cls : ''), null, td);
    if (list) { list.forEach(o => e.add(new Option(o || '-', o))); if (u[k] && !list.includes(u[k])) e.add(new Option(u[k], u[k])); }
    else { e.type = 'text'; if (cls === 'num') e.inputMode = 'decimal'; }
    e.value = u[k] || ''; e.setAttribute('aria-label', k);
    e.onchange = () => { u[k] = e.value.trim(); saveCopy(X.id, C); stamp(); };
    return e;
  };
  let prev = null;
  C.rows.forEach(r => {
    if (!r.units.length) return;
    r.units.forEach((u, k) => {
      const tr = h('tr', (k ? '' : 'sb-day') + (u.x ? ' sb-x' : ''), null, tb);
      if (!k) {
        const c = (txt, cls) => { const e = h('td', cls, txt, tr); e.rowSpan = r.units.length; return e; };
        c(r.date === prev ? '' : dTxt(r.date), 'sb-d'); c(r.shift ? 'Shift ' + r.shift : '-', 'sb-c'); c(r.job, 'rnm'); c(r.pad); prev = r.date;
      }
      if (u.x) { const e = h('td', 'sb-split sb-no', 'Unit di luar rencana', tr); e.colSpan = 5; }
      else { h('td', 'sb-u sb-split', u.code || '-', tr); h('td', null, u.impl || '-', tr); h('td', 'rn', u.jlh || '-', tr); h('td', 'rn', u.est || '-', tr); h('td', 'sb-c', u.estu, tr); }
      inp(h('td', 'sb-split', null, tr), u, 'rcode', 'code'); inp(h('td', null, null, tr), u, 'rimpl');
      inp(h('td', null, null, tr), u, 'rjlh', 'num'); inp(h('td', null, null, tr), u, 'rhm', 'num');
      inp(h('td', null, null, tr), u, 'rhmu', '', ['', 'HM', 'KM', 'Rit']); inp(h('td', null, null, tr), u, 'rout', 'num'); inp(h('td', null, null, tr), u, 'ruom', 'sat');
      const sc = h('td', 'sb-src', u.src && u.src.length ? 'baris ' + u.src.join(', ') : '-', tr);
      if (u.x) { const del = h('button', 'sb-delx', 'Hapus', sc); del.type = 'button'; del.title = 'Hapus unit di luar rencana ini'; del.onclick = () => { r.units.splice(k, 1); saveCopy(X.id, C); redraw(); }; }
    });
  });
  const tot = new Map(), add = (m, u, v) => m.set(u, (m.get(u) || 0) + v);
  C.rows.forEach(r => r.units.forEach(u => { if (has(u.rhm)) add(tot, u.rhmu || 'HM', num(u.rhm)); }));
  h('p', 'rp-sub', 'Total realisasi di salinan: ' + (sums(tot) || '-') + '. Perubahan tersimpan otomatis di browser ini.', sec);
}
