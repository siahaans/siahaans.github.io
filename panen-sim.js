/* panen-sim.js — mesin simulasi rencana panen tebu (tanpa DOM: jalan di halaman, Worker, atau Node).
 *
 * Rantai yang disimulasikan per kejadian (bukan rata-rata):
 *   harvester memotong ke bin haul-out → haul-out ke titik bongkar → tumpah ke truk → truk ke pabrik → kembali.
 * Bagian mana pun yang paling lambat menahan yang lain: haul-out habis → harvester menunggu;
 * truk belum datang → haul-out menunggu di titik bongkar (tidak ada tumpukan, tebu hijau).
 *
 * Waktu dalam menit sejak jam mulai hari ke-1. Hari operasi d berjalan [d·1440, d·1440 + jam efektif).
 * Mode rata-rata: setiap kegiatan diperpanjang 1/availability. Mode acak: unit rusak pada jam kerja
 * acak (rata-rata MTBF = MTTR·A/(1−A)), lama perbaikan acak (rata-rata MTTR); kegiatan tertunda selama perbaikan.
 */

export const DEF = {
 front: 2, hpf: 2, hoph: 2, truk: 8,
 pkp: 1.5,
 hv: { v: 5, turn: 1, swap: 0.5, road: 8, cap: 0 },          // km/jam, menit, menit, km/jam, t/jam (0 = hitung)
 ho: { bin: 10, vl: 12, ve: 18, tip: 3 },                      // t, km/jam isi, km/jam kosong, menit tumpah
 tr: { cap: 30, vl: 30, ve: 40, mill: 20 },                    // t, km/jam, km/jam, menit bongkar di pabrik
 day: { date: '', start: '06:00', jam: 20, hilang: 2 },        // jam kerja/hari, jam hilang/hari
 kuota: 3000, stopKuota: true,
 bd: { hv: { a: 85, mttr: 2 }, ho: { a: 92, mttr: 1 }, tr: { a: 92, mttr: 1.5 } },
 strat: 'next', maxH: 4, minR: 0.5,
 pad: []
};

const EPS = 1e-6, num = (v, d = 0) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : d };

/* Turunan per paddock: geometri → jumlah juring, efisiensi putar, t/jam efektif, kebutuhan haul-out & siklus truk. */
export function derive(G, p) {
 const pk = num(p.pkp) || num(G.pkp, 1.5), L = num(p.pj), W0 = num(p.lebar), luasIn = num(p.luas);
 const luas = luasIn > 0 ? luasIn : L * W0 / 1e4, W = luasIn > 0 && L > 0 ? luas * 1e4 / L : W0;
 const rows = pk > 0 ? W / pk : 0, yl = num(p.yield), ton = luas * yl;
 const v = num(G.hv.v, 5), tRow = v > 0 ? L / (v * 1000 / 60) : 0, turn = num(G.hv.turn);
 const eff = tRow > 0 ? tRow / (tRow + turn) : 0, gross = num(G.hv.cap) > 0 ? num(G.hv.cap) : v * pk * yl / 10, rate = gross * eff;
 const dIn = num(p.dIn) > 0 ? num(p.dIn) : L / 2 + W / 4, jarak = num(p.jarak);
 const bin = num(G.ho.bin, 10), hoCyc = dIn / (num(G.ho.vl, 12) * 1000 / 60) + num(G.ho.tip) + dIn / (num(G.ho.ve, 18) * 1000 / 60);
 const fill = rate > 0 ? bin / rate * 60 + num(G.hv.swap) : Infinity, hoNeed = 1 + hoCyc / fill;
 const cap = num(G.tr.cap, 30), trCyc = jarak / num(G.tr.vl, 30) * 60 + num(G.tr.mill) + jarak / num(G.tr.ve, 40) * 60 + Math.ceil(cap / bin) * num(G.ho.tip);
 return { L, luas, W, rows, ton, tRow, eff, gross, rate, dIn, jarak, hoCyc, fill, hoNeed, trCyc, turns: Math.ceil(rows), pk };
}

