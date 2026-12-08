/* panen.js — halaman Simulasi Rencana Panen (input, hasil, Gantt, peta animasi). Tanpa baca/tulis Firestore. */
import { auth, onAuthStateChanged } from "./firebase.js";
import { DEF, derive, check, simulate, monteCarlo } from "./panen-sim.js?v=1";

const $ = id => document.getElementById(id), LS = 'panenSim';
onAuthStateChanged(auth, u => { if (!u) location.replace('index.html'); else $('who').textContent = u.email || '' });

/* ---------- format ---------- */
const nf = (v, d = 0) => (isFinite(v) ? v : 0).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0 };
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'], BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const s0 = () => { const [h, m] = String(G.day.start || '06:00').split(':'); return (+h || 0) * 60 + (+m || 0) };
function when(t, short) {
 const d = Math.floor(t / 1440) + 1, ab = s0() + t, hh = Math.floor(ab / 60) % 24, mm = Math.floor(ab % 60), clk = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
 let tg = ''; if (G.day.date) { const x = new Date(G.day.date + 'T00:00'); x.setMinutes(x.getMinutes() + ab); tg = HARI[x.getDay()] + ' ' + x.getDate() + ' ' + BLN[x.getMonth()] }
 return short ? (tg ? tg + ' ' + clk : 'H' + d + ' ' + clk) : 'Hari ' + d + ' · ' + (tg ? tg + ' ' : '') + clk;
}
const dur = m => m < 2880 ? nf(m / 60, 1) + ' jam' : nf(m / 1440, 1) + ' hari';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

/* ---------- skenario ---------- */
const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) };
const EX = [
 { nama: 'A', rute: 'A', jarak: '10', pj: '100', lebar: '500', yield: '80' },
 { nama: 'B', rute: 'A', jarak: '10', pj: '600', lebar: '300', yield: '80' },
 { nama: 'C', rute: 'B', jarak: '2', pj: '500', lebar: '400', yield: '85' },
 { nama: 'D', rute: 'B', jarak: '3', pj: '450', lebar: '350', yield: '75' },
 { nama: 'E', rute: 'A', jarak: '8', pj: '550', lebar: '300', yield: '90' }];
const clone = o => JSON.parse(JSON.stringify(o));
const fresh = () => ({ ...clone(DEF), day: { ...DEF.day, date: today() }, pad: clone(EX) });
function merge(o) { const d = fresh(); return { ...d, ...o, hv: { ...d.hv, ...o.hv }, ho: { ...d.ho, ...o.ho }, tr: { ...d.tr, ...o.tr }, day: { ...d.day, ...o.day }, bd: { hv: { ...d.bd.hv, ...o.bd?.hv }, ho: { ...d.bd.ho, ...o.bd?.ho }, tr: { ...d.bd.tr, ...o.bd?.tr } }, pad: Array.isArray(o.pad) ? o.pad : d.pad } }
let G; try { const s = localStorage.getItem(LS); G = s ? merge(JSON.parse(s)) : fresh() } catch (e) { G = fresh() }
const save = () => { try { localStorage.setItem(LS, JSON.stringify(G)) } catch (e) { } };

/* ---------- input armada & kriteria (data-k = jalur properti) ---------- */
const getK = k => k.split('.').reduce((o, x) => o?.[x], G);
const setK = (k, v) => { const ps = k.split('.'), l = ps.pop(); ps.reduce((o, x) => o[x], G)[l] = v };
function fillInputs() {
 document.querySelectorAll('[data-k]').forEach(e => { const v = getK(e.dataset.k); e.value = e.dataset.k === 'stopKuota' ? (v ? '1' : '0') : e.dataset.k === 'hv.cap' && !num(v) ? '' : v ?? '' });
}
document.querySelectorAll('[data-k]').forEach(e => e.addEventListener(e.tagName === 'SELECT' || e.type === 'date' || e.type === 'time' ? 'change' : 'input', () => {
 setK(e.dataset.k, e.dataset.k === 'stopKuota' ? e.value === '1' : e.value); later();
}));

/* ---------- tabel paddock ---------- */
const COLS = ['nama', 'rute', 'jarak', 'pj', 'lebar', 'yield', 'pkp', 'luas', 'dIn'];
const PH = { pkp: () => nf(num(G.pkp), 2), luas: p => { const v = num(p.pj) * num(p.lebar) / 1e4; return v ? nf(v, 1) : '' }, dIn: p => { const d = derive(G, p); return d.dIn ? nf(d.dIn) : '' } };
function drawPad() {
 const tb = $('ptab').tBodies[0]; tb.innerHTML = '';
 G.pad.forEach((p, i) => {
  const tr = tb.insertRow();
  tr.insertCell().outerHTML = '<td class="no">' + (i + 1) + '</td>';
  COLS.forEach((c, j) => { const td = tr.insertCell(), inp = document.createElement('input');
   inp.value = p[c] ?? ''; inp.dataset.r = i; inp.dataset.c = j; inp.className = c === 'nama' ? 'nm' : c === 'rute' ? 'rt' : '';
   if (c !== 'nama' && c !== 'rute') inp.inputMode = 'decimal';
   inp.setAttribute('aria-label', $('ptab').tHead.rows[0].cells[j + 1].textContent + ' baris ' + (i + 1)); td.append(inp) });
  for (let k = 0; k < 4; k++) tr.insertCell().className = 'd';
  const a = tr.insertCell(); a.innerHTML = '<div class="acts"><button title="Naikkan prioritas" data-a="up">↑</button><button title="Turunkan prioritas" data-a="dn">↓</button><button title="Hapus baris" data-a="del">✕</button></div>';
  a.querySelectorAll('button').forEach(b => b.onclick = () => { const A = b.dataset.a;
   if (A === 'del') G.pad.splice(i, 1); else { const j = A === 'up' ? i - 1 : i + 1; if (j < 0 || j >= G.pad.length) return;[G.pad[i], G.pad[j]] = [G.pad[j], G.pad[i]] }
   drawPad(); later() });
 });
 padDerived();
}
function padDerived() {
 [...$('ptab').tBodies[0].rows].forEach((tr, i) => {
  const p = G.pad[i]; if (!p) return; const d = derive(G, p), c = tr.cells, n = COLS.length + 1, ok = d.ton > 0;
  c[n].textContent = ok ? nf(d.rows) : ''; c[n + 1].textContent = ok ? nf(d.eff * 100) + '%' : ''; c[n + 2].textContent = ok ? nf(d.rate, 1) : ''; c[n + 3].textContent = ok ? nf(d.ton) + ' t' : '';
  ['pkp', 'luas', 'dIn'].forEach(k => { const inp = tr.querySelector('input[data-c="' + COLS.indexOf(k) + '"]'); inp.placeholder = PH[k](p) });
 });
}
$('ptab').addEventListener('input', e => { const t = e.target; if (!t.dataset.r) return; G.pad[+t.dataset.r][COLS[+t.dataset.c]] = t.value; padDerived(); later() });
$('ptab').addEventListener('paste', e => {                 // tempel blok dari Excel: isi mulai dari sel yang dipilih
 const t = e.target, tx = (e.clipboardData || window.clipboardData)?.getData('text') || '';
 if (!t.dataset?.r || !/[\t\n]/.test(tx.trim())) return; e.preventDefault();
 let rows = tx.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map(r => r.split('\t'));
 const r0 = +t.dataset.r, c0 = +t.dataset.c;
 if (rows.length > 1 && rows[0].slice(Math.max(0, 2 - c0)).every(v => v.trim() && !isFinite(num(v) || NaN))) rows = rows.slice(1);   // lewati baris judul
 rows.forEach((r, i) => { const p = G.pad[r0 + i] || (G.pad[r0 + i] = {}); r.forEach((v, j) => { const k = COLS[c0 + j]; if (k) p[k] = v.trim() }) });
 drawPad(); later();
});
$('bAdd').onclick = () => { const l = G.pad[G.pad.length - 1]; G.pad.push({ nama: '', rute: l?.rute || 'A', jarak: '', pj: '', lebar: '', yield: l?.yield || '' }); drawPad(); $('ptab').tBodies[0].lastElementChild.querySelector('input').focus() };
$('bClr').onclick = () => { if (G.pad.length && !confirm('Hapus semua baris paddock?')) return; G.pad = []; drawPad(); later() };
$('bEx').onclick = () => { if (G.pad.length && !confirm('Ganti daftar paddock dengan contoh?')) return; G.pad = clone(EX); drawPad(); later() };

