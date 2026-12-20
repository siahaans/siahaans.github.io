/* overhead.js - daftar Lokasi Overhead (file overhead.json di repo, diubah lewat halaman setting-overhead.html)
 *
 * Lokasi yang bukan paddock tanam tetapi ada kegiatannya (mis. jalan KM5, camp, workshop). Lokasi ini sah dipakai sebagai Paddock
 * di WO dan BKM; di Laporan, HK dan HM/KM/Rit realisasinya dibagi ke paddock (laporan.js, ohAlloc).
 * Isi file: {"v":1,"lokasi":[{"kode":"KM5","ket":"Jalan KM 5"}, ...]}
 */
import { loadRepoText, setPendingText } from './repofile.js';

export const OH_URL = 'overhead.json';
const CK = 'overheadCache', PK = 'overheadPending';
export const cleanKode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 ._/-]/g, '').replace(/\s+/g, ' ').trim();
export function parseOverhead(text) {
  let o = {}; try { o = JSON.parse(text || '{}') || {}; } catch (e) { throw new Error('overhead.json tidak valid: ' + e.message); }
  return { v: 1, lokasi: (Array.isArray(o.lokasi) ? o.lokasi : []).map(l => ({ kode: cleanKode(l.kode), ket: String(l.ket || '').trim() })).filter(l => l.kode) };
}
// satu lokasi per baris supaya perubahan mudah dibaca di riwayat GitHub
export const serializeOverhead = o => '{\n "v": 1,\n "lokasi": [' + (o.lokasi.length ? '\n' + o.lokasi.map(l => '  {"kode": ' + JSON.stringify(l.kode) + ', "ket": ' + JSON.stringify(l.ket) + '}').join(',\n') + '\n ' : '') + ']\n}\n';
export const setPendingOverhead = text => setPendingText(CK, PK, text);
export const loadOverheadText = () => loadRepoText(OH_URL, CK, PK);
export const loadOverhead = async () => parseOverhead(await loadOverheadText());
// item tambahan untuk daftar paddock (getPaddock / saran paddock di WO): ditandai oh
export const ohItems = O => O.lokasi.map(l => ({ paddock: l.kode, oh: true, ket: l.ket, varietas: '', luas: null, rows: [], varList: [], statList: [], _k: (l.kode + ' ' + l.ket + ' overhead').toLowerCase() }));
