/* compile.js - "Compile WO": satu dokumen cetak / PDF berisi
 *   lembar 1  : Rekap Work Order (judul bisa diubah) - No WO | Shift | Mandor shift itu | Pekerjaan (tanpa kode) | total HK rencana shift itu;
 *               WO dengan 2 shift = satu sel No WO, shift-nya bertumpuk atas-bawah;
 *   lembar 2  : Rencana Kerja per Tanggal (A4 mendatar) - timeline ke samping: baris = WO, kolom = tanggal (planRows, planPage);
 *   lembar 3..: lembar WO terpilih (salinan statis form WO, tanpa BPPB/BPPS).
 * Dipakai oleh: wo.js (tombol Compile WO). Dokumen dibuka di tab baru tanpa memuat aplikasi (hanya wo.css). */
import { num, clean } from './util.js?v=22';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }), fx = x => NF.format(Math.round((x || 0) * 100) / 100);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dTxt = iso => { const [y, m, d] = iso.split('-'); return +d + ' ' + MON[m - 1] + ' ' + y; };
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const dLong = iso => { const [y, m, d] = iso.split('-').map(Number); return HARI[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ', ' + d + ' ' + BULAN[m - 1] + ' ' + y; };
const has = x => String(x == null ? '' : x).trim() !== '';
const isNum = x => has(x) && isFinite(parseFloat(String(x).replace(',', '.')));
const numT = x => isNum(x) ? fx(num(x)) : String(x == null ? '' : x).trim();
const pk = p => { const a = String(p || '').trim().split('-'); return a.length > 2 ? a.slice(-2).join('-') : a.join('-'); };   // kode paddock pendek: JAGF-1-B-004 -> B-004

/* docs = hasil xlDoc() (berurutan). Satu entri per WO, berisi daftar shift. */
export function rekapRows(docs) {
  return docs.map(X => {
    const by = new Map();
    (X.rows || []).forEach(r => {
      const nm = clean(r.desc), hk = num(r.hk);
      if (!nm && !hk) return;
      const sh = String(r.shift || '').trim();
      let g = by.get(sh); if (!g) by.set(sh, g = { sh, acts: [], hk: 0 });
      if (nm && !g.acts.includes(nm)) g.acts.push(nm);
      g.hk += hk;
    });
    const shifts = [...by.values()].sort((a, b) => (a.sh || '0').localeCompare(b.sh || '0'));
    if (!shifts.length) shifts.push({ sh: '', acts: [], hk: 0 });
    shifts.forEach(g => { g.mandor = g.sh === '2' ? (X.m2 || '') : (g.sh === '' || g.sh === '1') ? (X.m1 || '') : ''; });
    return { no: X.no || '(tanpa nomor)', shifts };
  });
}
export function subtitle(docs) {
  const u = a => [...new Set(a.map(s => String(s || '').trim()).filter(Boolean))];
  const ds = docs.flatMap(d => [d.start, d.end, ...(d.rows || []).map(r => r.date)]).filter(x => ISO.test(x || '')).sort();
  const per = ds.length ? (ds[0] === ds[ds.length - 1] ? dTxt(ds[0]) : dTxt(ds[0]) + ' s/d ' + dTxt(ds[ds.length - 1])) : '';
  return [u(docs.map(d => d.pt)).join(', '), u(docs.map(d => d.dept)).join(', '), per, docs.length + ' WO'].filter(Boolean).join('  |  ');
}

/* Lembar 2: semua baris ber-Open dari WO terpilih, urut tanggal (kosong = Forecast Start WO) > shift > urutan WO > urutan baris.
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
// Lembar 2 berbentuk timeline ke samping: baris = WO (lajur per shift), kolom = tanggal, sel = kartu per paddock
// (kode paddock, luas & HK, unit + HM/KM, material + qty). Total per lajur (kanan), per hari (bawah), dan total unit & material.
const SHC = { '1': ['Shift 1', '#1f6feb', 'rgba(31,111,235,.07)'], '2': ['Shift 2', '#e8590c', 'rgba(232,89,12,.07)'], '3': ['Shift 3', '#8250df', 'rgba(130,80,223,.07)'], '': ['Tanpa shift', '#6e7781', 'rgba(110,119,129,.07)'] };
const HR3 = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
function planPage(docs) {
  const L = planRows(docs), head = '<section class="cp cdt"><h2>Rencana Kerja per Tanggal</h2><p class="cdt-sub">' + esc(subtitle(docs)) + '</p>';
  if (!L.length) return head + '<p class="cdt-none">Belum ada rencana (baris Operation dengan Open).</p></section>';
  const ut = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); }, iso = t => new Date(t).toISOString().slice(0, 10);
  const dt = [...new Set(L.map(e => e.date).filter(Boolean))].sort(), span = dt.length ? (ut(dt[dt.length - 1]) - ut(dt[0])) / 864e5 + 1 : 0;
  // rentang <= 31 hari: semua hari berurutan; lebih panjang (mis. salah ketik tahun): hanya hari yang ada rencananya
  const days = span && span <= 31 ? Array.from({ length: span }, (_, i) => iso(ut(dt[0]) + i * 864e5)) : dt.slice();
  if (L.some(e => !e.date)) days.push('');
  const n = days.length, UT = new Map(), MT = new Map(), DL = days.map(() => 0), DH = days.map(() => 0);
  const uTxt = u => u.n + (u.impl ? ' + ' + u.impl : '') + (u.j > 1 ? ' \u00d7' + fx(u.j) : '');
  const card = e => {
    e.U.forEach(u => { const k = u.n.toLowerCase(), g = UT.get(k) || { n: u.n, j: 0, v: new Map() }; UT.set(k, g); g.j += u.j || 0; if (isNum(u.est)) g.v.set(u.u, (g.v.get(u.u) || 0) + num(u.est)) });
    e.M.forEach(m => { if (!isNum(m.q)) return; const k = m.n.toLowerCase() + '|' + m.sat, g = MT.get(k) || { n: m.n, sat: m.sat, v: 0 }; MT.set(k, g); g.v += num(m.q) });
    return '<div class="cdt-k"><div class="cdt-kh"><b title="' + esc(e.pad) + '">' + esc(pk(e.pad) || '\u2013') + '</b><span>' + fx(e.luas) + ' Ha \u00b7 ' + fx(e.hk) + ' HK</span></div>' +
      e.U.map(u => '<div class="cdt-ku">' + esc(uTxt(u)) + (has(u.est) ? ' <i>' + esc(numT(u.est) + ' ' + u.u) + '</i>' : '') + '</div>').join('') +
      e.M.map(m => '<div class="cdt-km">' + esc(m.n) + (has(m.q) ? ' <i>' + esc(numT(m.q) + (m.sat ? ' ' + m.sat : '')) + '</i>' : '') + '</div>').join('') + '</div>';
  };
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
  const chips = (t, a) => a.length ? '<div class="cdt-sum"><b>' + t + '</b>' + a.map(x => '<span>' + esc(x) + '</span>').join('') + '</div>' : '';
  return head + '<table class="cdt-t' + (n > 15 ? ' cdt-d3' : n > 9 ? ' cdt-d2' : '') + '"><colgroup><col style="width:' + (n > 15 ? 9 : 11.5) + '%"><col style="width:2.6%">' + days.map(() => '<col>').join('') + '<col style="width:' + (n > 15 ? 4.6 : 5.6) + '%"></colgroup>' +
    '<thead><tr><th>No WO / Pekerjaan</th><th></th>' + hd + '<th>Total</th></tr></thead><tbody>' + body + '</tbody>' +
    '<tfoot><tr><td colspan="2">Total per hari</td>' + days.map((d, i) => '<td>' + (DL[i] || DH[i] ? fx(DL[i]) + ' Ha<br>' + fx(DH[i]) + ' HK' : '') + '</td>').join('') + '<td>' + fx(tl) + ' Ha<br>' + fx(th) + ' HK</td></tr></tfoot></table>' +
    chips('Total unit', [...UT.values()].map(g => g.n + (g.j > 1 ? ' \u00d7' + fx(g.j) : '') + ' \u00b7 ' + [...g.v].map(([u, x]) => fx(x) + ' ' + u).join(' \u00b7 '))) +
    chips('Total material', [...MT.values()].map(g => g.n + ' \u00b7 ' + fx(g.v) + (g.sat ? ' ' + g.sat : ''))) +
    '<p class="cdt-ft">Dari baris Operation yang punya Open (rencana). Kartu: kode paddock (mis. B-004 = JAGF-1-B-004) \u00b7 luas & HK, unit + HM/KM, material + qty. S1 = Shift 1, S2 = Shift 2.' +
    (span > 31 ? ' Rentang tanggal lebih dari 31 hari: hanya hari yang ada rencananya yang ditampilkan.' : '') + '</p></section>';
}

const CSS = `
body.cmp{background:#e9ecf1;margin:0;padding:60px 0 30px;color:#111}
.ctool{position:fixed;inset:0 0 auto 0;z-index:9;display:flex;align-items:center;justify-content:center;gap:14px;padding:9px 12px;background:#1f3a73;color:#fff;font:13px Arial,Helvetica,sans-serif}
.ctool button{background:#fff;color:#1f3a73;border:0;border-radius:6px;padding:7px 18px;font:700 13px Arial,Helvetica,sans-serif;cursor:pointer}
.ctool button:focus-visible{outline:3px solid #9ec5ff;outline-offset:2px}
.cp{box-sizing:border-box;width:820px;margin:0 auto 22px;background:#fff;box-shadow:0 2px 14px rgba(0,0,0,.18)}
.csum{min-height:1100px;padding:44px 46px;font-family:Arial,Helvetica,sans-serif}
.csum h1{margin:0 0 6px;text-align:center;font-size:24px;line-height:1.25}
.cedit{outline:none;border-bottom:1px dashed #9aa7c2;padding:0 2px}
.cedit:focus{background:#eef3ff}
.cedit:empty::before{content:attr(data-ph);color:#9aa0aa;font-weight:400}
.csub{margin:0 0 20px;text-align:center;font-size:13.5px;outline:none;white-space:pre-wrap}
.csub:focus,.cnote:focus{background:#eef3ff}
.crk{width:100%;border-collapse:collapse;table-layout:auto;font-size:12.5px}
.crk th{background:#1f3a73;color:#fff;border:1px solid #1f3a73;padding:7px 8px;font-size:12.5px;text-align:center}
.crk td{border:1px solid #444;height:auto;padding:6px 8px;vertical-align:middle;text-align:left;background:none}
.crk td.cwo{font-weight:700;white-space:nowrap}.crk td.csh{white-space:nowrap;text-align:center}.crk td.cnum{text-align:right;white-space:nowrap}
.crk tbody tr:not(.wl) td:not(.cwo){border-bottom:1px dashed #9aa0aa}
.crk tfoot td{font-weight:700;text-align:center}.crk tfoot td.cnum{text-align:right}
.cnote{margin:10px 0 0;font-size:12.5px;white-space:pre-wrap;outline:none;min-height:1.4em}
.cnote:empty::before{content:attr(data-ph);color:#9aa0aa}
.cdt{width:1160px;padding:30px 30px 26px;font-family:Arial,Helvetica,sans-serif}
.cdt h2{margin:0 0 4px;font-size:20px;text-align:center}.cdt-sub{margin:0 0 12px;text-align:center;font-size:12.5px;color:#333}.cdt-none{text-align:center;color:#5b6270}
.cdt-t{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px}
.cdt-t th,.cdt-t td{border:1px solid #c3cad4;height:auto;background-clip:padding-box}
.cdt-t thead th{background:#1f3a73;color:#fff;border-color:#1f3a73;padding:4px 2px;font-size:10.5px;font-weight:700;text-align:center;line-height:1.2}
.cdt-t thead th span{display:block;font-size:9px;font-weight:400;opacity:.85}.cdt-t thead th.cdt-wk{background:#8b2e2e;border-color:#8b2e2e}
.cdt-t th.cdt-wo{background:#f4f6fa;color:#111;text-align:left;vertical-align:top;padding:6px 7px;font-size:10.5px;border-bottom:2px solid #1f3a73}
.cdt-t th.cdt-wo b{display:block;white-space:nowrap}.cdt-t th.cdt-wo span{display:block;margin-top:2px;font-weight:400;color:#333;font-size:10px;line-height:1.3}
.cdt-t th.cdt-sh{color:#fff;font-size:10.5px;font-weight:700;text-align:center;vertical-align:middle;padding:0}
.cdt-t tr.cdt-wl td,.cdt-t tr.cdt-wl th.cdt-sh{border-bottom:2px solid #1f3a73}
.cdt-t td{vertical-align:top;padding:4px}
.cdt-k{background:#fff;border:1px solid #d0d7de;border-left:3px solid var(--c,#1f6feb);border-radius:5px;padding:3px 5px;margin-bottom:4px;line-height:1.3;box-shadow:0 1px 2px rgba(15,23,42,.07);overflow-wrap:anywhere}
.cdt-k:last-child{margin-bottom:0}
.cdt-kh{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 6px;align-items:baseline}.cdt-kh b{font-size:11px}.cdt-kh span{color:#333;font-size:9.5px}
.cdt-ku,.cdt-km{font-size:9.5px;border-top:1px dotted #d6dbe3;margin-top:2px;padding-top:2px}.cdt-ku{color:#1f3a73}.cdt-km{color:#17653e}.cdt-ku+.cdt-ku,.cdt-km+.cdt-km{border-top:0;margin-top:0;padding-top:0}
.cdt-ku i,.cdt-km i{font-style:normal;font-weight:700;white-space:nowrap}
.cdt-t td.cdt-tot{vertical-align:middle;text-align:center;font-weight:700;font-size:10px;background:#f4f6fa;line-height:1.35}
.cdt-t tfoot td{background:#e9edf5;font-weight:700;text-align:center;vertical-align:middle;padding:4px 2px;font-size:10px;line-height:1.35}
.cdt-t tfoot td:first-child{text-align:right;padding-right:8px}
.cdt-d2{font-size:9px}.cdt-d2 .cdt-kh b{font-size:10px}.cdt-d2 .cdt-kh span,.cdt-d2 .cdt-ku,.cdt-d2 .cdt-km{font-size:8.5px}.cdt-d2 .cdt-k{padding:2px 4px}
.cdt-d3 .cdt-kh b{font-size:9px}.cdt-d3 .cdt-kh span,.cdt-d3 .cdt-ku,.cdt-d3 .cdt-km{font-size:7.5px}.cdt-d3 .cdt-k{padding:2px 3px;border-left-width:2px}.cdt-d3 td{padding:2px}
.cdt-d3 thead th,.cdt-d3 tfoot td,.cdt-d3 td.cdt-tot{font-size:8.5px}
.cdt-sum{display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center;margin:8px 0 0;font-size:10.5px}
.cdt-sum b{margin-right:2px}.cdt-sum span{border:1px solid #c3cad4;border-radius:10px;padding:2px 8px;background:#f7f8fb}
.cdt-ft{margin:8px 0 0;font-size:10px;color:#555}
.cwop{background:none;box-shadow:none;padding:0}
.cwop .wrap{max-width:none;overflow:visible;margin:0}.cwop .paper{margin:0}
@page cdt{size:A4 landscape;margin:9mm}
@media print{.cdt{page:cdt;padding:0}.cdt-t thead{display:table-header-group}.cdt-t tbody tr{break-inside:avoid}.cdt-k{box-shadow:none}
 body.cmp{background:#fff;padding:0}.ctool{display:none}.cp{width:auto;margin:0;box-shadow:none}.csum{min-height:0;padding:0}
 .cp+.cp{break-before:page;page-break-before:always}.cedit{border:0}.cedit:empty::before,.cnote:empty::before{content:none}.cnote:empty{display:none}}
`;
const SCRIPT = `(function(){var e=document.querySelector('.cedit');
function t(){var v=e.textContent.replace(/\\s+/g,' ').trim();document.title=('Rekap Work Order '+v).trim();try{localStorage.setItem('cmpT',v)}catch(x){}}
e.addEventListener('input',t);e.addEventListener('keydown',function(k){if(k.key==='Enter'){k.preventDefault();e.blur()}});t();
document.getElementById('cPrint').onclick=function(){window.print()};
document.querySelectorAll('.cwop input,.cwop select').forEach(function(i){i.tabIndex=-1});})();`;

/* docs: xlDoc[] (urutan cetak), pages: HTML lembar WO (sama urutan), base: alamat folder aplikasi, css: alamat wo.css */
export function buildDoc({ docs, pages, base, css, title }) {
  let tot = 0;
  const body = rekapRows(docs).map(w => w.shifts.map((g, i) => {
    tot += g.hk;
    return '<tr' + (i === w.shifts.length - 1 ? ' class="wl"' : '') + '>' +
      (i ? '' : '<td class="cwo" rowspan="' + w.shifts.length + '">' + esc(w.no) + '</td>') +
      '<td class="csh">' + (g.sh ? 'Shift ' + esc(g.sh) : '-') + '</td><td>' + esc(g.mandor || '-') + '</td><td>' + esc(g.acts.join(', ') || '-') + '</td><td class="cnum">' + fx(g.hk) + '</td></tr>';
  }).join('')).join('');
  return '<!doctype html><html lang="id" data-theme="light"><head><meta charset="utf-8"><base href="' + esc(base) + '">' +
    '<title>' + esc(('Rekap Work Order ' + (title || '')).trim()) + '</title><link rel="stylesheet" href="' + esc(css) + '"><style>' + CSS + '</style></head>' +
    '<body class="cmp"><div class="ctool"><button type="button" id="cPrint">Cetak / PDF</button><span>Klik judul, keterangan, atau catatan untuk mengubah. Lembar 1 rekap, lembar 2 rencana per tanggal, lembar 3-' + (pages.length + 2) + ' Work Order.</span></div>' +
    '<section class="cp csum"><h1>Rekap Work Order <span class="cedit" contenteditable="true" spellcheck="false" data-ph="(ketik judul)">' + esc(title || '') + '</span></h1>' +
    '<p class="csub" contenteditable="true" spellcheck="false">' + esc(subtitle(docs)) + '</p>' +
    '<table class="crk"><thead><tr><th>No. WO</th><th>Shift</th><th>Mandor</th><th>Pekerjaan</th><th>HK Rencana</th></tr></thead><tbody>' + body +
    '</tbody><tfoot><tr><td colspan="4">Total</td><td class="cnum">' + fx(tot) + '</td></tr></tfoot></table>' +
    '<p class="cnote" contenteditable="true" data-ph="Catatan (opsional). Kosong = tidak ikut tercetak."></p></section>' + planPage(docs) +
    pages.map(p => '<section class="cp cwop"><div class="wrap">' + p + '</div></section>').join('') +
    '<script>' + SCRIPT + '<\/script></body></html>';
}
