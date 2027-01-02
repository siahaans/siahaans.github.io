/* msum.js - "See Multiple Summary" (laman multi-summary.html): rencana beberapa WO sekaligus dalam timeline ke samping.
 *   baris = WO terpilih (lajur per shift), kolom = tanggal, sel = kartu per paddock; tombol tampilan HK / Unit / Material
 *   (isi kartu & total per lajur / per hari mengikuti tampilan; rincian lengkap di tooltip).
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
// Timeline ke samping: baris = WO (lajur per shift), kolom = tanggal, sel = kartu per paddock.
// Tampilan (view): hk = kode + HK, total luas & HK; unit = kode + unit & HM/KM, total per unit; material = kode + material & qty, total per material.
// Total per lajur (kanan) dan per hari (bawah) mengikuti tampilan.
const SHC = { '1': ['Shift 1', '#1f6feb', 'rgba(31,111,235,.07)'], '2': ['Shift 2', '#e8590c', 'rgba(232,89,12,.07)'], '3': ['Shift 3', '#8250df', 'rgba(130,80,223,.07)'], '': ['Tanpa shift', '#6e7781', 'rgba(110,119,129,.07)'] };
const HR3 = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
export const VIEWS = { hk: 'HK', unit: 'Unit', material: 'Material' };
const uName = u => u.n + (u.j > 1 ? ' \u00d7' + fx(u.j) : ''), uImpl = u => u.impl ? ' + ' + u.impl : '', uVal = u => has(u.est) ? numT(u.est) + ' ' + u.u : '';
const mVal = m => has(m.q) ? numT(m.q) + (m.sat ? ' ' + m.sat : '') : '';
const line = (n, v) => '<span>' + esc(n) + (v ? ' <i>' + esc(v) + '</i>' : '') + '</span>';
// total sekumpulan entri menurut tampilan
function agg(es, view) {
  if (view === 'hk') { const l = es.reduce((a, e) => a + e.luas, 0), h = es.reduce((a, e) => a + e.hk, 0); return es.length ? fx(l) + ' Ha<br>' + fx(h) + ' HK' : ''; }
  const G = new Map();
  if (view === 'unit') es.forEach(e => e.U.forEach(u => { const k = u.n.toLowerCase(), g = G.get(k) || { n: u.n, j: 0, v: new Map() }; G.set(k, g); g.j += u.j || 0; if (isNum(u.est)) g.v.set(u.u, (g.v.get(u.u) || 0) + num(u.est)) }));
  else es.forEach(e => e.M.forEach(m => { if (!isNum(m.q)) return; const k = m.n.toLowerCase() + '|' + m.sat, g = G.get(k) || { n: m.n, sat: m.sat, v: 0 }; G.set(k, g); g.v += num(m.q) }));
  return [...G.values()].map(g => line(view === 'unit' ? g.n + (g.j > 1 ? ' \u00d7' + fx(g.j) : '') : g.n, view === 'unit' ? [...g.v].map(([u, x]) => fx(x) + ' ' + u).join(' \u00b7 ') : fx(g.v) + (g.sat ? ' ' + g.sat : ''))).join('');
}
export function msumHTML(docs, view = 'hk') {
  if (!VIEWS[view]) view = 'hk';
  const L = planRows(docs), head = '<section class="cdt"><h2>Rencana Kerja per Tanggal <span class="cdt-vw">\u00b7 ' + VIEWS[view] + '</span></h2><p class="cdt-sub">' + esc(subtitle(docs)) + '</p>';
  if (!L.length) return head + '<p class="cdt-none">Belum ada rencana (baris Operation dengan Open).</p></section>';
  const ut = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); }, iso = t => new Date(t).toISOString().slice(0, 10);
  const dt = [...new Set(L.map(e => e.date).filter(Boolean))].sort(), span = dt.length ? (ut(dt[dt.length - 1]) - ut(dt[0])) / 864e5 + 1 : 0;
  // rentang <= 31 hari: semua hari berurutan; lebih panjang (mis. salah ketik tahun): hanya hari yang ada rencananya
  const days = span && span <= 31 ? Array.from({ length: span }, (_, i) => iso(ut(dt[0]) + i * 864e5)) : dt.slice();
  if (L.some(e => !e.date)) days.push('');
  const n = days.length;
  // kartu: kode paddock + isi sesuai tampilan (unit tanpa implement); rincian lengkap (nama, luas, HK, unit + implement, material) di tooltip
  const card = e => {
    const tip = [e.pad, fx(e.luas) + ' Ha \u00b7 ' + fx(e.hk) + ' HK', ...e.U.map(u => 'Unit: ' + uName(u) + uImpl(u) + (uVal(u) ? ' ' + uVal(u) : '')), ...e.M.map(m => 'Material: ' + m.n + (mVal(m) ? ' ' + mVal(m) : ''))].join('\n');
    const it = view === 'unit' ? e.U.map(u => line(uName(u), uVal(u))) : e.M.map(m => line(m.n, mVal(m)));
    return '<span class="cdt-k' + (view === 'hk' ? '' : ' cdt-kl') + '" title="' + esc(tip) + '"><b>' + esc(pk(e.pad) || '\u2013') + '</b>' +
      (view === 'hk' ? fx(e.hk) + ' HK' : '<span class="cdt-il">' + (it.join('') || '<span class="cdt-no">\u2013</span>') + '</span>') + '</span>';
  };
  let body = '';
  docs.forEach((X, w) => {
    const E = L.filter(e => e.w === w); if (!E.length) return;
    const shs = [...new Set(E.map(e => e.sh))].sort((a, b) => (a || '9').localeCompare(b || '9'));
    const acts = [...new Set(E.map(e => e.act).filter(Boolean))].join(', ');
    shs.forEach((sh, si) => {
      const c = SHC[sh] || ['Shift ' + sh, '#6e7781', 'rgba(110,119,129,.07)'], es = E.filter(e => e.sh === sh);
      const cells = days.map(d => '<td style="background:' + c[2] + ';--c:' + c[1] + '">' + es.filter(e => e.date === d).map(card).join('') + '</td>').join('');
      body += '<tr class="' + (si === shs.length - 1 ? 'cdt-wl' : '') + '">' + (si ? '' : '<th class="cdt-wo" rowspan="' + shs.length + '"><b>' + esc(X.no || '(tanpa nomor)') + '</b>' + (acts ? '<span>' + esc(acts) + '</span>' : '') + '</th>') +
        '<th class="cdt-sh" style="background:' + c[1] + '" title="' + esc(c[0]) + '">' + esc(sh ? 'S' + sh : '\u2013') + '</th>' + cells + '<td class="cdt-tot">' + agg(es, view) + '</td></tr>';
    });
  });
  const hd = days.map(d => { if (!d) return '<th>Tanpa<br>tanggal</th>'; const [y, m, dd] = d.split('-').map(Number), wd = new Date(ut(d)).getUTCDay(); return '<th' + (wd === 0 || wd === 6 ? ' class="cdt-wk"' : '') + ' title="' + esc(dLong(d)) + '"><span>' + HR3[wd] + '</span>' + dd + ' ' + MON[m - 1] + '</th>' }).join('');
  const tw = view === 'hk' ? (n > 15 ? 4.6 : 5.6) : (n > 15 ? 9 : 11);
  const note = { hk: 'kode paddock (mis. B-004 = JAGF-1-B-004) dan HK', unit: 'kode paddock dan unit + HM/KM rencana', material: 'kode paddock dan material + qty rencana' }[view];
  return head + '<table class="cdt-t cdt-v-' + view + (n > 15 ? ' cdt-d3' : n > 9 ? ' cdt-d2' : '') + '"><colgroup><col style="width:' + (n > 15 ? 9 : 11.5) + '%"><col style="width:2.6%">' + days.map(() => '<col>').join('') + '<col style="width:' + tw + '%"></colgroup>' +
    '<thead><tr><th>No WO / Pekerjaan</th><th></th>' + hd + '<th>Total</th></tr></thead><tbody>' + body + '</tbody>' +
    '<tfoot><tr><td colspan="2">Total per hari</td>' + days.map(d => '<td>' + agg(L.filter(e => e.date === d), view) + '</td>').join('') + '<td>' + agg(L, view) + '</td></tr></tfoot></table>' +
    '<p class="cdt-ft">Dari baris Operation yang punya Open (rencana). Kartu: ' + note + '; arahkan kursor ke kartu untuk rincian lengkapnya. S1 = Shift 1, S2 = Shift 2.' +
    (span > 31 ? ' Rentang tanggal lebih dari 31 hari: hanya hari yang ada rencananya yang ditampilkan.' : '') + '</p></section>';
}

/* Cetak Foto: gambar PNG resolusi tinggi dari lembar (tanpa library) - lembar + CSS laman dibungkus SVG <foreignObject>,
 * digambar ke canvas pada skala 1-3x (lebar sampai maxW px, dibatasi ~60 juta piksel), lalu diunduh / disalin. */
