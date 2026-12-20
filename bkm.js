/* bkm.js - Sandbox: Cek BKM (Buku Kerja Mandor) dari file Excel. Hanya pengecekan, tidak menyimpan / mengubah apa pun di WO atau Firebase.
 *
 * Sheet "BKM Mandor"; kolom dicari dari judulnya, bila tidak ketemu pakai huruf kolom template (A Hari, B Tanggal, G Nama Mandor,
 * I Nama Karyawan, K Kode Absensi, L HK, N Desc, O No WO, Q Block/Paddock/Cost Center).
 * Aturan (semua baris):          Tanggal valid (+ cocok dengan Hari & Periode) · Nama mandor & karyawan terisi · Kode absensi K / L / M
 * Aturan (hanya kode absensi K): HK terisi & total HK satu karyawan per tanggal maks 1 · No WO terisi
 *                                Desc terisi, 8 digit pertama ada di Master Operation · Paddock terisi & ada di Master Paddock
 * Solve: tiap peringatan punya tombol Solve. Otomatis untuk Hari (ikut Tanggal) dan HK ganda (dibagi rata, jumlah 1);
 * selain itu isi perbaikan sendiri. Perbaikan paddock bebas (tidak harus ada di master). Semua perbaikan disimpan di browser ini saja.
 */
import { readSheet } from './xlsx-read.js?v=3';
import { loadPaddocks, getPaddock } from './paddock.js?v=24';
import { loadOverhead, ohItems } from './overhead.js?v=1';
import { loadOps, getOpByCode } from './operation.js';
import { clean } from './util.js';

const key = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const txt = s => String(s == null ? '' : s).trim();
const COLS = { hari: ['hari'], tgl: ['tanggal', 'tgl'], mandor: ['namamandor'], nama: ['namakaryawan'], abs: ['kodeabsensi', 'kodeabsen', 'kodeabs', 'absensi'], hk: ['hk'],
  desc: ['desc', 'deskripsi'], wo: ['nowo', 'nomorwo'], pad: ['blockpaddockcostcenter', 'blockpaddock', 'paddock'],
  shift: ['shift'], unit: ['unit', 'kodeunit'], impl: ['implement'], hm: ['hmkm', 'hm', 'km'], out: ['output'], uom: ['uom'] };
const LETTER = { hari: 'A', tgl: 'B', mandor: 'G', nama: 'I', abs: 'K', hk: 'L', desc: 'N', wo: 'O', pad: 'Q', shift: 'E', unit: 'S', impl: 'T', hm: 'U', out: 'V', uom: 'W' };
const FNAME = { hari: 'Hari', tgl: 'Tanggal', mandor: 'Nama Mandor', nama: 'Nama Karyawan', abs: 'Kode Absensi', hk: 'HK', desc: 'Desc', wo: 'No WO', pad: 'Paddock',
  shift: 'Shift', unit: 'Unit', impl: 'Implement', hm: 'HM/KM', out: 'Output', uom: 'UoM' };
const colNo = l => [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export const RULES = [['tgl', 'Tanggal'], ['nama', 'Nama mandor & karyawan'], ['abs', 'Kode absensi'], ['shift', 'Shift'], ['hk', 'HK'], ['wo', 'No WO'], ['desc', 'Deskripsi (kode operasi)'], ['pad', 'Paddock']];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BLN = { jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, agt: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, oct: 10, october: 10, nov: 11, nopember: 11, november: 11, des: 12, desember: 12, dec: 12, december: 12 };

/* ---------- tanggal ---------- */
const ymd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return y >= 2000 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ''; };
const serial = v => v > 30000 && v < 80000 ? new Date(Math.round((Math.floor(v) - 25569) * 864e5)).toISOString().slice(0, 10) : '';
export function toIso(v) {
  if (typeof v === 'number') return serial(v);
  const s = txt(v); let m;
  if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/.exec(s))) return ymd(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);   // dd/mm/yyyy
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/i.exec(s)) && BLN[m[2].toLowerCase()]) return ymd(+m[3], BLN[m[2].toLowerCase()], +m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s)) return serial(+s);
  return '';
}
export const dmy = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
export const hariOf = iso => HARI[new Date(iso + 'T00:00:00Z').getUTCDay()];
// "Periode : 01 Desember - 31 Desember 2026" -> {from, to}
export function periodeOf(s) {
  const m = /(\d{1,2})\s*([a-z]+)?\.?\s*(\d{4})?\s*(?:-|–|s\.?\s*\/?\s*d\.?|sampai|hingga)\s*(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/i.exec(s || '');
  if (!m || !BLN[m[5].toLowerCase()]) return null;
  const m2 = BLN[m[5].toLowerCase()], m1 = m[2] && BLN[m[2].toLowerCase()] || m2, y1 = +(m[3] || m[6]);
  const from = ymd(y1, m1, +m[1]), to = ymd(+m[6], m2, +m[4]);
  return from && to ? { from, to } : null;
}

/* ---------- baca sheet ---------- */
const F = ['hari', 'tgl', 'mandor', 'nama', 'abs', 'hk', 'desc', 'wo', 'pad', 'shift', 'unit', 'impl', 'hm', 'out', 'uom'];
export function parseBkm(rows) {
  const hi = rows.slice(0, 20).findIndex(r => r.some(v => key(v) === 'namakaryawan'));
  if (hi < 0) throw new Error('Judul kolom "Nama Karyawan" tidak ditemukan di sheet BKM Mandor.');
  const names = rows[hi].map(key), cols = {}, guessed = [];
  Object.entries(COLS).forEach(([k, al]) => { let i = names.findIndex(n => al.includes(n)); if (i < 0 && k === 'abs') i = names.findIndex(n => n.startsWith('kodeabs')); if (i < 0) { i = colNo(LETTER[k]); guessed.push(k); } cols[k] = i; });
  let per = null;
  rows.slice(0, hi).forEach(r => {
    if (per || !r.some(v => /periode/i.test(String(v)))) return;
    per = r.map(String).map(periodeOf).find(Boolean) || periodeOf(r.join(' '));
    if (!per) { const d = r.filter(v => typeof v === 'number').map(serial).filter(Boolean).sort(); if (d.length > 1) per = { from: d[0], to: d[d.length - 1] }; }   // periode berupa 2 sel tanggal
  });
  const out = [];
  rows.slice(hi + 1).forEach(r => {
    const g = k => r[cols[k]];
    if (!['tgl', 'mandor', 'nama', 'abs', 'hk', 'wo', 'desc', 'pad'].some(k => txt(g(k)))) return;
    const raw = {}; F.forEach(k => { raw[k] = typeof g(k) === 'number' ? g(k) : txt(g(k)); });
    out.push({ r: r.r, raw });
  });
  return { rows: out, per, cols, guessed };
}

/* ---------- HK ganda dibagi rata (jumlah tepat 1, tanpa koma berulang: 3 orang = 0,3 0,3 0,4) ---------- */
export function splitHK(n) {
  const ex = 1 / n;
  if (Math.abs(Math.round(ex * 1000) / 1000 - ex) < 1e-12) return Array(n).fill(ex);
  const d = n <= 10 ? 10 : 100, base = Math.floor(d / n), extra = d - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i >= n - extra ? 1 : 0)) / d);
}

