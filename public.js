/* public.js - pencarian & baca WO TANPA login (hanya lihat). Dipakai index.html dan wo.js (?wo=ID).
 * Syarat: Firestore Rules mengizinkan baca workOrders untuk publik (lihat petunjuk). */
import { dbFor, doc, getDoc, getDocs, collection, query, where, orderBy, limit } from './firebase.js';
import { ls } from './util.js';

const ids = () => [...new Set([ls('woDb'), '(default)', 'default'].filter(Boolean))];

// jalankan fn(db) pada database yang bisa dihubungi
export async function publicRead(fn) {
  let last;
  for (const id of ids()) {
    try { const r = await fn(dbFor(id)); ls('woDb', id); return r; }
    catch (e) { last = e; if (e.code !== 'unavailable' && e.code !== 'not-found') throw e; }
  }
  throw last;
}

export function infoOf(id, x) {
  const rows = (x.v >= 2 ? x.rows : []) || [];
  const descs = [...new Set(rows.map(r => String(r.desc || '').trim().replace(/\s*-\s*\d{5,}$/, '')).filter(Boolean))];
  const no = String(x.no || (x.s && x.s[0]) || '');
  const info = { id, no, descs, dept: x.divisi || '', status: x.status === 'closed' ? 'closed' : 'open', start: '' };
  info.hay = [no, info.dept, descs.join(' ')].join(' ').toLowerCase();
  return info;
}

export async function recentWO(n = 6) {
  return publicRead(async db => {
    const s = await getDocs(query(collection(db, 'workOrders'), orderBy('updatedAt', 'desc'), limit(n)));
    return s.docs.map(d => infoOf(d.id, d.data()));
  });
}

export async function findWO(q) {
  q = String(q || '').trim();
  if (q.length < 2) return [];
  return publicRead(async db => {
    const col = collection(db, 'workOrders'), seen = new Map();
    for (const v of [...new Set([q, q.toUpperCase()])]) {
      const s = await getDocs(query(col, where('no', '>=', v), where('no', '<=', v + ''), limit(10)));
      s.docs.forEach(d => seen.set(d.id, infoOf(d.id, d.data())));
      if (seen.size) break;
    }
    if (!seen.size) {                                   // cadangan: cari kata di 50 WO terbaru
      const w = q.toLowerCase().split(/\s+/).filter(Boolean);
      const s = await getDocs(query(col, orderBy('updatedAt', 'desc'), limit(50)));
      s.docs.map(d => infoOf(d.id, d.data())).filter(i => w.every(t => i.hay.includes(t))).slice(0, 10).forEach(i => seen.set(i.id, i));
    }
    return [...seen.values()].slice(0, 10);
  });
}
