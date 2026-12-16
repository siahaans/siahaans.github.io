/* nomor-wo.js - pengaturan Nomor WO per Department (file nomor-wo.json di repo, diubah lewat halaman Setting Nomor WO)
 *
 * Isi file: {"v":1,"pt":{"Global Papua Abadi":"GPA",...},"dept":{"Agri - Upkeep & Manuring":{"format":"{PT}_{KODE}_{NO}","digit":4,"reset":"none","kode":[{"kode":"PBSL","ket":"Basal"}, ...]}}}
 *   pt     : kode PT untuk {PT} (mengikuti isian PT di WO)
 *   format : pola nomor; {PT} = kode PT, {KODE} = kode pekerjaan, {NO} = nomor urut, {TAHUN} 2026, {THN} 26, {BULAN} 01-12
 *   digit  : panjang nomor urut (0001 = 4)
 *   reset  : nomor urut mulai lagi dari 1: 'none' (tidak pernah) | 'year' (tiap tahun) | 'month' (tiap bulan)
 * Form WO: nextNomor() = nomor urut terbesar yang sudah ada untuk PT + kode yang sama, ditambah 1.
 * Dibaca sebagai file statis (tanpa Firestore). Setelah disimpan, hasilnya dipakai dulu dari localStorage sampai GitHub Pages memperbarui file.
 */
import { ls } from './util.js';

export const NW_URL = 'nomor-wo.json';
const CACHE_KEY = 'nomorWoCache', PENDING_KEY = 'nomorWoPending', PENDING_TTL = 15 * 60 * 1000;
export const TOKENS = [['{PT}', 'kode PT, mis. GPA'], ['{KODE}', 'kode pekerjaan'], ['{NO}', 'nomor urut'], ['{TAHUN}', 'tahun, mis. 2026'], ['{THN}', 'tahun 2 digit, mis. 26'], ['{BULAN}', 'bulan 01-12']];
export const PT_DEF = { 'Global Papua Abadi': 'GPA', 'Murni Nusantara Mandiri': 'MNM' };
export const RESETS = { none: 'Tidak pernah (terus bertambah)', year: 'Tiap tahun', month: 'Tiap bulan' };

const cleanKode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function normCfg(c) {
  c = c || {};
  const d = parseInt(c.digit, 10);
  return {
    format: String(c.format || '').trim(),
    digit: d >= 1 && d <= 8 ? d : 4,
    reset: RESETS[c.reset] ? c.reset : 'none',
    kode: (Array.isArray(c.kode) ? c.kode : []).map(k => ({ kode: cleanKode(k.kode), ket: String(k.ket || '').trim() })).filter(k => k.kode || k.ket)
  };
}
export function parseNomorWO(text) {
  let o = {}; try { o = JSON.parse(text || '{}') || {}; } catch (e) { throw new Error('nomor-wo.json tidak valid: ' + e.message); }
  const dept = {}, pt = {};
  Object.keys(o.dept || {}).forEach(k => { dept[k] = normCfg(o.dept[k]); });
  Object.entries(o.pt && typeof o.pt === 'object' ? o.pt : PT_DEF).forEach(([k, v]) => { const c = cleanKode(v); if (String(k).trim() && c) pt[String(k).trim()] = c; });
  return { v: 1, pt, dept };
}
const isEmpty = c => !c.format && !c.kode.length;
// satu kode per baris supaya perubahan mudah dibaca di riwayat GitHub
export function serializeNomorWO(o) {
  const J = JSON.stringify, ks = Object.keys(o.dept).filter(k => !isEmpty(o.dept[k]));
  const dep = ks.map(k => {
    const c = o.dept[k];
    return '  ' + J(k) + ': {\n   "format": ' + J(c.format) + ',\n   "digit": ' + c.digit + ',\n   "reset": ' + J(c.reset) + ',\n   "kode": [' +
      (c.kode.length ? '\n' + c.kode.map(x => '    {"kode": ' + J(x.kode) + ', "ket": ' + J(x.ket) + '}').join(',\n') + '\n   ' : '') + ']\n  }';
  });
  return '{\n "v": 1,\n "pt": {' + Object.keys(o.pt || {}).map(k => J(k) + ': ' + J(o.pt[k])).join(', ') + '},\n "dept": {' + (dep.length ? '\n' + dep.join(',\n') + '\n ' : '') + '}\n}\n';
}