/* ---------- ekspor / impor ---------- */
$('bExp').onclick = () => {
 const b = new Blob([JSON.stringify({ app: 'gpa-simulasi-panen', v: 1, G }, null, 1)], { type: 'application/json' }), a = document.createElement('a');
 a.href = URL.createObjectURL(b); a.download = 'skenario-panen-' + today() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('fImp').onchange = async e => {
 const f = e.target.files[0]; e.target.value = ''; if (!f) return;
 try { const o = JSON.parse(await f.text()), g = o.G || o; if (!Array.isArray(g.pad)) throw 0; G = merge(g); fillInputs(); drawPad(); later(0) }
 catch (x) { alert('File bukan skenario simulasi panen yang valid.') }
};

/* ---------- hitung ---------- */
let R = null, MC = null, tmr = 0, sensTok = 0;
function later(ms = 350) { clearTimeout(tmr); MC = null; tmr = setTimeout(run, ms); save() }
const A = k => Math.min(num(G.bd[k].a), 100) / 100 || 1;
function run() {
 const e = check(G); $('err').hidden = !e.length; $('err').textContent = e.slice(0, 6).join('\n');
 if (e.length) { $('res').hidden = true; return }
 R = simulate(G); $('res').hidden = false;
 kpis(); drawTable(); gantt(); days(); util(); $('mcR').innerHTML = '<p class="hint">Simulasi diulang dengan kerusakan acak (sesuai availability &amp; lama perbaikan) untuk melihat rentang waktu selesai yang mungkin.</p>';
 map.load(R); sens();
}
/* mode rata-rata: kegiatan diperpanjang 1/availability → porsi (1−A) dari kegiatan itu dipisah sebagai "rusak" */
const adj = (src, keys, a) => { const o = { ...src }; keys.forEach(k => { if (o[k]) { o.down = (o.down || 0) + o[k] * (1 - a); o[k] *= a } }); return o };
const share = () => {                                   // porsi waktu harvester di dalam jam kerja
 const s = adj(R.sum, ['cut', 'move'], A('hv'));
 const base = Object.entries(s).reduce((t, [k, v]) => k === 'off' || k === 'idle' ? t : t + v, 0) || 1;
 return { s, base, pc: k => (s[k] || 0) / base * 100 };
};
function kpis() {
 const tot = R.pad.reduce((a, p) => a + p.ton, 0), ha = R.pad.reduce((a, p) => a + p.luas, 0), nd = R.dayCut.length, full = R.dayCut.slice(0, -1);
 const avg = full.length ? full.reduce((a, b) => a + (b || 0), 0) / full.length : R.dayCut[0] || 0, { pc } = share();
 $('kpis').innerHTML = [
  ['Semua paddock selesai', R.done ? when(R.end).replace(/^Hari (\d+) · /, 'Hari ke-$1<i>') + '</i>' : 'Tidak selesai<i>periksa input</i>'],
  ['Total panen', nf(tot) + ' t<i>' + nf(ha, 1) + ' ha · ' + R.pad.length + ' paddock</i>'],
  ['Rata-rata per hari penuh', nf(avg) + ' t<i>' + (num(G.kuota) ? 'kuota ' + nf(num(G.kuota)) + ' t · ' + nf(avg / num(G.kuota) * 100) + '%' : 'tanpa kuota') + '</i>'],
  ['Harvester memotong', nf(pc('cut')) + '%<i>dari jam kerja · ' + nd + ' hari operasi</i>']
 ].map(([a, b]) => '<div class="kpi"><small>' + a + '</small><b>' + b + '</b></div>').join('');
 const w = pc('wait_tr'), h = pc('wait_ho'), q = pc('quota'), mv = pc('move'), N = $('note');
 let t, c;
 if (w >= 5 && w >= h) { c = ''; t = '<b>Truk menjadi penghambat.</b> Harvester berhenti ' + nf(w) + '% jam kerja karena haul-out tertahan menunggu truk di titik bongkar.' }
 else if (h >= 5) { c = 'who'; t = '<b>Haul-out kurang.</b> Harvester menunggu bin kosong ' + nf(h) + '% jam kerja. Bandingkan kolom <i>haul-out perlu</i> di tabel jadwal dengan ' + nf(num(G.hoph)) + ' haul-out per harvester.' }
 else if (q >= 5) { c = 'q'; t = '<b>Kuota pabrik membatasi.</b> Harvester berhenti ' + nf(q) + '% jam kerja karena kuota harian sudah tercapai.' }
 else { c = 'ok'; t = '<b>Armada pendukung cukup.</b> Waktu selesai ditentukan kapasitas harvester sendiri (kecepatan, efisiensi putar, breakdown).' }
 if (mv >= 8) t += ' Waktu pindah paddock cukup besar (' + nf(mv) + '%): pertimbangkan urutan paddock yang berdekatan.';
 N.className = 'note ' + c; N.innerHTML = t + ' <span id="sensHint"></span>';
}
function drawTable() {
 const mc = MC, F = i => '<span class="dot" style="background:var(--f' + (i % 8 + 1) + ')"></span>F' + (i + 1);
 let h = '<thead><tr><th>#</th><th>Paddock</th><th>Rute · jarak</th><th>Luas</th><th>Tonase</th><th>Juring</th><th>Efisiensi putar</th><th>t/jam per harvester</th><th title="Haul-out yang dibutuhkan per harvester agar tidak menunggu">Haul-out perlu</th><th>Siklus truk</th><th>Front</th><th>Mulai</th><th>Selesai</th><th>Lama</th>' + (mc ? '<th>Selesai biasanya</th><th>Paling lambat (90%)</th>' : '') + '</tr></thead><tbody>';
 R.pad.forEach((p, i) => {
  const lack = p.hoNeed > num(G.hoph) + 1e-9;
  h += '<tr><td>' + (i + 1) + '</td><td><b>' + esc(p.nama) + '</b></td><td>' + esc(p.rute) + ' · ' + nf(p.jarak, 1) + ' km</td><td>' + nf(p.luas, 1) + ' ha</td><td>' + nf(p.ton) + ' t</td><td>' + nf(p.rows) + '</td><td>' + nf(p.eff * 100) + '%</td><td>' + nf(p.rate, 1) + '</td><td' + (lack ? ' style="color:var(--s-who);font-weight:700" title="Lebih dari haul-out yang tersedia"' : '') + '>' + nf(p.hoNeed, 1) + '</td><td>' + nf(p.trCyc) + ' mnt</td><td>' + (p.fronts.map(F).join(' ') || '–') + '</td><td>' + (p.start != null ? when(p.start, 1) : '–') + '</td><td>' + (p.end != null ? when(p.end, 1) : '–') + '</td><td>' + (p.end != null ? dur(p.end - p.start) : '–') + '</td>' + (mc ? '<td>' + when(mc.pad[i].p50, 1) + '</td><td>' + when(mc.pad[i].p90, 1) + '</td>' : '') + '</tr>';
 });
 $('rtab').innerHTML = h + '</tbody>';
}

/* ---------- tooltip ---------- */
const tip = $('tip');
function showTip(e, html) { tip.innerHTML = html; tip.hidden = false; const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14; tip.style.left = x + 'px'; tip.style.top = y + 'px' }
const hideTip = () => { tip.hidden = true };

/* ---------- Gantt per harvester ---------- */
const ST = { cut: ['Memotong', '--s-cut'], move: ['Pindah paddock', '--s-move'], wait_ho: ['Menunggu haul-out', '--s-who'], wait_tr: ['Menunggu truk', '--s-wtr'], down: ['Rusak', '--s-down'], quota: ['Kuota tercapai', '--s-quota'], off: ['Di luar jam kerja', '--s-off'], idle: ['Tidak ada pekerjaan', '--s-idle'] };
const SVGNS = 'http://www.w3.org/2000/svg';
function gantt() {
 const box = $('gantt'), W = box.clientWidth || 900, L = 64, rh = 30, hv = R.units.hv, end = Math.max(R.end, 1), H = hv.length * rh + 24, x = t => L + (W - L - 6) * t / end;
 const nameOf = p => p >= 0 ? R.pad[p].nama : '';
 let s = '<svg class="chart" id="gsvg" width="' + W + '" height="' + H + '" role="img" aria-label="Jadwal harvester per waktu">';
 for (let d = 0; d * 1440 <= end; d++) { const X = x(d * 1440); s += '<line x1="' + X + '" x2="' + X + '" y1="0" y2="' + (H - 18) + '" stroke="var(--line)"/><text x="' + (X + 3) + '" y="' + (H - 5) + '">Hari ' + (d + 1) + '</text>' }
 hv.forEach((h, r) => {
  const y = r * rh + 4;
  s += '<text class="lb" x="0" y="' + (y + 19) + '">F' + (h.f + 1) + ' · H' + (h.id + 1) + '</text><rect x="' + (L - 10) + '" y="' + (y + 11) + '" width="6" height="6" rx="1" fill="var(--f' + (h.f % 8 + 1) + ')"/>';
  const segs = []; h.segs.forEach(g => { const l = segs[segs.length - 1]; if (l && l[2] === g[2] && l[3] === g[3]?.p && Math.abs(l[1] - g[0]) < 1e-6) l[1] = g[1]; else segs.push([g[0], g[1], g[2], g[3]?.p]) });
  segs.forEach(g => { const w = x(g[1]) - x(g[0]); if (w < .3) return; s += '<rect x="' + x(g[0]).toFixed(1) + '" y="' + (y + 10) + '" width="' + Math.max(w - .5, .3).toFixed(1) + '" height="14" fill="var(' + (ST[g[2]] || ST.idle)[1] + ')" data-s="' + g[0] + ',' + g[1] + ',' + g[2] + ',' + g[3] + '"/>' });
  const runs = []; segs.forEach(g => { if (g[2] === 'cut' || g[2].startsWith('wait') || g[2] === 'quota') { const l = runs[runs.length - 1]; if (l && l[2] === g[3] && g[0] - l[1] < 600) l[1] = g[1]; else runs.push([g[0], g[1], g[3]]) } });
  runs.forEach(u => { const w = x(u[1]) - x(u[0]); if (w > 18) s += '<text x="' + (x(u[0]) + 2).toFixed(1) + '" y="' + (y + 7) + '" class="lb" style="font-size:10px">' + esc(nameOf(u[2])) + '</text>' });
 });
 s += '<line id="gcur" x1="' + L + '" x2="' + L + '" y1="0" y2="' + (H - 18) + '" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3 3"/></svg>';
 box.innerHTML = s; const sv = $('gsvg');
 sv.onmousemove = e => { const g = e.target.dataset?.s; if (!g) return hideTip(); const [a, b, st, p] = g.split(','); showTip(e, '<b>' + ST[st][0] + (p >= 0 && p !== 'undefined' ? ' · ' + esc(nameOf(+p)) : '') + '</b>' + when(+a, 1) + ' – ' + when(+b, 1) + ' (' + dur(b - a) + ')') };
 sv.onmouseleave = hideTip;
 sv.onclick = e => { const r = sv.getBoundingClientRect(), t = (e.clientX - r.left - L) / (W - L - 6) * end; if (t >= 0) map.seek(t) };
 $('glg').innerHTML = Object.entries(ST).filter(([k]) => k !== 'down' || R.sum.down).map(([, v]) => '<span><i style="background:var(' + v[1] + ')"></i>' + v[0] + '</span>').join('');
 gcur.end = end; gcur.L = L; gcur.W = W;
}
function gcur(t) { const l = $('gcur'); if (!l || !gcur.end) return; const X = gcur.L + (gcur.W - gcur.L - 6) * Math.min(t, gcur.end) / gcur.end; l.setAttribute('x1', X); l.setAttribute('x2', X) }

/* ---------- tonase per hari ---------- */
function days() {
 const box = $('days'), W = box.clientWidth || 500, H = 220, L = 46, B = 24, q = num(G.kuota), d = R.dayCut.map(v => v || 0), mx = Math.max(q, ...d) * 1.12 || 1;
 const bw = (W - L - 8) / d.length, y = v => 8 + (H - B - 8) * (1 - v / mx), step = mx > 8000 ? 2000 : mx > 4000 ? 1000 : mx > 1500 ? 500 : 250;
 let s = '<svg class="chart" width="' + W + '" height="' + H + '" role="img" aria-label="Tonase dipanen per hari">';
 for (let v = 0; v <= mx; v += step) s += '<line x1="' + L + '" x2="' + (W - 4) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--line)" stroke-width=".7"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + nf(v) + '</text>';
 d.forEach((v, i) => { const X = L + i * bw + Math.min(6, bw * .15), w = Math.max(bw - Math.min(12, bw * .3), 2), Y = y(v);
  s += '<path d="M' + X + ' ' + y(0) + 'V' + (Y + 4) + 'q0 -4 4 -4h' + (w - 8) + 'q4 0 4 4V' + y(0) + 'z" fill="var(--s-cut)" data-i="' + i + '"/>';
  if (d.length <= 7) s += '<text class="lb" x="' + (X + w / 2) + '" y="' + (Y - 5) + '" text-anchor="middle">' + nf(v) + '</text>';
  s += '<text x="' + (X + w / 2) + '" y="' + (H - 7) + '" text-anchor="middle">' + (bw > 46 ? 'Hari ' : '') + (i + 1) + '</text>' });
 if (q) s += '<line x1="' + L + '" x2="' + (W - 4) + '" y1="' + y(q) + '" y2="' + y(q) + '" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 4"/><text class="lb" x="' + (W - 6) + '" y="' + (y(q) - 5) + '" text-anchor="end">Kuota ' + nf(q) + ' t</text>';
 box.innerHTML = s + '</svg>';
 box.firstChild.onmousemove = e => { const i = e.target.dataset?.i; if (i == null) return hideTip(); showTip(e, '<b>Hari ' + (+i + 1) + '</b>Dipanen ' + nf(d[i]) + ' t · tiba di pabrik ' + nf(R.dayDel[i] || 0) + ' t' + (q ? '<br>' + nf(d[i] / q * 100) + '% kuota' : '')) };
 box.firstChild.onmouseleave = hideTip;
}

