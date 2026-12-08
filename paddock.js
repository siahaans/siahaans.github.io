/* paddock.js - "otak" master data paddock
 * Dua sumber data:
 *  - paddock-master.csv : SEMUA paddock (lahan) di PT — PID, Farm, Block, Subsidiary, Project,
 *                         Net Area, Dirt Road Area, Area Useless. Satu baris = satu PID.
 *  - paddock.csv        : DATA TANAM (4 kolom: Paddock, Varietas, Status Paddock, Luasan (Ha)) —
 *                         luasan yang ada tanamannya; dipakai untuk upkeep.
 * loadPaddocks() menggabungkan keduanya: tiap PID punya net area, luas tertanam (jumlah baris tanam),
 * sisa belum tanam, dan status tanam yang DIHITUNG (bukan diketik): full / part / none / chk.
 * Dipakai oleh: master-paddock.html (lihat + edit) dan work-order.html (autocomplete + luas otomatis)
 *
 * Aturan data:
 *  - Paddock bersifat UNIK: satu paddock = satu item.
 *  - Jika paddock yang sama muncul di banyak baris (varietas / status berbeda),
 *    SEMUA baris tetap disimpan di item.rows, dan luasnya DIJUMLAHKAN di item.luas.
 *
 * Bentuk satu item:
 *   { paddock, varietas, status, luas, varList, statList, rows:[{varietas,status,luas,src}] }
 *   - varietas / status : gabungan nilai unik, dipisah " / "
 *   - luas              : jumlah semua baris paddock tersebut
 *
 * Untuk mengedit CSV: parseSource -> applyEdits -> serializeSource.
 * Format asli (pemisah kolom, header, koma desimal, BOM, akhir baris) dipertahankan,
 * dan sel yang tidak diubah ditulis persis seperti aslinya.
 */

import { ls, lsDel, norm } from './util.js';
import { detectDelim, parseCSV } from './csv.js';

const CSV_URL = 'paddock.csv';
const CACHE_KEY = 'paddockCsvCache';
const PEND_KEY = 'paddockCsvPending';   // hasil edit terakhir yang mungkin belum tayang di GitHub Pages
const PEND_MS = 15 * 60 * 1000;
let _p = null;

const r4 = n => Math.round(n * 10000) / 10000; // hindari selisih desimal floating point
const pk = s => String(s == null ? '' : s).trim().toLowerCase();

/* ---------- angka: "12,5" | "12.5" | "1.234,56" | "1,234.56" ---------- */
function toNum(s) {
  s = String(s == null ? '' : s).trim().replace(/\s/g, '');
  if (!s) return null;
  const c = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (c > -1 && p > -1) s = c > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c > -1) s = s.replace(',', '.');
  else if (p > -1 && s.split('.').length > 2) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return isFinite(n) ? n : null;
}
export const parseNum = toNum;

/* ---------- pemetaan header ---------- */
const KEYS = {
  paddock:  ['paddock', 'kodepaddock', 'namapaddock', 'block', 'blok'],
  varietas: ['varietas', 'variety'],
  status:   ['statuspaddock', 'status'],
  luas:     ['luasanha', 'luasan', 'luasha', 'luasarea', 'luas', 'ha']
};
function mapHeader(h) {
  const m = {};
  h.forEach((x, i) => {
    const n = norm(x);
    for (const k in KEYS) if (m[k] === undefined && KEYS[k].includes(n)) m[k] = i;
  });
  return m;
}

/* ---------- baca CSV mentah: {meta, rows}; tiap row menyimpan raw (semua sel asli) ---------- */
export function parseSource(text) {
  text = String(text == null ? '' : text);
  const bom = text.charCodeAt(0) === 0xFEFF, body = bom ? text.slice(1) : text;
  const delim = detectDelim(body), eol = body.indexOf('\r\n') > -1 ? '\r\n' : '\n';
  const trail = /\n$/.test(body);
  const table = parseCSV(body, delim);
  const meta = { delim, eol, bom, trail, header: null, map: { paddock: 0, varietas: 1, status: 2, luas: 3 }, ncols: 4, decimal: delim === ';' ? ',' : '.' };
  if (!table.length) return { meta, rows: [] };
  const hdr = mapHeader(table[0]), hasHeader = hdr.paddock !== undefined;
  // jika header tidak dikenali, pakai urutan kolom: paddock, varietas, status, luas
  const data = hasHeader ? table.slice(1) : table;
  if (hasHeader) { meta.map = hdr; meta.header = table[0].slice(); }
  meta.ncols = Math.max(hasHeader ? table[0].length : 0, data.reduce((m, r) => Math.max(m, r.length), 0), 4);
  const m = meta.map;
  const get = (r, k) => (m[k] === undefined ? '' : String(r[m[k]] == null ? '' : r[m[k]]).trim());
  let dec = null;
  const rows = data.map(r => {
    const raw = r.slice(); while (raw.length < meta.ncols) raw.push('');
    const lt = get(r, 'luas').replace(/\s/g, '');
    if (dec === null) { if (/^-?\d+,\d+$/.test(lt)) dec = ','; else if (/^-?\d+\.\d+$/.test(lt)) dec = '.'; }
    return { raw, paddock: get(r, 'paddock'), varietas: get(r, 'varietas'), status: get(r, 'status'), luas: toNum(get(r, 'luas')) };
  });
  if (dec) meta.decimal = dec;
  return { meta, rows };
}

