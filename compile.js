/* compile.js - "Compile WO": satu dokumen cetak / PDF berisi
 *   lembar 1  : Rekap Work Order (judul bisa diubah) - No WO | Shift | Mandor shift itu | Pekerjaan (tanpa kode) | total HK rencana shift itu;
 *               WO dengan 2 shift = satu sel No WO, shift-nya bertumpuk atas-bawah;
 *   lembar 2  : Rencana Kerja per Tanggal (A4 mendatar) - gabungan Summary Rencana semua WO terpilih, lihat planRows();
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
function planPage(docs) {
  const L = planRows(docs), td = (t, c, at) => '<td' + (c ? ' class="' + c + '"' : '') + (at || '') + '>' + esc(t) + '</td>', sp = n => n > 1 ? ' rowspan="' + n + '"' : '';
  const UT = new Map(), MT = new Map(), uTxt = u => u.n + (u.impl ? ' + ' + u.impl : '') + (u.j > 1 ? ' \u00d7' + fx(u.j) : '');
  // baris-baris satu blok: kolom kepala (rowspan) + unit | HM/KM | material | qty satu baris per item
  const lines = (U, M) => { const n = Math.max(U.length, M.length, 1), o = []; for (let i = 0; i < n; i++) { const u = U[i] || (i ? ['', ''] : ['\u2013', '']), m = M[i] || (i ? ['', ''] : ['\u2013', '']), c = i ? ' cdt-s' : ''; o.push(td(u[0], 'cdt-l' + c) + td(u[1], 'cdt-c' + c) + td(m[0], 'cdt-l' + c) + td(m[1], 'cdt-c' + c)) } return o; };
  let body = '', tl = 0, th = 0;
  const days = [...new Set(L.map(e => e.date))];
  days.forEach(d => {
    const E = L.filter(e => e.date === d);let dl = 0, dh = 0, rows = [];
    // entri berurutan dengan WO & shift sama: sel No WO / Pekerjaan & Shift digabung
    for (let a = 0; a < E.length;) {
      let b = a; while (b + 1 < E.length && E[b + 1].w === E[a].w && E[b + 1].sh === E[a].sh) b++;
      const run = E.slice(a, b + 1), blk = run.map(e => lines(e.U.map(u => [uTxt(u), has(u.est) ? numT(u.est) + ' ' + u.u : '']), e.M.map(m => [m.n, has(m.q) ? numT(m.q) + (m.sat ? ' ' + m.sat : '') : ''])));
      const R = blk.reduce((x, y) => x + y.length, 0), acts = [...new Set(run.map(e => e.act).filter(Boolean))].join(', ');
      run.forEach((e, j) => {
        dl += e.luas; dh += e.hk;
        e.U.forEach(u => { const key = u.n.toLowerCase(), g = UT.get(key) || { n: u.n, j: 0, v: new Map() }; UT.set(key, g); g.j += u.j || 0; if (isNum(u.est)) g.v.set(u.u, (g.v.get(u.u) || 0) + num(u.est)) });
        e.M.forEach(m => { if (!isNum(m.q)) return; const key = m.n.toLowerCase() + '|' + m.sat, g = MT.get(key) || { n: m.n, sat: m.sat, v: 0 }; MT.set(key, g); g.v += num(m.q) });
        blk[j].forEach((ln, i) => rows.push('<tr' + (i ? '' : ' class="cdt-e"') + '>' +
          (!j && !i ? '<td class="cdt-wo"' + sp(R) + '><b>' + esc(e.no) + '</b>' + (acts ? ' / ' + esc(acts) : '') + '</td>' + td(e.sh ? 'Shift ' + e.sh : '-', 'cdt-c', sp(R)) : '') +
          (i ? '' : td(pk(e.pad), 'cdt-c', sp(blk[j].length) + ' title="' + esc(e.pad) + '"') + td(fx(e.luas), 'cdt-c', sp(blk[j].length)) + td(fx(e.hk), 'cdt-c', sp(blk[j].length))) + ln + '</tr>'));
      });
      a = b + 1;
    }
    tl += dl; th += dh;
    body += '<tbody class="cdt-g"><tr class="cdt-d"><td colspan="9">' + esc(d ? dLong(d) : 'Tanpa tanggal') + '<span>' + E.length + ' pekerjaan</span></td></tr>' + rows.join('') +
      '<tr class="cdt-st"><td colspan="3">Subtotal ' + esc(d ? dTxt(d) : '') + '</td>' + td(fx(dl), 'cdt-c') + td(fx(dh), 'cdt-c') + '<td colspan="4"></td></tr></tbody>';
  });
  const UP = [...UT.values()].map(g => [g.n + (g.j > 1 ? ' \u00d7' + fx(g.j) : ''), [...g.v].map(([u, x]) => fx(x) + ' ' + u).join(' \u00b7 ')]),
    MP = [...MT.values()].map(g => [g.n, fx(g.v) + (g.sat ? ' ' + g.sat : '')]), F = lines(UP, MP);
  const foot = L.length ? '<tfoot>' + F.map((ln, i) => '<tr>' + (i ? '' : '<td colspan="3" class="cdt-tt"' + sp(F.length) + '>Total</td>' + td(fx(tl), 'cdt-c', sp(F.length)) + td(fx(th), 'cdt-c', sp(F.length))) + ln + '</tr>').join('') + '</tfoot>' : '';
  return '<section class="cp cdt"><h2>Rencana Kerja per Tanggal</h2><p class="cdt-sub">' + esc(subtitle(docs)) + '</p>' +
    '<table class="cdt-t"><colgroup>' + [23, 5.5, 7, 6, 5, 16, 9.5, 17, 11].map(w => '<col style="width:' + w + '%">').join('') + '</colgroup>' +
    '<thead><tr><th>No WO / Pekerjaan</th><th>Shift</th><th>Paddock</th><th>Luas (Ha)</th><th>HK</th><th>Unit</th><th>HM/KM</th><th>Material</th><th>Qty</th></tr></thead>' +
    (L.length ? body : '<tbody><tr><td colspan="9" class="cdt-c">Belum ada rencana (baris Operation dengan Open).</td></tr></tbody>') + foot + '</table>' +
    '<p class="cdt-ft">Dari baris Operation yang punya Open (rencana). Paddock ditulis kode pendek (mis. B-004 = JAGF-1-B-004).</p></section>';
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
.cdt{width:1160px;padding:34px 38px 30px;font-family:Arial,Helvetica,sans-serif}
.cdt h2{margin:0 0 4px;font-size:20px;text-align:center}.cdt-sub{margin:0 0 14px;text-align:center;font-size:12.5px;color:#333}
.cdt-t{width:100%;border-collapse:collapse;table-layout:fixed;font-size:11.5px}
.cdt-t th{background:#1f3a73;color:#fff;border:1px solid #1f3a73;padding:6px 5px;font-size:11.5px;text-align:center}
.cdt-t td{border:1px solid #777;height:auto;padding:4px 6px;vertical-align:middle;background:none;line-height:1.3;overflow-wrap:anywhere}
.cdt-t td.cdt-c{text-align:center}.cdt-t td.cdt-l{text-align:left}.cdt-t td.cdt-s{border-top:1px dotted #999}
.cdt-t td.cdt-wo{text-align:left}.cdt-t td.cdt-wo b{white-space:nowrap}
.cdt-t tr.cdt-d td{background:#e6ecf7;border-left:4px solid #1f3a73;font-weight:700;font-size:12px;padding:6px 8px;text-align:left}
.cdt-t tr.cdt-d td span{float:right;font-weight:400;color:#475066;font-size:11px}
.cdt-t tr.cdt-st td{background:#f4f6fa;font-weight:700;text-align:center}.cdt-t tr.cdt-st td:first-child{text-align:right;padding-right:10px}
.cdt-t tfoot td{background:#e9edf5;font-weight:700}.cdt-t tfoot td.cdt-tt{text-align:right;padding-right:10px}
.cdt-ft{margin:8px 0 0;font-size:10.5px;color:#555}
.cwop{background:none;box-shadow:none;padding:0}
.cwop .wrap{max-width:none;overflow:visible;margin:0}.cwop .paper{margin:0}
@page cdt{size:A4 landscape;margin:9mm}
@media print{.cdt{page:cdt;padding:0}.cdt-t thead{display:table-header-group}.cdt-t tr{break-inside:avoid}.cdt-t td.cdt-wo{break-inside:auto}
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
