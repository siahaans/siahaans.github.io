/* bkm.js - Sandbox: Cek BKM (Buku Kerja Mandor) dari file Excel. Hanya pengecekan, tidak menyimpan / mengubah apa pun di WO atau Firebase.
 *
 * Sheet "BKM Mandor"; kolom dicari dari judulnya, bila tidak ketemu pakai huruf kolom template (B Tanggal, G Nama Mandor, I Nama Karyawan,
 * K Kode Absensi, L HK, N Desc, O No WO, Q Block/Paddock/Cost Center).
 * Aturan (semua baris):        1 Tanggal valid (+ cocok dengan Hari & Periode bila ada)  2 Nama mandor & karyawan terisi  3 Kode absensi K / L / M
 * Aturan (hanya kode absensi K): 4 HK terisi & total HK satu karyawan per tanggal maks 1   5 No WO terisi
 *                                6 Desc terisi, 8 digit pertama ada di Master Operation     7 Paddock terisi & ada di Master Paddock
 *                                  (bila tidak: kolom Perbaikan, isinya bebas; disimpan di browser ini saja)
 */
import { readSheet } from './xlsx-read.js?v=3';
import { loadPaddocks, getPaddock } from './paddock.js?v=24';
import { loadOps, getOpByCode } from './operation.js';

const key = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const txt = s => String(s == null ? '' : s).trim();
const COLS = { hari: ['hari'], tgl: ['tanggal', 'tgl'], mandor: ['namamandor'], nama: ['namakaryawan'], abs: ['kodeabsensi', 'kodeabsen', 'kodeabs', 'absensi'], hk: ['hk'],
  desc: ['desc', 'deskripsi'], wo: ['nowo', 'nomorwo'], pad: ['blockpaddockcostcenter', 'blockpaddock', 'paddock'] };