const TOK = /\{(PT|KODE|NO|TAHUN|THN|BULAN)\}/gi, ymd = iso => /^\d{4}-\d{2}/.test(iso || '') ? iso : new Date().toLocaleDateString('sv-SE');
const kk = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// kode PT dari isian PT di WO ("Global Papua Abadi" -> "GPA"); '' bila tidak dikenal
export const ptKode = (data, pt) => { const k = kk(pt); if (!k) return ''; const hit = Object.keys(data.pt || {}).find(x => kk(x) === k); return hit ? data.pt[hit] : ''; };
// contoh / hasil nomor: fmtNomor(cfg, 'PBSL', 1, '2026-12-16', 'GPA') -> 'GPA_PBSL_0001'
export function fmtNomor(c, kode, n, iso, pt) {
  const d = ymd(iso);
  return (c.format || '').replace(TOK, (m, t) => {
    t = t.toUpperCase();
    return t === 'PT' ? (pt || 'PT') : t === 'KODE' ? kode : t === 'NO' ? String(n).padStart(c.digit, '0') : t === 'TAHUN' ? d.slice(0, 4) : t === 'THN' ? d.slice(2, 4) : d.slice(5, 7);
  });
}
/* pola pencocok No WO yang sudah ada: PT & kode tetap (pt null = PT apa saja), {NO} = angka berapa pun;
 * tahun/bulan ikut tanggal WO hanya bila nomor urut mulai lagi tiap tahun/bulan */
export function nomorRe(c, pt, kode, iso) {
  const d = ymd(iso), esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), f = c.format || '';
  let re = '', last = 0;
  f.replace(TOK, (m, t, off) => {
    re += esc(f.slice(last, off)); last = off + m.length; t = t.toUpperCase();
    re += t === 'PT' ? (pt == null ? '[A-Za-z0-9]+' : esc(pt)) : t === 'KODE' ? esc(kode) : t === 'NO' ? '(\\d+)'
      : t === 'TAHUN' ? (c.reset !== 'none' ? d.slice(0, 4) : '\\d{4}') : t === 'THN' ? (c.reset !== 'none' ? d.slice(2, 4) : '\\d{2}') : (c.reset === 'month' ? d.slice(5, 7) : '\\d{2}');
    return m;
  });
  return new RegExp('^' + re + esc(f.slice(last)) + '$', 'i');
}
// nomor berikutnya: terbesar yang sudah ada (PT + kode sama) + 1
export function nextNomor(c, { pt, kode, iso, existing }) {
  const re = nomorRe(c, pt || '', kode, iso); let max = 0, last = '';
  (existing || []).forEach(s => { s = String(s || '').trim(); const m = re.exec(s); if (m && +m[1] > max) { max = +m[1]; last = s; } });
  return { no: fmtNomor(c, kode, max + 1, iso, pt), n: max + 1, last };
}
// kode pekerjaan dari isian No WO: kode saja ("pfeb") atau nomor lengkap ("GPA_PFEB_0006"); '' bila tidak dikenal
export function kodeOf(c, v, iso) {
  v = String(v || '').trim(); const u = v.toUpperCase();
  const k = c.kode.find(x => x.kode === u) || c.kode.find(x => nomorRe(c, null, x.kode, iso).test(v));
  return k ? k.kode : '';
}
// masalah pola format (kosong = aman)
export function formatIssues(c) {
  const f = c.format, out = [];
  if (!f) return ['Pola nomor belum diisi.'];
  if (!/\{NO\}/i.test(f)) out.push('Pola harus memuat {NO} (nomor urut).');
  else if ((f.match(/\{NO\}/gi) || []).length > 1) out.push('{NO} hanya boleh sekali.');
  const bad = (f.match(/\{[^}]*\}/g) || []).filter(t => !/^\{(PT|KODE|NO|TAHUN|THN|BULAN)\}$/i.test(t));
  if (bad.length) out.push('Tidak dikenal: ' + bad.join(' ') + '. Yang bisa dipakai: ' + TOKENS.map(t => t[0]).join(' '));
  if (/[\\/:*?"<>|]/.test(f)) out.push('Hindari karakter \\ / : * ? " < > | (dipakai juga sebagai nama file PDF).');
  return out;
}

export function setPendingNomorWO(text) { ls(PENDING_KEY, JSON.stringify({ t: Date.now(), text })); ls(CACHE_KEY, text); }
export async function loadNomorWOText() {
  let text = null, err = null;
  try {
    const r = await fetch(NW_URL, { cache: 'no-cache' });
    if (r.status === 404) text = '';            // belum ada file = belum ada pengaturan
    else if (!r.ok) throw new Error('HTTP ' + r.status);
    else text = await r.text();
  } catch (e) { err = e; }
  let pend = null; try { pend = JSON.parse(ls(PENDING_KEY) || 'null'); } catch (e) {}
  if (pend && pend.text) {
    if (text != null && text.replace(/\r/g, '') === pend.text.replace(/\r/g, '')) ls(PENDING_KEY, null);
    else if (Date.now() - pend.t < PENDING_TTL) text = pend.text;
    else ls(PENDING_KEY, null);
  }
  if (text != null) { ls(CACHE_KEY, text); return text; }
  text = ls(CACHE_KEY);
  if (text != null) return text;
  throw err;
}
export const loadNomorWO = async () => parseNomorWO(await loadNomorWOText());
