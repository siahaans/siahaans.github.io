/* beranda.js - angka "Ringkasan Work Order" di Beranda (index.html#agri).
 * Dihitung dari salinan daftar WO di perangkat (wocache.js, IndexedDB "gpaWO"): 0 read Firestore.
 * Salinan itu diperbarui setiap Daftar WO / Laporan / Sandbox dibuka (wo.js syncList; waktunya di localStorage woSyncAt).
 *  - WO open           : status bukan 'closed'. "Lewat jadwal" = Forecast End (s[6]) sebelum hari ini.
 *  - Realisasi kosong  : aktivitas di WO open yang direncanakan, tanggalnya s/d kemarin, tapi belum ada realisasi apa pun
 *                        (arti "direncanakan" & "ada realisasi" sama dengan laporan.js). Aktivitas hari ini belum dihitung.
 *  - Menunggu approval : WO closed dengan approval 'pending' (sama dengan tab Close di approval.html).
 */
import { cacheGet } from './wocache.js?v=1';
import { num, has, okIso, matsOf } from './util.js?v=22';

function empty(r) {
  const us = Array.isArray(r.units) ? r.units : [{ est: r.uest, rhm: r.uhk, rjlh: r.unama }], ms = matsOf(r);
  const planned = num(r.open) > 0 || num(r.hk) > 0 || us.some(u => !u.x && num(u.est) > 0) || ms.some(m => !m.x && num(m.keb) > 0);
  const entered = has(r.close) || has(r.uom) || us.some(u => has(u.rhm) || has(u.rjlh) || has(u.rout)) || ms.some(m => has(m.real));
  return planned && !entered;
}

// scope = (localStorage woDb) + '|' + uid, sama dengan wo.js; salinan milik akun/database lain tidak dipakai
export async function woStats(scope, today) {
  const c = await cacheGet('wo');
  if (!c || c.scope !== scope || !c.last || !Array.isArray(c.docs)) return null;
  const S = { open: 0, late: 0, miss: 0, rows: 0, appr: 0 };
  c.docs.forEach(({ x }) => {
    if (!x) return;
    if (x.status === 'closed') { if (x.approval === 'pending') S.appr++; return; }
    S.open++;
    const h = (x.v >= 2 ? x.s : x.f) || [];
    if (okIso(h[6]) && h[6] < today) S.late++;
    let n = 0;
    if (x.v >= 2) (x.rows || []).forEach(r => {
      const d = okIso(r.date) ? r.date : okIso(h[5]) ? h[5] : '';
      if (d && d < today && empty(r)) n++;
    });
    if (n) { S.miss++; S.rows += n; }
  });
  return S;
}
