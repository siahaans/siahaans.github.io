/* panen.js — halaman Simulasi Rencana Panen (input, hasil, Gantt, peta animasi). Tanpa baca/tulis Firestore. */
import { auth, onAuthStateChanged } from "./firebase.js";
import { DEF, derive, check, simulate, monteCarlo, patternPlan } from "./panen-sim.js?v=3";

const $ = id => document.getElementById(id), LS = 'panenSim';
onAuthStateChanged(auth, u => { if (!u) location.replace('index.html'); else $('who').textContent = u.email || '' });

/* ---------- format ---------- */
const n1 = v => (isFinite(v) ? v : 0).toLocaleString('id-ID', { maximumFractionDigits: 1 });   // 5 -> "5", 1.25 -> "1,3"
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
const COLS = ['nama', 'rute', 'jarak', 'pj', 'lebar', 'yield', 'juring', 'pkp', 'luas', 'dIn'];
const PH = { juring: p => { const d = derive(G, { ...p, juring: '' }); return d.rows > 0 ? nf(d.rows) : '' }, pkp: () => nf(num(G.pkp), 2), luas: p => { const d = derive(G, { ...p, luas: '' }); return d.luas ? nf(d.luas, 1) : '' }, dIn: p => { const d = derive(G, p); return d.dIn ? nf(d.dIn) : '' } };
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
  c[n].textContent = ok && d.tRow ? n1(d.tRow) + ' mnt' : ''; c[n + 1].textContent = ok ? nf(d.eff * 100) + '%' : ''; c[n + 2].textContent = ok ? nf(d.rate, 1) : ''; c[n + 3].textContent = ok ? nf(d.ton) + ' t' : '';
  ['juring', 'pkp', 'luas', 'dIn'].forEach(k => { const inp = tr.querySelector('input[data-c="' + COLS.indexOf(k) + '"]'); inp.placeholder = PH[k](p) });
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
 kpis(); drawTable(); analisa(); gantt(); days(); util(); $('mcR').innerHTML = '<p class="hint">Simulasi diulang dengan kerusakan acak (sesuai availability &amp; lama perbaikan) untuk melihat rentang waktu selesai yang mungkin.</p>';
 map.load(R); sens();
}
/* mode rata-rata: kegiatan diperpanjang 1/availability → porsi (1−A) dari kegiatan itu dipisah sebagai "rusak" */
const adj = (src, keys, a) => { const o = { ...src }; keys.forEach(k => { if (o[k]) { o.down = (o.down || 0) + o[k] * (1 - a); o[k] *= a } }); return o };
const share = () => {                                   // porsi waktu harvester di dalam jam kerja
 const s = adj(R.sum, ['cut', 'move', 'turn'], A('hv'));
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
  ['Harvester memotong', nf(pc('cut')) + '%<i>manuver ' + nf(pc('turn')) + '% · ' + nd + ' hari operasi</i>']
 ].map(([a, b]) => '<div class="kpi"><small>' + a + '</small><b>' + b + '</b></div>').join('');
 const w = pc('wait_tr'), h = pc('wait_ho'), q = pc('quota'), mv = pc('move'), N = $('note');
 let t, c;
 if (w >= 5 && w >= h) { c = ''; t = '<b>Truk menjadi penghambat.</b> Harvester berhenti ' + nf(w) + '% jam kerja karena haul-out tertahan menunggu truk di titik bongkar.' }
 else if (h >= 5) { c = 'who'; t = '<b>Haul-out kurang.</b> Harvester menunggu bin kosong ' + nf(h) + '% jam kerja. Bandingkan kolom <i>haul-out perlu</i> di tabel jadwal dengan ' + nf(num(G.hoph)) + ' haul-out per harvester.' }
 else if (q >= 5) { c = 'q'; t = '<b>Kuota pabrik membatasi.</b> Harvester berhenti ' + nf(q) + '% jam kerja karena kuota harian sudah tercapai.' }
 else { c = 'ok'; t = '<b>Armada pendukung cukup.</b> Waktu selesai ditentukan kapasitas harvester sendiri (kecepatan, efisiensi putar, breakdown).' }
 if (mv >= 8) t += ' Waktu pindah paddock cukup besar (' + nf(mv) + '%): pertimbangkan urutan paddock yang berdekatan.';
 if (pc('turn') >= 15) t += ' Manuver memakan ' + nf(pc('turn')) + '% jam kerja (juring pendek / putar rapat) — lihat analisa pola panen.';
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