export async function sectionPNG(el, css, maxW = 3000) {
  const r = el.getBoundingClientRect(), w = Math.ceil(r.width), h = Math.ceil(r.height);
  const sc = Math.max(1, Math.min(3, maxW / w, Math.sqrt(6e7 / (w * h))));
  const box = document.createElement('div'), st = document.createElement('style'), cl = el.cloneNode(true);
  box.setAttribute('style', 'width:' + w + 'px;background:#fff;font:13px Arial,Helvetica,sans-serif;color:#111');
  st.textContent = css; cl.style.margin = '0'; cl.style.boxShadow = 'none'; box.append(st, cl);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject width="100%" height="100%">' + new XMLSerializer().serializeToString(box) + '</foreignObject></svg>';
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
  const cv = document.createElement('canvas'); cv.width = Math.round(w * sc); cv.height = Math.round(h * sc);
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('Gambar gagal dibuat')), 'image/png'));
}

/* Salin Foto (WhatsApp): WA memperkecil foto sampai sisi terpanjang 1600 px (standar) / 4096 x 2692 (HD), jadi lembar panjang pecah.
 * Lembar dipecah jadi beberapa gambar mendatar berasio 4096:2692 di batas antar-WO (satu WO tidak terbelah); tiap bagian memuat
 * judul & baris tanggal, Total per hari + keterangan hanya di bagian terakhir. Hasil: [{blob, label, wo}] (lebar gambar 4096 px). */