/* ---------- pemakaian waktu ---------- */
function util() {
 const { s } = share(), ho = adj(R.hoSum, ['to_ramp', 'tip', 'to_harv', 'move'], A('ho')), tk = adj(R.tkSum, ['to_ramp', 'to_mill', 'unload'], A('tr')), hoK = { fill: ['Diisi & tumpah', '--s-cut'], tip: 0, to_ramp: ['Jalan', '--s-move'], to_harv: 0, move: 0, wait_h: ['Menunggu giliran di harvester', '--s-who'], wait_tr: ['Menunggu truk', '--s-wtr'], down: ['Rusak', '--s-down'] };
 const grp = (src, map) => { const o = {}; let last; Object.keys(map).forEach(k => { if (map[k]) last = k; o[last] = (o[last] || 0) + (src[k] || 0) }); return o };
 const hoG = grp(ho, hoK), tkK = { unload: ['Bongkar di pabrik', '--s-cut'], to_ramp: ['Jalan', '--s-move'], to_mill: 0, load: ['Di titik bongkar (dimuat / menunggu)', '--s-who'], down: ['Rusak', '--s-down'], idle: ['Menganggur di pabrik', '--s-idle'] }, tkG = grp(tk, tkK);
 const bar = (nm, o, lab) => { const tot = Object.values(o).reduce((x, y) => x + y, 0) || 1;
  return '<div class="urow"><b>' + nm + '</b><div class="ub">' + Object.entries(lab).filter(([k, v]) => v && o[k] > 0).map(([k, v]) => { const p = o[k] / tot * 100; return '<i style="width:' + p + '%;background:var(' + v[1] + ')" title="' + v[0] + ': ' + nf(p) + '%" data-t="' + esc(v[0]) + ': ' + nf(p) + '%"></i>' }).join('') + '</div></div>' };
 $('util').innerHTML = bar('Harvester', s, ST) + bar('Haul-out', hoG, hoK) + bar('Truk', tkG, tkK);
 $('util').onmousemove = e => { const t = e.target.dataset?.t; t ? showTip(e, t) : hideTip() }; $('util').onmouseleave = hideTip;
 $('ulg').innerHTML = '<span><i style="background:var(--s-cut)"></i>Kerja produktif</span><span><i style="background:var(--s-move)"></i>Jalan / pindah</span><span><i style="background:var(--s-who)"></i>Menunggu unit lain</span><span><i style="background:var(--s-wtr)"></i>Menunggu truk</span><span><i style="background:var(--s-down)"></i>Rusak</span><span><i style="background:var(--s-quota)"></i>Kuota</span><span><i style="background:var(--s-off)"></i>Di luar jam kerja / menganggur</span>';
}

