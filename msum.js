/* msum.js - "See Multiple Summary" (laman multi-summary.html): rencana beberapa WO sekaligus dalam timeline ke samping.
 *   baris = WO terpilih (lajur per shift), kolom = tanggal, sel = kartu ramping per paddock (kode pendek + HK; rincian di tooltip);
 *   total luas & HK per lajur (kanan) dan per hari (bawah).
 * Data: docs = xlDoc() terpilih dari Daftar WO (mats sudah dinormalkan), dikirim lewat sessionStorage 'msumData' (0 read Firestore). */
import { num, clean } from './util.js?v=22';
import { subtitle } from './compile.js?v=4';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }), fx = x => NF.format(Math.round((x || 0) * 100) / 100);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const dLong = iso => { const [y, m, d] = iso.split('-').map(Number); return HARI[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ', ' + d + ' ' + BULAN[m - 1] + ' ' + y; };
const has = x => String(x == null ? '' : x).trim() !== '';
const isNum = x => has(x) && isFinite(parseFloat(String(x).replace(',', '.')));
const numT = x => isNum(x) ? fx(num(x)) : String(x == null ? '' : x).trim();
const pk = p => { const a = String(p || '').trim().split('-'); return a.length > 2 ? a.slice(-2).join('-') : a.join('-'); };   // kode paddock pendek: JAGF-1-B-004 -> B-004

/* Semua baris ber-Open dari WO terpilih, urut tanggal (kosong = Forecast Start WO) > shift > urutan WO > urutan baris.
 * Tiap entri: unit & material satu baris tabel per item (seperti Summary Rencana di form WO). */
export function planRows(docs) {
  const out = [];
  docs.forEach((X, w) => (X.rows || []).forEach((r, i) => {
    if (!(num(r.open) > 0)) return;
    const us = (r.units || []).filter(u => !u.x && (has(u.code) || has(u.impl) || has(u.est)));
    const ms = (r.mats || []).filter(m => !m.x && (has(m.mat) || has(m.keb)));
    out.push({
      w, i, no: X.no || '(tanpa nomor)', act: clean(r.desc), date: ISO.test(r.date || '') ? r.date : ISO.test(X.start || '') ? X.start : '',
      sh: String(r.shift || '').trim(), pad: String(r.paddock || '').trim(), luas: num(r.open), hk: num(r.hk),
      U: us.map(u => ({ n: u.code || '\u2013', impl: u.impl || '', j: num(u.jlh), est: u.est, u: u.estu || 'HM' })),
      M: ms.map(m => ({ n: m.mat || '\u2013', q: has(m.keb) ? m.keb : isNum(m.dosis) ? num(m.dosis) * num(r.open) : '', sat: m.sat || '' }))
    });
  }));
  const k = x => x || '9';
  return out.sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || k(a.sh).localeCompare(k(b.sh)) || a.w - b.w || a.i - b.i);
}
// Timeline ke samping: baris = WO (lajur per shift), kolom = tanggal, sel = kartu per paddock (kode + HK).
// Total luas & HK per lajur (kanan) dan per hari (bawah).
const SHC = { '1': ['Shift 1', '#1f6feb', 'rgba(31,111,235,.07)'], '2': ['Shift 2', '#e8590c', 'rgba(232,89,12,.07)'], '3': ['Shift 3', '#8250df', 'rgba(130,80,223,.07)'], '': ['Tanpa shift', '#6e7781', 'rgba(110,119,129,.07)'] };
const HR3 = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
export function msumHTML(docs) {
  const L = planRows(docs), head = '<section class="cdt"><h2>Rencana Kerja per Tanggal</h2><p class="cdt-sub">' + esc(subtitle(docs)) + '</p>';
  if (!L.length) return head + '<p class="cdt-none">Belum ada rencana (baris Operation dengan Open).</p></section>';
  const ut = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); }, iso = t => new Date(t).toISOString().slice(0, 10);
  const dt = [...new Set(L.map(e => e.date).filter(Boolean))].sort(), span = dt.length ? (ut(dt[dt.length - 1]) - ut(dt[0])) / 864e5 + 1 : 0;
  // rentang <= 31 hari: semua hari berurutan; lebih panjang (mis. salah ketik tahun): hanya hari yang ada rencananya
  const days = span && span <= 31 ? Array.from({ length: span }, (_, i) => iso(ut(dt[0]) + i * 864e5)) : dt.slice();
  if (L.some(e => !e.date)) days.push('');
  const n = days.length, DL = days.map(() => 0), DH = days.map(() => 0);
  const uTxt = u => u.n + (u.impl ? ' + ' + u.impl : '') + (u.j > 1 ? ' \u00d7' + fx(u.j) : '') + (has(u.est) ? ' ' + numT(u.est) + ' ' + u.u : '');
  // kartu ramping: kode paddock + HK; rinciannya (nama lengkap, luas, unit, material) di tooltip
  const card = e => '<span class="cdt-k" title="' + esc([e.pad, fx(e.luas) + ' Ha \u00b7 ' + fx(e.hk) + ' HK', ...e.U.map(u => 'Unit: ' + uTxt(u)), ...e.M.map(m => 'Material: ' + m.n + (has(m.q) ? ' ' + numT(m.q) + (m.sat ? ' ' + m.sat : '') : ''))].join('\n')) + '">' +
    '<b>' + esc(pk(e.pad) || '\u2013') + '</b>' + fx(e.hk) + ' HK</span>';
  let body = '';
  docs.forEach((X, w) => {
    const E = L.filter(e => e.w === w); if (!E.length) return;
    const shs = [...new Set(E.map(e => e.sh))].sort((a, b) => (a || '9').localeCompare(b || '9'));
    const acts = [...new Set(E.map(e => e.act).filter(Boolean))].join(', ');
    shs.forEach((sh, si) => {
      const c = SHC[sh] || ['Shift ' + sh, '#6e7781', 'rgba(110,119,129,.07)'], es = E.filter(e => e.sh === sh);
      let ll = 0, lh = 0;
      const cells = days.map((d, i) => { const x = es.filter(e => e.date === d); x.forEach(e => { ll += e.luas; lh += e.hk; DL[i] += e.luas; DH[i] += e.hk }); return '<td style="background:' + c[2] + ';--c:' + c[1] + '">' + x.map(card).join('') + '</td>' }).join('');
      body += '<tr class="' + (si === shs.length - 1 ? 'cdt-wl' : '') + '">' + (si ? '' : '<th class="cdt-wo" rowspan="' + shs.length + '"><b>' + esc(X.no || '(tanpa nomor)') + '</b>' + (acts ? '<span>' + esc(acts) + '</span>' : '') + '</th>') +
        '<th class="cdt-sh" style="background:' + c[1] + '" title="' + esc(c[0]) + '">' + esc(sh ? 'S' + sh : '\u2013') + '</th>' + cells + '<td class="cdt-tot">' + fx(ll) + ' Ha<br>' + fx(lh) + ' HK</td></tr>';
    });
  });
  const hd = days.map(d => { if (!d) return '<th>Tanpa<br>tanggal</th>'; const [y, m, dd] = d.split('-').map(Number), wd = new Date(ut(d)).getUTCDay(); return '<th' + (wd === 0 || wd === 6 ? ' class="cdt-wk"' : '') + ' title="' + esc(dLong(d)) + '"><span>' + HR3[wd] + '</span>' + dd + ' ' + MON[m - 1] + '</th>' }).join('');
  const tl = DL.reduce((a, b) => a + b, 0), th = DH.reduce((a, b) => a + b, 0);
  return head + '<table class="cdt-t' + (n > 15 ? ' cdt-d3' : n > 9 ? ' cdt-d2' : '') + '"><colgroup><col style="width:' + (n > 15 ? 9 : 11.5) + '%"><col style="width:2.6%">' + days.map(() => '<col>').join('') + '<col style="width:' + (n > 15 ? 4.6 : 5.6) + '%"></colgroup>' +
    '<thead><tr><th>No WO / Pekerjaan</th><th></th>' + hd + '<th>Total</th></tr></thead><tbody>' + body + '</tbody>' +
    '<tfoot><tr><td colspan="2">Total per hari</td>' + days.map((d, i) => '<td>' + (DL[i] || DH[i] ? fx(DL[i]) + ' Ha<br>' + fx(DH[i]) + ' HK' : '') + '</td>').join('') + '<td>' + fx(tl) + ' Ha<br>' + fx(th) + ' HK</td></tr></tfoot></table>' +
    '<p class="cdt-ft">Dari baris Operation yang punya Open (rencana). Kartu: kode paddock (mis. B-004 = JAGF-1-B-004) dan HK; arahkan kursor ke kartu untuk rinciannya (luas, unit, material). S1 = Shift 1, S2 = Shift 2.' +
    (span > 31 ? ' Rentang tanggal lebih dari 31 hari: hanya hari yang ada rencananya yang ditampilkan.' : '') + '</p></section>';
}