/* ---------- aturan ---------- */
const hkNum = v => typeof v === 'number' ? v : /^\s*\d+([.,]\d+)?\s*$/.test(String(v ?? '')) ? parseFloat(String(v).replace(',', '.')) : NaN;
export const fmtN = n => String(Math.round(n * 1000) / 1000).replace('.', ',');
// nilai yang dipakai = perbaikan (bila ada) atau isi file
const vOf = (x, fix, k) => { const f = fix[x.r]; return f && f[k] != null && f[k] !== '' ? f[k] : x.raw[k]; };
const SHIFT = /^(shift\s*)?[12]$/i;                    // Shift sah: 1 atau 2 (boleh ditulis "Shift 1")
export function checkBkm(B, M, fix) {      // M = {ops, pads} (null = master gagal dimuat, aturannya dilewati); fix = {baris: {field: nilai}}
  fix = fix || {};
  const groups = new Map();
  B.rows.forEach(x => {
    const v = x.v = {}; F.forEach(k => { v[k] = vOf(x, fix, k); });
    const w = x.w = [], add = (k, f, msg, auto) => w.push({ k, f, msg, auto });
    v.abs = txt(v.abs).toUpperCase(); x.iso = toIso(v.tgl); x.k = v.abs === 'K'; x.hk = NaN;
    x.hariTxt = typeof v.hari === 'number' ? (serial(v.hari) ? hariOf(serial(v.hari)) : String(v.hari)) : txt(v.hari);
    if (!txt(v.tgl)) add('tgl', 'tgl', 'Tanggal kosong.');
    else if (!x.iso) add('tgl', 'tgl', 'Tanggal tidak valid: "' + txt(v.tgl) + '".');
    else {
      const hd = typeof v.hari === 'number' ? serial(v.hari) : '';     // Hari berupa tanggal (format "dddd" di Excel)
      if (txt(v.hari) && (hd ? hd !== x.iso : key(v.hari) !== key(hariOf(x.iso))))
        add('tgl', 'hari', 'Hari "' + (hd ? hariOf(hd) + ' ' + dmy(hd) : x.hariTxt) + '" tidak sesuai tanggal ' + dmy(x.iso) + ' (' + hariOf(x.iso) + ').', { hari: hariOf(x.iso) });
      if (B.per && (x.iso < B.per.from || x.iso > B.per.to)) add('tgl', 'tgl', 'Tanggal ' + dmy(x.iso) + ' di luar periode (' + dmy(B.per.from) + ' - ' + dmy(B.per.to) + ').');
    }
    if (!txt(v.mandor)) add('nama', 'mandor', 'Nama mandor kosong.');
    if (!txt(v.nama)) add('nama', 'nama', 'Nama karyawan kosong.');
    if (!v.abs) add('abs', 'abs', 'Kode absensi kosong.');
    else if (!['K', 'L', 'M'].includes(v.abs)) add('abs', 'abs', 'Kode absensi "' + v.abs + '" tidak dikenal (harus K, L, atau M).');
    if (!x.k) return;                                   // aturan Shift, HK, No WO, Desc, Paddock hanya untuk kode K
    if (!txt(v.shift)) add('shift', 'shift', 'Shift kosong (harus 1 atau 2).');
    else if (!SHIFT.test(txt(v.shift))) add('shift', 'shift', 'Shift "' + txt(v.shift) + '" tidak dikenal (harus 1 atau 2).');
    if (!txt(v.hk)) add('hk', 'hk', 'HK kosong.');
    else if (isNaN(x.hk = hkNum(v.hk))) add('hk', 'hk', 'HK bukan angka: "' + txt(v.hk) + '".');
    else if (txt(v.nama) && x.iso) { const g = x.iso + '|' + key(v.nama); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
    if (!txt(v.wo)) add('wo', 'wo', 'No WO kosong.');
    const d = txt(v.desc);
    if (!d) add('desc', 'desc', 'Deskripsi kosong.');
    else {
      const c = d.slice(0, 8);
      if (!/^\d{8}$/.test(c)) add('desc', 'desc', '8 karakter pertama deskripsi bukan kode operasi: "' + c + '".');
      else if (M.ops && !getOpByCode(M.ops, c)) add('desc', 'desc', 'Kode operasi ' + c + ' tidak ada di Master Operation.');
    }
    const pf = fix[x.r] && txt(fix[x.r].pad);           // perbaikan paddock: isi bebas, tidak dicek ke master
    if (!pf) {
      if (!txt(v.pad)) add('pad', 'pad', 'Paddock kosong.');
      else if (M.pads && !getPaddock(M.pads, txt(v.pad))) add('pad', 'pad', 'Paddock "' + txt(v.pad) + '" tidak ada di Master Paddock maupun Lokasi Overhead.');
    }
    x.padFix = !!pf || w.some(z => z.k === 'pad');
  });
  // nama karyawan yang juga tercatat sebagai Nama Mandor di tanggal itu = mandor (pengawas): HK-nya tidak ikut dijumlah saat Olah
  const mand = new Map();
  B.rows.forEach(x => { if (x.iso && txt(x.v.mandor)) { if (!mand.has(x.iso)) mand.set(x.iso, new Set()); mand.get(x.iso).add(key(x.v.mandor)); } });
  B.rows.forEach(x => { x.isM = !!(x.k && txt(x.v.nama) && mand.has(x.iso) && mand.get(x.iso).has(key(x.v.nama))); });
  groups.forEach(g => {                                   // karyawan yang sama di tanggal yang sama: total HK maks 1
    const sum = g.reduce((a, x) => a + x.hk, 0);
    if (sum <= 1 + 1e-9) return;
    const sp = splitHK(g.length), rs = g.map(y => y.r);
    g.forEach((x, i) => x.w.push({ k: 'hk', f: 'hk', msg: 'Total HK ' + txt(x.v.nama) + ' pada ' + dmy(x.iso) + ' = ' + fmtN(sum) + ' (maks 1), di baris ' + rs.join(', ') + '.',
      auto: { hk: sp[i] }, grp: g.map((y, j) => [y.r, sp[j]]), how: 'dibagi rata: ' + sp.map(fmtN).join(' + ') + ' = 1' }));
  });
  return B;
}

/* ---------- tampilan ---------- */
const S = { B: null, name: '', sig: '', fix: {}, err: '', M: { ops: null, pads: null }, f: { d: '', show: 'all', q: '' }, edit: null, mode: '', o: {}, wos: null, ctx: null, umOpen: false };
const FIXK = s => 'bkmFix:' + s;
const saveFix = () => { try { localStorage.setItem(FIXK(S.sig), JSON.stringify(S.fix)); } catch (e) { } };
const setFix = (r, f, val) => {
  const o = S.fix[r] || (S.fix[r] = {});
  if (val === '' || val == null) delete o[f]; else o[f] = val;
  if (!Object.keys(o).length) delete S.fix[r];
};
const fixed = x => Object.keys(S.fix[x.r] || {});
const shown = (f, v) => f === 'hari' && typeof v === 'number' ? (serial(v) ? hariOf(serial(v)) : String(v)) : f === 'tgl' && typeof v === 'number' ? (serial(v) ? dmy(serial(v)) : String(v)) : f === 'hk' && typeof v === 'number' ? fmtN(v) : txt(v);
const el = (t, c, x, p) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (p) p.appendChild(e); return e; };
const MAXR = 600;

async function masters() {
  const [o, p, h] = await Promise.allSettled([loadOps(), loadPaddocks(), loadOverhead()]);   // Lokasi Overhead ikut dianggap paddock sah
  S.M = { ops: o.status === 'fulfilled' ? o.value : null, pads: p.status === 'fulfilled' ? p.value.concat(h.status === 'fulfilled' ? ohItems(h.value) : []) : null };
}
// semua solve otomatis yang tersedia (per jenis)
function autos(kind) {
  const out = [];
  S.B.rows.forEach(x => x.w.forEach(w => { if (w.auto && w.f === kind) out.push([x.r, w]); }));
  return out;
}
function applyAuto(w, r) {        // nilai yang sudah sama dengan isi file tidak dicatat sebagai perbaikan
  const raw = rr => (S.B.rows.find(x => x.r === rr) || { raw: {} }).raw, same = (rr, f, v) => f === 'hk' ? hkNum(raw(rr).hk) === v : key(raw(rr)[f]) === key(v);
  const put = (rr, f, v) => setFix(rr, f, same(rr, f, v) ? '' : v);
  if (w.grp) w.grp.forEach(([rr, v]) => put(rr, 'hk', v));
  else Object.entries(w.auto).forEach(([f, v]) => put(r, f, v));
}

