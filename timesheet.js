/* timesheet.js - baca timesheet unit (.xlsx) dari admin; dipakai Sandbox (sandbox.js) dan form WO (wo.js, tombol Timesheet / Cek).
 * - kolom dicari dari judul (2 baris judul + sel gabungan); bila tidak ketemu, pakai letak kolom template;
 * - hanya baris yang kolom CoA-nya terisi; tanggal angka Excel / "Senin, 23 November 2026" / 23/11/2026; jam angka / teks;
 * - store.ts = timesheet terakhir yang diupload di halaman ini (dipakai bersama Sandbox & form WO). */
import { num, has } from './util.js?v=22';
import { readSheet } from './xlsx-read.js?v=2';

export const store = { ts: null };                      // {name, rows, stat, cols, guessed, alloc}
export const key = v => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, '');
export const unitKey = v => String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '');
// kolom dicari dari judulnya (2 baris judul: baris bawah diutamakan); bila judul tidak ketemu, pakai letak kolom template timesheet
const COLS = { date: ['tanggal'], shift: ['shift'], opr: ['namaoperator'], unit: ['kodeunit'], pad: ['paddock'], jam1: ['jamawal'], jam2: ['jamakhir'],
  qty: ['jumlah'], uom: ['uom'], hasil: ['hasil'], sat: ['satuan'], ket: ['keteranganpekerjaan'], act: ['kodeaktivitas'], op: ['operation'], coa: ['coa'] };
const LETTER = { date: 'A', opr: 'E', shift: 'G', unit: 'H', pad: 'M', jam1: 'N', jam2: 'O', qty: 'U', uom: 'V', hasil: 'W', sat: 'X', ket: 'AD', act: 'AF', op: 'AI', coa: 'AJ' };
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
      hasil: num(g('hasil')), hasHasil: has(g('hasil')), sat: String(g('sat') || '').trim(), ket: String(g('ket') || '').trim(), act: String(g('act') || '').trim(), op: String(g('op') || '').trim(), coa: String(g('coa')).trim() });
  });
  return { rows: out, stat, cols, guessed };
}

// shift baris timesheet: kolom Shift bila terisi (angka 1/2/3), selain itu ditebak dari Jam Awal (04:00-15:59 = 1, selain itu 2)
export const shiftOf = jam => !jam ? '' : jam >= '04:00' && jam < '16:00' ? '1' : '2';
export const tsShift = t => { const m = /[123]/.exec(t.shift || ''); return m ? m[0] : shiftOf(t.jam1); };
export const SATU = u => { const k = key(u); return k === 'hm' ? 'HM' : k === 'km' ? 'KM' : k === 'rit' ? 'Rit' : String(u || '').trim(); };
// baca File .xlsx -> simpan di store.ts (melempar Error berbahasa Indonesia bila gagal)
export async function loadTimesheet(f) {
  if (!/\.xlsx$/i.test(f.name)) throw new Error('Gunakan file .xlsx (Excel). File .xls lama: buka di Excel lalu Simpan Sebagai .xlsx.');
  const res = parseTimesheet(await readSheet(await f.arrayBuffer()));
  store.ts = { name: f.name, ...res, alloc: new Map() };
  return store.ts;
}
export const tsInfo = ts => ts.name + ': ' + ts.stat.all + ' baris data, ' + ts.stat.coa + ' ber-CoA' + (ts.stat.bad ? ', ' + ts.stat.bad + ' tanpa tanggal/unit yang terbaca' : '') + '.';