/* ---------- tulis kembali ke teks CSV ---------- */
export function serializeSource(meta, rows) {
  const q = c => {
    c = String(c == null ? '' : c);
    return (c.indexOf(meta.delim) > -1 || /["\r\n]/.test(c)) ? '"' + c.replace(/"/g, '""') + '"' : c;
  };
  const lines = [];
  if (meta.header) lines.push(meta.header.map(q).join(meta.delim));
  rows.forEach(r => lines.push(r.raw.map(q).join(meta.delim)));
  return (meta.bom ? '\uFEFF' : '') + lines.join(meta.eol) + (meta.trail ? meta.eol : '');
}

const fmtCell = (n, meta) => n == null ? '' : String(r4(n)).replace('.', meta.decimal);

// Buat baris CSV dari nilai baru. Jika ada src, sel yang tidak berubah tetap seperti aslinya.
export function makeRow(meta, v, src) {
  const raw = src ? src.raw.slice() : new Array(meta.ncols).fill('');
  while (raw.length < meta.ncols) raw.push('');
  const put = (k, val) => { if (meta.map[k] !== undefined) raw[meta.map[k]] = val; };
  const name = String(v.paddock || '').trim(), vr = String(v.varietas || '').trim(), st = String(v.status || '').trim();
  const luas = v.luas == null ? null : v.luas;
  if (!src || src.paddock !== name) put('paddock', name);
  if (!src || src.varietas !== vr) put('varietas', vr);
  if (!src || src.status !== st) put('status', st);
  if (!src || src.luas !== luas) put('luas', fmtCell(luas, meta));
  return { raw, paddock: name, varietas: vr, status: st, luas };
}

/* Terapkan daftar edit ke baris dasar. Edit = {key, name, details:[{varietas,status,luas,src}], del}
 * key = nama paddock (huruf kecil) yang diedit; jika tidak ditemukan, baris ditambahkan di akhir. */
export function applyEdits(rows, edits, meta) {
  let out = rows.slice();
  for (const e of edits) {
    const idx = [];
    out.forEach((r, i) => { if (pk(r.paddock) === e.key) idx.push(i); });
    const nr = e.del ? [] : e.details.map(d => makeRow(meta, { paddock: e.name, varietas: d.varietas, status: d.status, luas: d.luas }, d.src));
    if (idx.length) {
      const drop = new Set(idx), res = [];
      out.forEach((r, i) => { if (i === idx[0]) res.push(...nr); if (!drop.has(i)) res.push(r); });
      out = res;
    } else out = out.concat(nr);
  }
  return out;
}

/* ---------- kelompokkan per paddock ---------- */
export function groupRows(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!r.paddock) continue;
    const key = r.paddock.toLowerCase();
    let it = map.get(key);
    if (!it) { it = { paddock: r.paddock, rows: [] }; map.set(key, it); }
    it.rows.push({ varietas: r.varietas, status: r.status, luas: r.luas, src: r });
  }
  const sumLuas = rs => { let any = false, s = 0; rs.forEach(r => { if (r.luas != null) { any = true; s += r.luas; } }); return any ? r4(s) : null; };
  const out = [...map.values()].map(it => {
    const uniq = f => [...new Set(it.rows.map(r => r[f]).filter(Boolean))];
    it.varList = uniq('varietas');
    it.statList = uniq('status');
    it.varietas = it.varList.join(' / ');
    it.status = it.statList.join(' / ');
    it.luas = sumLuas(it.rows);
    it._k = [it.paddock, ...it.varList, ...it.statList].join(' ').toLowerCase();
    return it;
  });
  return out.sort((a, b) => a.paddock.localeCompare(b.paddock, 'id', { numeric: true }));
}
const build = text => groupRows(parseSource(text).rows);