export function renderBkm(root, toast, ctx) {
  if (ctx) S.ctx = ctx;
  if (S.mode === 'olah' && S.B) return renderOlah(root, toast);
  const sc = root.querySelector('.bk-scroll'), keep = sc ? sc.scrollTop : 0;
  root.textContent = '';
  const top = el('div', 'bk-up', null, root);
  const lab = el('label', 'bk-file', null, top), inp = el('input', null, null, lab); inp.type = 'file'; inp.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  el('span', null, S.B ? 'Ganti file BKM' : 'Pilih file BKM (.xlsx)', lab);
  const info = el('div', 'bk-info', null, top), body = el('div', null, null, root);
  const redo = () => { checkBkm(S.B, S.M, S.fix); saveFix(); renderBkm(root, toast); };
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    info.textContent = 'Membaca ' + f.name + '…';
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('Gunakan file .xlsx (Excel).');
      const [rows] = await Promise.all([f.arrayBuffer().then(b => readSheet(b, 'BKM Mandor')), masters()]);
      S.B = parseBkm(rows); S.name = f.name; S.sig = f.name + '|' + f.size + '|' + f.lastModified; S.err = ''; S.edit = null; S.o = {};
      try { S.fix = JSON.parse(localStorage.getItem(FIXK(S.sig)) || '{}') || {}; } catch (e) { S.fix = {}; }
      Object.keys(S.fix).forEach(r => { if (typeof S.fix[r] !== 'object') S.fix[r] = { pad: S.fix[r] }; });   // format lama: hanya perbaikan paddock
      S.f = { d: '', show: 'all', q: '' };
      checkBkm(S.B, S.M, S.fix);
    } catch (e) { S.B = null; S.err = e.message; }
    renderBkm(root, toast);
  };
  if (S.err) { el('p', 'bk-err', 'Gagal membaca file: ' + S.err, root); }
  if (!S.B) { el('p', 'bk-empty', 'Upload file BKM versi Excel. Yang dibaca: sheet "BKM Mandor". File hanya dicek di browser ini, tidak disimpan ke mana pun.', body); return; }
  const B = S.B, rows = B.rows, nK = rows.filter(x => x.k).length;
  const ob = el('button', 'bk-olah', 'Olah \u2192', top); ob.type = 'button';
  ob.title = 'Olah baris berkode K: unit, implement, HM/KM, output; lalu bandingkan dengan WO' + (rows.some(x => x.k && x.w.length) ? ' (baris yang masih ada peringatan tetap diolah dan ditandai)' : '');
  ob.onclick = () => { S.mode = 'olah'; S.wos = null; renderBkm(root, toast); };
  info.textContent = S.name + ' · sheet BKM Mandor · ' + rows.length + ' baris' + (B.per ? ' · periode ' + dmy(B.per.from) + ' - ' + dmy(B.per.to) : '') +
    ' · K ' + nK + ', L ' + rows.filter(x => x.v.abs === 'L').length + ', M ' + rows.filter(x => x.v.abs === 'M').length;
  const notes = [];
  if (B.guessed.length) notes.push('Judul kolom tidak ditemukan, memakai kolom template: ' + B.guessed.map(k => FNAME[k] + ' = ' + LETTER[k]).join(', ') + '.');
  if (!S.M.ops) notes.push('Master Operation gagal dimuat: kode operasi di Deskripsi belum dicek.');
  if (!S.M.pads) notes.push('Master Paddock gagal dimuat: paddock belum dicek.');
  notes.forEach(t => el('p', 'bk-warn', t, body));

  // ringkasan per aturan (klik = tampilkan baris dengan peringatan itu)
  const sum = el('div', 'bk-sum', null, body);
  const chip = (k, label, n, extra) => {
    const b = el('button', 'bk-chip' + (n ? ' bad' : ' ok') + (S.f.show === k ? ' on' : ''), null, sum); b.type = 'button';
    el('span', 'bk-ic', n ? '\u26a0' : '\u2713', b); el('span', null, label, b); el('b', null, n ? String(n) : 'OK', b); if (extra) el('small', null, extra, b);
    b.onclick = () => { S.f.show = S.f.show === k ? 'all' : k; renderBkm(root, toast); };
  };
  const cnt = k => rows.filter(x => x.w.some(w => w.k === k)).length, nfix = k => rows.filter(x => k.some(f => S.fix[x.r] && S.fix[x.r][f] != null)).length;
  chip('warn', 'Baris dengan peringatan', rows.filter(x => x.w.length).length);
  RULES.forEach(([k, l]) => { const fx = nfix({ tgl: ['tgl', 'hari'], nama: ['mandor', 'nama'] }[k] || [k]); chip(k, l, cnt(k), fx ? fx + ' diperbaiki' : ''); });

  // solve otomatis sekaligus
  const aH = autos('hari'), aK = autos('hk'), nFixAll = Object.keys(S.fix).length;
  if (aH.length || aK.length || nFixAll) {
    const bar = el('div', 'bk-solve', null, body);
    el('span', null, 'Solve otomatis:', bar);
    if (aH.length) { const b = el('button', 'bk-sv', 'Hari ikut Tanggal (' + aH.length + ' baris)', bar); b.type = 'button'; b.onclick = () => { aH.forEach(([r, w]) => applyAuto(w, r)); redo(); toast && toast('Hari diperbaiki di ' + aH.length + ' baris.'); }; }
    if (aK.length) {
      const gs = new Set(aK.map(([, w]) => w.grp.map(g => g[0]).join(','))).size;
      const b = el('button', 'bk-sv', 'HK ganda dibagi rata (' + gs + ' karyawan)', bar); b.type = 'button';
      b.onclick = () => { aK.forEach(([r, w]) => applyAuto(w, r)); redo(); toast && toast('HK dibagi rata untuk ' + gs + ' karyawan (jumlah per hari = 1).'); };
    }
    if (!aH.length && !aK.length) el('span', 'bk-none', 'tidak ada lagi.', bar);
    if (nFixAll) { const b = el('button', 'bk-sv g', 'Hapus semua perbaikan (' + nFixAll + ' baris)', bar); b.type = 'button'; b.onclick = () => { if (!confirm('Hapus semua perbaikan untuk file ini?')) return; S.fix = {}; redo(); }; }
  }
  el('p', 'bk-hint', 'Shift, HK, No WO, Deskripsi, dan Paddock hanya dicek untuk baris berkode absensi K (' + nK + ' baris). Klik kotak di atas untuk menampilkan barisnya saja. Tombol Solve: Hari & HK ganda otomatis, lainnya isi perbaikan sendiri. Perbaikan hanya tersimpan di browser ini, file Excel tidak diubah.', body);

  // filter
  const fl = el('div', 'bk-flt', null, body);
  const fd = el('label', null, null, fl); el('span', null, 'Tanggal', fd); const sd = el('select', null, null, fd);
  const dates = [...new Set(rows.map(x => x.iso || '?'))].sort();
  [['', 'Semua tanggal (' + rows.length + ')']].concat(dates.map(d => {
    const rs = rows.filter(x => (x.iso || '?') === d), n = rs.filter(x => x.w.length).length;
    return [d, (d === '?' ? 'Tanggal tidak valid / kosong' : dmy(d) + ' ' + hariOf(d)) + ' (' + rs.length + ' baris' + (n ? ', ' + n + ' \u26a0' : '') + ')'];
  })).forEach(([v, t]) => { const o = el('option', null, t, sd); o.value = v; });
  sd.value = S.f.d; sd.onchange = () => { S.f.d = sd.value; renderBkm(root, toast); };
  const fs = el('label', null, null, fl); el('span', null, 'Tampilkan', fs); const ss = el('select', null, null, fs);
  [['all', 'Semua baris'], ['warn', 'Hanya yang ada peringatan'], ['fixed', 'Hanya yang sudah diperbaiki']].concat(RULES.map(([k, l]) => [k, 'Peringatan: ' + l])).forEach(([v, t]) => { const o = el('option', null, t, ss); o.value = v; });
  ss.value = S.f.show; ss.onchange = () => { S.f.show = ss.value; renderBkm(root, toast); };
  const fq = el('label', 'q', null, fl); el('span', null, 'Cari', fq); const sq = el('input', null, null, fq); sq.type = 'search'; sq.placeholder = 'Nama, mandor, No WO, paddock…'; sq.value = S.f.q;
  let tm; sq.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { S.f.q = sq.value; draw(); }, 150); };
  const cap = el('p', 'bk-cap', null, body), wrap = el('div', 'bk-scroll', null, body);

  function draw() {
    const terms = key(S.f.q) ? S.f.q.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const list = rows.filter(x => (!S.f.d || (x.iso || '?') === S.f.d)
      && (S.f.show === 'all' || (S.f.show === 'warn' ? x.w.length : S.f.show === 'fixed' ? fixed(x).length : x.w.some(w => w.k === S.f.show)))
      && terms.every(t => [x.v.nama, x.v.mandor, x.v.wo, x.v.pad, x.v.desc, (S.fix[x.r] || {}).pad, String(x.r)].join(' ').toLowerCase().includes(t)));
    cap.textContent = list.length ? 'Menampilkan ' + Math.min(list.length, MAXR) + ' dari ' + list.length + ' baris' + (list.length > MAXR ? ' (persempit dengan filter tanggal atau pencarian).' : '.') : 'Tidak ada baris yang cocok dengan filter.';
    const showFix = rows.some(x => x.padFix);
    const t = el('table', 'bk-tab'), hr = el('tr', null, null, el('thead', null, null, t));
    ['Baris', 'Hari', 'Tanggal', 'Shift (E)', 'Nama Mandor (G)', 'Nama Karyawan (I)', 'Abs (K)', 'HK (L)', 'No WO (O)', 'Deskripsi (N)', 'Paddock (Q)'].concat(showFix ? ['Perbaikan Paddock'] : [], ['Peringatan']).forEach(h => el('th', null, h, hr));
    const tb = el('tbody', null, null, t);
    list.slice(0, MAXR).forEach(x => {
      const tr = el('tr', x.w.length ? 'bw' : '', null, tb), fx = S.fix[x.r] || {};
      const cell = (f, cls, na) => {
        const isF = fx[f] != null && f !== 'pad', bad = x.w.some(w => w.f === f);
        const c = el('td', [cls, na ? 'bna' : '', bad ? 'bbad' : '', isF ? 'bfixd' : ''].filter(Boolean).join(' '), f === 'hari' ? x.hariTxt : shown(f, x.v[f]), tr);
        if (isF) c.title = 'Diperbaiki. Isi file: ' + (shown(f, x.raw[f]) || '(kosong)');
        else if (f === 'desc') c.title = txt(x.v.desc);
        return c;
      };
      el('td', 'bn', String(x.r), tr);
      cell('hari', ''); cell('tgl', 'bnw'); cell('shift', 'bc', !x.k); cell('mandor', ''); cell('nama', ''); cell('abs', 'bc');
      cell('hk', 'bc', !x.k); cell('wo', 'bnw', !x.k); cell('desc', 'bds', !x.k); cell('pad', 'bnw', !x.k);
      if (showFix) {
        const fc = el('td', 'bfx', null, tr);
        if (x.padFix) {
          const i = el('input', null, null, fc); i.value = fx.pad || ''; i.placeholder = 'Isi perbaikan'; i.setAttribute('aria-label', 'Perbaikan paddock baris ' + x.r);
          i.onchange = () => {
            const v = i.value.trim(), src = txt(x.raw.pad), same = v ? rows.filter(y => y !== x && y.padFix && txt(y.raw.pad) === src && !txt((S.fix[y.r] || {}).pad)) : [];
            setFix(x.r, 'pad', v); same.forEach(y => setFix(y.r, 'pad', v));
            redo();
            if (same.length && toast) toast('Perbaikan "' + v + '" juga diisikan ke ' + same.length + ' baris lain dengan paddock ' + (src ? '"' + src + '"' : 'kosong') + '.');
          };
        }
      }
      const wc = el('td', 'bwm', null, tr);
      x.w.forEach((w, wi) => {
        const line = el('div', 'bwl', null, wc);
        if (S.edit && S.edit.r === x.r && S.edit.i === wi) {          // isi perbaikan manual
          el('span', null, FNAME[w.f] + ': ', line);
          const i = el('input', 'bk-ed', null, line); i.value = shown(w.f, x.v[w.f]); i.setAttribute('aria-label', 'Perbaikan ' + FNAME[w.f] + ' baris ' + x.r);
          if (w.f === 'tgl') i.placeholder = 'dd/mm/yyyy'; if (w.f === 'abs') i.placeholder = 'K / L / M'; if (w.f === 'shift') i.placeholder = '1 / 2';
          const ok = el('button', 'bk-sv', 'OK', line), no = el('button', 'bk-sv g', 'Batal', line); ok.type = no.type = 'button';
          const go = () => {
            let v = i.value.trim();
            if (w.f === 'abs') v = v.toUpperCase();
            if (w.f === 'tgl' && v && !toIso(v)) { toast && toast('Tanggal tidak dikenali. Tulis seperti 02/12/2026.'); i.focus(); return; }
            if (w.f === 'tgl' && v) v = dmy(toIso(v));
            if (w.f === 'shift' && v && !SHIFT.test(v)) { toast && toast('Shift harus 1 atau 2.'); i.focus(); return; }
            if (w.f === 'shift' && v) v = v.slice(-1);
            // Shift: ikut diisikan ke baris lain mandor & tanggal yang sama yang Shift-nya kosong (belum diperbaiki)
            const same = w.f === 'shift' && v ? rows.filter(y => y !== x && y.k && y.iso === x.iso && key(y.v.mandor) === key(x.v.mandor) && !txt(y.raw.shift) && (S.fix[y.r] || {}).shift == null) : [];
            S.edit = null; setFix(x.r, w.f, v); same.forEach(y => setFix(y.r, 'shift', v)); redo();
            if (same.length && toast) toast('Shift ' + v + ' juga diisikan ke ' + same.length + ' baris lain (mandor ' + txt(x.v.mandor) + ', ' + dmy(x.iso) + ') yang Shift-nya kosong.');
          };
          ok.onclick = go; no.onclick = () => { S.edit = null; renderBkm(root, toast); };
          i.onkeydown = e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') no.onclick(); };
          setTimeout(() => { i.focus(); i.select(); }, 0);
          return;
        }
        el('span', null, '\u26a0 ' + w.msg + ' ', line);
        const b = el('button', 'bk-sv', 'Solve', line); b.type = 'button';
        b.title = w.auto ? (w.how ? 'Otomatis, ' + w.how : 'Otomatis: ' + FNAME[w.f] + ' = ' + shown(w.f, w.auto[w.f])) : w.f === 'pad' ? 'Isi kolom Perbaikan Paddock (bebas)' : w.f === 'shift' ? 'Isi Shift 1 atau 2 (ikut diisikan ke baris lain mandor & tanggal yang sama yang Shift-nya kosong)' : 'Isi perbaikan ' + FNAME[w.f];
        b.onclick = () => {
          if (w.auto) { applyAuto(w, x.r); redo(); toast && toast(w.grp ? 'HK ' + txt(x.v.nama) + ' ' + w.how + '.' : FNAME[w.f] + ' baris ' + x.r + ' = ' + shown(w.f, w.auto[w.f]) + '.'); }
          else if (w.f === 'pad') { const i = tr.querySelector('td.bfx input'); if (i) i.focus(); }
          else { S.edit = { r: x.r, i: wi }; renderBkm(root, toast); }
        };
      });
      fixed(x).forEach(f => {
        const line = el('div', 'okm', null, wc);
        el('span', null, '\u2713 ' + FNAME[f] + ': ' + (shown(f, x.raw[f]) || '(kosong)') + ' \u2192 ' + shown(f, fx[f]) + ' ', line);
        const u = el('button', 'bk-un', 'batal', line); u.type = 'button'; u.title = 'Kembalikan ke isi file';
        u.onclick = () => { setFix(x.r, f, ''); redo(); };
      });
      if (!x.k) el('div', 'bna', ['L', 'M'].includes(x.v.abs) ? 'Kode ' + x.v.abs + ': Shift, HK, No WO, Deskripsi, Paddock tidak dicek.' : 'Shift, HK, No WO, Deskripsi, Paddock belum dicek (kode absensi bukan K).', wc);
    });
    wrap.replaceChildren(t);
  }
  draw();
  wrap.scrollTop = keep;
}