/* ---------- analisa pola panen per paddock (hitungan juring demi juring, sama seperti hitungan manual) ---------- */
let anK = 0;
const mnt = m => m < 120 ? n1(m) + ' mnt' : n1(m / 60) + ' jam';
function analisa() {
 const sel = $('anK'), maxK = Math.max(6, num(G.hpf), num(G.maxH)); if (!anK) anK = Math.max(1, num(G.hpf));
 sel.innerHTML = [...Array(maxK).keys()].map(i => '<option value="' + (i + 1) + '"' + (i + 1 === anK ? ' selected' : '') + '>' + (i + 1) + ' harvester' + (i + 1 === num(G.hpf) ? ' (per front)' : '') + '</option>').join('');
 $('anPar').textContent = 'Putar rapat ' + n1(num(G.hv.turn)) + ' mnt · putar lebar ' + n1(num(G.hv.turnW)) + ' mnt · jeda berangkat ' + n1(num(G.hv.stag)) + ' mnt (ubah di kotak Harvester)';
 let h = '<thead><tr><th>#</th><th>Paddock</th><th>Juring</th><th>Menit/juring</th><th>Dua sisi: selesai</th><th>menganggur</th><th>Beriringan: selesai</th><th>menganggur</th><th style="text-align:left">Catatan</th></tr></thead><tbody>';
 let tS = 0, tI = 0;
 G.pad.forEach((p, i) => {
  const A = patternPlan(G, p, anK), k = A.k, s = A.sisi, b = A.iring, d = s.T - b.T, rest = A.n % k;
  tS += s.T; tI += b.T;
  const div = [k - 1, k + 1].filter(x => x > 1 && A.n % x === 0);
  const nt = [k === 1 ? 'Satu harvester: pola tidak berpengaruh.' : Math.abs(d) < .5 ? 'Sama cepat.' : (d > 0 ? 'Beriringan' : 'Dua sisi') + ' lebih cepat ' + mnt(Math.abs(d)) + '.',
   k > 1 && b.idle - s.idle > Math.max(5, .03 * k * b.T) ? 'Beriringan membuat unit menganggur ' + mnt(b.idle) + ' — pindahkan unit yang selesai duluan ke paddock berikutnya.' : '',
   rest ? A.n + ' juring tidak habis dibagi ' + k + ' (sisa ' + rest + ' juring dikerjakan sebagian unit)' + (div.length ? '; ' + div.join(' atau ') + ' harvester membagi habis.' : '.') : ''].filter(Boolean).join(' ');
  const win = x => x ? ' class="win"' : '';
  h += '<tr class="an" data-i="' + i + '"><td>' + (i + 1) + '</td><td><b>' + esc(p.nama || 'P' + (i + 1)) + '</b> <span class="hint" style="margin:0">▸</span></td><td>' + nf(A.n) + '</td><td>' + n1(A.tRow) + '</td><td' + win(d < -.5) + '>' + mnt(s.T) + '</td><td>' + mnt(Math.max(0, s.idle)) + '</td><td' + win(d > .5) + '>' + mnt(b.T) + '</td><td>' + mnt(Math.max(0, b.idle)) + '</td><td class="nt">' + nt + '</td></tr>';
  const unit = (nm, X, tr) => X.units.map((u, j) => '<tr class="ad" data-p="' + i + '" hidden><td></td><td colspan="2">' + nm + ' · H' + (j + 1) + '</td><td colspan="6" style="text-align:left">' + u.rows + ' juring · potong ' + mnt(u.cut) + ' · manuver ' + Math.max(0, u.rows - 1) + '× ' + n1(tr) + ' = ' + mnt(u.turn) + (u.wait ? ' · berangkat menit ke-' + n1(u.wait) : '') + ' · selesai menit ke-' + n1(u.end) + (X.T - u.end > .05 ? ' (lalu menunggu ' + mnt(X.T - u.end) + ')' : '') + '</td></tr>').join('');
  h += unit('Dua sisi', s, num(G.hv.turn)) + (k > 1 ? unit('Beriringan', b, num(G.hv.turnW)) : '');
 });
 $('anTab').innerHTML = h + '</tbody>';
 $('anSum').textContent = (G.pad.length > 1 ? 'Jumlah waktu lapangan semua paddock (dikerjakan bergantian oleh ' + anK + ' harvester): dua sisi ' + mnt(tS) + ', beriringan ' + mnt(tI) + '. ' : '') + 'Pola yang dipakai simulasi di atas: ' + (G.pola === 'iring' ? 'beriringan' : 'dua sisi') + ' (ubah di kotak Armada). Klik baris untuk rincian per unit.';
}
$('anK').onchange = e => { anK = +e.target.value; analisa() };
$('anTab').onclick = e => { const tr = e.target.closest('tr.an'); if (!tr) return; const rows = $('anTab').querySelectorAll('tr.ad[data-p="' + tr.dataset.i + '"]'), open = rows[0]?.hidden; rows.forEach(r => r.hidden = !open); tr.querySelector('.hint').textContent = open ? '▾' : '▸' };

/* ---------- tooltip ---------- */
const tip = $('tip');
function showTip(e, html) { tip.innerHTML = html; tip.hidden = false; const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14; tip.style.left = x + 'px'; tip.style.top = y + 'px' }
const hideTip = () => { tip.hidden = true };

/* ---------- Gantt per harvester ---------- */
const ST = { cut: ['Memotong', '--s-cut'], turn: ['Manuver di ujung juring', '--s-turn'], move: ['Pindah paddock', '--s-move'], wait_ho: ['Menunggu haul-out', '--s-who'], wait_tr: ['Menunggu truk', '--s-wtr'], down: ['Rusak', '--s-down'], quota: ['Kuota tercapai', '--s-quota'], off: ['Di luar jam kerja', '--s-off'], idle: ['Tidak ada pekerjaan', '--s-idle'] };
const SVGNS = 'http://www.w3.org/2000/svg';
function gantt() {
 const box = $('gantt'), W = box.clientWidth || 900, L = 64, rh = 30, hv = R.units.hv, end = Math.max(R.end, 1), H = hv.length * rh + 24, x = t => L + (W - L - 6) * t / end;
 const nameOf = p => p >= 0 ? R.pad[p].nama : '';
 let s = '<svg class="chart" id="gsvg" width="' + W + '" height="' + H + '" role="img" aria-label="Jadwal harvester per waktu">';
 for (let d = 0; d * 1440 <= end; d++) { const X = x(d * 1440); s += '<line x1="' + X + '" x2="' + X + '" y1="0" y2="' + (H - 18) + '" stroke="var(--line)"/><text x="' + (X + 3) + '" y="' + (H - 5) + '">Hari ' + (d + 1) + '</text>' }
 hv.forEach((h, r) => {
  const y = r * rh + 4;
  s += '<text class="lb" x="0" y="' + (y + 19) + '">F' + (h.f + 1) + ' · H' + (h.id + 1) + '</text><rect x="' + (L - 10) + '" y="' + (y + 11) + '" width="6" height="6" rx="1" fill="var(--f' + (h.f % 8 + 1) + ')"/>';
  const segs = []; h.segs.forEach(g => { const st = g[2] === 'turn' ? 'cut' : g[2], l = segs[segs.length - 1]; if (l && l[2] === st && l[3] === g[3]?.p && Math.abs(l[1] - g[0]) < 1e-6) l[1] = g[1]; else segs.push([g[0], g[1], st, g[3]?.p]) });   // di Gantt, manuver digabung ke memotong
  segs.forEach(g => { const w = x(g[1]) - x(g[0]); if (w < .3) return; s += '<rect x="' + x(g[0]).toFixed(1) + '" y="' + (y + 10) + '" width="' + Math.max(w - .5, .3).toFixed(1) + '" height="14" fill="var(' + (ST[g[2]] || ST.idle)[1] + ')" data-s="' + g[0] + ',' + g[1] + ',' + g[2] + ',' + g[3] + '"/>' });
  const runs = []; segs.forEach(g => { if (g[2] === 'cut' || g[2].startsWith('wait') || g[2] === 'quota') { const l = runs[runs.length - 1]; if (l && l[2] === g[3] && g[0] - l[1] < 600) l[1] = g[1]; else runs.push([g[0], g[1], g[3]]) } });
  runs.forEach(u => { const w = x(u[1]) - x(u[0]); if (w > 18) s += '<text x="' + (x(u[0]) + 2).toFixed(1) + '" y="' + (y + 7) + '" class="lb" style="font-size:10px">' + esc(nameOf(u[2])) + '</text>' });
 });
 s += '<line id="gcur" x1="' + L + '" x2="' + L + '" y1="0" y2="' + (H - 18) + '" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3 3"/></svg>';
 box.innerHTML = s; const sv = $('gsvg');
 sv.onmousemove = e => { const g = e.target.dataset?.s; if (!g) return hideTip(); const [a, b, st, p] = g.split(','); showTip(e, '<b>' + ST[st][0] + (p >= 0 && p !== 'undefined' ? ' · ' + esc(nameOf(+p)) : '') + '</b>' + when(+a, 1) + ' – ' + when(+b, 1) + ' (' + dur(b - a) + ')') };
 sv.onmouseleave = hideTip;
 sv.onclick = e => { const r = sv.getBoundingClientRect(), t = (e.clientX - r.left - L) / (W - L - 6) * end; if (t >= 0) map.seek(t) };
 $('glg').innerHTML = Object.entries(ST).filter(([k]) => k !== 'turn' && (k !== 'down' || R.sum.down)).map(([k, v]) => '<span><i style="background:var(' + v[1] + ')"></i>' + (k === 'cut' ? 'Memotong (+ manuver)' : v[0]) + '</span>').join('');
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
 $('ulg').innerHTML = '<span><i style="background:var(--s-cut)"></i>Kerja produktif</span><span><i style="background:var(--s-turn)"></i>Manuver</span><span><i style="background:var(--s-move)"></i>Jalan / pindah</span><span><i style="background:var(--s-who)"></i>Menunggu unit lain</span><span><i style="background:var(--s-wtr)"></i>Menunggu truk</span><span><i style="background:var(--s-down)"></i>Rusak</span><span><i style="background:var(--s-quota)"></i>Kuota</span><span><i style="background:var(--s-off)"></i>Di luar jam kerja / menganggur</span>';
}

