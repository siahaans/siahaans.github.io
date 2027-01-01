/* compile.js - "Compile WO": satu dokumen cetak / PDF berisi
 *   lembar 1  : Rekap Work Order (judul bisa diubah) - No WO | Shift | Mandor shift itu | Pekerjaan (tanpa kode) | total HK rencana shift itu;
 *               WO dengan 2 shift = satu sel No WO, shift-nya bertumpuk atas-bawah;
 *   lembar 2..: lembar WO terpilih (salinan statis form WO, tanpa BPPB/BPPS).
 * Dipakai oleh: wo.js (tombol Compile WO). Dokumen dibuka di tab baru tanpa memuat aplikasi (hanya wo.css). */
import { num, clean } from './util.js?v=22';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }), fx = x => NF.format(Math.round((x || 0) * 100) / 100);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dTxt = iso => { const [y, m, d] = iso.split('-'); return +d + ' ' + MON[m - 1] + ' ' + y; };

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
.cwop{background:none;box-shadow:none;padding:0}
.cwop .wrap{max-width:none;overflow:visible;margin:0}.cwop .paper{margin:0}
@media print{body.cmp{background:#fff;padding:0}.ctool{display:none}.cp{width:auto;margin:0;box-shadow:none}.csum{min-height:0;padding:0}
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
    '<body class="cmp"><div class="ctool"><button type="button" id="cPrint">Cetak / PDF</button><span>Klik judul, keterangan, atau catatan untuk mengubah. Lembar 1 rekap, lembar 2-' + (pages.length + 1) + ' Work Order.</span></div>' +
    '<section class="cp csum"><h1>Rekap Work Order <span class="cedit" contenteditable="true" spellcheck="false" data-ph="(ketik judul)">' + esc(title || '') + '</span></h1>' +
    '<p class="csub" contenteditable="true" spellcheck="false">' + esc(subtitle(docs)) + '</p>' +
    '<table class="crk"><thead><tr><th>No. WO</th><th>Shift</th><th>Mandor</th><th>Pekerjaan</th><th>HK Rencana</th></tr></thead><tbody>' + body +
    '</tbody><tfoot><tr><td colspan="4">Total</td><td class="cnum">' + fx(tot) + '</td></tr></tfoot></table>' +
    '<p class="cnote" contenteditable="true" data-ph="Catatan (opsional). Kosong = tidak ikut tercetak."></p></section>' +
    pages.map(p => '<section class="cp cwop"><div class="wrap">' + p + '</div></section>').join('') +
    '<script>' + SCRIPT + '<\/script></body></html>';
}