/* ======================= OLAH: kiri = ringkasan BKM per tanggal, kanan = WO pilihan (terpisah) =======================
 * Kiri: baris berkode K per tanggal, bertingkat No WO > Operasi (nama dari Master Operation), lalu tabel per Paddock (> Shift):
 * HK Tenaga (tanpa unit) & Operator/Driver (dengan unit),
 * luas = Output ber-UoM Ha dari baris tanpa unit, per unit (kode disamakan lewat Penyesuaian Unit): implement, HM/KM, Output per UoM.
 * Klik baris untuk membuka tingkat di bawahnya. Kanan: pilih WO apa saja dari Daftar WO, tampil RENCANA baris Operation-nya
 * (Open, HK rencana, unit rencana; realisasi tidak ditampilkan, baris di luar rencana disembunyikan).
 * Kedua sisi tidak saling terhubung. Tidak ada yang ditulis ke WO. */
const UMAP = 'bkmUnitMap';
const umap = () => { try { return JSON.parse(localStorage.getItem(UMAP) || '{}') || {}; } catch (e) { return {}; } };
const uRaw = u => txt(u).toUpperCase().replace(/\s+/g, ' ');
const uSug = u => uRaw(u).replace(/\s+/g, '');                         // usulan: huruf besar tanpa spasi ("DT 154T" -> "DT154T")
const uCode = (u, m) => txt(m[uRaw(u)]) || uSug(u);
const nv = v => { const n = hkNum(v); return isNaN(n) ? 0 : n; };
const shOf = v => { const m = /[123]/.exec(txt(v)); return m ? m[0] : ''; };
const nWO = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; };
const addTo = (o, k, n) => { o[k] = (o[k] || 0) + n; };
const outTxt = o => Object.entries(o).filter(([, n]) => n).map(([u, n]) => fmtN(n) + ' ' + u).join(' · ');

// ringkasan sekumpulan baris BKM: orang, HK, luas (Output Ha baris tanpa unit), output lain, per unit (HM/KM, output per UoM)
// pilihan WO (pengganti <select>, yang tidak bisa diberi gaya): No WO · pekerjaan di kiri, Forecast Start abu-abu rata kanan, ada kotak cari.
// Keyboard: Enter / Spasi / ↓ membuka, ketik untuk mencari, ↑ ↓ memilih, Enter memakai, Esc menutup.
const woL = d => { const ds = [...new Set((d.rows || []).map(r => txt(r.desc)).filter(Boolean))]; return (d.no || '(tanpa nomor)') + (ds.length ? ' · ' + ds[0] + (ds.length > 1 ? ' +' + (ds.length - 1) : '') : ''); };
const woS = d => /^\d{4}-\d{2}-\d{2}$/.test(d.start || '') ? 'Forecast Start ' + dmy(d.start) : '';
let wpN = 0;
function woPicker(parent, docs, value, onPick, name) {
  const wrap = el('div', 'bk-wp', null, parent), btn = el('button', 'bk-wpb', null, wrap);
  btn.type = 'button'; btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', name);
  const parts = (d, p) => { const l = el('span', 'l', woL(d), p); if (d.closed) el('span', 'bk-wpc', 'closed', l); el('span', 'r', woS(d), p); };
  const cur = docs.find(d => d.id === value);
  if (cur) parts(cur, btn); else el('span', 'l ph', '— pilih WO —', btn);
  el('span', 'car', '\u25be', btn);
  let pop = null;
  const out = e => { if (pop && !wrap.contains(e.target)) close(false); }, scr = e => { if (pop && !pop.contains(e.target)) close(false); }, off = () => close(false);
  const close = focus => {
    if (!pop) return; pop.remove(); pop = null; btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', out, true); document.removeEventListener('scroll', scr, true); removeEventListener('resize', off);
    if (focus) btn.focus();
  };
  const open = () => {
    if (pop) return;
    pop = el('div', 'bk-wpp', null, wrap);
    const q = el('input', null, null, pop), ul = el('ul', null, null, pop), id = 'bkwp' + (++wpN);
    q.type = 'search'; q.placeholder = 'Cari No WO, pekerjaan, tanggal…'; q.autocomplete = 'off'; q.setAttribute('aria-label', 'Cari WO'); q.setAttribute('aria-controls', id);
    ul.id = id; ul.setAttribute('role', 'listbox'); ul.setAttribute('aria-label', name);
    let act = 0, list = [];
    const mark = () => { [...ul.children].forEach((li, i) => li.classList.toggle('act', i === act && !!list.length)); const a = list.length && ul.children[act]; if (a) { a.scrollIntoView({ block: 'nearest' }); q.setAttribute('aria-activedescendant', a.id); } else q.removeAttribute('aria-activedescendant'); };
    const pick = d => { close(true); if (d.id !== value) onPick(d.id); };
    const fill = keep => {
      const t = q.value.toLowerCase().split(/\s+/).filter(Boolean);
      list = docs.filter(d => { const s = (woL(d) + ' ' + woS(d) + (d.closed ? ' closed' : '')).toLowerCase(); return t.every(x => s.includes(x)); });
      ul.replaceChildren();
      list.forEach((d, i) => { const li = el('li', d.id === value ? 'on' : null, null, ul); li.id = id + '-' + i; li.dataset.id = d.id; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(d.id === value)); parts(d, li); li.onmousedown = e => e.preventDefault(); li.onclick = () => pick(d); });
      if (!list.length) el('li', 'none', 'Tidak ada WO yang cocok.', ul);
      act = keep ? Math.max(0, list.findIndex(d => d.id === value)) : 0; mark();
    };
    q.oninput = () => fill(false);
    q.onkeydown = e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); act = Math.max(0, Math.min(list.length - 1, act + (e.key === 'ArrowDown' ? 1 : -1))); mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (list[act]) pick(list[act]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === 'Tab') close(false);
    };
    // posisi tetap (fixed) di bawah tombol, atau di atas bila ruang bawah sempit, supaya tidak terpotong panel
    const r = btn.getBoundingClientRect(), below = innerHeight - r.bottom - 10, above = r.top - 10, up = below < 240 && above > below;
    Object.assign(pop.style, { left: r.left + 'px', width: r.width + 'px', maxHeight: Math.min(440, up ? above : below) + 'px' });
    if (up) pop.style.bottom = (innerHeight - r.top + 2) + 'px'; else pop.style.top = (r.bottom + 2) + 'px';
    btn.setAttribute('aria-expanded', 'true'); fill(true); q.focus();
    document.addEventListener('mousedown', out, true); document.addEventListener('scroll', scr, true); addEventListener('resize', off);
  };
  btn.onclick = () => pop ? close(true) : open();
  btn.onkeydown = e => { if (e.key === 'ArrowDown') { e.preventDefault(); open(); } };
  return wrap;
}
function stats(xs, m) {
  const s = { names: new Set(), hk: 0, hkT: 0, hkO: 0, hkM: 0, ha: 0, oth: {}, units: new Map(), ten: new Map(), warn: 0 };
  xs.forEach(x => {
    const v = x.v; if (x.w.length) s.warn++;
    if (txt(v.nama)) s.names.add(key(v.nama));
    if (!isNaN(x.hk)) { if (x.isM) s.hkM += x.hk; else { s.hk += x.hk; if (txt(v.unit)) s.hkO += x.hk; else s.hkT += x.hk; } }   // Tenaga = tanpa unit, Operator/Driver = dengan unit; mandor tidak dihitung
    const out = nv(v.out), uom = txt(v.uom) || '-';
    if (txt(v.unit)) {                                   // per unit + implement
      const code = uCode(v.unit, m), impl = txt(v.impl), kk = key(code) + '|' + key(impl);
      if (!s.units.has(kk)) s.units.set(kk, { code, impl, hm: 0, out: {}, xs: [] });
      const U = s.units.get(kk); U.xs.push(x); U.hm += nv(v.hm); if (out) addTo(U.out, uom, out);
    } else {                                             // tenaga: output per UoM
      if (out) { if (key(uom) === 'ha') s.ha += out; else addTo(s.oth, uom, out); }
      const tk = key(uom); if (!s.ten.has(tk)) s.ten.set(tk, { uom, out: 0, xs: [] }); const T = s.ten.get(tk); T.xs.push(x); T.out += out;
    }
  });
  return s;
}
// nama operasi dari 8 digit pertama deskripsi (Master Operation), mis. "PC - Top Dressing"
const opName = d => { const c = txt(d).slice(0, 8), op = /^\d{8}$/.test(c) && S.M.ops ? getOpByCode(S.M.ops, c) : null; return op ? clean(op.desc) || txt(d) : txt(d) || '(tanpa deskripsi)'; };
// tanggal -> pohon No WO > Deskripsi (operasi) > Paddock (+ shift) > orang
export function olahBkm(B, fix) {
  const D = new Map(), put = (map, k, label, extra) => { if (!map.has(k)) map.set(k, Object.assign({ label, xs: [], kids: new Map() }, extra)); const n = map.get(k); return n; };
  B.rows.filter(x => x.k).forEach(x => {
    const v = x.v, iso = x.iso || '?', wo = txt(v.wo) || '(tanpa No WO)', pad = txt((fix[x.r] || {}).pad) || txt(v.pad), sh = shOf(v.shift), dc = txt(v.desc).slice(0, 8);
    if (!D.has(iso)) D.set(iso, new Map());
    const a = put(D.get(iso), key(wo), wo), b = put(a.kids, /^\d{8}$/.test(dc) ? dc : key(v.desc), opName(v.desc), { code: /^\d{8}$/.test(dc) ? dc : '', full: txt(v.desc), found: /^\d{8}$/.test(dc) && !!S.M.ops && !!getOpByCode(S.M.ops, dc) }),
      c = put(b.kids, sh + '|' + key(pad), (sh ? 'Shift ' + sh + ' · ' : '') + (pad || '(tanpa paddock)'));
    [a, b, c].forEach(n => n.xs.push(x));
  });
  return D;
}

