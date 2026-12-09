/* wocache.js - salinan daftar WO di browser (IndexedDB "gpaWO"), dipakai Daftar WO & Excel Data
 * supaya hanya WO yang BERUBAH yang dibaca dari Firestore. Dihapus saat Keluar (lihat firebase.js signOut).
 * Timestamp Firestore disimpan sebagai {__ts:[detik, nanodetik]} lalu dihidupkan lagi (toDate/toMillis tetap jalan). */
const DBN = 'gpaWO', ST = 'kv';
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(ST, mode), q = fn(tx.objectStore(ST));
    tx.oncomplete = () => { db.close(); res(q && q.result); };
    tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); };
  });
}
export const cacheGet = k => run('readonly', s => s.get(k)).catch(() => null);
export const cacheSet = (k, v) => run('readwrite', s => s.put(v, k)).catch(() => {});
export function cacheClear() { try { indexedDB.deleteDatabase(DBN); } catch (e) {} }

// milidetik dari Timestamp Firestore / objek bertanggal (detik+nanodetik diutamakan: stabil & presisi)
export function tsMs(t) {
  if (!t) return 0;
  if (typeof t === 'number') return t;
  if (t.seconds != null) return t.seconds * 1000 + (t.nanoseconds || 0) / 1e6;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (typeof t.toDate === 'function') return +t.toDate();
  return 0;
}
class Ts {
  constructor(s, ns) { this.seconds = s; this.nanoseconds = ns; }
  toMillis() { return this.seconds * 1000 + this.nanoseconds / 1e6; }
  toDate() { return new Date(this.toMillis()); }
}
const isTs = v => typeof v.toDate === 'function' || (v.seconds != null && v.nanoseconds != null && Object.keys(v).length <= 3);
export function enc(v) {
  if (v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(enc);
  if (isTs(v)) { const ms = tsMs(v); return { __ts: v.seconds != null ? [v.seconds, v.nanoseconds || 0] : [Math.floor(ms / 1000), Math.round((ms % 1000) * 1e6)] }; }
  const o = {}; for (const k in v) o[k] = enc(v[k]); return o;
}
export function dec(v) {
  if (v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(dec);
  if (Array.isArray(v.__ts)) return new Ts(v.__ts[0], v.__ts[1]);
  const o = {}; for (const k in v) o[k] = dec(v[k]); return o;
}