/* ---------- kalau armada diubah ---------- */
function sens() {
 const tok = ++sensTok, base = R.end, tk = num(G.truk), alts = [
  ['+1 truk', { truk: tk + 1 }], ['+2 truk', { truk: tk + 2 }], tk > 1 && ['−1 truk', { truk: tk - 1 }],
  ['+1 haul-out per harvester', { hoph: num(G.hoph) + 1 }], ['+1 front (' + num(G.hpf) + ' harvester)', { front: num(G.front) + 1 }],
  [G.pola === 'iring' ? 'Pola: dua sisi / blok' : 'Pola: beriringan', { pola: G.pola === 'iring' ? 'sisi' : 'iring' }],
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
/* Sprite tampak atas dirender dari model 3D yang sama dengan video gerbang (menghadap kanan; sisi kanan arah jalan = bawah).
 * [x, y, w, h, pusatX, pusatY, piksel per meter] di panen-sprites.webp */
const SPR = { harvester: [0, 0, 205, 84, 125.1, 27.6, 16], haul: [0, 86, 181, 46, 88, 22.7, 16], haulL: [0, 134, 181, 46, 88, 22.7, 16], truck: [0, 182, 160, 43, 86.4, 21.1, 16], truckL: [0, 227, 160, 43, 86.4, 21.1, 16], mill: [207, 0, 354, 252, 177, 126, 3] };
const SHEET = new Image(); SHEET.src = 'panen-sprites.webp?v=1';
const SPOUT = { x: -4.8, y: 3.2 };                  // posisi haul-out terhadap harvester (m, lokal): di bawah corong elevator
const map = (() => {
 const cv = $('map'), cx = cv.getContext('2d'), DPR = () => devicePixelRatio || 1;
 let r = null, L = null, t = 0, play = false, raf = 0, last = 0, cw = 0, ch = 0, cols = {}, pats = null, Z = 1, VX = 0, VY = 0, hits = [];
 const find = (segs, t) => { let lo = 0, hi = segs.length - 1, a = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (segs[m][0] <= t) { a = m; lo = m + 1 } else hi = m - 1 } return a < 0 ? null : segs[a] };
 const frac = (s, t) => { const u = s[1] > s[0] ? Math.min(1, Math.max(0, (t - s[0]) / (s[1] - s[0]))) : 1, f0 = s[4] ?? 0, f1 = s[5] ?? 1; return f0 + (f1 - f0) * u };
 const lerp = (a, b, u) => a && b ? { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, a: Math.atan2(b.y - a.y, b.x - a.x) } : a || b;
 const C = k => cols[k] || (cols[k] = css(k)), dark = () => matchMedia('(prefers-color-scheme:dark)').matches;
 const UM = () => Math.min(2.9, Math.max(1.8, Math.min(cw, ch) / 190)) / Math.sqrt(Z);   // piksel dunia per meter untuk kendaraan (membesar pelan saat zoom)
 const rot = (p, a, dx, dy, k) => ({ x: p.x + (dx * Math.cos(a) - dy * Math.sin(a)) * k, y: p.y + (dx * Math.sin(a) + dy * Math.cos(a)) * k, a });

 /* tata letak skematik: satu lajur per rute, jarak dari pabrik = sumbu jalan (sesuai skala).
  * Layar lebar: pabrik di kiri, lajur mendatar. Layar sempit (HP): pabrik di atas, lajur tegak.
  * Kotak paddock di sisi jalan lajur, ukuran ∝ √luas, juring selalu mendatar (panjang kotak = panjang juring);
  * titik bongkar di ujung juring (headland) yang menghadap jalan. Dihitung dalam koordinat (u = sepanjang jalan, v = melintang). */
 const vert = n => cw < 640 && n <= 3;
 function layout() {
  const P = r.pad, rt = [...new Set(P.map(p => p.rute))].sort(), n = rt.length, V = vert(n), UL = V ? ch : cw, VL = V ? cw : ch;
  const M = V ? { x: cw / 2, y: 66 } : { x: 62, y: 0 }, u0 = V ? M.y + 58 : M.x + 62, a0 = 30, a1 = V ? 12 : 18, lh = (VL - a0 - a1) / n;
  if (!V) M.y = a0 + (VL - a0 - a1) / 2;
  const big = Math.max(34, Math.min(130, lh / 2 - (V ? 22 : 30)));
  const med = [...P.map(p => Math.sqrt(p.luas))].sort((a, b) => a - b)[P.length >> 1] || 1, k = big * .85 / med;
  const B = P.map(p => { const sz = Math.min(big, Math.max(26, Math.sqrt(p.luas) * k)), asp = Math.min(3, Math.max(.35, p.L / (p.W || 1))); let w = sz * Math.sqrt(asp), h = sz / Math.sqrt(asp);
   if (V) { w = Math.min(w, big); h = Math.min(h, big * 1.6) } else { w = Math.min(w, big * 1.8); h = Math.min(h, big) }
   return { p, w, h, li: rt.indexOf(p.rute), eu: V ? h : w, ev: V ? w : h, nv: Math.max(4, Math.min(24, Math.round(h / 4))) } });
  const me = Math.max(...B.map(b => b.eu)), dmax = Math.max(...P.map(p => p.jarak), .1), U = d => u0 + 34 + me / 2 + d / dmax * (UL - u0 - 34 - me - 14);
  const XY = (u, v) => V ? { x: v, y: u } : { x: u, y: v }, placed = [];
  rt.forEach((_, li) => { const lv = a0 + lh * (li + .5), side = { '-1': [], '1': [] };
   B.filter(b => b.li === li).sort((a, c) => a.p.jarak - c.p.jarak).forEach(b => {
    const u = U(b.p.jarak); let best = null;
    for (const sd of [-1, 1]) { const last = side[sd][side[sd].length - 1], nu = last ? Math.max(u, last.u + last.eu / 2 + b.eu / 2 + 26) : u; if (!best || nu - u < best.nu - u - .5) best = { sd, nu } }
    b.u = Math.min(best.nu, UL - b.eu / 2 - 8); b.sd = best.sd; b.lv = lv; b.v = lv + best.sd * (b.ev / 2 + (V ? 26 : 16));
    const hit = () => placed.some(o => Math.abs(o.u - b.u) < (o.eu + b.eu) / 2 + 22 && Math.abs(o.v - b.v) < (o.ev + b.ev) / 2 + 26);
    for (let lv2 = 0; lv2 < 4 && hit(); lv2++) b.u = Math.min(b.u + b.eu + 26, UL - b.eu / 2 - 8);
    if (hit()) for (let lv2 = 0; lv2 < 4 && hit(); lv2++) b.v += b.sd * (b.ev + 28);
    placed.push(b); side[best.sd].push(b);
    Object.assign(b, XY(b.u, b.v));
    if (V) { const sx = -b.sd; b.ramp = { x: b.x + sx * (b.w / 2 + 3), y: b.y }; b.pad = { x: b.ramp.x + sx * 11, y: b.y }; b.lane = { x: lv, y: b.y }; b.lj = { x: lv, y: u0 } }
    else { b.ramp = { x: b.x - b.w / 2 - 3, y: b.y }; b.pad = { x: b.ramp.x - 11, y: b.y }; b.lane = { x: b.pad.x, y: lv }; b.lj = { x: u0, y: lv } }
   });
  });
  const exit = V ? { x: M.x, y: M.y + 38 } : { x: M.x + 40, y: M.y }, tj = V ? { x: M.x, y: u0 } : { x: u0, y: M.y };
  return { B, mill: M, V, rt, exit, tj, paths: new Map() };
 }
 /* jalur jalan (polyline): pabrik → simpang → lajur rute → cabang ke titik bongkar */
 /* parkir di pabrik: truk (bongkar/menunggu) dan harvester cadangan */
 const parkT = (i, um, bd) => { const M = L.mill; return L.V ? { x: M.x + 66 + (bd ? 3 : i % 3) * 3.8 * um, y: M.y - 8 + (bd ? 0 : Math.floor(i / 3)) * 11 * um } : { x: M.x + 30 + (bd ? 3 : i % 3) * 3.8 * um, y: M.y + 48 + (bd ? 0 : Math.floor(i / 3)) * 11 * um } };
 const parkH = (j, um) => { const M = L.mill; return L.V ? { x: M.x - 66 - j * 6 * um, y: M.y + 2 } : { x: M.x - 44 + j * 6 * um, y: M.y + 66 } };
 const route = a => { const b = L.B[a]; return [L.exit, L.tj, b.lj, b.lane, b.pad] };
 const ang = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
 function pathOf(a, b) {
  const key = a + '>' + b; if (L.paths.has(key)) return L.paths.get(key); let pts;
  if (a < 0) pts = route(b); else if (b < 0) pts = route(a).reverse();
  else if (L.B[a].li === L.B[b].li) pts = [L.B[a].pad, L.B[a].lane, L.B[b].lane, L.B[b].pad];
  else pts = [...route(a).reverse(), ...route(b).slice(1)];
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const o = { pts, cum }; L.paths.set(key, o); return o;
 }
 const along = (a, b, u) => { const { pts, cum } = pathOf(a, b), d = cum[cum.length - 1] * Math.min(1, Math.max(0, u)); let i = 1; while (i < cum.length - 1 && cum[i] < d - 1e-9) i++; const s = cum[i] - cum[i - 1] || 1; return lerp(pts[i - 1], pts[i], (d - cum[i - 1]) / s) };
 const prog = (b, t) => { let c = 0; for (const [a, z, amt] of b.p.pieces) c += t >= z ? amt : t > a ? amt * (t - a) / (z - a) : 0; return Math.min(1, c / (b.p.ton || 1)) };

 /* posisi harvester: memotong juring bolak-balik (beberapa harvester = juring bersebelahan), pindah = ikut jalan */
 /* beberapa harvester di satu paddock: paddock dibagi pita mendatar, tiap harvester menyisir pitanya bolak-balik */
 const bands = (b, k) => { const nb = Math.max(1, Math.round(b.nv / k)); return { nb, bh: b.h / k, rh: b.h / k / nb } };
 const gCache = new Map();
 function grpAt(t) { if (gCache.has(t)) return gCache.get(t); const g = {}; r.units.hv.forEach(h => { const s = find(h.segs, t); if (s && s[2] !== 'move' && s[3]?.p >= 0) (g[s[3].p] = g[s[3].p] || []).push(h.id) }); if (gCache.size > 400) gCache.clear(); gCache.set(t, g); return g }
 function hPos(h, t) {
  const s = find(h.segs, t); if (!s) return null; const m = s[3] || {};
  if (s[2] === 'move') { if (m.p < 0) return L.B[m.to] && { ...L.B[m.to].ramp, a: 0 }; return along(m.p, m.to, frac(s, t)) }
  const b = L.B[m.p]; if (!b) return null;
  const g = grpAt(t)[m.p] || [h.id], k = g.length, j = Math.max(0, g.indexOf(h.id)), { nb, bh, rh } = bands(b, k), R0 = prog(b, t) * nb, pass = Math.min(Math.floor(R0), nb - 1), u = Math.min(1, R0 - pass);
  const dir = pass % 2 === 0, x = b.x - b.w / 2 + (dir ? u : 1 - u) * b.w, y = b.y - b.h / 2 + j * bh + (pass + .5) * rh;
  return { x, y, a: dir ? 0 : Math.PI };
 }
 function patterns() {
  const mk = (base, line, speck, step, n) => { const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 48, 48);
   let s = 11; const R = () => (s = s * 16807 % 2147483647) / 2147483647;
   if (line) { g.fillStyle = line; for (let y = 0; y < 48; y += step) g.fillRect(0, y, 48, 1) }
   g.fillStyle = speck; for (let i = 0; i < n; i++) { g.globalAlpha = .25 + R() * .45; g.fillRect(R() * 48 | 0, R() * 48 | 0, 1 + (R() * 2 | 0), 1) } return cx.createPattern(c, 'repeat') };
  const D = dark();
  return { ground: mk(D ? '#1b2119' : '#dfe5d0', null, D ? '#283124' : '#c9d3b8', 0, 260), cane: mk(D ? '#2f5a22' : '#5f9b3d', D ? '#22441a' : '#3f7a2a', D ? '#4f8a3a' : '#8cc263', 4, 160), stub: mk(D ? '#5a4c30' : '#cdb987', D ? '#4a3e27' : '#ab9562', D ? '#7a6a48' : '#e6d9ae', 4, 140) };
 }
 function spr(n, x, y, a, k, al = 1) {
  const f = SPR[n]; cx.save(); cx.translate(x, y); cx.rotate(a); cx.globalAlpha = al;
  if (SHEET.naturalWidth) { const s = k / f[6]; cx.drawImage(SHEET, f[0], f[1], f[2], f[3], -f[4] * s, -f[5] * s, f[2] * s, f[3] * s) }
  else { cx.fillStyle = '#2c6a23'; cx.fillRect(-5 * k, -1.3 * k, 10 * k, 2.6 * k) }
  cx.restore();
 }
 const pill = (x, y, txt, o = {}) => {                     // label ukuran layar tetap (dipanggil setelah transform layar)
  cx.font = (o.b ? '700 ' : '600 ') + (o.fs || 11) + 'px Arial'; let w = cx.measureText(txt).width + (o.dot ? 20 : 12);
  if (o.sub) { cx.font = '600 10px Arial'; w = Math.max(w, cx.measureText(o.sub).width + 22); cx.font = (o.b ? '700 ' : '600 ') + (o.fs || 11) + 'px Arial' }
  const h = (o.bar != null ? 22 : 18) + (o.sub ? 14 : 0); if (x < -w / 2 || x > cw + w / 2 || y < -h || y > ch + h) return null; x = Math.min(Math.max(x, w / 2 + 3), cw - w / 2 - 3); const x0 = x - w / 2, y0 = y - h / 2;
  cx.fillStyle = o.bg || (dark() ? 'rgba(30,33,39,.92)' : 'rgba(255,255,255,.94)'); cx.shadowColor = 'rgba(0,0,0,.18)'; cx.shadowBlur = 6; cx.beginPath(); cx.roundRect(x0, y0, w, h, 9); cx.fill(); cx.shadowColor = 'transparent';
  if (o.dot) { cx.fillStyle = o.dot; cx.beginPath(); cx.arc(x0 + 10, y0 + 9, 4, 0, 7); cx.fill() }
  cx.fillStyle = o.fg || C('--ink'); cx.textAlign = 'left'; cx.fillText(txt, x0 + (o.dot ? 17 : 6), y0 + 13);
  if (o.bar != null) { cx.fillStyle = dark() ? '#3a3f48' : '#e3e6ea'; cx.fillRect(x0 + 6, y0 + 16, w - 12, 3); cx.fillStyle = o.bar >= .999 ? C('--s-cut') : C('--acc'); cx.fillRect(x0 + 6, y0 + 16, (w - 12) * o.bar, 3) }
  if (o.sub) { const yy = y0 + h - 7; cx.fillStyle = o.subDot || C('--mute'); cx.beginPath(); cx.arc(x0 + 10, yy - 3.5, 3.5, 0, 7); cx.fill(); cx.fillStyle = C('--mute'); cx.font = '600 10px Arial'; cx.fillText(o.sub, x0 + 17, yy) }
  return { x0, y0, w, h };
 };
 const fits = (rs, x, y, w, h) => !rs.some(q => Math.abs(q.x - x) < (q.w + w) / 2 + 4 && Math.abs(q.y - y) < (q.h + h) / 2 + 3);
 const toS = p => ({ x: (p.x - VX) * Z, y: (p.y - VY) * Z });
 function draw() {
  if (!r || !L) return; const dp = DPR(); pats = pats || patterns(); hits = [];
  cx.setTransform(dp, 0, 0, dp, 0, 0); cx.clearRect(0, 0, cw, ch);
  cx.setTransform(dp * Z, 0, 0, dp * Z, -VX * Z * dp, -VY * Z * dp);
  const inWin = t - Math.floor(t / 1440) * 1440 < r.W, um = UM(), D = dark();
  cx.fillStyle = pats.ground; cx.fillRect(VX, VY, cw / Z, ch / Z);
  // jalan tanah: tepi gelap + badan terang
  const road = (w, c) => { cx.strokeStyle = c; cx.lineWidth = w; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.beginPath();
   const k = L.V ? 'x' : 'y', o = L.V ? 'y' : 'x', js = [L.tj, ...L.B.map(b => b.lj)], lo = Math.min(...js.map(p => p[k])), hi = Math.max(...js.map(p => p[k]));
   cx.moveTo(L.exit.x, L.exit.y); cx.lineTo(L.tj.x, L.tj.y); cx.moveTo(L.V ? lo : L.tj.x, L.V ? L.tj.y : lo); cx.lineTo(L.V ? hi : L.tj.x, L.V ? L.tj.y : hi);
   L.rt.forEach((nm, li) => { const bs = L.B.filter(b => b.li === li); if (bs.length) { const j = bs[0].lj, e = Math.max(...bs.map(b => b.lane[o])); cx.moveTo(j.x, j.y); cx.lineTo(L.V ? j.x : e, L.V ? e : j.y) } });
   L.B.forEach(b => { cx.moveTo(b.lane.x, b.lane.y); cx.lineTo(b.pad.x, b.pad.y) }); cx.stroke() };
  road(9, D ? '#4a4235' : '#bba985'); road(5.5, D ? '#5d5444' : '#dccfb1');
  // paddock: tebu (pola juring) + bagian sudah dipanen (tunggul)
  L.B.forEach(b => {
   const f = prog(b, t), x0 = b.x - b.w / 2, y0 = b.y - b.h / 2, k = (grpAt(t)[b.p.i] || []).length || 1, { nb, bh, rh } = bands(b, k), done = f * nb, full = Math.floor(done);
   cx.save(); cx.shadowColor = 'rgba(0,0,0,.22)'; cx.shadowBlur = 8 * Z * dp; cx.shadowOffsetX = 2 * dp; cx.shadowOffsetY = 3 * dp;
   cx.fillStyle = pats.cane; cx.beginPath(); cx.roundRect(x0, y0, b.w, b.h, 2.5); cx.fill(); cx.restore();
   cx.save(); cx.beginPath(); cx.roundRect(x0, y0, b.w, b.h, 2.5); cx.clip(); cx.fillStyle = pats.stub;
   for (let j = 0; j < k; j++) { const yb = y0 + j * bh; cx.fillRect(x0, yb, b.w, full * rh); if (full < nb) { const u = done - full, d = full % 2 === 0; cx.fillRect(d ? x0 : x0 + b.w * (1 - u), yb + full * rh, b.w * u, rh) } }
   cx.restore();
   cx.strokeStyle = D ? '#1d3814' : '#3c6e26'; cx.lineWidth = 1 / Z; cx.beginPath(); cx.roundRect(x0, y0, b.w, b.h, 2.5); cx.stroke();
   // titik bongkar (lantai kerikil)
   cx.fillStyle = D ? '#5c5a55' : '#b8b2a4'; cx.strokeStyle = D ? '#77746c' : '#8f897b'; cx.lineWidth = .8 / Z; cx.beginPath(); L.V ? cx.roundRect(b.pad.x - 9, b.pad.y - 7, 18, 13, 2) : cx.roundRect(b.pad.x - 7, b.pad.y - 9, 13, 18, 2); cx.fill(); cx.stroke();
  });
  // pabrik
  const M = L.mill, mk = 0.95 / Math.sqrt(Z) * Math.max(1, Z * .8);
  cx.save(); cx.shadowColor = 'rgba(0,0,0,.25)'; cx.shadowBlur = 6 * dp; spr('mill', M.x, M.y, 0, mk); cx.restore();

  // ---- unit ----
  const grp = grpAt(t), hp = r.units.hv.map(h => hPos(h, t)), drawQ = [], cnt = {};
  const add = (n, p, a, extra) => drawQ.push({ n, x: p.x, y: p.y, a, ...extra });
  const slot = key => (cnt[key] = (cnt[key] || 0) + 1) - 1;
  // truk
  r.units.tr.forEach(k => { const s = find(k.segs, t); if (!s) return; const m = s[3] || {}, b = L.B[m.p];
   if (s[2] === 'to_ramp') { const p = along(m.from >= 0 ? m.from : -1, m.p, frac(s, t)); add('truck', p, p.a) }
   else if (s[2] === 'to_mill') { const p = along(m.p, -1, frac(s, t)); add('truckL', p, p.a) }
   else if (s[2] === 'load' && b) { const i = slot('k' + m.p); if (i === 0) add('truck', { x: b.pad.x, y: b.pad.y }, ang(b.pad, b.lane), { tag: 'k' + m.p });
    else if (i < 3) { const a = ang(b.lj, b.lane); add('truck', rot(b.lane, a, -6 / um - i * 11.5, 0, um), a, { tag: 'k' + m.p }) } }
   else { const i = slot('mill'); if (i < 6) add(s[2] === 'unload' ? 'truckL' : 'truck', parkT(i, um), -Math.PI / 2, { tag: 'mill' }) } });
  // haul-out
  r.units.ho.forEach(o => { const s = find(o.segs, t); if (!s) return; const m = s[3] || {}, h = r.units.hv[o.h], b = L.B[m.p];
   if (s[2] === 'fill') { const a = hp[o.h]; a && add('haulL', rot(a, a.a, SPOUT.x, SPOUT.y, um), a.a, { f: h.f }) }
   else if (s[2] === 'wait_h') { const a = hp[o.h], i = slot('w' + o.h); slot('W' + m.p); if (a && i < 1) { slot('Wd' + m.p); add('haul', rot(a, a.a, -14, SPOUT.y, um), a.a, { f: h.f }) } }
   else if (s[2] === 'to_ramp' && b) { const a0 = hPos(h, s[0]) || b.ramp, p = lerp(a0, b.ramp, frac(s, t)); add('haulL', p, p.a, { f: h.f }) }
   else if ((s[2] === 'wait_tr' || s[2] === 'tip') && b) { const a = ang(b.pad, b.lane), inw = Math.sign(b.x - b.ramp.x) || 1;
    if (s[2] === 'tip') add('haulL', rot(b.pad, a, 0, 4.2 * (L.V ? 1 : -b.sd), um), a, { f: h.f });
    else { const i = slot('r' + m.p); if (i < 3) add('haulL', { x: b.ramp.x + inw * 6 * um, y: b.ramp.y + (i - 1) * 3.8 * um }, inw > 0 ? Math.PI : 0, { f: h.f, tag: 'r' + m.p }) } }
   else if (s[2] === 'to_harv' && b) { const p = m.to >= 0 && m.to !== m.p ? along(m.p, m.to, frac(s, t)) : lerp(b.ramp, hPos(h, s[1]) || b.ramp, frac(s, t)); add('haul', p, p.a, { f: h.f }) }
   else if (s[2] === 'move' && m.p >= 0 && m.to >= 0) { const p = along(m.p, m.to, frac(s, t)); add('haul', p, p.a, { f: h.f }) } });
  // harvester (digambar terakhir, di atas haul-out)
  r.units.hv.forEach((h, i) => { let p = hp[i]; const s = find(h.segs, t);
   if (!p) { if (!s || (s[3]?.p ?? -1) >= 0) return; const j = slot('park'); if (j >= 3) return; p = { ...parkH(j, um), a: -Math.PI / 2 } }
   add('harvester', p, p.a || 0, { f: h.f, h: i, st: s ? s[2] : 'idle' }) });
  cx.save(); cx.shadowColor = 'rgba(0,0,0,.35)'; cx.shadowBlur = 3 * dp; cx.shadowOffsetX = 2 * dp; cx.shadowOffsetY = 2.5 * dp;
  drawQ.forEach(q => {
   if (q.n === 'harvester') { cx.shadowColor = 'transparent'; cx.fillStyle = C('--f' + (q.f % 8 + 1)); cx.globalAlpha = .22; cx.beginPath(); cx.ellipse(q.x, q.y, 8.5 * um, 5.5 * um, q.a, 0, 7); cx.fill(); cx.globalAlpha = 1; cx.shadowColor = 'rgba(0,0,0,.35)' }
   spr(q.n, q.x, q.y, q.a, um, q.st === 'off' || q.st === 'idle' ? .6 : 1);
  });
  cx.restore();
  // ---- lapisan layar: cincin status, label, lencana antrean ----
  cx.setTransform(dp, 0, 0, dp, 0, 0);
  const pulse = .5 + .5 * Math.sin(performance.now() / 260);
  drawQ.filter(q => q.n === 'harvester').forEach(q => { const s = toS(q);
   if (q.st === 'wait_ho' || q.st === 'wait_tr' || q.st === 'quota') { cx.strokeStyle = C(ST[q.st][1]); cx.lineWidth = 2; cx.globalAlpha = .5 + .5 * pulse; cx.beginPath(); cx.arc(s.x, s.y, (2.6 + .6 * pulse) * UM() * Z + 2, 0, 7); cx.stroke(); cx.globalAlpha = 1 }
   hits.push({ hv: 1, x: s.x, y: s.y, r: 16, html: '<b>Harvester H' + (q.h + 1) + ' · Front ' + (q.f + 1) + '</b>' + ST[q.st || 'idle'][0] + (grp && Object.keys(grp).find(p => grp[p].includes(q.h)) != null ? ' · paddock ' + esc(r.pad[+Object.keys(grp).find(p => grp[p].includes(q.h))].nama) : '') }) });
  // label paddock (+ harvester yang sedang di sana); label tidak saling menimpa
  const pr = [];
  const rng = ids => { const o = []; ids.forEach(i => { const l = o[o.length - 1]; if (l && i === l[1] + 1) l[1] = i; else o.push([i, i]) }); return o.map(([a, b]) => 'H' + (a + 1) + (b > a ? (b > a + 1 ? '–' : ', ') + 'H' + (b + 1) : '')).join(', ') };
  L.B.forEach(b => { const up = L.V || b.sd < 0, f = prog(b, t), s = toS({ x: b.x, y: up ? b.y - b.h / 2 : b.y + b.h / 2 }), y = s.y + (up ? -16 : 16);
   const lb = b.p.nama + ' · ' + nf(b.p.jarak, 1) + ' km' + (f >= .999 ? '  ✓' : f > 0 ? '  ' + Math.round(f * 100) + '%' : ''), ids = (grp[b.p.i] || []).slice().sort((a, c) => a - c);
   const sub = ids.length ? rng(ids) : '', ph = 22 + (sub ? 14 : 0); cx.font = '700 11px Arial'; let pw = cx.measureText(lb).width + 12; cx.font = '600 10px Arial'; if (sub) pw = Math.max(pw, cx.measureText(sub).width + 22);
   let py = y + (sub ? (up ? -7 : 7) : 0); for (let k = 0; k < 4 && !fits(pr, s.x, py, pw, ph); k++) py += (up ? -1 : 1) * (ph + 4); pr.push({ x: s.x, y: py, w: pw, h: ph });
   pill(s.x, py, lb, { bar: f, b: 1, sub, subDot: sub ? C('--f' + (r.units.hv[ids[0]].f % 8 + 1)) : '' });
   hits.push({ x: toS(b).x, y: toS(b).y, w: b.w * Z / 2, h: b.h * Z / 2, html: '<b>Paddock ' + esc(b.p.nama) + '</b>' + nf(f * 100) + '% · ' + nf(f * b.p.ton) + ' / ' + nf(b.p.ton) + ' t<br>' + nf(b.p.luas, 1) + ' ha · ' + nf(b.p.rows) + ' juring · efisiensi putar ' + nf(b.p.eff * 100) + '%<br>Mulai ' + (b.p.start != null ? when(b.p.start, 1) : '–') + ' · selesai ' + (b.p.end != null ? when(b.p.end, 1) : '–') }) });
  // label harvester (hindari tumpang tindih)
  // label harvester: zoom dekat = per unit; tampilan penuh = satu label per paddock ("H4–H6")
  if (Z >= 1.5) { const lab = []; drawQ.filter(q => q.n === 'harvester').forEach(q => { const s = toS(q), x = s.x + 14, y = s.y - 14; if (lab.some(o => Math.abs(o.x - x) < 34 && Math.abs(o.y - y) < 16)) return; lab.push({ x, y }); pill(x + 12, y, 'H' + (q.h + 1), { dot: C('--f' + (q.f % 8 + 1)), fs: 10.5 }) }) }
  else { drawQ.filter(q => q.n === 'harvester' && q.st === 'move').forEach(q => { const s = toS(q); pill(s.x + 26, s.y - 12, 'H' + (q.h + 1), { dot: C('--f' + (q.f % 8 + 1)), fs: 10.5 }) }) }
  // lencana antrean: "+N" bila unit menunggu lebih banyak dari yang digambar
  const badge = (key, shown, p, txt) => { const n = cnt[key] || 0; if (n > shown) { const s = toS(p); pill(s.x, s.y, '+' + (n - shown), { bg: C('--head'), fg: '#fff', fs: 10.5, b: 1 }); hits.push({ x: s.x, y: s.y, r: 14, html: '<b>' + n + ' ' + txt + '</b>' }) } };
  L.B.forEach((b, i) => { const inw = Math.sign(b.x - b.ramp.x) || 1, a = ang(b.lj, b.lane); badge('r' + i, 3, { x: b.ramp.x + inw * 6 * UM(), y: b.ramp.y + 2 * 3.8 * UM() + 6 }, 'haul-out menunggu truk di titik bongkar ' + esc(b.p.nama)); badge('k' + i, 3, rot(b.lane, a, -6 / UM() - 3 * 11.5, 0, UM()), 'truk di titik bongkar ' + esc(b.p.nama) + ' (dimuat / menunggu)') });
  L.B.forEach((b, i) => badge('W' + i, cnt['Wd' + i] || 0, { x: b.x - b.w / 2 + 16 / Z, y: b.y - b.h / 2 + 11 / Z }, 'haul-out kosong menunggu giliran di harvester (paddock ' + esc(b.p.nama) + ')'));
  badge('park', 3, parkH(3, UM()), 'harvester cadangan (tidak kebagian paddock)');
  badge('mill', 6, parkT(3, UM(), 1), 'truk di pabrik (bongkar / menunggu dikirim)');
  const ms = toS({ x: M.x, y: M.y - 126 * mk / 3 - 12 }); pill(ms.x, ms.y, 'Pabrik', { b: 1 });
  L.rt.forEach((nm, li) => { const b = L.B.find(b => b.li === li); if (b && L.rt.length > 1) { const s = toS(L.V ? { x: b.lj.x + 2, y: b.lj.y + 22 } : { x: b.lj.x + 4, y: b.lj.y }); cx.font = '700 10.5px Arial'; cx.fillStyle = C('--mute'); cx.textAlign = 'left'; cx.fillText('RUTE ' + nm, s.x + 6, s.y - 9) } });
  if (!inWin) { cx.fillStyle = D ? 'rgba(0,0,10,.35)' : 'rgba(15,25,60,.22)'; cx.fillRect(0, 0, cw, ch); pill(cw - 70, 18, '☾ Di luar jam kerja', { b: 1 }) }
  cx.textAlign = 'center';
  $('clock').textContent = when(t); $('tSl').value = Math.round(t / Math.max(r.end, 1) * 1000); gcur(t);
 }
 function fit() { Z = 1; VX = 0; VY = 0 }
 function clampView() { Z = Math.min(6, Math.max(1, Z)); const m = Z > 1.01 ? 60 : 0; VX = Math.min(Math.max(-m, VX), cw - cw / Z + m); VY = Math.min(Math.max(-m, VY), ch - ch / Z + m); cv.style.touchAction = Z > 1.01 ? 'none' : 'pan-y'; cv.style.cursor = Z > 1.01 ? 'grab' : 'default' }
 function zoomTo(f, wx, wy) { Z *= f; clampView(); VX = wx - cw / 2 / Z; VY = wy - ch / 2 / Z; clampView(); draw() }
 function zoomAt(f, sx, sy) { const wx = VX + sx / Z, wy = VY + sy / Z; Z *= f; clampView(); VX = wx - sx / Z; VY = wy - sy / Z; clampView(); draw() }
 function size() { if (r) { const n = new Set(r.pad.map(p => p.rute)).size, w = cv.getBoundingClientRect().width; cv.style.height = (w < 640 && n <= 3 ? Math.max(560, Math.min(960, 260 + r.pad.length * 70)) : Math.max(innerWidth < 820 ? 380 : 520, Math.min(1000, n * 280))) + 'px' } const b = cv.getBoundingClientRect(); cw = b.width; ch = b.height; cv.width = Math.round(cw * DPR()); cv.height = Math.round(ch * DPR()); if (r) { L = layout(); fit(); clampView(); draw() } }
 function loop(ts) { if (!play) return; const dt = Math.min(.1, (ts - (last || ts)) / 1000); last = ts; t += dt * +$('spd').value; if (t >= r.end) { t = r.end; setPlay(false) } draw(); if (play) raf = requestAnimationFrame(loop) }
 function setPlay(v) { play = v; last = 0; const b = $('bPlay'); b.querySelector('span').textContent = v ? 'Jeda' : 'Putar'; b.querySelector('path').setAttribute('d', v ? 'M7 4h4v16H7zM14 4h4v16h-4z' : 'M7 4l13 8-13 8z'); if (v) { if (t >= r.end) t = 0; raf = requestAnimationFrame(loop) } else cancelAnimationFrame(raf) }
 $('bPlay').onclick = () => r && setPlay(!play);
 $('tSl').oninput = e => { if (!r) return; t = e.target.value / 1000 * r.end; draw() };
 $('zIn').onclick = () => zoomTo(1.6, VX + cw / 2 / Z, VY + ch / 2 / Z); $('zOut').onclick = () => zoomAt(1 / 1.5, cw / 2, ch / 2); $('zFit').onclick = () => { fit(); clampView(); draw() };
 cv.addEventListener('wheel', e => { if (!r || !(e.ctrlKey || e.metaKey || Z > 1.01)) return; e.preventDefault(); const b = cv.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * .0015), e.clientX - b.left, e.clientY - b.top) }, { passive: false });
 let drag = null;
 cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, vx: VX, vy: VY, mv: 0 }; if (Z > 1.01) { cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing' } });
 cv.addEventListener('pointermove', e => { if (drag && Z > 1.01) { drag.mv = Math.max(drag.mv, Math.hypot(e.clientX - drag.x, e.clientY - drag.y)); VX = drag.vx - (e.clientX - drag.x) / Z; VY = drag.vy - (e.clientY - drag.y) / Z; clampView(); draw(); return }
  const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, h = hits.find(o => o.r ? Math.hypot(o.x - x, o.y - y) <= o.r : Math.abs(o.x - x) <= o.w && Math.abs(o.y - y) <= o.h);
  h ? showTip(e, h.html) : hideTip() });
 const up = e => { if (!drag) return; const click = drag.mv < 5 && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5; drag = null; clampView();
  if (click && L && e.type === 'pointerup') { const bb = cv.getBoundingClientRect(), x = VX + (e.clientX - bb.left) / Z, y = VY + (e.clientY - bb.top) / Z, b = L.B.find(b => Math.abs(x - b.x) <= b.w / 2 + 6 && Math.abs(y - b.y) <= b.h / 2 + 6);
   if (b) { const z = Math.min(6, Math.max(Z * 1.6, Math.min(cw / (b.w + 160), ch / (b.h + 140)))); zoomTo(z / Z, b.x, b.y) } } };
 cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
 cv.onmouseleave = hideTip;
 new ResizeObserver(() => size()).observe(cv);
 matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => { cols = {}; pats = null; draw() });
 SHEET.onload = () => draw();
 return {
  load(res) { const keep = r && t <= res.end ? t : 0; r = res; t = keep; gCache.clear(); size(); if (!cw) return;
   const ic = (n, w) => { const f = SPR[n], s = w / f[2]; return '<i class="si" style="width:' + w + 'px;height:' + Math.round(f[3] * s) + 'px;background:url(panen-sprites.webp?v=1) ' + (-f[0] * s) + 'px ' + (-f[1] * s) + 'px/' + 561 * s + 'px ' + 272 * s + 'px"></i>' };
   $('mlg').innerHTML = '<span>' + ic('harvester', 40) + 'Harvester</span><span>' + ic('haulL', 34) + 'Haul-out isi</span><span>' + ic('haul', 34) + 'Haul-out kosong</span><span>' + ic('truckL', 30) + 'Truk isi</span><span>' + ic('truck', 30) + 'Truk kosong</span>' +
    [...Array(Math.min(num(G.front), 8)).keys()].map(i => '<span><i style="background:var(--f' + (i + 1) + ');border-radius:50%"></i>Front ' + (i + 1) + '</span>').join('') +
    '<span><i style="background:var(--fieldcut)"></i>Sudah dipanen</span><span><i style="border:2.5px solid var(--s-who);border-radius:50%;background:none"></i>Menunggu haul-out</span><span><i style="border:2.5px solid var(--s-wtr);border-radius:50%;background:none"></i>Menunggu truk</span><span><i style="background:var(--head);border-radius:6px;width:18px"></i>+N = unit menunggu lainnya</span>' },
  seek(x) { if (!r) return; t = Math.max(0, Math.min(r.end, x)); draw(); $('map').scrollIntoView({ behavior: 'smooth', block: 'center' }) }
 };
})();

addEventListener('resize', () => { clearTimeout(addEventListener.t); addEventListener.t = setTimeout(() => { if (R) { gantt(); days(); if (MC) mcShow() } }, 200) });
fillInputs(); drawPad(); run();