async function renderOlah(root, toast) {
  const keepL = (root.querySelector('.bk-half.bkm .bk-scroll') || {}).scrollTop || 0, keepR = (root.querySelector('.bk-half.wo .bk-scroll') || {}).scrollTop || 0;
  root.textContent = '';
  const top = el('div', 'bk-up', null, root);
  const back = el('button', 'bk-sv g bk-back', '\u2190 Kembali ke Cek BKM', top); back.type = 'button'; back.onclick = () => { S.mode = ''; if (S.inc) S.inc.open = false; renderBkm(root, toast); };
  const K = S.B.rows.filter(x => x.k), nw = K.filter(x => x.w.length).length;
  const ib = el('button', 'bk-olah bk-incb', 'Incursion \u21c4', top); ib.type = 'button'; ib.title = 'Tarik data BKM ke lembar WO, preview, lalu kirim ke WO';
  ib.onclick = () => { S.inc = S.inc || { asg: new Map() }; Object.assign(S.inc, { open: true, preview: false, d: S.o.d || '', wo: S.inc.wo || S.o.pick || '' }); renderInc(root, toast); };
  el('div', 'bk-info', S.name + ' · diolah ' + K.length + ' baris berkode K' + (nw ? ' · ' + nw + ' baris masih ada peringatan (tetap diolah, ditandai \u26a0)' : ''), top);
  top.appendChild(ib);
  const m = umap(), D = olahBkm(S.B, S.fix);
  if (!D.size) { el('p', 'bk-empty', 'Tidak ada baris berkode K untuk diolah.', root); return; }
  if (!S.wos) {
    el('p', 'bk-cap', 'Memuat daftar WO…', root);
    try { S.wos = S.ctx && S.ctx.list ? await S.ctx.list() : []; } catch (e) { S.wos = []; toast && toast('Gagal memuat daftar WO: ' + e.message); }
    return renderOlah(root, toast);
  }

  // Penyesuaian Unit: tiap kode unit di BKM sekali isi
  const units = new Map();
  K.forEach(x => { const u = uRaw(x.v.unit); if (u) units.set(u, (units.get(u) || 0) + 1); });
  if (units.size) {
    const dt = el('details', 'bk-um', null, root); if (S.umOpen) dt.open = true; dt.ontoggle = () => { S.umOpen = dt.open; };
    const nAdj = [...units.keys()].filter(u => txt(m[u])).length;
    el('summary', null, 'Penyesuaian Unit: ' + units.size + ' kode unit di BKM' + (nAdj ? ', ' + nAdj + ' disesuaikan' : ''), dt);
    el('p', 'bk-hint', 'Samakan kode unit supaya HM/KM dan output terkelompok dengan benar. Kosong = dipakai usulan (huruf besar tanpa spasi). Berlaku untuk semua file BKM di browser ini.', dt);
    const t = el('table', 'bk-tab bk-umt'), hr = el('tr', null, null, el('thead', null, null, t)), tb = el('tbody', null, null, t);
    ['Kode unit di BKM', 'Baris', 'Dipakai sebagai'].forEach(h => el('th', null, h, hr));
    [...units].sort((a, b) => a[0].localeCompare(b[0])).forEach(([u, n]) => {
      const tr = el('tr', txt(m[u]) ? 'bfixr' : '', null, tb); el('td', 'bnw', u, tr); el('td', 'bc', String(n), tr);
      const i = el('input', 'bk-ed', null, el('td', null, null, tr)); i.value = m[u] || ''; i.placeholder = uSug(u); i.setAttribute('aria-label', 'Kode unit untuk ' + u);
      i.onchange = () => { const mm = umap(), v = i.value.trim().toUpperCase(); if (v && v !== uSug(u)) mm[u] = v; else delete mm[u]; try { localStorage.setItem(UMAP, JSON.stringify(mm)); } catch (e) { } renderOlah(root, toast); };
    });
    dt.appendChild(t);
  }

  const split = el('div', 'bk-split', null, root), L = el('div', 'bk-half bkm', null, split), R = el('div', 'bk-half wo', null, split);
  const lbl = (p, t) => { const l = el('label', null, null, p); el('span', null, t, l); return l; };

  /* ---------- kiri: ringkasan BKM per tanggal, bertingkat No WO > Deskripsi > Paddock > Orang ---------- */
  el('h3', null, 'Hasil olah BKM', L);
  const dates = [...D.keys()].sort(), cf = el('div', 'bk-hctl', null, L);
  if (S.o.d !== '' && !D.has(S.o.d)) S.o.d = dates[0];
  const ld = el('select', null, null, lbl(cf, 'Tanggal'));
  el('option', null, 'Semua tanggal (' + dates.length + ')', ld).value = '';
  dates.forEach(d => { const o = el('option', null, (d === '?' ? 'Tanggal tidak valid' : dmy(d) + ' ' + hariOf(d)) + ' · ' + D.get(d).size + ' WO', ld); o.value = d; });
  ld.value = S.o.d; ld.onchange = () => { S.o.d = ld.value; renderOlah(root, toast); };
  const sel = S.o.d ? [S.o.d] : dates, tops = sel.flatMap(d => [...D.get(d).values()]), st0 = stats(tops.flatMap(n => n.xs), m);
  el('p', 'bk-sumline', new Set(tops.map(n => n.label)).size + ' WO: ' + [...new Set(tops.map(n => n.label))].sort().join(', ') + ' · HK ' + fmtN(st0.hk) + ' (tenaga ' + fmtN(st0.hkT) + ', operator/driver ' + fmtN(st0.hkO) + ')' + (st0.hkM ? ' · HK mandor ' + fmtN(st0.hkM) + ' tidak dihitung' : '') + ' · luas ' + fmtN(st0.ha) + ' Ha', L);
  S.o.open = S.o.open || {};
  const tb0 = el('div', 'bk-tree-b', null, L);
  const ex = el('button', 'bk-un', 'Buka semua', tb0), cl = el('button', 'bk-un', 'Tutup semua', tb0); ex.type = cl.type = 'button';
  const leg = el('div', 'bk-leg', 'Tenaga = HK tanpa unit · Operator/Driver = HK dengan unit · HK mandor (nama karyawan = Nama Mandor) tidak dihitung', tb0);
  const lw = el('div', 'bk-scroll', null, L), lt = el('table', 'bk-tab bk-ol'), lh = el('tr', null, null, el('thead', null, null, lt)), lb = el('tbody', null, null, lt);
  ['No WO / Operasi', 'Tenaga (HK)', 'Operator / Driver (HK)', 'Luas (Ha)', 'Unit dipakai'].forEach(h => el('th', null, h, lh));
  const kidsOf = n => [...n.kids.values()].sort((a, b) => a.label.localeCompare(b.label));
  const node = (n, path, lv) => {
    const s = stats(n.xs, m), open = !!S.o.open[path], tr = el('tr', 'bgrp lv' + lv + (open ? ' on' : ''), null, lb); tr.tabIndex = 0;
    const c0 = el('td', 'blab', null, tr), lab = el('span', 'blv', null, c0);
    el('span', 'bcar', open ? '\u25be' : '\u25b8', lab); el('span', 'blb', lv === 1 ? 'WO' : 'Operasi', lab); el(lv === 1 ? 'b' : 'span', null, n.label, lab);
    if (lv === 2) { c0.title = n.full; if (n.code && S.M.ops && !n.found) el('span', 'bwarn', ' (kode tidak ada di Master Operation)', lab); }
    if (s.warn) el('span', 'bwarn', ' \u26a0 ' + s.warn, lab);
    el('td', 'bc', fmtN(s.hkT), tr); el('td', 'bc', fmtN(s.hkO), tr);
    el('td', 'bc', s.ha ? fmtN(s.ha) : '-', tr).title = outTxt(s.oth) ? 'Output lain tenaga: ' + outTxt(s.oth) : '';
    el('td', 'bun', [...new Set([...s.units.values()].map(u => u.code))].join(', ') || '-', tr);
    const tog = () => { S.o.open[path] = !S.o.open[path]; renderOlah(root, toast); };
    tr.onclick = tog; tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } };
    if (!open) return;
    if (lv === 1) kidsOf(n).forEach((k, i) => node(k, path + '>' + i + ':' + key(k.label), 2));
    else padTable(n);
  };
  // di bawah Operasi: tabel per paddock. Unit, Implement, UoM bisa diubah langsung (tercatat sebagai perbaikan baris BKM)
  const padTable = n => {
    const holder = el('td', 'bptd', null, el('tr', 'bpad', null, lb)); holder.colSpan = 5;
    el('p', 'bk-hint', 'Unit, Implement, dan UoM bisa diubah langsung. Unit & Implement ikut diterapkan ke semua baris di file ini yang namanya sama; UoM hanya untuk baris ini. Kosongkan untuk kembali ke isi file. Perubahan tercatat sebagai perbaikan (bisa dibatalkan di Cek BKM).', holder);
    const t = el('table', 'bk-pt'), h = el('tr', null, null, el('thead', null, null, t)), b = el('tbody', null, null, t);
    ['Paddock', 'Tenaga (HK)', 'Operator / Driver (HK)', 'Unit', 'Implement', 'HM/KM', 'Output', 'UoM'].forEach(x => el('th', null, x, h));
    const tot = { hkT: 0, hkO: 0, hm: 0, out: {} };
    kidsOf(n).forEach(p => {
      const s = stats(p.xs, m), lines = [];
      s.units.forEach(u => {
        const o = Object.entries(u.out).filter(([, v]) => v);
        (o.length ? o : [['', 0]]).forEach(([uom, v], i) => lines.push({ u, unit: u.code, impl: u.impl, hm: i ? '' : fmtN(u.hm), out: v ? fmtN(v) : '-', uom, xs: u.xs, xu: u.xs.filter(x => (txt(x.v.uom) || '-') === (uom || '-')) }));
        tot.hm += u.hm; Object.entries(u.out).forEach(([k, v]) => addTo(tot.out, k, v));
      });
      s.ten.forEach(tn => { if (!tn.out) return; lines.push({ ten: true, unit: 'Tenaga', impl: '', hm: '-', out: fmtN(tn.out), uom: tn.uom === '-' ? '' : tn.uom, xs: tn.xs, xu: tn.xs }); addTo(tot.out, tn.uom, tn.out); });
      if (!lines.length) lines.push({ none: true });
      tot.hkT += s.hkT; tot.hkO += s.hkO;
      lines.forEach((ln, i) => {
        const r = el('tr', i ? 'cont' : 'first', null, b);
        if (!i) {
          const pc = el('td', 'bpp', p.label, r); pc.rowSpan = lines.length; if (s.warn) el('span', 'bwarn', ' \u26a0 ' + s.warn, pc);
          if (s.warn) pc.title = s.warn + ' baris BKM di paddock ini masih ada peringatan';
          if (s.hkM) el('div', 'bmn', 'HK mandor ' + fmtN(s.hkM) + ' tidak dihitung', pc);
          el('td', 'bc', fmtN(s.hkT), r).rowSpan = lines.length; el('td', 'bc', fmtN(s.hkO), r).rowSpan = lines.length;
        }
        if (ln.none) { ['-', '-', '-', '-', '-'].forEach(x => el('td', 'bc', x, r)); return; }
        const ed = (f, val, ph) => { const c = el('td', 'bed', null, r), i2 = el('input', null, null, c); i2.value = val; i2.placeholder = ph || ''; i2.setAttribute('aria-label', FNAME[f] + ' ' + p.label + (ln.unit ? ' ' + ln.unit : '')); i2.autocomplete = 'off'; i2.spellcheck = false; i2.onchange = () => edit(f, ln, i2.value.trim()); if (ln.xs.some(x => S.fix[x.r] && S.fix[x.r][f] != null)) c.classList.add('bfixd'); return c; };
        if (ln.ten) { el('td', 'bten', 'Tenaga', r); el('td', null, '', r); } else { ed('unit', ln.unit, 'kode unit'); ed('impl', ln.impl, '(tanpa implement)'); }
        el('td', 'bc', ln.hm, r); el('td', 'bc', ln.out, r); ed('uom', ln.uom, 'UoM');
      });
    });
    const f = el('tr', 'btot', null, el('tfoot', null, null, t));
    el('td', null, 'Total', f); el('td', 'bc', fmtN(tot.hkT), f); el('td', 'bc', fmtN(tot.hkO), f); el('td', null, '', f).colSpan = 2; el('td', 'bc', fmtN(tot.hm), f);
    el('td', 'bc', outTxt(tot.out) || '-', f).colSpan = 2;
    holder.appendChild(t);
  };
  // ubah Unit / Implement (ikut ke semua baris di file ini yang namanya tampil sama) atau UoM (hanya baris ini); kosong = kembali ke isi file
  const edit = (f, ln, v) => {
    let rows = f === 'uom' ? ln.xu : ln.xs, more = 0;
    if (f === 'unit' || (f === 'impl' && ln.impl)) {
      const cur = key(f === 'unit' ? ln.unit : ln.impl), same = y => y.k && txt(y.v.unit) && (f === 'unit' ? key(uCode(y.v.unit, m)) : key(y.v.impl)) === cur;
      const extra = S.B.rows.filter(y => !rows.includes(y) && same(y) && (v || (S.fix[y.r] && S.fix[y.r][f] != null)));
      more = extra.length; rows = rows.concat(extra);
    }
    rows.forEach(x => setFix(x.r, f, v && uRaw(v) === uRaw(x.raw[f]) ? '' : v));   // sama dengan isi file = bukan perbaikan
    checkBkm(S.B, S.M, S.fix); saveFix(); renderOlah(root, toast);
    if (toast) toast(FNAME[f] + (v ? ' diubah menjadi "' + v + '"' : ' dikembalikan ke isi file') + ' untuk ' + (rows.length - more) + ' baris' + (more ? ', juga ' + more + ' baris lain dengan nama yang sama' : '') + '.');
  };
  sel.forEach(d => {
    if (!S.o.d) { const hr = el('tr', 'bdate', null, lb), c = el('td', null, d === '?' ? 'Tanggal tidak valid' : dmy(d) + ' ' + hariOf(d), hr); c.colSpan = 5; }
    [...D.get(d).values()].sort((a, b) => a.label.localeCompare(b.label)).forEach(n => node(n, d + '|' + key(n.label), 1));
  });
  ex.onclick = () => {                                                              // buka semua WO & Operasi untuk tanggal terpilih
    sel.forEach(d => [...D.get(d).values()].forEach(n => { const p = d + '|' + key(n.label); S.o.open[p] = true; kidsOf(n).forEach((k, i) => { S.o.open[p + '>' + i + ':' + key(k.label)] = true; }); }));
    renderOlah(root, toast);
  };
  cl.onclick = () => { S.o.open = {}; renderOlah(root, toast); };
  lw.appendChild(lt);

  /* ---------- kanan: WO pilihan (tidak terhubung dengan kiri) ---------- */
  el('h3', null, 'WO', R);
  const docs = (S.wos || []).slice().sort((a, b) => String(a.no).localeCompare(String(b.no))), cr = el('div', 'bk-hctl', null, R);
  const W = docs.find(d => d.id === S.o.pick) || null, pf = el('div', 'bk-wpf', null, cr); el('span', null, 'Pilih WO', pf);
  woPicker(pf, docs, W ? W.id : '', id => { S.o.pick = id; S.o.wd = ''; renderOlah(root, toast); }, 'Pilih WO');
  if (!W) { el('p', 'bk-sumline', docs.length ? 'Pilih WO untuk melihat baris Operation-nya. No WO yang ada di BKM bisa dilihat di sebelah kiri.' : 'Daftar WO tidak tersedia.', R); }
  else {
    const plan = r => txt(r.open) || txt(r.hk) || (r.units || []).some(u => !u.x && txt(u.code));   // baris yang punya rencana
    const all = (W.rows || []).map((r, i) => ({ r, i, iso: r.date || W.start || '' })), rows = all.filter(x => plan(x.r)), wd = [...new Set(rows.map(x => x.iso))].sort();
    const ws = el('select', null, null, lbl(cr, 'Tanggal'));
    el('option', null, 'Semua tanggal (' + wd.length + ')', ws).value = '';
    wd.forEach(d => { el('option', null, d ? dmy(d) + ' ' + hariOf(d) : '-', ws).value = d; });
    if (S.o.wd && !wd.includes(S.o.wd)) S.o.wd = '';
    ws.value = S.o.wd || ''; ws.onchange = () => { S.o.wd = ws.value; renderOlah(root, toast); };
    const vis = rows.filter(x => !S.o.wd || x.iso === S.o.wd), sm = f => fmtN(vis.reduce((a, x) => a + nWO(x.r[f]), 0));
    el('p', 'bk-sumline', [W.dept, W.m1 && 'Mandor ' + W.m1, vis.length + ' baris rencana', 'Open ' + sm('open'), 'HK rencana ' + sm('hk'), all.length > rows.length && (all.length - rows.length) + ' baris di luar rencana tidak ditampilkan'].filter(Boolean).join(' · '), R);
    const rw = el('div', 'bk-scroll', null, R), t = el('table', 'bk-tab bk-ow'), hr = el('tr', null, null, el('thead', null, null, t)), tb = el('tbody', null, null, t);
    ['No', 'Tanggal', 'Shift · Paddock', 'Deskripsi', 'Open', 'HK rencana', 'Unit rencana · Est'].forEach(h => el('th', null, h, hr));
    vis.forEach(({ r, i, iso }) => {
      const tr = el('tr', null, null, tb);
      el('td', 'bn', String(i + 1), tr); el('td', 'bnw', iso ? dmy(iso) : '-', tr);
      el('td', 'bnw', (txt(r.shift) ? 'Shift ' + txt(r.shift) + ' · ' : '') + (txt(r.paddock) || '-'), tr);
      el('td', 'bds', txt(r.desc) || '-', tr).title = txt(r.desc);
      ['open', 'hk'].forEach(f => el('td', 'bc', txt(r[f]) || '-', tr));
      const pc = el('td', 'bun', null, tr);
      (r.units || []).filter(u => !u.x && txt(u.code)).forEach(u => el('div', null, txt(u.code) + (txt(u.impl) ? ' \u21b3 ' + txt(u.impl) : '') + (txt(u.jlh) && txt(u.jlh) !== '1' ? ' \u00d7 ' + txt(u.jlh) : '') + (txt(u.est) ? ' · ' + txt(u.est) + ' ' + (txt(u.estu) || 'HM') : ''), pc));
      if (!pc.childNodes.length) pc.textContent = '-';
    });
    if (!vis.length) el('p', 'bk-cap', 'Tidak ada baris rencana di tanggal ini.', R);
    rw.appendChild(t); rw.scrollTop = keepR;
  }
  lw.scrollTop = keepL;
  renderInc(root, toast);
}