/* ---------- kalau armada diubah ---------- */
function sens() {
 const tok = ++sensTok, base = R.end, tk = num(G.truk), alts = [
  ['+1 truk', { truk: tk + 1 }], ['+2 truk', { truk: tk + 2 }], tk > 1 && ['−1 truk', { truk: tk - 1 }],
  ['+1 haul-out per harvester', { hoph: num(G.hoph) + 1 }], ['+1 front (' + num(G.hpf) + ' harvester)', { front: num(G.front) + 1 }],
  [G.strat === 'help' ? 'Strategi: ambil paddock berikutnya' : 'Strategi: bantu paddock berjalan dulu', { strat: G.strat === 'help' ? 'next' : 'help' }]].filter(Boolean);
 const rows = ['<tr><th>Perubahan</th><th>Selesai</th><th>Selisih</th></tr>', '<tr><td><b>Rencana sekarang</b></td><td>' + when(base, 1) + '</td><td>–</td></tr>'];
 $('sens').innerHTML = rows.join('') + '<tr><td colspan="3" class="hint">Menghitung…</td></tr>';
 let i = 0, best = null;
 const step = () => {
  if (tok !== sensTok) return;
  if (i >= alts.length) { $('sens').innerHTML = rows.join(''); const sh = $('sensHint'); if (sh && best && best.d < -30) sh.textContent = 'Perubahan paling berdampak: ' + best.nm + ' (' + dur(-best.d) + ' lebih cepat).'; return }
  const [nm, o] = alts[i++], r = simulate({ ...G, ...o }, { rec: false }), d = r.end - base;
  if (!best || d < best.d) best = { nm, d };
  rows.push('<tr><td>' + nm + '</td><td>' + (r.done ? when(r.end, 1) : 'tidak selesai') + '</td><td style="color:' + (d < -30 ? 'var(--s-cut)' : d > 30 ? 'var(--s-down)' : 'var(--mute)') + '">' + (Math.abs(d) < 30 ? 'sama' : (d < 0 ? '−' : '+') + dur(Math.abs(d))) + '</td></tr>');
  setTimeout(step, 0);
 };
 setTimeout(step, 30);
}