export async function waParts(sec, css) {
  const W = Math.ceil(sec.getBoundingClientRect().width), H = W * 2692 / 4096, t = sec.querySelector('.cdt-t');
  if (!t) return [{ blob: await sectionPNG(sec, css, 4096), label: 'Bagian 1/1', wo: '' }];
  const grp = tb => [...tb.rows].reduce((a, r) => { if (r.querySelector('th.cdt-wo') || !a.length) a.push([]); a[a.length - 1].push(r); return a; }, []);
  const Y = e => e.getBoundingClientRect(), G = grp(t.tBodies[0]), head = Y(t.tBodies[0]).top - Y(sec).top;
  const parts = []; let cur = [], h = head;
  G.forEach((g, i) => { const gh = Y(g[g.length - 1]).bottom - Y(g[0]).top; if (cur.length && h + gh > H) { parts.push(cur); cur = []; h = head; } cur.push(i); h += gh; });
  parts.push(cur);
  const host = document.createElement('div'), out = [];
  host.style.cssText = 'position:absolute;left:-100000px;top:0;width:' + W + 'px'; document.body.appendChild(host);
  try {
    for (let p = 0; p < parts.length; p++) {
      const cl = sec.cloneNode(true), keep = new Set(parts[p]), last = p === parts.length - 1;
      grp(cl.querySelector('.cdt-t').tBodies[0]).forEach((g, i) => { if (!keep.has(i)) g.forEach(r => r.remove()); });
      if (!last) cl.querySelectorAll('.cdt-t tfoot, .cdt-ft').forEach(e => e.remove());
      if (parts.length > 1) cl.querySelector('.cdt-sub').textContent += ' | Bagian ' + (p + 1) + '/' + parts.length;
      host.replaceChildren(cl);
      const nos = parts[p].map(i => (G[i][0].querySelector('th.cdt-wo b') || {}).textContent || '');
      out.push({ blob: await sectionPNG(cl, css, 4096), label: 'Bagian ' + (p + 1) + '/' + parts.length, wo: nos[0] + (nos.length > 1 ? ' s/d ' + nos[nos.length - 1] : '') + (last ? ' + Total per hari' : '') });
    }
  } finally { host.remove(); }
  return out;
}