/* ======================= INCURSION: data BKM (kiri) ditarik ke lembar WO (kanan), preview, lalu Kirim =======================
 * Yang ditarik: baris paddock (tanggal + operasi + paddock) atau satu Operasi (semua paddock-nya, dicocokkan otomatis dengan
 * baris WO bertanggal & paddock sama; yang tidak ada = baris baru). Dilepas di area "baris baru" = baris di luar rencana (Open kosong).
 * Pemetaan: Jlh Realisasi = HK tenaga + operator/driver; Close = total output ber-UoM Ha (bila ada);
 * realisasi unit: unit, implement, Jlh 1, HM/Rit = HM/KM (UoM ikut Est unit rencana, selain itu HM), Output = output unit ber-UoM Ha/m/rit.
 * Isi yang sudah ada diganti (unit yang sama diganti, unit lain tetap). Kirim = WO dibuka di Input Realisasi, diisi, lalu disimpan
 * seperti Simpan biasa (tercatat di Riwayat). Sebelum menulis dicek ulang: bila baris WO berubah sejak preview, pengiriman dibatalkan. */
const OUOM = { ha: 'Ha', m: 'm', rit: 'rit' };
function incItems(D, iso) {                     // baris paddock untuk satu tanggal
  const out = [];
  [...(D.get(iso) || new Map())].sort((a, b) => a[1].label.localeCompare(b[1].label)).forEach(([wk, w]) =>
    [...w.kids].sort((a, b) => a[1].label.localeCompare(b[1].label)).forEach(([ok, o]) =>
      [...o.kids].sort((a, b) => a[1].label.localeCompare(b[1].label)).forEach(([pk, p]) => {
        const x0 = p.xs[0], pad = txt((S.fix[x0.r] || {}).pad) || txt(x0.v.pad);
        out.push({ key: iso + '|' + wk + '|' + ok + '|' + pk, iso, wo: w.label, wk, op: o.label, ok, code: o.code, full: o.full, pad, sh: shOf(x0.v.shift), label: p.label, xs: p.xs });
      })));
  return out;
}
// nilai yang dikirim dari sekumpulan baris paddock BKM (digabung bila beberapa ke baris WO yang sama)
function incVals(items, m) {
  const xs = items.flatMap(it => it.xs), s = stats(xs, m), units = new Map(), skip = {};
  let ha = s.ha;
  s.units.forEach(u => {
    const kk = key(u.code); if (!units.has(kk)) units.set(kk, { code: u.code, impl: '', hm: 0, out: 0, ouom: '' });
    const U = units.get(kk); if (!U.impl && u.impl) U.impl = u.impl; U.hm += u.hm;
    Object.entries(u.out).forEach(([uo, v]) => {
      if (key(uo) === 'ha') ha += v;
      const o = OUOM[key(uo)];
      if (o && (!U.ouom || U.ouom === o)) { U.ouom = o; U.out += v; } else if (v) addTo(skip, uo, v);
    });
  });
  Object.entries(s.oth).forEach(([uo, v]) => addTo(skip, uo, v));
  return { hk: s.hkT + s.hkO, ha, units: [...units.values()], skip };
}
const fmtV = n => n ? fmtN(n) : '';
// baris WO setelah diisi data BKM (ganti): Jlh Realisasi, Close (bila ada Ha), unit sama diganti, unit lain tetap
function incApply(r, V) {
  const L = (r.units || []).map(u => Object.assign({}, u));
  V.units.forEach(b => {
    let e = L.find(x => !x.x && key(x.code) === key(b.code)) || L.find(x => x.x && key(x.rcode) === key(b.code));
    if (!e) { e = { code: '', impl: '', jlh: '', est: '', estu: 'HM', x: true }; L.push(e); }
    Object.assign(e, { rcode: b.code, rimpl: b.impl || (!e.x ? txt(e.impl) : ''), rjlh: '1', rhm: fmtV(b.hm), rhmu: (!e.x && txt(e.estu)) || 'HM', rout: fmtV(b.out), ruom: b.out ? b.ouom : (e.ruom || 'Ha') });
  });
  return { uom: fmtV(V.hk), close: V.ha ? fmtN(V.ha) : txt(r.close), units: L };
}
const uTxt = u => (txt(u.rcode) || txt(u.code)) + (u.x ? ' (luar rencana)' : '') + (txt(u.rhm) || txt(u.rout) ? ' · ' + (txt(u.rhm) || '0') + ' ' + (txt(u.rhmu) || 'HM') + (txt(u.rout) ? ' · ' + txt(u.rout) + ' ' + (txt(u.ruom) || '') : '') : ' · (belum ada realisasi)');
const rowSig = r => [txt(r.date), shOf(r.shift), key(r.paddock), txt(r.uom), txt(r.close), (r.units || []).map(u => [key(u.code), key(u.rcode), txt(u.rhm), txt(u.rout), u.x ? 1 : 0].join(':')).join(',')].join('|');

