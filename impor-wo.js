/* impor-wo.js - Impor rencana WO dari Excel (template-wo.xlsx) ke form WO (tombol "Impor Excel", mode rencana).
 * Kolom (judul di baris pertama, urutan bebas): Tanggal | Shift | Operation Code | Paddock | Rencana HK | Rencana Area |
 *   Kode Unit | Implement | Jumlah Unit | Estimasi HM/KM | UoM Unit | Material | Dosis (per Ha) | UoM Material.
 * Satu baris Excel = satu unit dan/atau satu material. Baris yang berisi Tanggal/Shift/Op Code/Paddock = baris Operation baru;
 * kalau keempatnya sama dengan baris Operation sebelumnya, digabung (format "kunci diulang"). Baris yang keempat kolom itu kosong
 * = lanjutan baris di atasnya (unit/material tambahan). Kebutuhan material dihitung form (dosis x Rencana Area). */
import { readSheet } from './xlsx-read.js?v=3';

const COLS = {
  tgl: /^tanggal/, sh: /^shift/, code: /^(operation code|op ?code|kode operasi)/, pad: /^paddock/, hk: /^(rencana )?hk$/, area: /^(rencana (area|luas)|open)/,
  unit: /^(kode )?unit$/, impl: /^implement/, jlh: /^(jumlah|jlh) unit/, est: /^est(imasi)?\b/, uu: /^(uom|satuan) unit/, mat: /^material$/, dosis: /^dosis/, mu: /^(uom|satuan) material/
};
const low = v => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
const txt = v => String(v == null ? '' : v).trim();
const fmt = v => typeof v === 'number' ? String(Math.round(v * 1e4) / 1e4).replace('.', ',') : txt(v);   // angka -> format form (koma)
const p2 = n => String(n).padStart(2, '0');
// tanggal: angka seri Excel, atau teks dd/mm/yyyy, d-m-yyyy, yyyy-mm-dd
function toISO(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
  const s = txt(v), ok = (y, mo, d) => { const t = new Date(Date.UTC(+y, mo - 1, +d)); return t.getUTCMonth() === mo - 1 && t.getUTCDate() === +d ? y + '-' + p2(mo) + '-' + p2(d) : ''; };   // tanggal mustahil (31/02) ditolak
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return ok(m[1], +m[2], m[3]);
  if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(s))) return ok(m[3], +m[2], m[1]);
  return '';
}
const uom = v => { const s = txt(v).toUpperCase(); return s === 'RIT' ? 'Rit' : s; };

// baris-baris sheet -> {ops:[{row, date, tglRaw, shift, code, pad, hk, area, units, mats}], notes:[...]}; error bila judul kolom tak ditemukan
export function parseRows(rows) {
  let hi = -1, idx = null;
  for (let i = 0; i < Math.min(rows.length, 10) && hi < 0; i++) {
    const c = {}, r = rows[i] || [];
    r.forEach((v, j) => {
      const h = low(v); if (!h) return;
      if (h === 'uom' || h === 'satuan') { if (c.uu == null && c.est != null) c.uu = j; else if (c.mu == null) c.mu = j; return; }   // file lama: dua kolom "UoM"
      for (const k in COLS) if (c[k] == null && COLS[k].test(h)) { c[k] = j; break; }
    });
    if (['tgl', 'code', 'pad'].every(k => c[k] != null) && Object.keys(c).length >= 5) { hi = i; idx = c; }
  }
  if (hi < 0) throw new Error('Judul kolom tidak ditemukan. Pakai template: baris pertama berisi Tanggal, Shift, Operation Code, Paddock, Rencana HK, Rencana Area, dst.');
  const g = (r, k) => idx[k] == null ? '' : r[idx[k]];
  const ops = [], notes = [];
  let last = null;
  for (const r of rows.slice(hi + 1)) {
    if (!r || !r.some(v => txt(v))) continue;
    const row = r.r || '', key = ['tgl', 'sh', 'code', 'pad'].map(k => low(g(r, k)));
    if (key.some(Boolean)) {
      if (!last || key.join('|') !== last.key) {
        last = { row, key: key.join('|'), tglRaw: g(r, 'tgl'), date: toISO(g(r, 'tgl')), shift: (/[123]/.exec(txt(g(r, 'sh'))) || [''])[0], code: txt(g(r, 'code')), pad: txt(g(r, 'pad')), hk: fmt(g(r, 'hk')), area: fmt(g(r, 'area')), units: [], mats: [] };
        ops.push(last);
      }
    } else if (!last) { notes.push('Baris ' + row + ': unit/material tanpa baris Operation di atasnya, dilewati.'); continue; }
    if (!last.hk && txt(g(r, 'hk'))) last.hk = fmt(g(r, 'hk'));
    if (!last.area && txt(g(r, 'area'))) last.area = fmt(g(r, 'area'));
    if (txt(g(r, 'unit')) || txt(g(r, 'impl')) || txt(g(r, 'est'))) last.units.push({ code: txt(g(r, 'unit')), impl: txt(g(r, 'impl')), jlh: fmt(g(r, 'jlh')) || '1', est: fmt(g(r, 'est')), estu: uom(g(r, 'uu')) || 'HM' });
    if (txt(g(r, 'mat')) || txt(g(r, 'dosis'))) last.mats.push({ mat: txt(g(r, 'mat')), dosis: fmt(g(r, 'dosis')), sat: txt(g(r, 'mu')) });
  }
  ops.forEach(o => delete o.key);
  return { ops, notes };
}

export async function readWO(file) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Pilih file Excel .xlsx (template-wo.xlsx).');
  return parseRows(await readSheet(await file.arrayBuffer()));
}