/* ---------- API ---------- */

// Hasil edit yang baru di-commit ke GitHub bisa terlambat tayang di GitHub Pages;
// simpan sementara supaya halaman lain di browser ini langsung memakai data terbaru.
function loader(url, cacheKey, pendKey) {
  let t = null;
  const readPend = () => { try { const p = JSON.parse(ls(pendKey) || 'null'); return p && p.text ? p : null; } catch (e) { return null; } };
  return {
    setPending(text) { ls(pendKey, JSON.stringify({ text, t: Date.now() })); ls(cacheKey, text); t = Promise.resolve(text); },
    // Ambil teks CSV. Hasil disimpan di memori; jika offline memakai cache terakhir.
    load(force) {
      if (t && !force) return t;
      t = (async () => {
        let text;
        try {
          const r = await fetch(url, { cache: 'no-cache' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          text = await r.text();
          ls(cacheKey, text);
          const pend = readPend();
          if (pend) {
            if (pend.text === text || Date.now() - pend.t >= PEND_MS) lsDel(pendKey);
            else text = pend.text;
          }
        } catch (e) {
          const pend = readPend();
          text = pend ? pend.text : ls(cacheKey);
          if (!text) { t = null; throw e; }
        }
        return text;
      })();
      return t;
    }
  };
}
const TANAM = loader(CSV_URL, CACHE_KEY, PEND_KEY), LAHAN = loader('paddock-master.csv', 'padMasterCache', 'padMasterPending');
export const setPendingCsv = text => { TANAM.setPending(text); _p = null; };
export const loadCsvText = force => TANAM.load(force);
export const setPendingMaster = text => { LAHAN.setPending(text); _p = null; };
export const loadMasterText = force => LAHAN.load(force);

/* ---------- master lahan (paddock-master.csv) ---------- */
const MKEYS = {
  pid: ['pid', 'paddock', 'kodepaddock', 'paddockid'],
  farm: ['farm'], block: ['block', 'blok'],
  subsidiary: ['subsidiary', 'pt', 'perusahaan'], project: ['project', 'proyek'],
  net: ['netarea', 'netareaha', 'luasnet', 'luasnetha', 'netha'],
  road: ['dirtroadarea', 'dirtroadareaha', 'roadarea', 'luasjalan'],
  useless: ['areauseless', 'areauselessha', 'uselessarea']
};
export const MFIELDS = ['farm', 'block', 'subsidiary', 'project', 'net', 'road', 'useless'];
const MNUM = { net: 1, road: 1, useless: 1 };
export function mapMasterHeader(h) {
  const m = {};
  h.forEach((x, i) => { const n = norm(x); for (const k in MKEYS) if (m[k] === undefined && MKEYS[k].includes(n)) m[k] = i; });
  return m;
}
export function parseMaster(text) {
  text = String(text == null ? '' : text);
  const bom = text.charCodeAt(0) === 0xFEFF, body = bom ? text.slice(1) : text;
  const delim = detectDelim(body, [';', ',', '\t']), eol = body.indexOf('\r\n') > -1 ? '\r\n' : '\n', trail = /\n$/.test(body);
  const table = parseCSV(body, delim);
  const meta = { delim, eol, bom, trail, header: ['PID', 'Farm', 'Block', 'Subsidiary', 'Project', 'Net Area (Ha)', 'Dirt Road Area (Ha)', 'Area Useless (Ha)'], map: { pid: 0, farm: 1, block: 2, subsidiary: 3, project: 4, net: 5, road: 6, useless: 7 }, ncols: 8, decimal: delim === ';' ? ',' : '.' };
  if (!table.length) return { meta, rows: [] };
  const hm = mapMasterHeader(table[0]), has = hm.pid !== undefined, data = has ? table.slice(1) : table;
  if (has) { meta.map = hm; meta.header = table[0].slice(); meta.ncols = Math.max(table[0].length, 1); }
  const get = (r, k) => (meta.map[k] === undefined ? '' : String(r[meta.map[k]] == null ? '' : r[meta.map[k]]).trim());
  const rows = data.map(r => {
    const raw = r.slice(); while (raw.length < meta.ncols) raw.push('');
    const o = { raw, pid: get(r, 'pid') };
    MFIELDS.forEach(k => { o[k] = MNUM[k] ? toNum(get(r, k)) : get(r, k); });
    return o;
  }).filter(o => o.pid);
  return { meta, rows };
}
// Baris master baru/ubahan; sel yang nilainya tidak berubah ditulis persis seperti aslinya.
export function makeMasterRow(meta, v, src) {
  const raw = src ? src.raw.slice() : new Array(meta.ncols).fill('');
  while (raw.length < meta.ncols) raw.push('');
  const o = { raw, pid: String(v.pid || '').trim() };
  const put = (k, val) => { if (meta.map[k] !== undefined) raw[meta.map[k]] = val; };
  if (!src || src.pid !== o.pid) put('pid', o.pid);
  MFIELDS.forEach(k => {
    const val = MNUM[k] ? (v[k] == null || v[k] === '' ? null : Number(v[k])) : String(v[k] == null ? '' : v[k]).trim();
    o[k] = val;
    if (!src || src[k] !== val) put(k, MNUM[k] ? fmtCell(val, meta) : val);
  });
  return o;
}
/* Edit master = {key, v:{pid,...}, del}; key = PID lama (huruf kecil); tidak ditemukan = baris baru di akhir. */
export function applyMasterEdits(rows, edits, meta) {
  let out = rows.slice();
  for (const e of edits) {
    const i = out.findIndex(r => pk(r.pid) === e.key);
    if (e.del) { if (i > -1) out.splice(i, 1); continue; }
    const nr = makeMasterRow(meta, e.v, i > -1 ? out[i] : null);
    if (i > -1) out[i] = nr; else out.push(nr);
  }
  return out;
}

/* ---------- gabungan lahan + tanam ---------- */
export const TS = { full: 'Tertanam penuh', part: 'Sebagian', none: 'Belum tanam', chk: 'Perlu dicek' };
export const FULL_MIN = 0.98, OVER_MAX = 1.02;
export function tanamStatus(net, tan, inMaster) {
  if (!inMaster) return 'chk';                               // ada tanaman, tapi PID tidak ada di master
  if (tan > (net || 0) * OVER_MAX + 0.005) return 'chk';     // luas tanam melebihi net area
  if (!(tan > 0)) return 'none';
  return tan >= net * FULL_MIN ? 'full' : 'part';
}
export function checkReason(it) {
  if (it.ts !== 'chk') return '';
  if (!it.inMaster) return 'Ada data tanam, tapi PID tidak ada di master lahan';
  return 'Luas tanam ' + fmtLuas(it.tanam) + ' Ha melebihi net area ' + fmtLuas(it.net) + ' Ha';
}
export function combine(mRows, tItems) {
  const tm = new Map(tItems.map(it => [pk(it.paddock), it])), out = [];
  for (const m of mRows) {
    const t = tm.get(pk(m.pid)); if (t) tm.delete(pk(m.pid));
    out.push(mkItem(m, t));
  }
  tm.forEach(t => out.push(mkItem(null, t)));
  return out.sort((a, b) => a.paddock.localeCompare(b.paddock, 'id', { numeric: true }));
}
function mkItem(m, t) {
  const it = t ? Object.assign({}, t) : { paddock: m.pid, rows: [], varList: [], statList: [], varietas: '', status: '', luas: null };
  it.inMaster = !!m; it.m = m || null;
  if (m) { it.paddock = m.pid; MFIELDS.forEach(k => { it[k] = m[k]; }); }
  it.tanam = r4(it.rows.reduce((s, r) => s + (r.luas || 0), 0));
  it.ts = tanamStatus(it.net, it.tanam, it.inMaster);
  it.sisa = it.inMaster && it.net != null ? Math.max(0, r4(it.net - it.tanam)) : null;
  it._k = [it.paddock, ...it.varList, ...it.statList].join(' ').toLowerCase();
  return it;
}

/* ---------- luas otomatis di WO menurut Department ----------
 * tanam : Upkeep & Manuring            -> luas tertanam
 * sisa  : Land Development / Planting  -> sisa belum tanam (net bila sudah penuh)
 * road  : Road & Drainage Maintenance  -> Dirt Road Area (net bila kosong)
 * auto  : Department kosong / lain     -> tertanam bila ada, selain itu net */
export function basisOf(dept) {
  const d = norm(dept);
  if (/upkeep|manuring/.test(d)) return 'tanam';
  if (/landdevelopment|planting/.test(d)) return 'sisa';
  if (/road|drainage/.test(d)) return 'road';
  return 'auto';
}
export function luasFor(it, b) {
  if (!it) return null;
  const net = it.net != null ? it.net : null, tan = it.tanam > 0 ? it.tanam : null;
  if (b === 'tanam') return tan;
  if (b === 'sisa') return it.ts !== 'full' && it.sisa != null && it.sisa > 0.005 ? it.sisa : net != null ? net : tan;   // penuh = tanam ulang: net
  if (b === 'road') return it.road > 0 ? it.road : net != null ? net : tan;
  return tan != null ? tan : net;
}
// Peringatan (tidak memblokir) bila pilihan paddock tidak lazim untuk Department ini
export function basisWarn(it, b) {
  if (!it) return '';
  if (it.ts === 'chk') return 'Perlu dicek di Master Paddock: ' + checkReason(it);
  if (b === 'tanam' && !(it.tanam > 0)) return 'Paddock ini belum ada tanaman — isi Luas Area secara manual';
  if (b === 'sisa' && it.ts === 'full') return 'Paddock ini sudah tertanam penuh — Luas Area diisi net area, periksa lagi';
  return '';
}
// Urutan saran: yang paling relevan untuk Department ini di atas; basisLow = ditampilkan redup (kurang lazim)
export function basisRank(it, b) {
  if (b === 'tanam') return it.tanam > 0 ? 0 : 1;
  if (b === 'sisa') return it.ts === 'none' ? 0 : it.ts === 'part' || it.ts === 'chk' ? 1 : 2;
  return 0;
}
export const basisLow = (it, b) => b === 'tanam' ? !(it.tanam > 0) : b === 'sisa' ? it.ts === 'full' : false;

// Ambil semua paddock (sudah dikelompokkan per paddock).
export function loadPaddocks(force) {
  if (_p && !force) return _p;
  _p = Promise.all([loadCsvText(force), loadMasterText(force).catch(() => null)])
    .then(([t, m]) => { const items = build(t); return m == null ? items : combine(parseMaster(m).rows, items); })
    .catch(e => { _p = null; throw e; });
  return _p;
}

// Cari di paddock / varietas / status (semua varietas & status paddock ikut dicari).
// Beberapa kata = semua harus cocok.
export function searchPaddocks(list, q, limit) {
  const terms = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  let res = list.filter(it => terms.every(t => it._k.includes(t)));
  if (terms.length) {
    const t0 = terms[0];
    const sc = it => {
      const p = it.paddock.toLowerCase();
      return p === t0 ? 0 : p.startsWith(t0) ? 1 : p.includes(t0) ? 2 : 3;
    };
    res = res
      .map(it => ({ it, s: sc(it) }))
      .sort((a, b) => a.s - b.s || a.it.paddock.localeCompare(b.it.paddock, 'id', { numeric: true }))
      .map(x => x.it);
  }
  return limit ? res.slice(0, limit) : res;
}

// Ambil satu paddock berdasarkan nama persis (tidak peka huruf besar/kecil).
export function getPaddock(list, name) {
  const k = pk(name);
  return k ? list.find(it => it.paddock.toLowerCase() === k) || null : null;
}

// Baris detail milik satu paddock, opsional difilter varietas / status.
export function rowsOf(it, f) {
  f = f || {};
  return it.rows.filter(r => (!f.varietas || r.varietas === f.varietas) && (!f.status || r.status === f.status));
}

// Nilai unik satu kolom (untuk filter), mis. distinct(list, 'status')
export function distinct(list, field) {
  const key = field === 'varietas' ? 'varList' : field === 'status' ? 'statList' : null;
  const vals = key ? list.flatMap(it => it[key]) : list.map(it => it[field]);
  return [...new Set(vals.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
}

export function totalLuas(list) {
  return r4(list.reduce((s, it) => s + (it.luas || 0), 0));
}

// Format angka gaya Indonesia: 1234.5 -> "1.234,5"
export function fmtLuas(n) {
  return n == null ? '' : Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

// Isi <datalist> untuk autocomplete (dipakai di work-order.html)
export function fillDatalist(el, list) {
  el.innerHTML = '';
  list.forEach(it => {
    const o = document.createElement('option');
    o.value = it.paddock;
    o.label = [it.varietas, it.luas != null ? fmtLuas(it.luas) + ' Ha' : ''].filter(Boolean).join(' · ');
    el.appendChild(o);
  });
}