// rencana pengiriman: kelompok per baris tujuan
const padIt = pad => S.M.pads && txt(pad) ? getPaddock(S.M.pads, txt(pad)) : null;
function incPlan(W, m) {
  const A = S.inc.asg, groups = new Map(), items = incItems(S.inc.D, S.inc.d).filter(it => A.has(it.key));
  items.forEach(it => {
    const t = A.get(it.key), gk = t === 'new' ? 'new|' + it.iso + '|' + it.sh + '|' + key(it.pad) + '|' + (it.code || key(it.full)) : 'r' + t;
    if (!groups.has(gk)) groups.set(gk, { row: t === 'new' ? -1 : t, items: [] });
    groups.get(gk).items.push(it);
  });
  return [...groups.values()].sort((a, b) => (a.row < 0) - (b.row < 0) || a.row - b.row).map(g => {
    const it0 = g.items[0], V = incVals(g.items, m), notes = [];
    let before, after, row = null;
    if (g.row >= 0) {
      row = W.rows[g.row]; before = { uom: txt(row.uom), close: txt(row.close), units: row.units || [] }; after = incApply(row, V);
      const iso = row.date || W.start || '';
      if (iso !== it0.iso) notes.push('Tanggal baris WO ' + (iso ? dmy(iso) : '-') + ' berbeda dengan BKM ' + dmy(it0.iso) + '.');
      if (key(row.paddock) !== key(it0.pad)) notes.push('Paddock baris WO ' + (txt(row.paddock) || '-') + ' berbeda dengan BKM ' + it0.pad + '.');
    } else {
      const op = it0.code && S.M.ops ? getOpByCode(S.M.ops, it0.code) : null;
      g.nw = { iso: it0.iso, sh: it0.sh || '1', pad: it0.pad, code: it0.code || '', desc: op ? txt(op.desc) : it0.full };
      before = { uom: '', close: '', units: [] }; after = incApply({ units: [] }, V);
      notes.push('Baris baru di luar rencana (Open kosong)' + (it0.sh ? '' : ', Shift 1') + '.');
    }
    const pad = row ? txt(row.paddock) : g.nw.pad, pit = padIt(pad);
    if (!row && pit) g.nw.pad = pit.paddock;                // nama resmi (mis. km5 -> KM5)
    if (pad && S.M.pads && !pit) { g.bad = true; notes.unshift('Paddock "' + pad + '" tidak ada di Master Paddock maupun Lokasi Overhead, WO akan menolaknya. Perbaiki di Cek BKM (Perbaikan Paddock), atau minta admin menambahkannya di menu Lokasi Overhead.'); }
    else if (pit && pit.oh) { after.close = before.close; notes.push('Lokasi overhead: Close tidak diisi; HK & HM dibagi ke paddock di Laporan.'); }
    if (Object.keys(V.skip).length) notes.push('Tidak dikirim (UoM tidak ada di WO): ' + outTxt(V.skip) + '.');
    return Object.assign(g, { V, before, after, notes, sig: row ? rowSig(row) : '' });
  });
}