/* ---------- uji acak ---------- */
$('bMC').onclick = () => {
 if (!R) return; const n = +$('mcN').value, b = $('bMC'), P = $('mcP'), bar = P.firstChild, tot = [], per = G.pad.map(() => []);
 b.disabled = true; P.hidden = false; let i = 0; const seed = 7, snap = clone(G);
 const step = () => {
  for (let k = 0; k < 10 && i < n; k++, i++) { const r = simulate(snap, { rand: true, seed: seed + i * 7919, rec: false }); tot.push(r.done ? r.end : Infinity); r.pad.forEach((p, j) => per[j].push(p.end ?? Infinity)) }
  bar.style.width = (i / n * 100) + '%';
  if (i < n) return setTimeout(step, 0);
  b.disabled = false; P.hidden = true;
  const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * (s.length - 1) + .5))] };
  MC = { n, p50: q(tot, .5), p90: q(tot, .9), min: Math.min(...tot), max: Math.max(...tot), pad: per.map(a => ({ p50: q(a, .5), p90: q(a, .9) })), hist: tot };
  mcShow(); drawTable();
 };
 setTimeout(step, 20);
};
function mcShow() {
 const m = MC, W = $('mcR').clientWidth || 420, H = 120, lo = Math.floor(m.min / 180) * 180, hi = Math.ceil(m.max / 180) * 180 + 180, nb = Math.max(1, Math.round((hi - lo) / 180)), bins = Array(nb).fill(0);
 m.hist.forEach(v => { if (isFinite(v)) bins[Math.min(nb - 1, Math.floor((v - lo) / 180))]++ });
 const mx = Math.max(...bins), bw = (W - 8) / nb, x = t => 4 + (t - lo) / (hi - lo) * (W - 8);
 let s = '<svg class="chart" width="' + W + '" height="' + (H + 20) + '" role="img" aria-label="Sebaran waktu selesai">';
 bins.forEach((c, i) => { const h = c / mx * (H - 10); if (c) s += '<rect x="' + (4 + i * bw + 1) + '" y="' + (H - h) + '" width="' + Math.max(bw - 2, 1) + '" height="' + h + '" rx="2" fill="var(--s-move)" data-t="' + when(lo + i * 180, 1) + ' – ' + when(lo + (i + 1) * 180, 1) + ': ' + c + ' kali"/>' });
 [[m.p50, 'biasanya'], [m.p90, '90%']].forEach(([v, l], k) => { s += '<line x1="' + x(v) + '" x2="' + x(v) + '" y1="0" y2="' + H + '" stroke="var(--ink)" stroke-dasharray="' + (k ? '2 3' : '5 3') + '"/><text class="lb" x="' + (x(v) + 3) + '" y="' + (10 + k * 13) + '">' + l + '</text>' });
 s += '<text x="4" y="' + (H + 15) + '">' + when(lo, 1) + '</text><text x="' + (W - 4) + '" y="' + (H + 15) + '" text-anchor="end">' + when(hi, 1) + '</text></svg>';
 $('mcR').innerHTML = '<div class="kpis" style="margin:10px 0"><div class="kpi"><small>Biasanya selesai</small><b>' + when(m.p50, 1) + '</b><i>setengah percobaan lebih cepat</i></div><div class="kpi"><small>Paling lambat (90%)</small><b>' + when(m.p90, 1) + '</b><i>9 dari 10 percobaan selesai sebelum ini</i></div></div>' + s + '<p class="hint">' + m.n + ' percobaan · tercepat ' + when(m.min, 1) + ' · terlambat ' + when(m.max, 1) + ' · rencana rata-rata ' + when(R.end, 1) + '. Kolom per paddock ditambahkan di tabel jadwal.</p>';
 $('mcR').onmousemove = e => { const t = e.target.dataset?.t; t ? showTip(e, t) : hideTip() }; $('mcR').onmouseleave = hideTip;
}

