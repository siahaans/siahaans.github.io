/* repofile.js - baca file setting statis di repo (nomor-wo.json, overhead.json) tanpa Firestore.
 * Setelah disimpan ke GitHub, isinya dipakai dulu dari localStorage (pending, maks 15 menit) sampai GitHub Pages memperbarui file;
 * bila file tidak bisa diambil (offline), dipakai salinan terakhir (cache). File belum ada (404) = isi kosong.
 */
import { ls } from './util.js';

const TTL = 15 * 60 * 1000;
export function setPendingText(ck, pk, text) { ls(pk, JSON.stringify({ t: Date.now(), text })); ls(ck, text); }
export async function loadRepoText(url, ck, pk) {
  let text = null, err = null;
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (r.status === 404) text = '';
    else if (!r.ok) throw new Error('HTTP ' + r.status);
    else text = await r.text();
  } catch (e) { err = e; }
  let pend = null; try { pend = JSON.parse(ls(pk) || 'null'); } catch (e) {}
  if (pend && pend.text) {
    if (text != null && text.replace(/\r/g, '') === pend.text.replace(/\r/g, '')) ls(pk, null);
    else if (Date.now() - pend.t < TTL) text = pend.text;
    else ls(pk, null);
  }
  if (text != null) { ls(ck, text); return text; }
  text = ls(ck);
  if (text != null) return text;
  throw err;
}
