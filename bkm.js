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
import { loadOps, getOpByCode } from './operation.js';

const key = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const txt = s => String(s == null ? '' : s).trim();
const COLS = { hari: ['hari'], tgl: ['tanggal', 'tgl'], mandor: ['namamandor'], nama: ['namakaryawan'], abs: ['kodeabsensi', 'kodeabsen', 'kodeabs', 'absensi'], hk: ['hk'],
  desc: ['desc', 'deskripsi'], wo: ['nowo', 'nomorwo'], pad: ['blockpaddockcostcenter', 'blockpaddock', 'paddock'] };
const LETTER = { hari: 'A', tgl: 'B', mandor: 'G', nama: 'I', abs: 'K', hk: 'L', desc: 'N', wo: 'O', pad: 'Q' };
const FNAME = { hari: 'Hari', tgl: 'Tanggal', mandor: 'Nama Mandor', nama: 'Nama Karyawan', abs: 'Kode Absensi', hk: 'HK', desc: 'Desc', wo: 'No WO', pad: 'Paddock' };
const colNo = l => [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export const RULES = [['tgl', 'Tanggal'], ['nama', 'Nama mandor & karyawan'], ['abs', 'Kode absensi'], ['hk', 'HK'], ['wo', 'No WO'], ['desc', 'Deskripsi (kode operasi)'], ['pad', 'Paddock']];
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
const F = ['hari', 'tgl', 'mandor', 'nama', 'abs', 'hk', 'desc', 'wo', 'pad'];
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
    if (!x.k) return;                                   // aturan HK, No WO, Desc, Paddock hanya untuk kode K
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
      else if (M.pads && !getPaddock(M.pads, txt(v.pad))) add('pad', 'pad', 'Paddock "' + txt(v.pad) + '" tidak ada di Master Paddock.');
    }
    x.padFix = !!pf || w.some(z => z.k === 'pad');
  });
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
const S = { B: null, name: '', sig: '', fix: {}, err: '', M: { ops: null, pads: null }, f: { d: '', show: 'all', q: '' }, edit: null };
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
  const [o, p] = await Promise.allSettled([loadOps(), loadPaddocks()]);
  S.M = { ops: o.status === 'fulfilled' ? o.value : null, pads: p.status === 'fulfilled' ? p.value : null };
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

export function renderBkm(root, toast) {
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
      S.B = parseBkm(rows); S.name = f.name; S.sig = f.name + '|' + f.size + '|' + f.lastModified; S.err = ''; S.edit = null;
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
  el('p', 'bk-hint', 'HK, No WO, Deskripsi, dan Paddock hanya dicek untuk baris berkode absensi K (' + nK + ' baris). Klik kotak di atas untuk menampilkan barisnya saja. Tombol Solve: Hari & HK ganda otomatis, lainnya isi perbaikan sendiri. Perbaikan hanya tersimpan di browser ini, file Excel tidak diubah.', body);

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
    ['Baris', 'Hari', 'Tanggal', 'Nama Mandor (G)', 'Nama Karyawan (I)', 'Abs (K)', 'HK (L)', 'No WO (O)', 'Deskripsi (N)', 'Paddock (Q)'].concat(showFix ? ['Perbaikan Paddock'] : [], ['Peringatan']).forEach(h => el('th', null, h, hr));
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
      cell('hari', ''); cell('tgl', 'bnw'); cell('mandor', ''); cell('nama', ''); cell('abs', 'bc');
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
          if (w.f === 'tgl') i.placeholder = 'dd/mm/yyyy'; if (w.f === 'abs') i.placeholder = 'K / L / M';
          const ok = el('button', 'bk-sv', 'OK', line), no = el('button', 'bk-sv g', 'Batal', line); ok.type = no.type = 'button';
          const go = () => {
            let v = i.value.trim();
            if (w.f === 'abs') v = v.toUpperCase();
            if (w.f === 'tgl' && v && !toIso(v)) { toast && toast('Tanggal tidak dikenali. Tulis seperti 02/12/2026.'); i.focus(); return; }
            if (w.f === 'tgl' && v) v = dmy(toIso(v));
            S.edit = null; setFix(x.r, w.f, v); redo();
          };
          ok.onclick = go; no.onclick = () => { S.edit = null; renderBkm(root, toast); };
          i.onkeydown = e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') no.onclick(); };
          setTimeout(() => { i.focus(); i.select(); }, 0);
          return;
        }
        el('span', null, '\u26a0 ' + w.msg + ' ', line);
        const b = el('button', 'bk-sv', 'Solve', line); b.type = 'button';
        b.title = w.auto ? (w.how ? 'Otomatis, ' + w.how : 'Otomatis: ' + FNAME[w.f] + ' = ' + shown(w.f, w.auto[w.f])) : w.f === 'pad' ? 'Isi kolom Perbaikan Paddock (bebas)' : 'Isi perbaikan ' + FNAME[w.f];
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
      if (!x.k) el('div', 'bna', ['L', 'M'].includes(x.v.abs) ? 'Kode ' + x.v.abs + ': HK, No WO, Deskripsi, Paddock tidak dicek.' : 'HK, No WO, Deskripsi, Paddock belum dicek (kode absensi bukan K).', wc);
    });
    wrap.replaceChildren(t);
  }
  draw();
  wrap.scrollTop = keep;
}