/* ---------- peta animasi ---------- */
const map = (() => {
 const cv = $('map'), cx = cv.getContext('2d'); let r = null, L = null, t = 0, play = false, raf = 0, last = 0, cw = 0, ch = 0, cols = {};
 const find = (segs, t) => { let lo = 0, hi = segs.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (segs[m][0] <= t) { a = m; lo = m + 1 } else hi = m - 1 } return a < 0 ? null : segs[a] };
 const frac = (s, t) => { const u = s[1] > s[0] ? Math.min(1, Math.max(0, (t - s[0]) / (s[1] - s[0]))) : 1, f0 = s[4] ?? 0, f1 = s[5] ?? 1; return f0 + (f1 - f0) * u };
 const lerp = (a, b, u) => a && b ? { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u } : a || b;
 /* tata letak skematik: satu lajur per rute, jarak dari pabrik = sumbu mendatar (sesuai skala);
  * kotak paddock di atas/bawah jalan lajur, ukuran ∝ √luas, juring mendatar (panjang kotak = panjang juring). */
 function layout() {
  const P = r.pad, rt = [...new Set(P.map(p => p.rute))].sort(), n = rt.length, top = 26, bot = 14, lh = (ch - top - bot) / n;
  const mill = { x: 30, y: top + (ch - top - bot) / 2 }, xb = mill.x + 30, big = Math.max(26, Math.min(84, lh / 2 - 22));
  const med = [...P.map(p => Math.sqrt(p.luas))].sort((a, b) => a - b)[P.length >> 1] || 1, k = big * .85 / med;
  const B = P.map(p => { const sz = Math.min(big, Math.max(24, Math.sqrt(p.luas) * k)), asp = Math.min(3, Math.max(.35, p.L / (p.W || 1))), w = Math.min(sz * Math.sqrt(asp), big * 1.8), h = Math.min(sz / Math.sqrt(asp), big);
   return { p, w, h, li: rt.indexOf(p.rute), nv: Math.max(4, Math.min(22, Math.round(h / 4))) } });
  const mw = Math.max(...B.map(b => b.w)), dmax = Math.max(...P.map(p => p.jarak), .1), X = d => xb + 22 + mw / 2 + d / dmax * (cw - xb - 22 - mw - 12);
  const placed = [];
  rt.forEach((_, li) => { const ly = top + lh * (li + .5), side = { '-1': [], '1': [] };
   B.filter(b => b.li === li).sort((a, c) => a.p.jarak - c.p.jarak).forEach(b => {
    let x = X(b.p.jarak), best = null;
    for (const sd of [-1, 1]) { const last = side[sd][side[sd].length - 1], nx = last ? Math.max(x, last.x + last.w / 2 + b.w / 2 + 14) : x; if (!best || nx - x < best.nx - x - .5) best = { sd, nx } }
    b.x = Math.min(best.nx, cw - b.w / 2 - 6); b.sd = best.sd; b.ly = ly; b.y = ly + best.sd * (b.h / 2 + 12);
    const hit = () => placed.some(o => Math.abs(o.x - b.x) < (o.w + b.w) / 2 + 8 && Math.abs(o.y - b.y) < (o.h + b.h) / 2 + 20);
    for (let lv = 0; lv < 4 && hit(); lv++) b.y += b.sd * (b.h + 22);          // layar sempit: tumpuk menjauhi jalan
    placed.push(b); side[best.sd].push(b);
    b.ramp = { x: b.x - b.w / 2 - 5, y: b.y }; b.lane = { x: b.ramp.x, y: ly };
   });
  });
  return { B, mill, xb, rt, lh, top, paths: new Map() };
 }
 /* jalur jalan (polyline) antar titik: pabrik → simpang → lajur rute → cabang paddock */
 const route = a => { const b = L.B[a], M = L.mill; return [{ x: M.x + 14, y: M.y }, { x: L.xb, y: M.y }, { x: L.xb, y: b.ly }, b.lane, b.ramp] };
 function pathOf(a, b) {
  const key = a + '>' + b; if (L.paths.has(key)) return L.paths.get(key); let pts;
  if (a < 0) pts = route(b); else if (b < 0) pts = route(a).reverse();
  else if (L.B[a].li === L.B[b].li) pts = [L.B[a].ramp, L.B[a].lane, L.B[b].lane, L.B[b].ramp];
  else pts = [...route(a).reverse(), ...route(b).slice(1)];
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const o = { pts, cum }; L.paths.set(key, o); return o;
 }
 const along = (a, b, u) => { const { pts, cum } = pathOf(a, b), d = cum[cum.length - 1] * u; let i = 1; while (i < cum.length - 1 && cum[i] < d) i++; const s = cum[i] - cum[i - 1] || 1; return lerp(pts[i - 1], pts[i], (d - cum[i - 1]) / s) };
 const prog = (b, t) => { let c = 0; for (const [a, z, amt] of b.p.pieces) c += t >= z ? amt : t > a ? amt * (t - a) / (z - a) : 0; return Math.min(1, c / (b.p.ton || 1)) };
 function hPos(h, t, grp) {
  const s = find(h.segs, t); if (!s) return null; const m = s[3] || {};
  if (s[2] === 'move') { if (m.p < 0) return L.B[m.to] && { ...L.B[m.to].ramp }; return along(m.p, m.to, frac(s, t)) }
  const b = L.B[m.p]; if (!b) return null;
  const g = grp ? grp[m.p] : [h.id], k = g.length || 1, j = Math.max(0, g.indexOf(h.id)), R0 = prog(b, t) * b.nv, pass = Math.min(Math.floor(R0 / k), Math.ceil(b.nv / k) - 1), u = Math.min(1, R0 / k - pass);
  const row = Math.min(b.nv - 1, pass * k + j), dir = pass % 2 === 0, x = b.x - b.w / 2 + (dir ? u : 1 - u) * b.w, y = b.y - b.h / 2 + (row + .5) * b.h / b.nv;
  return { x, y };
 }
 function draw() {
  if (!r) return; cx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); cx.clearRect(0, 0, cw, ch);
  const C = k => cols[k] || (cols[k] = css(k)), inWin = t - Math.floor(t / 1440) * 1440 < r.W;
  // jalan: batang dari pabrik, lajur per rute, cabang ke titik bongkar tiap paddock
  cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.strokeStyle = C('--road'); cx.lineWidth = 4; cx.beginPath();
  const ys = L.B.map(b => b.ly); cx.moveTo(L.mill.x + 14, L.mill.y); cx.lineTo(L.xb, L.mill.y); cx.moveTo(L.xb, Math.min(L.mill.y, ...ys)); cx.lineTo(L.xb, Math.max(L.mill.y, ...ys));
  L.rt.forEach((nm, li) => { const bs = L.B.filter(b => b.li === li); if (!bs.length) return; const ly = bs[0].ly; cx.moveTo(L.xb, ly); cx.lineTo(Math.max(...bs.map(b => b.lane.x)), ly) });
  L.B.forEach(b => { cx.moveTo(b.lane.x, b.lane.y); cx.lineTo(b.ramp.x, b.ramp.y) }); cx.stroke();
  cx.font = '600 10.5px Arial'; cx.fillStyle = C('--mute'); cx.textAlign = 'left';
  L.rt.forEach((nm, li) => { const b = L.B.find(b => b.li === li); if (b && L.rt.length > 1) cx.fillText('Rute ' + nm, L.xb + 6, b.ly - 5) });
  cx.textAlign = 'center';
  // paddock
  cx.font = '600 11px Arial'; cx.textAlign = 'center';
  L.B.forEach(b => {
   const f = prog(b, t), x0 = b.x - b.w / 2, y0 = b.y - b.h / 2, rh = b.h / b.nv;
   cx.fillStyle = C('--field'); cx.fillRect(x0, y0, b.w, b.h);
   const done = f * b.nv, full = Math.floor(done); cx.fillStyle = C('--fieldcut'); cx.fillRect(x0, y0, b.w, full * rh);
   if (full < b.nv) { const u = done - full, dir = full % 2 === 0; cx.fillRect(dir ? x0 : x0 + b.w * (1 - u), y0 + full * rh, b.w * u, rh) }
   cx.strokeStyle = 'rgba(40,70,20,.22)'; cx.lineWidth = 1; cx.beginPath(); for (let i = 1; i < b.nv; i++) { cx.moveTo(x0 + 1, y0 + i * rh); cx.lineTo(x0 + b.w - 1, y0 + i * rh) } cx.stroke();
   cx.strokeStyle = C('--mute'); cx.lineWidth = 1; cx.strokeRect(x0 + .5, y0 + .5, b.w - 1, b.h - 1);
   cx.font = '600 11px Arial'; cx.fillStyle = C('--ink'); cx.fillText(b.p.nama + ' (' + nf(b.p.jarak, 1) + ' km)' + (f >= .999 ? ' ✓' : f > 0 ? ' · ' + Math.round(f * 100) + '%' : ''), b.x, b.sd < 0 ? y0 - 6 : y0 + b.h + 13);
   cx.fillStyle = C('--ink'); cx.beginPath(); cx.moveTo(b.ramp.x, b.ramp.y - 5); cx.lineTo(b.ramp.x + 5, b.ramp.y); cx.lineTo(b.ramp.x, b.ramp.y + 5); cx.lineTo(b.ramp.x - 5, b.ramp.y); cx.fill();
  });
  // pabrik
  const M = L.mill; cx.fillStyle = C('--ink'); cx.fillRect(M.x - 14, M.y - 8, 28, 16); cx.fillRect(M.x + 4, M.y - 20, 6, 12); cx.fillStyle = C('--soft'); cx.fillRect(M.x - 9, M.y - 3, 5, 5); cx.fillRect(M.x + 1, M.y - 3, 5, 5);
  cx.fillStyle = C('--ink'); cx.font = '600 11px Arial'; cx.fillText('Pabrik', M.x, M.y + 22);
  // unit
  const grp = {}; r.units.hv.forEach(h => { const s = find(h.segs, t); if (s && s[2] !== 'move' && s[3]?.p >= 0) (grp[s[3].p] = grp[s[3].p] || []).push(h.id) });
  const hp = r.units.hv.map(h => hPos(h, t, grp)), q = {}, slot = (key) => (q[key] = (q[key] || 0) + 1) - 1;
  r.units.tr.forEach(k => { const s = find(k.segs, t); if (!s) return; const m = s[3] || {}; let p;
   if (s[2] === 'to_ramp') p = along(m.from >= 0 ? m.from : -1, m.p, frac(s, t));
   else if (s[2] === 'to_mill') p = along(m.p, -1, frac(s, t));
   else if (s[2] === 'load') { const b = L.B[m.p], i = slot('k' + m.p); p = b && { x: b.ramp.x - 12 - (i % 3) * 12, y: b.ramp.y - b.sd * (10 + Math.floor(i / 3) * 8) } }
   else { const i = slot('mill'); p = { x: M.x - 8 + (i % 4) * 11, y: M.y + 30 + Math.floor(i / 4) * 8 } }
   if (!p) return; cx.fillStyle = s[2] === 'to_mill' ? C('--ink') : C('--paper'); cx.strokeStyle = C('--ink'); cx.lineWidth = 1.5; cx.fillRect(p.x - 5, p.y - 3, 10, 6); cx.strokeRect(p.x - 5, p.y - 3, 10, 6) });
  r.units.ho.forEach(o => { const s = find(o.segs, t); if (!s) return; const m = s[3] || {}, h = r.units.hv[o.h], fc = C('--f' + (h.f % 8 + 1)); let p, loaded = false;
   if (s[2] === 'fill') { const a = hp[o.h]; p = a && { x: a.x + 8, y: a.y + 7 }; loaded = true }
   else if (s[2] === 'wait_h') { const a = hp[o.h], i = slot('w' + o.h); p = a && { x: a.x - 10 - i * 8, y: a.y + 7 } }
   else if (s[2] === 'to_ramp') { p = lerp(hPos(h, s[0], null) || L.B[m.p]?.ramp, L.B[m.p]?.ramp, frac(s, t)); loaded = true }
   else if (s[2] === 'wait_tr' || s[2] === 'tip') { const b = L.B[m.p], i = s[2] === 'tip' ? -1 : slot('r' + m.p); p = b && { x: b.ramp.x - 8 - (i + 1) * 8, y: b.ramp.y + 9 }; loaded = true }
   else if (s[2] === 'to_harv') p = m.to >= 0 && m.to !== m.p ? along(m.p, m.to, frac(s, t)) : lerp(L.B[m.p]?.ramp, hPos(h, s[1], null) || L.B[m.p]?.ramp, frac(s, t));
   else if (s[2] === 'move') p = m.p >= 0 && m.to >= 0 ? along(m.p, m.to, frac(s, t)) : null;
   if (!p) return; cx.lineWidth = 1.5; cx.strokeStyle = C('--ink'); cx.fillStyle = loaded ? fc : C('--paper'); cx.fillRect(p.x - 3, p.y - 3, 6, 6); cx.strokeRect(p.x - 3, p.y - 3, 6, 6) });
  const lab = []; r.units.hv.forEach((h, i) => { const p = hp[i]; if (!p) return; const s = find(h.segs, t), st = s ? s[2] : 'idle';
   cx.globalAlpha = st === 'off' || st === 'idle' ? .45 : 1;
   if (st === 'wait_ho' || st === 'wait_tr' || st === 'quota') { cx.strokeStyle = C(ST[st][1]); cx.lineWidth = 3; cx.beginPath(); cx.arc(p.x, p.y, 10, 0, 7); cx.stroke() }
   cx.fillStyle = C('--f' + (h.f % 8 + 1)); cx.strokeStyle = C('--ink'); cx.lineWidth = 1.5; cx.beginPath(); cx.roundRect ? cx.roundRect(p.x - 6, p.y - 4, 12, 8, 2) : cx.rect(p.x - 6, p.y - 4, 12, 8); cx.fill(); cx.stroke();
   cx.globalAlpha = 1; const lx = p.x + 9, ly = p.y + 3.5; if (!lab.some(q => Math.abs(q.x - lx) < 18 && Math.abs(q.y - ly) < 10)) { lab.push({ x: lx, y: ly }); cx.fillStyle = C('--ink'); cx.font = '600 10px Arial'; cx.textAlign = 'left'; cx.fillText('H' + (i + 1), lx, ly); cx.textAlign = 'center' } });
  if (!inWin) { cx.fillStyle = 'rgba(10,20,40,.10)'; cx.fillRect(0, 0, cw, ch); cx.fillStyle = C('--mute'); cx.textAlign = 'right'; cx.font = '600 12px Arial'; cx.fillText('Di luar jam kerja', cw - 10, 18); cx.textAlign = 'center' }
  $('clock').textContent = when(t); $('tSl').value = Math.round(t / Math.max(r.end, 1) * 1000); gcur(t);
 }
 function size() { if (r) { const n = new Set(r.pad.map(p => p.rute)).size; cv.style.height = Math.max(innerWidth < 820 ? 320 : 380, Math.min(900, n * 210)) + 'px' } const b = cv.getBoundingClientRect(); cw = b.width; ch = b.height; cv.width = Math.round(cw * devicePixelRatio); cv.height = Math.round(ch * devicePixelRatio); if (r) { L = layout(); draw() } }
 function loop(ts) { if (!play) return; const dt = Math.min(.1, (ts - (last || ts)) / 1000); last = ts; t += dt * +$('spd').value; if (t >= r.end) { t = r.end; setPlay(false) } draw(); if (play) raf = requestAnimationFrame(loop) }
 function setPlay(v) { play = v; last = 0; const b = $('bPlay'); b.querySelector('span').textContent = v ? 'Jeda' : 'Putar'; b.querySelector('path').setAttribute('d', v ? 'M7 4h4v16H7zM14 4h4v16h-4z' : 'M7 4l13 8-13 8z'); if (v) { if (t >= r.end) t = 0; raf = requestAnimationFrame(loop) } else cancelAnimationFrame(raf) }
 $('bPlay').onclick = () => r && setPlay(!play);
 $('tSl').oninput = e => { if (!r) return; t = e.target.value / 1000 * r.end; draw() };
 new ResizeObserver(() => size()).observe(cv);
 matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => { cols = {}; draw() });
 cv.onmousemove = e => { if (!L) return; const bb = cv.getBoundingClientRect(), x = e.clientX - bb.left, y = e.clientY - bb.top, b = L.B.find(b => Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2);
  if (!b) return hideTip(); const f = prog(b, t), p = b.p; showTip(e, '<b>Paddock ' + esc(p.nama) + '</b>' + nf(f * 100) + '% · ' + nf(f * p.ton) + ' / ' + nf(p.ton) + ' t<br>' + nf(p.luas, 1) + ' ha · ' + nf(p.rows) + ' juring · efisiensi putar ' + nf(p.eff * 100) + '%<br>Mulai ' + (p.start != null ? when(p.start, 1) : '–') + ' · selesai ' + (p.end != null ? when(p.end, 1) : '–')) };
 cv.onmouseleave = hideTip;
 return {
  load(res) { const keep = r && t <= res.end ? t : 0; r = res; t = keep; size(); if (!cw) return;
   $('mlg').innerHTML = [...Array(Math.min(num(G.front), 8)).keys()].map(i => '<span><i style="background:var(--f' + (i + 1) + ');border:1.5px solid var(--ink)"></i>Harvester front ' + (i + 1) + '</span>').join('') + '<span><i style="background:var(--f1);border:1.5px solid var(--ink);width:8px;height:8px"></i>Haul-out berisi (kotak putih = kosong)</span><span><i style="background:var(--ink);width:14px;height:8px"></i>Truk berisi (putih = kosong)</span><span><i style="background:var(--fieldcut)"></i>Sudah dipanen</span><span><i style="border:3px solid var(--s-who);border-radius:50%;background:none"></i>Menunggu haul-out</span><span><i style="border:3px solid var(--s-wtr);border-radius:50%;background:none"></i>Menunggu truk</span>' },
  seek(x) { if (!r) return; t = Math.max(0, Math.min(r.end, x)); draw(); $('map').scrollIntoView({ behavior: 'smooth', block: 'center' }) }
 };
})();

addEventListener('resize', () => { clearTimeout(addEventListener.t); addEventListener.t = setTimeout(() => { if (R) { gantt(); days(); if (MC) mcShow() } }, 200) });
fillInputs(); drawPad(); run();