const LETTER = { hari: 'A', tgl: 'B', mandor: 'G', nama: 'I', abs: 'K', hk: 'L', desc: 'N', wo: 'O', pad: 'Q' };
const colNo = l => [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export const RULES = [['tgl', 'Tanggal'], ['nama', 'Nama mandor & karyawan'], ['abs', 'Kode absensi'], ['hk', 'HK'], ['wo', 'No WO'], ['desc', 'Deskripsi (kode operasi)'], ['pad', 'Paddock']];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BLN = { jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, agt: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, oct: 10, october: 10, nov: 11, nopember: 11, november: 11, des: 12, desember: 12, dec: 12, december: 12 };

/* ---------- tanggal ---------- */
const ymd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return y >= 2000 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ''; };
export function toIso(v) {
  if (typeof v === 'number') return v > 30000 && v < 80000 ? new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10) : '';
  const s = txt(v); let m;
  if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/.exec(s))) return ymd(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);   // dd/mm/yyyy
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/i.exec(s)) && BLN[m[2].toLowerCase()]) return ymd(+m[3], BLN[m[2].toLowerCase()], +m[1]);
  return '';
}
export const dmy = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
const hariOf = iso => HARI[new Date(iso + 'T00:00:00Z').getUTCDay()];
// "Periode : 01 Desember - 31 Desember 2026" -> {from, to}
export function periodeOf(s) {
  const m = /(\d{1,2})\s*([a-z]+)?\.?\s*(\d{4})?\s*(?:-|–|s\.?\s*\/?\s*d\.?|sampai|hingga)\s*(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/i.exec(s || '');
  if (!m || !BLN[m[5].toLowerCase()]) return null;
  const m2 = BLN[m[5].toLowerCase()], m1 = m[2] && BLN[m[2].toLowerCase()] || m2, y1 = +(m[3] || m[6]);
  const from = ymd(y1, m1, +m[1]), to = ymd(+m[6], m2, +m[4]);
  return from && to ? { from, to } : null;
}

/* ---------- baca sheet ---------- */
export function parseBkm(rows) {
  const hi = rows.slice(0, 20).findIndex(r => r.some(v => key(v) === 'namakaryawan'));
  if (hi < 0) throw new Error('Judul kolom "Nama Karyawan" tidak ditemukan di sheet BKM Mandor.');
  const names = rows[hi].map(key), cols = {}, guessed = [];
  Object.entries(COLS).forEach(([k, al]) => { let i = names.findIndex(n => al.includes(n)); if (i < 0 && k === 'abs') i = names.findIndex(n => n.startsWith('kodeabs')); if (i < 0) { i = colNo(LETTER[k]); guessed.push(k); } cols[k] = i; });
  let per = null;
  rows.slice(0, hi).forEach(r => r.forEach(v => { if (!per && /periode/i.test(String(v))) per = periodeOf(String(v)) || periodeOf(String(r.join(' '))); }));
  const out = [];
  rows.slice(hi + 1).forEach(r => {
    const g = k => r[cols[k]];
    if (!['tgl', 'mandor', 'nama', 'abs', 'hk', 'wo', 'desc', 'pad'].some(k => txt(g(k)))) return;
    out.push({ r: r.r, hari: txt(g('hari')), tglRaw: g('tgl'), iso: toIso(g('tgl')), mandor: txt(g('mandor')), nama: txt(g('nama')), abs: txt(g('abs')).toUpperCase(),
      hkRaw: g('hk'), wo: txt(g('wo')), desc: txt(g('desc')), pad: txt(g('pad')) });
  });
  return { rows: out, per, cols, guessed };
}

/* ---------- aturan ---------- */
const hkNum = v => typeof v === 'number' ? v : /^\s*\d+([.,]\d+)?\s*$/.test(String(v ?? '')) ? parseFloat(String(v).replace(',', '.')) : NaN;
const fmtN = n => String(Math.round(n * 1000) / 1000).replace('.', ',');
export function checkBkm(B, M) {      // M = {ops, pads} (null = master gagal dimuat, aturannya dilewati)
  const groups = new Map();
  B.rows.forEach(x => {
    const w = x.w = [], add = (k, msg) => w.push({ k, msg });
    x.k = x.abs === 'K'; x.padBad = false; x.hk = NaN;
    if (!txt(x.tglRaw)) add('tgl', 'Tanggal kosong.');
    else if (!x.iso) add('tgl', 'Tanggal tidak valid: "' + txt(x.tglRaw) + '".');
    else {
      if (x.hari && key(x.hari) !== key(hariOf(x.iso))) add('tgl', 'Hari "' + x.hari + '" tidak sesuai tanggal ' + dmy(x.iso) + ' (' + hariOf(x.iso) + ').');
      if (B.per && (x.iso < B.per.from || x.iso > B.per.to)) add('tgl', 'Tanggal ' + dmy(x.iso) + ' di luar periode (' + dmy(B.per.from) + ' - ' + dmy(B.per.to) + ').');
    }
    if (!x.mandor) add('nama', 'Nama mandor kosong.');
    if (!x.nama) add('nama', 'Nama karyawan kosong.');
    if (!x.abs) add('abs', 'Kode absensi kosong.');
    else if (!['K', 'L', 'M'].includes(x.abs)) add('abs', 'Kode absensi "' + x.abs + '" tidak dikenal (harus K, L, atau M).');
    if (!x.k) return;                                   // aturan HK, No WO, Desc, Paddock hanya untuk kode K
    if (!txt(x.hkRaw)) add('hk', 'HK kosong.');
    else if (isNaN(x.hk = hkNum(x.hkRaw))) add('hk', 'HK bukan angka: "' + txt(x.hkRaw) + '".');
    else if (x.nama && x.iso) { const g = x.iso + '|' + key(x.nama); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
    if (!x.wo) add('wo', 'No WO kosong.');
    if (!x.desc) add('desc', 'Deskripsi kosong.');
    else {
      const c = x.desc.slice(0, 8);
      if (!/^\d{8}$/.test(c)) add('desc', '8 karakter pertama deskripsi bukan kode operasi: "' + c + '".');
      else if (M.ops && !getOpByCode(M.ops, c)) add('desc', 'Kode operasi ' + c + ' tidak ada di Master Operation.');
    }
    if (!x.pad) { x.padBad = true; add('pad', 'Paddock kosong.'); }
    else if (M.pads && !getPaddock(M.pads, x.pad)) { x.padBad = true; add('pad', 'Paddock "' + x.pad + '" tidak ada di Master Paddock.'); }
  });
  groups.forEach(g => {                                   // karyawan yang sama di tanggal yang sama: total HK maks 1
    const sum = g.reduce((a, x) => a + x.hk, 0);
    if (sum > 1 + 1e-9) g.forEach(x => x.w.push({ k: 'hk', msg: 'Total HK ' + x.nama + ' pada ' + dmy(x.iso) + ' = ' + fmtN(sum) + ' (maks 1), di baris ' + g.map(y => y.r).join(', ') + '.' }));
  });
  return B;
}

/* ---------- tampilan ---------- */
const S = { B: null, name: '', sig: '', fix: {}, err: '', M: { ops: null, pads: null }, f: { d: '', show: 'all', q: '' } };
const FIXK = s => 'bkmFix:' + s;
const saveFix = () => { try { localStorage.setItem(FIXK(S.sig), JSON.stringify(S.fix)); } catch (e) { } };
const fixOf = x => x.padBad ? txt(S.fix[x.r]) : '';
const open = x => x.w.filter(w => !(w.k === 'pad' && fixOf(x)));   // peringatan yang masih terbuka (paddock yang sudah diperbaiki dianggap selesai)
const el = (t, c, x, p) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (p) p.appendChild(e); return e; };
const MAXR = 600;

async function masters() {
  const [o, p] = await Promise.allSettled([loadOps(), loadPaddocks()]);
  S.M = { ops: o.status === 'fulfilled' ? o.value : null, pads: p.status === 'fulfilled' ? p.value : null };
}

export function renderBkm(root, toast) {
  root.textContent = '';
  const top = el('div', 'bk-up', null, root);
  const lab = el('label', 'bk-file', null, top), inp = el('input', null, null, lab); inp.type = 'file'; inp.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  el('span', null, S.B ? 'Ganti file BKM' : 'Pilih file BKM (.xlsx)', lab);
  const info = el('div', 'bk-info', null, top), body = el('div', null, null, root);
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    info.textContent = 'Membaca ' + f.name + '…';
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('Gunakan file .xlsx (Excel).');
      const [rows] = await Promise.all([f.arrayBuffer().then(b => readSheet(b, 'BKM Mandor')), masters()]);
      S.B = parseBkm(rows); S.name = f.name; S.sig = f.name + '|' + f.size + '|' + f.lastModified; S.err = '';
      try { S.fix = JSON.parse(localStorage.getItem(FIXK(S.sig)) || '{}') || {}; } catch (e) { S.fix = {}; }
      S.f = { d: '', show: 'all', q: '' };
      checkBkm(S.B, S.M);
    } catch (e) { S.B = null; S.err = e.message; }
    renderBkm(root, toast);
  };
  if (S.err) { el('p', 'bk-err', 'Gagal membaca file: ' + S.err, root); }
  if (!S.B) { el('p', 'bk-empty', 'Upload file BKM versi Excel. Yang dibaca: sheet "BKM Mandor". File hanya dicek di browser ini, tidak disimpan ke mana pun.', body); return; }
  const B = S.B, rows = B.rows, nK = rows.filter(x => x.k).length;
  info.textContent = S.name + ' · sheet BKM Mandor · ' + rows.length + ' baris' + (B.per ? ' · periode ' + dmy(B.per.from) + ' - ' + dmy(B.per.to) : '') +
    ' · K ' + nK + ', L ' + rows.filter(x => x.abs === 'L').length + ', M ' + rows.filter(x => x.abs === 'M').length;
  const notes = [];
  if (B.guessed.length) notes.push('Judul kolom tidak ditemukan, memakai kolom template: ' + B.guessed.map(k => ({ hari: 'Hari', tgl: 'Tanggal', mandor: 'Nama Mandor', nama: 'Nama Karyawan', abs: 'Kode Absensi', hk: 'HK', desc: 'Desc', wo: 'No WO', pad: 'Paddock' }[k] + ' = ' + LETTER[k])).join(', ') + '.');
  if (!S.M.ops) notes.push('Master Operation gagal dimuat: kode operasi di Deskripsi belum dicek.');
  if (!S.M.pads) notes.push('Master Paddock gagal dimuat: paddock belum dicek.');
  notes.forEach(t => el('p', 'bk-warn', t, body));

  // ringkasan per aturan (klik = tampilkan baris dengan peringatan itu)
  const sum = el('div', 'bk-sum', null, body);
  const chip = (k, label, n, extra) => {
    const b = el('button', 'bk-chip' + (n ? ' bad' : ' ok') + (S.f.show === k ? ' on' : ''), null, sum); b.type = 'button';
    el('span', 'bk-ic', n ? '\u26a0' : '\u2713', b); el('span', null, label, b); el('b', null, n ? String(n) : 'OK', b); if (extra) el('small', null, extra, b);
    b.onclick = () => { S.f.show = S.f.show === k ? 'all' : k; draw(); };
  };
  const cnt = k => rows.filter(x => open(x).some(w => w.k === k)).length, nfix = rows.filter(x => fixOf(x)).length;
  const nw = rows.filter(x => open(x).length).length;
  chip('warn', 'Baris dengan peringatan', nw);
  RULES.forEach(([k, l]) => chip(k, l, cnt(k), k === 'pad' && nfix ? nfix + ' diperbaiki' : ''));
  el('p', 'bk-hint', 'HK, No WO, Deskripsi, dan Paddock hanya dicek untuk baris berkode absensi K (' + nK + ' baris). Klik kotak di atas untuk menampilkan barisnya saja.', body);

  // filter
  const fl = el('div', 'bk-flt', null, body);
  const fd = el('label', null, null, fl); el('span', null, 'Tanggal', fd); const sd = el('select', null, null, fd);
  const dates = [...new Set(rows.map(x => x.iso || '?'))].sort();
  [['', 'Semua tanggal (' + rows.length + ')']].concat(dates.map(d => {
    const rs = rows.filter(x => (x.iso || '?') === d), n = rs.filter(x => open(x).length).length;
    return [d, (d === '?' ? 'Tanggal tidak valid / kosong' : dmy(d) + ' ' + hariOf(d)) + ' (' + rs.length + ' baris' + (n ? ', ' + n + ' \u26a0' : '') + ')'];
  })).forEach(([v, t]) => { const o = el('option', null, t, sd); o.value = v; });
  sd.value = S.f.d; sd.onchange = () => { S.f.d = sd.value; draw(); };
  const fs = el('label', null, null, fl); el('span', null, 'Tampilkan', fs); const ss = el('select', null, null, fs);
  [['all', 'Semua baris'], ['warn', 'Hanya yang ada peringatan']].concat(RULES.map(([k, l]) => [k, 'Peringatan: ' + l])).forEach(([v, t]) => { const o = el('option', null, t, ss); o.value = v; });
  ss.value = S.f.show; ss.onchange = () => { S.f.show = ss.value; draw(); };
  const fq = el('label', 'q', null, fl); el('span', null, 'Cari', fq); const sq = el('input', null, null, fq); sq.type = 'search'; sq.placeholder = 'Nama, mandor, No WO, paddock…'; sq.value = S.f.q;
  let tm; sq.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { S.f.q = sq.value; draw(true); }, 150); };
  const cap = el('p', 'bk-cap', null, body), wrap = el('div', 'bk-scroll', null, body);

  function draw(keepFocus) {
    if (!keepFocus) return renderBkm(root, toast);
    const terms = key(S.f.q) ? S.f.q.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const list = rows.filter(x => (!S.f.d || (x.iso || '?') === S.f.d) && (S.f.show === 'all' || (S.f.show === 'warn' ? open(x).length : open(x).some(w => w.k === S.f.show)))
      && terms.every(t => [x.nama, x.mandor, x.wo, x.pad, x.desc, fixOf(x), String(x.r)].join(' ').toLowerCase().includes(t)));
    cap.textContent = list.length ? 'Menampilkan ' + Math.min(list.length, MAXR) + ' dari ' + list.length + ' baris' + (list.length > MAXR ? ' (persempit dengan filter tanggal atau pencarian).' : '.') : 'Tidak ada baris yang cocok dengan filter.';
    const showFix = rows.some(x => x.padBad);
    const t = el('table', 'bk-tab'), hr = el('tr', null, null, el('thead', null, null, t));
    ['Baris', 'Hari', 'Tanggal', 'Nama Mandor (G)', 'Nama Karyawan (I)', 'Abs (K)', 'HK (L)', 'No WO (O)', 'Deskripsi (N)', 'Paddock (Q)'].concat(showFix ? ['Perbaikan Paddock'] : [], ['Peringatan']).forEach(h => el('th', null, h, hr));
    const tb = el('tbody', null, null, t);
    list.slice(0, MAXR).forEach(x => {
      const ow = open(x), tr = el('tr', ow.length ? 'bw' : '', null, tb), bad = k => ow.some(w => w.k === k) ? ' bbad' : '';
      el('td', 'bn', String(x.r), tr);
      el('td', bad('tgl'), x.hari, tr);
      el('td', 'bnw' + bad('tgl'), x.iso ? dmy(x.iso) : txt(x.tglRaw), tr);
      el('td', bad('nama') && !x.mandor ? 'bbad' : '', x.mandor, tr);
      el('td', bad('nama') && !x.nama ? 'bbad' : '', x.nama, tr);
      el('td', 'bc' + bad('abs'), x.abs, tr);
      el('td', 'bc' + (x.k ? bad('hk') : ' bna'), typeof x.hkRaw === 'number' ? fmtN(x.hkRaw) : txt(x.hkRaw), tr);
      el('td', 'bnw' + (x.k ? bad('wo') : ' bna'), x.wo, tr);
      const dc = el('td', 'bds' + (x.k ? bad('desc') : ' bna'), x.desc, tr); dc.title = x.desc;
      el('td', 'bnw' + (x.k ? bad('pad') : ' bna'), x.pad, tr);
      if (showFix) {
        const fc = el('td', 'bfx', null, tr);
        if (x.padBad) {
          const i = el('input', null, null, fc); i.value = S.fix[x.r] || ''; i.placeholder = 'Isi perbaikan'; i.setAttribute('aria-label', 'Perbaikan paddock baris ' + x.r);
          i.onchange = () => {
            const v = i.value.trim(), same = v ? rows.filter(y => y !== x && y.padBad && y.pad === x.pad && !txt(S.fix[y.r])) : [];
            if (v) S.fix[x.r] = v; else delete S.fix[x.r];
            same.forEach(y => { S.fix[y.r] = v; });
            saveFix(); renderBkm(root, toast);
            if (same.length && toast) toast('Perbaikan "' + v + '" juga diisikan ke ' + same.length + ' baris lain dengan paddock ' + (x.pad ? '"' + x.pad + '"' : 'kosong') + '.');
          };
        }
      }
      const wc = el('td', 'bwm', null, tr);
      ow.forEach(w => el('div', null, '\u26a0 ' + w.msg, wc));
      if (fixOf(x)) el('div', 'okm', '\u2713 Paddock diperbaiki: ' + fixOf(x), wc);
      if (!x.k) el('div', 'bna', ['L', 'M'].includes(x.abs) ? 'Kode ' + x.abs + ': HK, No WO, Deskripsi, Paddock tidak dicek.' : 'HK, No WO, Deskripsi, Paddock belum dicek (kode absensi bukan K).', wc);
    });
    wrap.replaceChildren(t);
  }
  draw(true);
}