function renderInc(root, toast) {
  const old = root.querySelector('#bkInc'), keepL = old ? (old.querySelector('.bi-l .bi-sc') || {}).scrollTop || 0 : 0, keepR = old ? (old.querySelector('.bi-r .bi-sc') || {}).scrollTop || 0 : 0;
  if (old) old.remove();
  if (!S.inc || !S.inc.open) return;
  const I = S.inc, m = umap(), D = I.D = olahBkm(S.B, S.fix), dates = [...D.keys()].filter(d => d !== '?').sort();
  if (!dates.includes(I.d)) I.d = dates[0];
  const docs = (S.wos || []).slice().sort((a, b) => String(a.no).localeCompare(String(b.no))), W = docs.find(d => d.id === I.wo) || null;
  const ov = el('div', 'bk-inc', null, root); ov.id = 'bkInc';   // di dalam Sandbox: ikut tersembunyi bila pindah halaman ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Incursion: kirim data BKM ke WO');
  const box = el('div', 'bi-box', null, ov), hd = el('div', 'bi-hd', null, box);
  el('h3', null, 'Incursion', hd); el('span', 'bi-sub', 'Tarik baris paddock BKM (kiri) ke baris WO (kanan), cek preview, lalu Kirim.', hd);
  const x = el('button', 'bi-x', '\u00d7', hd); x.type = 'button'; x.title = 'Tutup'; x.setAttribute('aria-label', 'Tutup Incursion');
  const close = () => { if (I.asg.size && !I.preview && !confirm('Tutup Incursion? Pilihan yang belum dikirim akan hilang.')) return; I.open = false; I.asg.clear(); I.preview = false; renderInc(root, toast); };
  x.onclick = close; ov.onkeydown = e => { if (e.key === 'Escape') close(); };
  const body = el('div', 'bi-body', null, box), foot = el('div', 'bi-ft', null, box);
  const rerender = () => renderInc(root, toast);
  const items = incItems(D, I.d), A = I.asg;
  [...A.keys()].forEach(k => { if (!items.some(it => it.key === k)) A.delete(k); });

  if (I.preview && W) return incPreview(body, foot, W, m, root, toast);

  /* ---- kiri: data BKM ---- */
  const L = el('div', 'bi-l', null, body);
  const dl = el('label', 'bi-f', null, L); el('span', null, 'Tanggal BKM', dl); const ds = el('select', null, null, dl);
  dates.forEach(d => { const o = el('option', null, dmy(d) + ' ' + hariOf(d) + ' · ' + D.get(d).size + ' WO', ds); o.value = d; });
  ds.value = I.d; ds.onchange = () => { I.d = ds.value; A.clear(); I.sel = null; rerender(); };
  el('p', 'bk-hint', 'Tarik kartu paddock (atau judul Operasi untuk semua paddock-nya) ke baris WO. Tanpa mouse: klik kartu, lalu klik baris tujuan.', L);
  const ls = el('div', 'bi-sc', null, L);
  const tgt = t => t === 'new' ? 'baris baru' : 'baris ' + (t + 1);
  let lastW = '', lastO = '';
  items.forEach(it => {
    if (it.wk !== lastW) { lastW = it.wk; lastO = ''; el('div', 'bi-wo', null, ls).append(el('span', 'blb', 'WO'), ' ' + it.wo); }
    if (it.ok !== lastO) {
      lastO = it.ok; const ops = items.filter(y => y.wk === it.wk && y.ok === it.ok), oh = el('div', 'bi-op' + (I.sel && I.sel.op === it.wk + '|' + it.ok ? ' sel' : ''), null, ls);
      oh.append(el('span', 'blb', 'Operasi'), ' ' + it.op + ' ', el('small', null, '(' + ops.length + ' paddock · tarik untuk semua)'));
      oh.draggable = true; oh.tabIndex = 0; oh.title = it.full;
      oh.ondragstart = e => { e.dataTransfer.setData('text/plain', 'op:' + it.wk + '|' + it.ok); I.drag = { op: it.wk + '|' + it.ok }; };
      oh.onclick = () => { I.sel = I.sel && I.sel.op === it.wk + '|' + it.ok ? null : { op: it.wk + '|' + it.ok }; rerender(); };
      oh.onkeydown = e => { if (e.key === 'Enter') oh.onclick(); };
    }
    const s = stats(it.xs, m), V = incVals([it], m), c = el('div', 'bi-card' + (A.has(it.key) ? ' asg' : '') + (I.sel && I.sel.item === it.key ? ' sel' : '') + ((I.sent || new Set()).has(it.key) ? ' sent' : ''), null, ls);
    c.draggable = true; c.tabIndex = 0; c.setAttribute('aria-label', 'Paddock ' + it.label);
    const t1 = el('div', 'bi-ct', null, c); el('span', 'blb pd', 'Paddock', t1); el('b', null, ' ' + it.label, t1);
    if (s.warn) el('span', 'bwarn', ' \u26a0 ' + s.warn, t1);
    const pit = padIt(it.pad); if (pit && pit.oh) el('span', 'bi-oh', 'Overhead', t1); else if (it.pad && S.M.pads && !pit) el('span', 'bi-unk', 'tidak ada di master', t1);
    el('div', 'bi-cd', 'Tenaga ' + fmtN(s.hkT) + ' + Operator/Driver ' + fmtN(s.hkO) + ' = HK ' + fmtN(V.hk) + (V.ha ? ' · ' + fmtN(V.ha) + ' Ha' : ''), c);
    if (s.hkM) el('div', 'bmn', 'HK mandor ' + fmtN(s.hkM) + ' tidak dihitung', c);
    if (V.units.length) el('div', 'bi-cd', V.units.map(u => u.code + (u.hm ? ' ' + fmtN(u.hm) : '') + (u.out ? ' · ' + fmtN(u.out) + ' ' + u.ouom : '')).join(' | '), c);
    if (A.has(it.key)) { const b = el('div', 'bi-badge', '\u2192 ' + tgt(A.get(it.key)) + ' ', c), u = el('button', 'bk-un', 'batal', b); u.type = 'button'; u.onclick = e => { e.stopPropagation(); A.delete(it.key); rerender(); }; }
    else if ((I.sent || new Set()).has(it.key)) el('div', 'bi-badge ok', '\u2713 sudah dikirim', c);
    c.ondragstart = e => { e.dataTransfer.setData('text/plain', 'it:' + it.key); I.drag = { item: it.key }; };
    c.onclick = () => { I.sel = I.sel && I.sel.item === it.key ? null : { item: it.key }; rerender(); };
    c.onkeydown = e => { if (e.key === 'Enter') c.onclick(); };
  });
  if (!items.length) el('p', 'bk-empty', 'Tidak ada baris berkode K di tanggal ini.', ls);

  /* ---- kanan: lembar WO ---- */
  const R = el('div', 'bi-r', null, body);
  const wl = el('div', 'bi-f', null, R); el('span', null, 'WO tujuan', wl);
  woPicker(wl, docs, W ? W.id : '', id => { I.wo = id; A.clear(); rerender(); }, 'WO tujuan');
  const drop = t => {                                                                  // lepas / klik ke tujuan t (indeks baris atau 'new')
    const src = I.drag || I.sel; I.drag = null; if (!src || !W) return;
    if (src.item) A.set(src.item, t);
    else if (src.op) items.filter(it => it.wk + '|' + it.ok === src.op).forEach(it => {   // Operasi: tiap paddock ke baris bertanggal & paddock sama
      const i = (W.rows || []).findIndex(r => (r.date || W.start) === it.iso && key(r.paddock) === key(it.pad) && (!it.sh || shOf(r.shift) === it.sh));
      A.set(it.key, i >= 0 ? i : 'new');
    });
    I.sel = null; rerender();
  };
  const tz = (node, t) => {
    node.ondragover = e => { e.preventDefault(); node.classList.add('over'); };
    node.ondragleave = () => node.classList.remove('over');
    node.ondrop = e => { e.preventDefault(); node.classList.remove('over'); drop(t); };
    node.onclick = () => { if (I.sel) drop(t); };
  };
  if (!W) el('p', 'bk-sumline', 'Pilih WO tujuan.', R);
  else if (W.closed) el('p', 'bk-err', 'WO ini sudah di-close: tidak bisa diisi.', R);
  else {
    const only = el('label', 'bi-chk', null, R), cb = el('input', null, null, only); cb.type = 'checkbox'; cb.checked = I.only !== false; el('span', null, ' Hanya baris tanggal ' + dmy(I.d), only);
    cb.onchange = () => { I.only = cb.checked; rerender(); };
    const sc = el('div', 'bi-sc', null, R), t = el('table', 'bk-tab bi-wt'), h = el('tr', null, null, el('thead', null, null, t)), tb = el('tbody', null, null, t);
    ['No', 'Tanggal', 'Shift · Paddock', 'Deskripsi', 'Open', 'Close', 'Jlh Realisasi', 'Unit'].forEach(x => el('th', null, x, h));
    (W.rows || []).forEach((r, i) => {
      const iso = r.date || W.start || ''; if (I.only !== false && iso !== I.d) return;
      const tr = el('tr', 'bi-row' + (I.sel ? ' pick' : ''), null, tb); tz(tr, i);
      el('td', 'bn', String(i + 1), tr); el('td', 'bnw', iso ? dmy(iso) : '-', tr);
      el('td', 'bnw', (txt(r.shift) ? 'Shift ' + txt(r.shift) + ' · ' : '') + (txt(r.paddock) || '-'), tr);
      el('td', 'bds', txt(r.desc) || '-', tr).title = txt(r.desc);
      ['open', 'close', 'uom'].forEach(f => el('td', 'bc', txt(r[f]) || '-', tr));
      const uc = el('td', 'bun', null, tr); (r.units || []).forEach(u => el('div', null, uTxt(u), uc)); if (!(r.units || []).length) uc.textContent = '-';
      const got = items.filter(it => A.get(it.key) === i);
      if (got.length) { const nr = el('tr', 'bi-in', null, tb), c = el('td', null, '\u21b3 masuk dari BKM: ' + got.map(it => it.label + ' (' + it.op + ')').join('; '), nr); c.colSpan = 8; }
    });
    const nz = el('div', 'bi-new', '\uff0b Lepas di sini untuk membuat baris baru (di luar rencana, Open kosong)', R); tz(nz, 'new');
    const gn = items.filter(it => A.get(it.key) === 'new'); if (gn.length) el('div', 'bi-in2', '\u21b3 baris baru dari BKM: ' + gn.map(it => it.label + ' (' + it.op + ')').join('; '), R);
    sc.appendChild(t); setTimeout(() => { sc.scrollTop = keepR; }, 0);
  }
  setTimeout(() => { ls.scrollTop = keepL; }, 0);

  /* ---- bawah ---- */
  el('span', 'bi-cnt', A.size ? A.size + ' baris paddock BKM siap dikirim' + (W ? ' ke ' + (W.no || 'WO') : '') : 'Belum ada yang ditarik ke WO.', foot);
  const clr = el('button', 'bk-sv g', 'Hapus semua pilihan', foot); clr.type = 'button'; clr.disabled = !A.size; clr.onclick = () => { A.clear(); rerender(); };
  const pv = el('button', 'bk-olah', 'Preview \u2192', foot); pv.type = 'button'; pv.disabled = !A.size || !W || W.closed;
  pv.onclick = async () => { pv.disabled = true; pv.textContent = 'Memuat versi terbaru…'; try { S.wos = await S.ctx.list(); } catch (e) { } I.preview = true; rerender(); };
  setTimeout(() => (ov.querySelector('.bi-x') || ov).focus(), 0);
}

function incPreview(body, foot, W, m, root, toast) {
  const I = S.inc, P = incPlan(W, m), rerender = () => renderInc(root, toast);
  const sc = el('div', 'bi-sc bi-pv', null, body);
  el('p', 'bk-hint', 'Preview: isi baris WO sebelum (abu-abu) dan sesudah (hijau). Yang sudah ada diganti; unit lain di baris itu tidak berubah. Kirim = disimpan langsung ke WO ' + (W.no || '') + ' dan tercatat di Riwayat.', sc);
  const t = el('table', 'bk-tab bi-pt'), h = el('tr', null, null, el('thead', null, null, t)), tb = el('tbody', null, null, t);
  ['Baris WO', 'Dari BKM', 'Jlh Realisasi', 'Close', 'Unit', 'Catatan'].forEach(x => el('th', null, x, h));
  const ba = (a, b) => { const c = el('td', 'bc'); if (txt(a) !== txt(b)) { el('span', 'bi-old', txt(a) || '-', c); c.append(' \u2192 '); el('span', 'bi-newv', txt(b) || '-', c); } else c.textContent = txt(b) || '-'; return c; };
  P.forEach(g => {
    const tr = el('tr', g.bad ? 'bi-bad' : null, null, tb), r = g.row >= 0 ? W.rows[g.row] : null;
    const c0 = el('td', 'bnw', null, tr);
    if (r) { el('b', null, 'Baris ' + (g.row + 1), c0); el('div', null, dmy(r.date || W.start || '') + ' · ' + (txt(r.shift) ? 'Shift ' + txt(r.shift) + ' · ' : '') + txt(r.paddock), c0); }
    else { el('b', null, 'Baris baru', c0); el('div', null, dmy(g.nw.iso) + ' · Shift ' + g.nw.sh + ' · ' + g.nw.pad, c0); el('div', 'bna', g.nw.desc, c0); }
    el('td', null, g.items.map(it => it.label + ' · ' + it.op).join('\n'), tr).style.whiteSpace = 'pre-line';
    tr.appendChild(ba(g.before.uom, g.after.uom)); tr.appendChild(ba(g.before.close, g.after.close));
    const uc = el('td', 'bun', null, tr), bu = g.before.units.map(uTxt), au = g.after.units.map(uTxt);
    au.forEach((u, i) => { const d = el('div', null, null, uc); if (bu[i] !== u) { if (bu[i]) { el('span', 'bi-old', bu[i], d); d.append(' \u2192 '); } el('span', 'bi-newv', u, d); } else d.textContent = u; });
    if (!au.length) uc.textContent = '-';
    el('td', 'bwm', g.notes.join(' '), tr);
  });
  sc.appendChild(t);
  const nb = P.filter(g => g.bad).length;
  el('span', 'bi-cnt' + (nb ? ' bad' : ''), nb ? nb + ' baris paddock-nya tidak dikenal (lihat Catatan). Perbaiki dulu sebelum mengirim.' : P.length + ' baris WO akan diisi (' + P.filter(g => g.row < 0).length + ' baris baru).', foot);
  const bk = el('button', 'bk-sv g', '\u2190 Kembali', foot); bk.type = 'button'; bk.onclick = () => { I.preview = false; rerender(); };
  const go = el('button', 'bk-olah', 'Kirim ke WO ' + (W.no || ''), foot); go.type = 'button'; go.disabled = !!nb;
  go.onclick = async () => {
    if (!confirm('Kirim data BKM ke WO ' + (W.no || '') + '?\n' + P.length + ' baris akan disimpan dan tercatat di Riwayat.')) return;
    go.disabled = bk.disabled = true; go.textContent = 'Mengirim…';
    const send = P.map(g => g.row >= 0 ? { row: g.row, sig: g.sig, uom: g.after.uom, close: g.after.close, units: g.after.units } : Object.assign({ row: -1, uom: g.after.uom, close: g.after.close, units: g.after.units }, g.nw));
    let ok = false;
    try { ok = S.ctx && S.ctx.send ? await S.ctx.send(W.id, send, rowSig) : false; } catch (e) { toast && toast('Gagal mengirim: ' + e.message); }
    if (ok) { I.sent = I.sent || new Set(); P.forEach(g => g.items.forEach(it => I.sent.add(it.key))); I.asg.clear(); I.preview = false; try { S.wos = await S.ctx.list(); } catch (e) { } }
    else { go.disabled = bk.disabled = false; go.textContent = 'Kirim ke WO ' + (W.no || ''); }
    if (S.ctx && S.ctx.back) S.ctx.back(); else rerender();
  };
}