export function check(G) {
 const e = [];
 if (!(G.pad || []).length) e.push('Daftar paddock masih kosong.');
 (G.pad || []).forEach((p, i) => {
  const n = p.nama || 'baris ' + (i + 1), d = derive(G, p);
  if (!(d.ton > 0)) e.push(n + ': isi panjang juring, lebar (atau luas), dan yield.');
  if (!(d.rate > 0)) e.push(n + ': kapasitas potong 0 — periksa kecepatan harvester/PKP.');
  if (!(num(p.jarak) >= 0) || String(p.jarak ?? '') === '') e.push(n + ': isi jarak ke pabrik.');
 });
 if (!(num(G.front) >= 1 && num(G.hpf) >= 1 && num(G.hoph) >= 1)) e.push('Front, harvester per front, dan haul-out per harvester minimal 1.');
 if (!(num(G.truk) >= 1)) e.push('Jumlah truk minimal 1.');
 if (!(num(G.day.jam) - num(G.day.hilang) > 0)) e.push('Jam kerja efektif (jam kerja − jam hilang) harus lebih dari 0.');
 return e;
}

/* antrean kejadian (binary heap) */
function Heap() {
 const a = []; let seq = 0;
 const lt = (x, y) => x.t < y.t || (x.t === y.t && x.s < y.s);
 return {
  get size() { return a.length },
  push(t, f) { const n = { t, s: seq++, f }; a.push(n); let i = a.length - 1; while (i) { const j = (i - 1) >> 1; if (!lt(a[i], a[j])) break;[a[i], a[j]] = [a[j], a[i]]; i = j } },
  pop() { const top = a[0], l = a.pop(); if (a.length) { a[0] = l; let i = 0; for (; ;) { const x = 2 * i + 1, y = x + 1; let m = i; if (x < a.length && lt(a[x], a[m])) m = x; if (y < a.length && lt(a[y], a[m])) m = y; if (m === i) break;[a[i], a[m]] = [a[m], a[i]]; i = m } } return top }
 };
}
function rng(seed) { let s = seed >>> 0 || 1; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }

/* simulate(G, {rand, seed, rec}) → hasil. rec=false untuk uji acak (tanpa rekaman segmen). */
export function simulate(G0, opt = {}) {
 const G = { ...DEF, ...G0, hv: { ...DEF.hv, ...G0.hv }, ho: { ...DEF.ho, ...G0.ho }, tr: { ...DEF.tr, ...G0.tr }, day: { ...DEF.day, ...G0.day }, bd: { ...DEF.bd, ...G0.bd } };
 const rand = !!opt.rand, rec = opt.rec !== false, R = rng(opt.seed || 1), H = Heap();
 const W = (num(G.day.jam) - num(G.day.hilang)) * 60, quota = G.stopKuota && num(G.kuota) > 0 ? num(G.kuota) : Infinity;
 const P = G.pad.map((p, i) => ({ i, nama: p.nama || 'P' + (i + 1), rute: String(p.rute || 'A').trim().toUpperCase() || 'A', ...derive(G, p), rem: 0, cut: 0, harv: [], fronts: [], st: 'todo', start: null, end: null, ramp: { tk: [], ho: [] }, nTk: 0, pend: 0, pieces: [] }));
 P.forEach(p => { p.rem = p.ton });
 const bin = num(G.ho.bin, 10), trCap = num(G.tr.cap, 30);
 const mk = (kind, id, x) => ({ kind, id, segs: [], open: null, ttf: 0, ...x });
 const bdOf = k => G.bd[k] || { a: 100, mttr: 0 }, mtbf = k => { const b = bdOf(k), a = Math.min(num(b.a, 100), 100) / 100; return a >= 1 ? Infinity : num(b.mttr) * 60 * a / (1 - a) };
 const expo = m => m === Infinity ? Infinity : -Math.log(1 - R()) * m;
 const F = [], HV = [], HO = [], TK = [];
 for (let f = 0; f < num(G.front); f++) { const fr = { id: f, hs: [], p: -1 }; F.push(fr);
  for (let j = 0; j < num(G.hpf); j++) { const h = mk('hv', HV.length, { f, p: -1, q: [], busy: false, hos: [] }); HV.push(h); fr.hs.push(h);
   for (let k = 0; k < num(G.hoph); k++) { const o = mk('ho', HO.length, { h: h.id, load: 0, at: -1 }); HO.push(o); h.hos.push(o) } } }
 for (let k = 0; k < num(G.truk); k++) TK.push(mk('tr', k, { p: -1, load: 0, tip: false }));
 [...HV, ...HO, ...TK].forEach(u => { u.ttf = rand ? expo(mtbf(u.kind)) : Infinity });
 const dayCut = [], dayDel = [], add = (a, d, v) => { a[d] = (a[d] || 0) + v };
 let now = 0, last = 0, pendTotal = 0;
 const dayOf = t => Math.floor((t + EPS) / 1440), inWin = t => t - dayOf(t) * 1440 < W - EPS, winEnd = t => dayOf(t) * 1440 + W;

 /* rekaman segmen: open() untuk keadaan menunggu (lama belum diketahui), act() untuk kegiatan berdurasi */
 const close = u => { if (u.open) { if (rec && now > u.open.t0 + EPS) u.segs.push([u.open.t0, now, u.open.st, u.open.m]); u.open = null } };
 const open = (u, st, m) => { if (u.open && u.open.st === st && u.open.m?.p === m?.p) return; close(u); u.open = { st, t0: now, m } };
 const act = (u, dur, st, m) => {
  close(u); let t = now;
  if (!rand) { const a = Math.min(num(bdOf(u.kind).a, 100), 100) / 100 || 1; dur /= a; if (rec) u.segs.push([t, t + dur, st, m, 0, 1]); return t + dur }
  let rem = dur, f0 = 0;
  while (u.ttf < rem) { const f1 = f0 + u.ttf / dur; if (rec && u.ttf > EPS) u.segs.push([t, t + u.ttf, st, m, f0, f1]); t += u.ttf; rem -= u.ttf; f0 = f1;
   const r = expo(num(bdOf(u.kind).mttr) * 60); if (rec) u.segs.push([t, t + r, 'down', m, f0, f0]); t += r; u.ttf = expo(mtbf(u.kind)) }
  u.ttf -= rem; if (rec) u.segs.push([t, t + rem, st, m, f0, 1]); return t + rem;
 };
 const at = (t, f) => H.push(Math.max(t, now), f);

 /* jarak pindah antar paddock (km): satu rute = selisih jarak ke pabrik; beda rute = lewat simpang di pabrik */
 const reloc = (a, b) => a < 0 || b < 0 || a === b ? 0 : P[a].rute === P[b].rute ? Math.max(Math.abs(P[a].jarak - P[b].jarak), num(G.minR, .5)) : P[a].jarak + P[b].jarak;

 /* --- harvester --- */
 const quotaHit = () => dayCut[dayOf(now)] >= quota - EPS;
 /* harvester menunggu: karena haul-outnya tertahan menunggu truk, atau memang haul-out kurang */
 const why = h => h.hos.some(o => o.wt) ? 'wait_tr' : 'wait_ho';
 const re = h => { if (h.open && h.open.st.startsWith('wait_')) open(h, why(h), h.open.m) };
 const active = p => p.rem > EPS && inWin(now) && !quotaHit() && p.harv.some(h => !h.moving);
 function tryStart(h) {
  if (h.busy || h.moving || h.p < 0) return;
  const p = P[h.p];
  if (p.rem <= EPS) { open(h, 'idle', { p: p.i }); return }
  if (!inWin(now)) { open(h, 'off', { p: p.i }); return }
  if (quotaHit()) { open(h, 'quota', { p: p.i }); return }
  if (!h.q.length) { open(h, why(h), { p: p.i }); return }
  const o = h.q.shift(), d = dayOf(now);
  const amt = Math.min(bin - o.load, p.rem, p.rate * (winEnd(now) - now) / 60, quota - (dayCut[d] || 0));
  if (amt <= EPS) { h.q.unshift(o); open(h, 'off', { p: p.i }); return }
  p.rem -= amt; add(dayCut, d, amt); if (p.start == null) p.start = now; if (p.st === 'todo') p.st = 'run';
  h.busy = true; const t0 = now, end = act(h, num(G.hv.swap) + amt / p.rate * 60, 'cut', { p: p.i });
  close(o); if (rec) o.segs.push([t0, end, 'fill', { p: p.i, h: h.id }, 0, 1]);
  if (rec) p.pieces.push([t0 + num(G.hv.swap), end, amt]);
  if (opt.onStart) opt.onStart();
  at(end, () => fillDone(h, o, amt, p));
  dispatchIdle();
 }
 function fillDone(h, o, amt, p) {
  h.busy = false; o.load += amt; p.cut += amt;
  p.pend++; pendTotal++; o.at = p.i;
  const end = act(o, p.dIn / (num(G.ho.vl, 12) * 1000 / 60), 'to_ramp', { p: p.i });
  at(end, () => { open(o, 'wait_tr', { p: p.i }); o.wt = true; re(HV[o.h]); p.ramp.ho.push(o); ramp(p) });
  if (p.cut >= p.ton - EPS && p.st !== 'done') { p.st = 'done'; p.end = now; padDone(p) }
  else tryStart(h);
  partial(p);
 }

 /* --- titik bongkar: haul-out tumpah ke truk yang sedang dimuat --- */
 function ramp(p) {
  const R0 = p.ramp;
  for (const k of R0.tk) {
   if (!R0.ho.length) break;
   if (k.tip || k.load >= trCap - EPS) continue;
   const o = R0.ho.shift(), amt = Math.min(o.load, trCap - k.load); o.wt = false; re(HV[o.h]);
   k.tip = true; const end = act(o, num(G.ho.tip), 'tip', { p: p.i });
   at(end, () => tipDone(o, k, amt, p));
  }
 }
 function tipDone(o, k, amt, p) {
  o.load -= amt; k.load += amt; k.tip = false;
  if (o.load <= EPS) { o.load = 0; o.at = -1; p.pend--; pendTotal--; back(o, p.i) }
  else { open(o, 'wait_tr', { p: p.i }); o.wt = true; re(HV[o.h]); p.ramp.ho.unshift(o) }
  if (k.load >= trCap - EPS) leave(k, p);
  ramp(p); partial(p);
 }
 /* truk berangkat sebagian bila paddock tidak aktif lagi (habis, di luar jam kerja, kuota) dan tak ada muatan menyusul */
 function partial(p) {
  if (active(p) || p.pend > 0) return;
  for (const k of [...p.ramp.tk]) { if (k.tip) continue; if (k.load > EPS) leave(k, p); else if (p.st === 'done') { p.ramp.tk.splice(p.ramp.tk.indexOf(k), 1); p.nTk--; dispatch(k, p.i) } }
 }
 function leave(k, p) {
  p.ramp.tk.splice(p.ramp.tk.indexOf(k), 1); p.nTk--;
  const e1 = act(k, p.jarak / num(G.tr.vl, 30) * 60, 'to_mill', { p: p.i });
  at(e1, () => { const e2 = act(k, num(G.tr.mill), 'unload', { p: p.i }); at(e2, () => { add(dayDel, dayOf(now), k.load); k.load = 0; last = Math.max(last, now); dispatch(k, -1) }) });
 }
 /* truk kosong dikirim ke paddock dengan rasio truk/kebutuhan terkecil (kebutuhan ∝ t/jam × siklus truk) */
 const idleTk = [];
 function dispatch(k, from) {
  let best = null, bs = Infinity;
  for (const p of P) {
   const need = active(p) ? p.harv.filter(h => !h.moving).length * p.rate * p.trCyc / 60 / trCap : p.pend > 0 ? .5 : 0;
   if (need <= 0) continue; const s = p.nTk / need; if (s < bs - EPS) { bs = s; best = p }
  }
  if (!best) { open(k, 'idle', { p: -1 }); k.p = -1; if (!idleTk.includes(k)) idleTk.push(k); return }
  const i = idleTk.indexOf(k); if (i >= 0) idleTk.splice(i, 1);
  best.nTk++; k.p = best.i;
  const km = from < 0 ? best.jarak : reloc(from, best.i), end = act(k, km / num(G.tr.ve, 40) * 60, 'to_ramp', { p: best.i, from });
  at(end, () => { open(k, 'load', { p: best.i }); best.ramp.tk.push(k); ramp(best); partial(best) });
 }
 function dispatchIdle() { for (const k of [...idleTk]) dispatch(k, -1) }

 /* --- haul-out kembali ke harvesternya (ikut pindah bila front sudah pindah paddock) --- */
 function back(o, from) {
  const h = HV[o.h], to = h.p, ve = num(G.ho.ve, 18) * 1000 / 60;
  let dur = P[from].dIn / ve; if (to !== from && to >= 0) dur += reloc(from, to) / num(G.hv.road, 8) * 60;
  const end = act(o, dur, 'to_harv', { p: from, to });
  at(end, () => { if (h.p !== to && h.p >= 0) { const e2 = act(o, reloc(to, h.p) / num(G.hv.road, 8) * 60, 'move', { p: to, to: h.p }); at(e2, () => arrive(o)); return } arrive(o) });
 }
 function arrive(o) { const h = HV[o.h]; open(o, 'wait_h', { p: h.p }); h.q.push(o); if (!h.moving) tryStart(h) }

 /* --- front: ambil paddock berikutnya di daftar; bila habis (atau strategi "bantu"), bantu paddock berjalan --- */
 const remH = p => { const n = p.harv.length; return n ? p.rem / (n * p.rate) : Infinity };
 function pick(fr, from) {
  const next = P.find(p => p.st === 'todo' && !p.fronts.length);
  const help = () => { let b = null, bt = 0; for (const p of P) { if (p.st !== 'run' && !(p.st === 'todo' && p.fronts.length)) continue; if (p.rem <= EPS || p.harv.length + fr.hs.length > num(G.maxH, 4)) continue;
   const tr = reloc(from, p.i) / num(G.hv.road, 8), left = remH(p); if (left > tr + .5 && left > bt) { bt = left; b = p } } return b };
  return G.strat === 'help' ? (help() || next) : (next || help());
 }
 function assign(fr, from, init) {
  if (!inWin(now)) { at(dayOf(now) * 1440 + 1440, () => assign(fr, from)); fr.hs.forEach(h => open(h, 'off', { p: from })); return }
  const p = init ? P.find(p => p.st === 'todo' && !p.fronts.length) || pick(fr, from) : pick(fr, from);
  if (!p) { fr.p = -1; fr.hs.forEach(h => { h.p = -1; open(h, 'idle', { p: from }) }); return }      // parkir di paddock terakhir
  fr.p = p.i; p.fronts.push(fr.id); p.harv.push(...fr.hs);
  const dur = reloc(from, p.i) / num(G.hv.road, 8) * 60;
  fr.hs.forEach(h => {
   h.p = p.i; const qs = h.q.splice(0);
   if (dur <= EPS) { qs.forEach(o => { h.q.push(o); if (!o.open || o.open.st === 'wait_h') open(o, 'wait_h', { p: p.i }) }); tryStart(h); return }
   h.moving = true; const end = act(h, dur, 'move', { p: from, to: p.i });
   qs.forEach(o => { const e = act(o, dur, 'move', { p: from, to: p.i }); at(e, () => arrive(o)) });
   at(end, () => { h.moving = false; tryStart(h); dispatchIdle() });
  });
 }
 function padDone(p) {
  const frs = p.fronts.map(i => F[i]);
  p.harv.forEach(h => { if (!h.busy) open(h, 'idle', { p: p.i }) });
  p.harv = [];
  frs.forEach(fr => { if (fr.p === p.i) assign(fr, p.i) });
 }

 /* --- hari: buka/tutup jam kerja --- */
 const allDone = () => P.every(p => p.st === 'done') && pendTotal === 0 && TK.every(k => k.load <= EPS);
 function dayStart(d) {
  now = d * 1440; if (allDone()) return;
  HV.forEach(tryStart); dispatchIdle();
  at(d * 1440 + W, () => { HV.forEach(h => { if (!h.busy && !h.moving && h.p >= 0) open(h, 'off', { p: h.p }) }); P.forEach(partial) });
  if (d < 365) at((d + 1) * 1440, () => dayStart(d + 1));
 }

 // mulai: front ke paddock sesuai urutan daftar (dianggap sudah di lokasi), truk dari pabrik
 HV.forEach(h => h.hos.forEach(o => { h.q.push(o); open(o, 'wait_h', { p: -1 }) }));
 F.forEach(fr => assign(fr, -1, true));
 TK.forEach(k => dispatch(k, -1));
 at(0, () => dayStart(0));
 let n = 0;
 while (H.size && n++ < 2e6) { const e = H.pop(); now = e.t; e.f(); if (allDone() && P.every(p => p.end != null)) break }
 const end = Math.max(last, ...P.map(p => p.end || 0));
 now = end;[...HV, ...HO, ...TK].forEach(close);
 const done = P.every(p => p.st === 'done');

 // ringkasan waktu harvester per keadaan (menit), hanya sampai paddock terakhir selesai
 const sum = {}; if (rec) HV.forEach(h => h.segs.forEach(s => { sum[s[2]] = (sum[s[2]] || 0) + s[1] - s[0] }));
 const hoSum = {}; if (rec) HO.forEach(o => o.segs.forEach(s => { hoSum[s[2]] = (hoSum[s[2]] || 0) + s[1] - s[0] }));
 const tkSum = {}; if (rec) TK.forEach(k => k.segs.forEach(s => { tkSum[s[2]] = (tkSum[s[2]] || 0) + s[1] - s[0] }));
 return {
  done, end, W, events: n,
  pad: P.map(p => ({ i: p.i, L: p.L, nama: p.nama, rute: p.rute, jarak: p.jarak, luas: p.luas, rows: p.rows, ton: p.ton, eff: p.eff, rate: p.rate, gross: p.gross, dIn: p.dIn, hoNeed: p.hoNeed, trCyc: p.trCyc, start: p.start, end: p.end, fronts: p.fronts, pieces: p.pieces, W: p.W })),
  dayCut, dayDel, sum, hoSum, tkSum,
  units: rec ? { hv: HV.map(h => ({ id: h.id, f: h.f, segs: h.segs })), ho: HO.map(o => ({ id: o.id, h: o.h, segs: o.segs })), tr: TK.map(k => ({ id: k.id, segs: k.segs })) } : null
 };
}

/* Uji acak breakdown: n kali simulasi dengan kerusakan acak → sebaran waktu selesai. */
export function monteCarlo(G, n = 200, seed = 7) {
 const tot = [], per = (G.pad || []).map(() => []);
 for (let i = 0; i < n; i++) { const r = simulate(G, { rand: true, seed: seed + i * 7919, rec: false }); tot.push(r.done ? r.end : Infinity); r.pad.forEach((p, j) => per[j].push(p.end ?? Infinity)) }
 const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * (s.length - 1) + .5))] };
 return { n, p50: q(tot, .5), p90: q(tot, .9), min: Math.min(...tot), max: Math.max(...tot), pad: per.map(a => ({ p50: q(a, .5), p90: q(a, .9) })), hist: tot };
}
