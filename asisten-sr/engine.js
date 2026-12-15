/*
 * Mesin analisis Support/Resistance "Asisten S/R Pro" (port JavaScript dari versi MT5/Android).
 * Semua waktu dalam detik "waktu broker". Untuk Exness, waktu server = UTC.
 *
 * Skor 0-100:
 *   70 S/R  : 25 kekuatan zona, 12 konfluensi TF, 8 angka bulat/retest, 15 pola candle, 10 sweep + volume
 *   30 lain : 10 tren H4/H1, 10 RSI + divergensi, 5 rezim ADX, 5 ruang R:R
 * Sinyal hanya muncul jika lolos filter wajib. Statistik diuji maju tanpa melihat masa depan.
 */
(function (root) {
  'use strict';

  var NTF = 5;
  var TF_NAME = ['M15', 'H1', 'H4', 'D1', 'W1'];
  var TF_SEC = [900, 3600, 14400, 86400, 604800];
  var TF_WEIGHT = [1, 2, 3, 3, 4];
  var G = { OK: 0, BROKEN: 1, SESSION: 2, NEWS: 3, SPREAD: 4, SPIKE: 5, VOLAT: 6, RISK: 7, ROOM: 8, SRMIN: 9, USER: 10, COUNT: 11 };
  var GATE_NAME = ['ok', 'jebol', 'sesi', 'berita', 'spread', 'lonjakan', 'volatil', 'risiko', 'ruang', 'S/R', 'filter Anda'];
  var BUCKET_NAME = ['<70', '70-79', '80-89', '90+'];

  function defaultParams() {
    return {
      minScore: 70, strongScore: 80, minSRScore: 40, counterTrendExtra: 10, cooldownBars: 4,
      swingLen: 5, levelLookback: 300, recencyHalfLife: 150, zoneAtrMult: 0.6, strengthCap: 14, maxPierceAtr: 1.0,
      holdBars: 20, useDaily: true, dailyDays: 3, useWeekly: true, useRound: true, roundMinor: 25, roundMajor: 50,
      emaFast: 50, emaSlow: 200, rsiPeriod: 14, atrPeriod: 14, adxPeriod: 14, adxTrend: 25,
      divLookback: 30, divMinRsi: 3, volSpike: 1.3,
      useSession: true, sessionStart: 8, sessionEnd: 21, fridayCutoff: 19,
      useNews: true, newsBeforeMin: 30, newsAfterMin: 30,
      maxSpread: 0, maxCandleAtr: 3.0, minAtrRatio: 0.5, maxAtrRatio: 2.5, maxRiskAtr: 3.0, requireRoom: true,
      slBufferAtr: 0.3, rr: 2.0,
      historyBars: 3000, maxForwardBars: 96, statsMinScore: 55, minSample: 20,
      adaptive: false,
      // filter eksperimen (nilai bawaan = tidak menyaring apa pun)
      dirFilter: 0,        // 0 = beli & jual, 1 = hanya beli, -1 = hanya jual
      trendFilter: 0,      // 0 mati, 1 jangan melawan H4, 2 jangan melawan H1 & H4, 3 wajib searah H4
      setupMask: 7,        // bit 0 pantulan zona, bit 1 retest breakout, bit 2 sweep & reclaim
      minPattern: 0,       // 0 semua ... 4 hanya pin bar
      minTf: 1,            // jumlah timeframe minimum di zona
      maxTests: 0,         // lewati zona yang sudah disentuh >= N kali dalam 2 hari (0 = mati)
      rsiBuyMax: 100, rsiSellMin: 0, adxMax: 0,
      dayMask: 31,         // bit 0 Senin ... bit 4 Jumat
      beAtR: 0             // geser SL ke harga masuk setelah profit X R (0 = mati)
    };
  }

  function emptySeries() {
    return { tu: [], t: [], o: [], h: [], l: [], c: [], v: [], spr: [], n: 0 };
  }

  function maskStr(m) {
    var s = '';
    for (var k = NTF - 1; k >= 0; k--) {
      if ((m & (1 << k)) !== 0) { if (s) s += '+'; s += TF_NAME[k]; }
    }
    return s;
  }

  function bitCount(m) {
    var c = 0;
    for (var k = 0; k < NTF; k++) if ((m & (1 << k)) !== 0) c++;
    return c;
  }

  function bucket(sc) { return sc < 70 ? 0 : sc < 80 ? 1 : sc < 90 ? 2 : 3; }

  function wilsonLow(k, n) {
    if (n <= 0) return 0;
    var z = 1.96, z2 = z * z, ph = k / n;
    var den = 1 + z2 / n, cc = ph + z2 / (2 * n);
    var m = z * Math.sqrt(ph * (1 - ph) / n + z2 / (4 * n * n));
    return Math.max(0, (cc - m) / den);
  }

  function stateName(st) { return st > 0 ? 'NAIK' : st < 0 ? 'TURUN' : 'CAMPURAN'; }
  function patternName(p) { return p === 4 ? 'Pin bar' : p === 3 ? 'Engulfing' : p === 2 ? 'Two-bar reversal' : p === 1 ? 'Close kuat' : 'Lemah'; }
  function setupName(k) { return k === 1 ? 'Retest breakout' : k === 2 ? 'Sweep & reclaim' : 'Pantulan zona'; }
  function resultName(r) { return r === 1 ? 'kena TP' : r === -1 ? 'kena SL' : r === 2 ? 'kedaluwarsa' : r === 3 ? 'impas (BE)' : 'masih berjalan'; }

  function newStat() { return { win: 0, loss: 0, be: 0, expired: 0, open: 0, hit1r: 0 }; }

  function probInfo(res, s, minSample) {
    var bk = bucket(s.score);
    var d = s.dir > 0 ? res.buy[bk] : res.sell[bk];
    var nd = d.win + d.loss + d.be, scope = 'arah sama';
    if (nd < minSample) { d = res.all[bk]; nd = d.win + d.loss + d.be; scope = 'semua arah'; }
    if (nd === 0) return { n: 0, pct: null, low: null, small: true, scope: scope };
    return { n: nd, pct: Math.round(100 * d.win / nd), low: Math.round(100 * wilsonLow(d.win, nd)), small: nd < minSample, scope: scope };
  }

  function sessionOk(p, bt) {
    if (!p.useSession) return true;
    var d = new Date(bt * 1000);
    var hour = d.getUTCHours();
    var dow = d.getUTCDay();                 // 0=Minggu ... 5=Jumat
    if (dow === 5 && hour >= p.fridayCutoff) return false;
    if (p.sessionStart === p.sessionEnd) return true;
    if (p.sessionStart < p.sessionEnd) return hour >= p.sessionStart && hour < p.sessionEnd;
    return hour >= p.sessionStart || hour < p.sessionEnd;
  }

  function ema(close, n, period) {
    var e = new Array(n), k = 2 / (period + 1);
    for (var i = 0; i < n; i++) e[i] = i === 0 ? close[0] : close[i] * k + e[i - 1] * (1 - k);
    return e;
  }

  function lastClosedIdx(T, n, psec, at) {
    var lo = 0, hi = n - 1, j = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >>> 1;
      if (T[mid] + psec <= at) { j = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return j;
  }

  function Engine(p) {
    this.p = p;
  }

  Engine.prototype.run = function (m15, h1s, h4s, d1s, w1s, pointSize, nowBroker, nT, nN, nFrom, newsAvailable) {
    var p = this.p;
    var res = {
      ok: false, error: '', last: null, signals: [], candidates: [],
      all: [], buy: [], sell: [], rej: new Array(G.COUNT).fill(0), candCount: 0, sigCount: 0,
      lastClosed: -1, lastClosedTime: 0, nowBroker: nowBroker, h4State: 0, h1State: 0,
      adx: 0, rsi: 0, atr: 0, atrRatio: 0, price: 0, support: null, resistance: null, zones: [],
      sessionOkNow: false, newsBlockedNow: false, newsAvailable: !!newsAvailable, nextNewsName: '', nextNewsTime: 0, lastIsNew: false
    };
    for (var b0 = 0; b0 < 4; b0++) { res.all.push(newStat()); res.buy.push(newStat()); res.sell.push(newStat()); }
    if (!m15 || !h1s || !h4s) { res.error = 'Data belum lengkap'; return res; }

    var n = m15.n, t = m15.t, o = m15.o, h = m15.h, l = m15.l, c = m15.c, v = m15.v, spr = m15.spr;
    var point = pointSize > 0 ? pointSize : 0.01;

    var lc = n - 1;
    while (lc >= 0 && t[lc] + TF_SEC[0] > nowBroker) lc--;
    var warm = Math.max(Math.max(p.atrPeriod, p.rsiPeriod), 100) + p.divLookback + 30;
    if (lc < warm + 50) { res.error = 'Data M15 belum cukup (' + n + ' candle)'; return res; }
    var start = Math.max(warm, lc - p.historyBars);

    var newsT = nT || [], newsName = nN || [], newsFrom = nFrom, newsOk = !!newsAvailable;

    // ---------------- level
    var lvP = [], lvT = [], lvC = [], lvLb = [], lvTf = [], lvHi = [];
    function addLevel(price, bt, conf, lb, tf, hi) {
      lvP.push(price); lvT.push(bt); lvC.push(conf); lvLb.push(lb); lvTf.push(tf); lvHi.push(hi);
    }

    var h1T = [], h1C = [], h1E = [], h1Adx = [], h1Dip = [], h1Dim = [], h1N = 0;
    var h4T = [], h4C = [], h4Ef = [], h4Es = [], h4N = 0;

    function computeAdx(s) {
      var nn = s.n, per = p.adxPeriod;
      h1Adx = new Array(nn).fill(0); h1Dip = new Array(nn).fill(0); h1Dim = new Array(nn).fill(0);
      var trS = 0, pS = 0, mS = 0, adx = 0, dxSum = 0;
      for (var i = 1; i < nn; i++) {
        var up = s.h[i] - s.h[i - 1], dn = s.l[i - 1] - s.l[i];
        var pdm = (up > dn && up > 0) ? up : 0, mdm = (dn > up && dn > 0) ? dn : 0;
        var tr = Math.max(s.h[i] - s.l[i], Math.max(Math.abs(s.h[i] - s.c[i - 1]), Math.abs(s.l[i] - s.c[i - 1])));
        if (i <= per) { trS += tr; pS += pdm; mS += mdm; }
        else { trS = trS - trS / per + tr; pS = pS - pS / per + pdm; mS = mS - mS / per + mdm; }
        if (i >= per && trS > 0) {
          var dip = 100 * pS / trS, dim = 100 * mS / trS;
          h1Dip[i] = dip; h1Dim[i] = dim;
          var dx = (dip + dim > 0) ? 100 * Math.abs(dip - dim) / (dip + dim) : 0;
          if (i < 2 * per) {
            dxSum += dx;
            if (i === 2 * per - 1) { adx = dxSum / per; h1Adx[i] = adx; }
          } else { adx = (adx * (per - 1) + dx) / per; h1Adx[i] = adx; }
        }
      }
    }

    function loadSwingTf(idx, s) {
      if (!s) return;
      var psec = TF_SEC[idx], lb = p.levelLookback * psec, L = p.swingLen;
      for (var i = L; i < s.n - L; i++) {
        var isHigh = true, isLow = true;
        for (var k = 1; k <= L; k++) {
          if (s.h[i] <= s.h[i - k] || s.h[i] < s.h[i + k]) isHigh = false;
          if (s.l[i] >= s.l[i - k] || s.l[i] > s.l[i + k]) isLow = false;
          if (!isHigh && !isLow) break;
        }
        var conf = s.t[i + L] + psec;
        if (isHigh) addLevel(s.h[i], s.t[i], conf, lb, idx, true);
        if (isLow) addLevel(s.l[i], s.t[i], conf, lb, idx, false);
      }
      if (idx === 1) {
        h1N = s.n; h1T = s.t.slice(0, s.n); h1C = s.c.slice(0, s.n); h1E = ema(s.c, s.n, p.emaFast); computeAdx(s);
      } else if (idx === 2) {
        h4N = s.n; h4T = s.t.slice(0, s.n); h4C = s.c.slice(0, s.n);
        h4Ef = ema(s.c, s.n, p.emaFast); h4Es = ema(s.c, s.n, p.emaSlow);
      }
    }

    function loadHtf(idx, s, lookbackSec) {
      if (!s) return;
      var barSec = TF_SEC[idx];
      for (var i = 0; i < s.n; i++) {
        var conf = s.t[i] + barSec;
        addLevel(s.h[i], s.t[i], conf, lookbackSec, idx, true);
        addLevel(s.l[i], s.t[i], conf, lookbackSec, idx, false);
      }
    }

    loadSwingTf(0, m15);
    loadSwingTf(1, h1s);
    loadSwingTf(2, h4s);
    if (p.useDaily) loadHtf(3, d1s, (p.dailyDays + 2) * 86400);
    if (p.useWeekly) loadHtf(4, w1s, 2 * 604800);
    var lvN = lvP.length;
    var act = new Int32Array(Math.max(lvN, 1)), actN = 0;

    function buildActive(tt) {
      actN = 0;
      for (var i = 0; i < lvN; i++) {
        if (lvC[i] > tt) continue;
        if (lvT[i] < tt - lvLb[i]) continue;
        act[actN++] = i;
      }
    }

    function levelWeight(i, tt) {
      var k = lvTf[i], w = TF_WEIGHT[k];
      if (k <= 2 && p.recencyHalfLife > 0) {
        var age = (tt - lvT[i]) / TF_SEC[k];
        w *= 0.5 + 0.5 * Math.pow(0.5, age / p.recencyHalfLife);
      }
      return w;
    }

    var tmpMask = 0, tmpHigh = false, tmpLow = false;
    function clusterInfo(L, zone, tt) {
      var st = 0; tmpMask = 0; tmpHigh = false; tmpLow = false;
      for (var a = 0; a < actN; a++) {
        var i = act[a];
        if (Math.abs(lvP[i] - L) > zone) continue;
        st += levelWeight(i, tt);
        tmpMask |= (1 << lvTf[i]);
        if (lvTf[i] <= 2) { if (lvHi[i]) tmpHigh = true; else tmpLow = true; }
      }
      return st;
    }

    function h4State(at) {
      var j = lastClosedIdx(h4T, h4N, TF_SEC[2], at);
      if (j < p.emaSlow) return 0;
      var cc = h4C[j], f = h4Ef[j], s = h4Es[j];
      if (cc > f && f > s) return 1;
      if (cc < f && f < s) return -1;
      return 0;
    }

    function h1State(at) {
      var j = lastClosedIdx(h1T, h1N, TF_SEC[1], at);
      if (j < 2 * p.emaFast) return 0;
      var above = h1C[j] > h1E[j], rising = h1E[j] > h1E[j - 3];
      if (above && rising) return 1;
      if (!above && !rising) return -1;
      return 0;
    }

    var tmpDi = 0;
    function h1AdxAt(at) {
      tmpDi = 0;
      var j = lastClosedIdx(h1T, h1N, TF_SEC[1], at);
      if (j < 2 * p.adxPeriod) return 0;
      tmpDi = h1Dip[j] > h1Dim[j] ? 1 : -1;
      return h1Adx[j];
    }

    // ---------------- indikator M15
    var atr = new Array(n).fill(0), atrAvg = new Array(n).fill(0), rsi = new Array(n).fill(50), volAvg = new Array(n).fill(0);
    (function () {
      var sumTr = 0, i;
      for (i = 1; i < n; i++) {
        var tr = Math.max(h[i] - l[i], Math.max(Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])));
        if (i <= p.atrPeriod) { sumTr += tr; if (i === p.atrPeriod) atr[i] = sumTr / p.atrPeriod; }
        else atr[i] = (atr[i - 1] * (p.atrPeriod - 1) + tr) / p.atrPeriod;
      }
      var ag = 0, al = 0;
      for (i = 1; i < n; i++) {
        var ch = c[i] - c[i - 1], gn = ch > 0 ? ch : 0, ls = ch < 0 ? -ch : 0;
        if (i <= p.rsiPeriod) {
          ag += gn; al += ls;
          if (i === p.rsiPeriod) { ag /= p.rsiPeriod; al /= p.rsiPeriod; rsi[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
        } else {
          ag = (ag * (p.rsiPeriod - 1) + gn) / p.rsiPeriod;
          al = (al * (p.rsiPeriod - 1) + ls) / p.rsiPeriod;
          rsi[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
        }
      }
      var sum = 0;
      for (i = 0; i < n; i++) { sum += atr[i]; if (i >= 100) sum -= atr[i - 100]; if (i >= 99) atrAvg[i] = sum / 100; }
      var vs = 0;
      for (i = 0; i < n; i++) { if (i >= 20) volAvg[i] = vs / 20; vs += v[i]; if (i >= 20) vs -= v[i - 20]; }
    })();

    function newsIndexFrom(tt) {
      var lo = tt - p.newsAfterMin * 60, a = 0, z = newsT.length - 1, idx = newsT.length;
      while (a <= z) { var m = (a + z) >>> 1; if (newsT[m] >= lo) { idx = m; z = m - 1; } else a = m + 1; }
      return idx;
    }
    function newsNearAt(tt, minutes) {
      if (!newsOk || newsT.length === 0 || tt < newsFrom) return false;
      var lo = tt - minutes * 60, a = 0, z = newsT.length - 1, idx = newsT.length;
      while (a <= z) { var m = (a + z) >>> 1; if (newsT[m] >= lo) { idx = m; z = m - 1; } else a = m + 1; }
      return idx < newsT.length && newsT[idx] <= tt + minutes * 60;
    }
    function newsBlocked(tt) {
      if (!p.useNews || !newsOk || newsT.length === 0 || tt < newsFrom) return false;
      var idx = newsIndexFrom(tt);
      return idx < newsT.length && newsT[idx] <= tt + p.newsBeforeMin * 60;
    }

    // ---------------- penilaian setup
    function findSetup(b, dir, tt) {
      var a0 = atr[b];
      if (a0 <= 0 || b < 2) return null;
      var rng = h[b] - l[b];
      if (rng <= 0) return null;
      var zone = p.zoneAtrMult * a0, closePos = (c[b] - l[b]) / rng;
      if (dir > 0 && closePos < 0.5) return null;
      if (dir < 0 && closePos > 0.5) return null;

      var bestSt = 0, bestL = 0, bestMask = 0, bestFlip = false, a, i;
      for (a = 0; a < actN; a++) {
        var L = lvP[act[a]], touch;
        if (dir > 0) touch = l[b] <= L + zone && l[b] >= L - p.maxPierceAtr * a0 && c[b] > L;
        else touch = h[b] >= L - zone && h[b] <= L + p.maxPierceAtr * a0 && c[b] < L;
        if (!touch) continue;
        var st = clusterInfo(L, zone, tt);
        if (st > bestSt) { bestSt = st; bestL = L; bestMask = tmpMask; bestFlip = tmpHigh && tmpLow; }
      }
      if (bestSt <= 0) return null;

      var s = {
        dir: dir, bar: b, time: t[b], level: bestL, strength: bestSt, tfMask: bestMask, flip: bestFlip,
        retest: false, broken: false, sweep: false, volSpike: false, divergence: false, counterTrend: false,
        roundNum: 0, pattern: 0, setup: 0, result: 0, hit1R: false
      };

      var seen = false, kmin = Math.max(0, b - p.holdBars), k;
      for (k = b - 1; k >= kmin; k--) {
        if (dir > 0) {
          if (c[k] > bestL + zone) seen = true;
          if (c[k] < bestL - zone) { if (seen) s.retest = true; else s.broken = true; break; }
        } else {
          if (c[k] < bestL - zone) seen = true;
          if (c[k] > bestL + zone) { if (seen) s.retest = true; else s.broken = true; break; }
        }
      }

      s.sweep = dir > 0 ? l[b] < bestL - zone : h[b] > bestL + zone;
      if (p.useRound) {
        if (p.roundMajor > 0 && Math.abs(bestL - Math.round(bestL / p.roundMajor) * p.roundMajor) <= zone) s.roundNum = 2;
        else if (p.roundMinor > 0 && Math.abs(bestL - Math.round(bestL / p.roundMinor) * p.roundMinor) <= zone) s.roundNum = 1;
      }

      var body = Math.abs(c[b] - o[b]);
      var wick = dir > 0 ? Math.min(o[b], c[b]) - l[b] : h[b] - Math.max(o[b], c[b]);
      var pos = dir > 0 ? closePos : 1 - closePos;
      var curUp = c[b] > o[b], curDn = c[b] < o[b], prevUp = c[b - 1] > o[b - 1], prevDn = c[b - 1] < o[b - 1];
      var prevMid = (o[b - 1] + c[b - 1]) / 2;
      s.pattern = 0; s.patPts = 3;
      if (wick / rng >= 0.55 && body / rng <= 0.35) { s.pattern = 4; s.patPts = 15; }
      else if (dir > 0 && prevDn && curUp && c[b] >= o[b - 1] && o[b] <= c[b - 1]) { s.pattern = 3; s.patPts = 13; }
      else if (dir < 0 && prevUp && curDn && c[b] <= o[b - 1] && o[b] >= c[b - 1]) { s.pattern = 3; s.patPts = 13; }
      else if (dir > 0 && prevDn && curUp && c[b] > prevMid) { s.pattern = 2; s.patPts = 10; }
      else if (dir < 0 && prevUp && curDn && c[b] < prevMid) { s.pattern = 2; s.patPts = 10; }
      else if (pos >= 0.66) { s.pattern = 1; s.patPts = 7; }

      s.volRatio = volAvg[b] > 0 ? v[b] / volAvg[b] : 1;
      var sv = 0;
      if (s.sweep) sv += 5;
      if (s.volRatio >= p.volSpike) { sv += 5; s.volSpike = true; }
      else if (s.volRatio >= 1.1) sv += 2;
      s.sweepVolPts = sv;

      s.zStrengthPts = Math.min(bestSt, p.strengthCap) / p.strengthCap * 25;
      var tc = bitCount(bestMask);
      s.zConfPts = tc >= 4 ? 12 : tc === 3 ? 9 : tc === 2 ? 6 : 0;
      var ex = 0;
      if (s.roundNum === 2) ex += 4; else if (s.roundNum === 1) ex += 2;
      if (s.retest) ex += 4; else if (s.flip) ex += 2;
      s.zExtraPts = Math.min(ex, 8);
      s.srPts = s.zStrengthPts + s.zConfPts + s.zExtraPts + s.patPts + s.sweepVolPts;

      s.h4State = h4State(tt);
      s.h1State = h1State(tt);
      var f4 = s.h4State === dir ? 1 : s.h4State === 0 ? 0.5 : 0;
      var f1 = s.h1State === dir ? 1 : s.h1State === 0 ? 0.5 : 0;
      s.trendPts = f4 * 6 + f1 * 4;
      s.counterTrend = s.h4State === -dir;

      var r = rsi[b];
      s.rsi = r;
      var mp = 0;
      if (dir > 0) { if (r <= 35) mp = 4; else if (r <= 45) mp = 3; else if (r <= 55) mp = 1; }
      else { if (r >= 65) mp = 4; else if (r >= 55) mp = 3; else if (r >= 45) mp = 1; }
      var k0 = Math.max(1, b - p.divLookback), k1 = b - 3;
      if (k1 > k0) {
        var kr = k0;
        for (k = k0; k <= k1; k++) {
          if (dir > 0 && l[k] < l[kr]) kr = k;
          if (dir < 0 && h[k] > h[kr]) kr = k;
        }
        if (dir > 0 && l[b] <= l[kr] + 0.2 * a0 && r >= rsi[kr] + p.divMinRsi) s.divergence = true;
        if (dir < 0 && h[b] >= h[kr] - 0.2 * a0 && r <= rsi[kr] - p.divMinRsi) s.divergence = true;
      }
      if (s.divergence) mp += 6;
      s.momPts = mp;

      s.adx = h1AdxAt(tt);
      if (s.adx < 20) s.regimePts = 5;
      else if (s.adx < p.adxTrend) s.regimePts = 3;
      else if (tmpDi === dir) s.regimePts = 5;
      else s.regimePts = 0;

      var entry = c[b];
      var sl = dir > 0 ? Math.min(bestL - zone, l[b]) - p.slBufferAtr * a0 : Math.max(bestL + zone, h[b]) + p.slBufferAtr * a0;
      var risk = dir > 0 ? entry - sl : sl - entry;
      if (risk <= 0) return null;
      s.entry = entry; s.sl = sl; s.risk = risk;
      s.tp1 = entry + dir * risk;
      s.tp = entry + dir * p.rr * risk;

      var nearest = -1;
      for (a = 0; a < actN; a++) {
        i = act[a];
        if (lvTf[i] < 1) continue;
        var d = dir > 0 ? lvP[i] - entry : entry - lvP[i];
        if (d > zone && (nearest < 0 || d < nearest)) nearest = d;
      }
      s.roomR = nearest < 0 ? 99 : nearest / risk;
      s.roomPts = s.roomR >= p.rr ? 5 : (s.roomR >= 1 ? 2 : 0);

      // varian SL untuk evaluasi adaptif: dasar, +0.3 ATR, +0.6 ATR (TP ikut menyesuaikan R)
      s.v = [];
      for (var vi = 0; vi < 3; vi++) {
        var bf = p.slBufferAtr + 0.3 * vi;
        var slv = dir > 0 ? Math.min(bestL - zone, l[b]) - bf * a0 : Math.max(bestL + zone, h[b]) + bf * a0;
        var rk = dir > 0 ? entry - slv : slv - entry;
        var rmv = nearest < 0 ? 99 : (rk > 0 ? nearest / rk : 0);
        s.v.push({ buf: bf, sl: slv, risk: rk, tp1: entry + dir * rk, tp: entry + dir * p.rr * rk, roomR: rmv,
          valid: rk > 0 && rk <= p.maxRiskAtr * a0 && (!p.requireRoom || rmv >= 1), sim: false, result: 0, hit1R: false, closeBar: Infinity });
      }

      // fitur kondisi pasar saat sinyal
      s.atrRatio = atrAvg[b] > 0 ? atr[b] / atrAvg[b] : 1;
      s.rangeAtr = atr[b - 1] > 0 ? rng / atr[b - 1] : 1;
      s.hour = new Date(t[b] * 1000).getUTCHours();
      s.newsNear = newsNearAt(tt, 60);
      // berapa kali zona ini sudah diuji dalam 2 hari terakhir (tidak termasuk sentuhan yang sedang berlangsung)
      var touchAt = function (kk) { return l[kk] <= bestL + zone && h[kk] >= bestL - zone; };
      var kt = b - 1, kmin2 = Math.max(0, b - 192), tests = 0, prevT = false;
      while (kt >= kmin2 && touchAt(kt)) kt--;
      for (; kt >= kmin2; kt--) { var tch = touchAt(kt); if (tch && !prevT) tests++; prevT = tch; }
      s.tests = tests;

      s.score = s.srPts + s.trendPts + s.momPts + s.regimePts + s.roomPts;
      s.setup = s.retest ? 1 : (s.sweep ? 2 : 0);
      return s;
    }

    function userFilterOk(s) {
      if (p.dirFilter && s.dir !== p.dirFilter) return false;
      if (p.trendFilter === 1 && s.h4State === -s.dir) return false;
      if (p.trendFilter === 2 && (s.h4State === -s.dir || s.h1State === -s.dir)) return false;
      if (p.trendFilter === 3 && s.h4State !== s.dir) return false;
      if ((p.setupMask & (1 << s.setup)) === 0) return false;
      if (s.pattern < p.minPattern) return false;
      if (bitCount(s.tfMask) < p.minTf) return false;
      if (p.maxTests > 0 && s.tests >= p.maxTests) return false;
      if (s.dir > 0 && s.rsi > p.rsiBuyMax) return false;
      if (s.dir < 0 && s.rsi < p.rsiSellMin) return false;
      if (p.adxMax > 0 && s.adx > p.adxMax) return false;
      if (p.dayMask !== 31) {
        var dow = new Date(t[s.bar] * 1000).getUTCDay(), di = dow === 0 ? 0 : dow === 6 ? 4 : dow - 1;   // Minggu malam ikut Senin
        if ((p.dayMask & (1 << di)) === 0) return false;
      }
      return true;
    }

    function checkGates(s, tt) {
      var b = s.bar;
      if (s.broken) return G.BROKEN;
      if (!sessionOk(p, t[b])) return G.SESSION;
      if (newsBlocked(tt)) return G.NEWS;
      if (p.maxSpread > 0 && spr[b] * point > p.maxSpread) return G.SPREAD;
      if (atr[b - 1] > 0 && (h[b] - l[b]) > p.maxCandleAtr * atr[b - 1]) return G.SPIKE;
      if (atrAvg[b] > 0) {
        var ratio = atr[b] / atrAvg[b];
        if (ratio < p.minAtrRatio || ratio > p.maxAtrRatio) return G.VOLAT;
      }
      if (s.risk > p.maxRiskAtr * atr[b]) return G.RISK;
      if (p.requireRoom && s.roomR < 1) return G.ROOM;
      if (s.srPts < p.minSRScore) return G.SRMIN;
      if (!userFilterOk(s)) return G.USER;
      return G.OK;
    }

    function candidate(b, dir, tt) {
      var s = findSetup(b, dir, tt);
      if (!s) return null;
      var g = checkGates(s, tt);
      if (g !== G.OK) { res.rej[g]++; return null; }
      return s.score >= p.statsMinScore ? s : null;
    }

    // jalur harga setelah sinyal: SL dicek lebih dulu di setiap candle (konservatif).
    // Bila beAtR > 0: setelah harga mencapai profit beAtR × risiko, SL dipindah ke harga masuk mulai candle berikutnya.
    function simPath(dir, bar, entry, sl, tp1, tp, o) {
      o.result = 0; o.hit1R = false; o.closeBar = Infinity; o.r = 0;
      var risk = dir > 0 ? entry - sl : sl - entry, cur = sl, be = false;
      var beOn = p.beAtR > 0, beLvl = entry + dir * p.beAtR * risk;
      var end = Math.min(bar + p.maxForwardBars, lc);
      for (var k = bar + 1; k <= end; k++) {
        if (dir > 0) {
          if (l[k] <= cur) { o.result = be ? 3 : -1; o.r = be ? 0 : -1; o.closeBar = k; return o; }
          if (h[k] >= tp1) o.hit1R = true;
          if (h[k] >= tp) { o.result = 1; o.r = (tp - entry) / risk; o.closeBar = k; return o; }
          if (beOn && !be && h[k] >= beLvl) { be = true; cur = entry; }
        } else {
          if (h[k] >= cur) { o.result = be ? 3 : -1; o.r = be ? 0 : -1; o.closeBar = k; return o; }
          if (l[k] <= tp1) o.hit1R = true;
          if (l[k] <= tp) { o.result = 1; o.r = (entry - tp) / risk; o.closeBar = k; return o; }
          if (beOn && !be && l[k] <= beLvl) { be = true; cur = entry; }
        }
      }
      o.r = risk > 0 && end >= 0 ? dir * (c[end] - entry) / risk : 0;   // nilai di harga penutupan terakhir
      if (bar + p.maxForwardBars <= lc) { o.result = 2; o.closeBar = end; }
      return o;
    }

    function simulate(s) { simPath(s.dir, s.bar, s.entry, s.sl, s.tp1, s.tp, s); }

    function addStat(st, s) {
      if (s.result === 1) st.win++;
      else if (s.result === -1) st.loss++;
      else if (s.result === 2) st.expired++;
      else if (s.result === 3) st.be++;
      else st.open++;
      if (s.result !== 0 && s.hit1R) st.hit1r++;
    }

    function gateNoVariant(s, tt) {
      var b = s.bar;
      if (s.broken) return G.BROKEN;
      if (!sessionOk(p, t[b])) return G.SESSION;
      if (newsBlocked(tt)) return G.NEWS;
      if (p.maxSpread > 0 && spr[b] * point > p.maxSpread) return G.SPREAD;
      if (atr[b - 1] > 0 && (h[b] - l[b]) > p.maxCandleAtr * atr[b - 1]) return G.SPIKE;
      if (atrAvg[b] > 0) {
        var ratio = atr[b] / atrAvg[b];
        if (ratio < p.minAtrRatio || ratio > p.maxAtrRatio) return G.VOLAT;
      }
      if (s.srPts < p.minSRScore) return G.SRMIN;
      if (!userFilterOk(s)) return G.USER;
      return G.OK;
    }

    function simulateV(s, vi) {
      var v = s.v[vi];
      if (v.sim) return v;
      v.sim = true; v.result = 0; v.hit1R = false; v.closeBar = Infinity; v.r = 0;
      if (!v.valid) return v;
      return simPath(s.dir, s.bar, s.entry, v.sl, v.tp1, v.tp, v);
    }

    // ---------------- tahap 1: kumpulkan setup di setiap candle
    var bars = [], eligible = [], b, tt;
    for (b = start; b <= lc; b++) {
      tt = t[b] + TF_SEC[0];
      buildActive(tt);
      var e = { buy: findSetup(b, 1, tt), sell: findSetup(b, -1, tt), gBuy: 0, gSell: 0, nvBuy: 0, nvSell: 0 };
      [['buy', 'gBuy', 'nvBuy'], ['sell', 'gSell', 'nvSell']].forEach(function (k) {
        var sg = e[k[0]];
        if (!sg) return;
        sg.required = p.minScore + (sg.counterTrend ? p.counterTrendExtra : 0);
        e[k[1]] = checkGates(sg, tt);
        e[k[2]] = gateNoVariant(sg, tt);
        if (e[k[2]] === G.OK && sg.score >= sg.required) eligible.push(sg);
      });
      bars.push(e);
    }

    // ---------------- tahap 2: jalur dasar (aturan tetap)
    var lastBuy = -1000000, lastSell = -1000000;
    for (b = start; b <= lc; b++) {
      var eb = bars[b - start], sb = null, ss = null;
      if (b - lastBuy > p.cooldownBars && eb.buy) {
        if (eb.gBuy !== G.OK) res.rej[eb.gBuy]++;
        else if (eb.buy.score >= p.statsMinScore) sb = eb.buy;
      }
      if (b - lastSell > p.cooldownBars && eb.sell) {
        if (eb.gSell !== G.OK) res.rej[eb.gSell]++;
        else if (eb.sell.score >= p.statsMinScore) ss = eb.sell;
      }
      if (sb && ss) { if (sb.score >= ss.score) ss = null; else sb = null; }
      var s = sb || ss;
      if (!s) continue;
      if (s.dir > 0) lastBuy = b; else lastSell = b;
      simulate(s);
      res.candCount++;
      var bk = bucket(s.score);
      addStat(res.all[bk], s);
      addStat(s.dir > 0 ? res.buy[bk] : res.sell[bk], s);
      if (s.score >= s.required) {
        res.sigCount++;
        res.signals.push(s);
        res.last = s;
      }
    }

    // ---------------- tahap 3: mode adaptif (evaluasi diri saat SL beruntun)
    if (p.adaptive) res.adaptive = runAdaptive();

    function sessionBucket(hr) { return hr < 7 ? 0 : hr < 12 ? 1 : hr < 17 ? 2 : 3; }
    function catKey(r, dim) {
      if (dim === 'h4') return r.dir + '|' + r.h4State;
      if (dim === 'h1') return r.dir + '|' + r.h1State;
      if (dim === 'setup') return 'x|' + r.setup;
      if (dim === 'sesi') return 'x|' + sessionBucket(r.hour);
      return 'x|' + (r.tests === 0 ? 0 : r.tests <= 2 ? 1 : 2);
    }
    function catText(dim, key) {
      var pr = key.split('|'), a1 = +pr[0], a2 = +pr[1];
      var arah = a1 > 0 ? 'BELI' : 'JUAL';
      if (dim === 'h4') return arah + ' saat tren H4 ' + stateName(a2);
      if (dim === 'h1') return arah + ' saat tren H1 ' + stateName(a2);
      if (dim === 'setup') return 'setup ' + setupName(a2);
      if (dim === 'sesi') return 'sinyal di sesi ' + ['Asia (00–07 UTC)', 'London (07–12 UTC)', 'New York (12–17 UTC)', 'sore (17–24 UTC)'][a2];
      return ['zona yang baru pertama diuji', 'zona yang sudah diuji 1–2 kali', 'zona yang sudah diuji 3 kali atau lebih'][a2];
    }
    function comboPass(s, c) {
      if (s.score < s.required + c.boost) return false;
      if (c.trend >= 1 && s.h1State === -s.dir) return false;
      if (c.trend >= 2 && s.h4State === -s.dir) return false;
      if (c.tests === 1 && s.tests >= 3) return false;
      return true;
    }
    function comboText(c) {
      var parts = [];
      if (c.boost) parts.push('skor minimum +' + c.boost);
      if (c.trend === 1) parts.push('wajib tidak melawan tren H1');
      if (c.trend === 2) parts.push('wajib tidak melawan tren H1 dan H4');
      if (c.sl) parts.push('SL diperlebar ' + (0.3 * c.sl).toFixed(1) + ' ATR');
      if (c.tests) parts.push('lewati zona yang sudah diuji 3 kali atau lebih');
      return parts.length ? parts.join(', ') : 'pengaturan dasar';
    }
    function sameCombo(a, c) { return a.boost === c.boost && a.trend === c.trend && a.sl === c.sl && a.tests === c.tests; }
    function fmtE(x) { return (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2) + 'R'; }
    function binomTail(m, k, q) {
      var tot = 0;
      for (var j = k; j <= m; j++) {
        var cmb = 1;
        for (var x = 0; x < j; x++) cmb = cmb * (m - x) / (x + 1);
        tot += cmb * Math.pow(q, j) * Math.pow(1 - q, m - j);
      }
      return tot;
    }

    function runAdaptive() {
      var BASE = { boost: 0, trend: 0, sl: 0, tests: 0 };
      var COMBOS = [];
      [0, 5, 10].forEach(function (bo) { [0, 1, 2].forEach(function (tr) { [0, 1, 2].forEach(function (sl) { [0, 1].forEach(function (te) {
        COMBOS.push({ boost: bo, trend: tr, sl: sl, tests: te });
      }); }); }); });
      var pol = BASE, blocks = [], pauseUntil = -1, pauseCalm = false;
      var pending = [], known = [], sigs = [], journal = [];
      var rej = { jeda: 0, pola: 0, aturan: 0 };
      var baseSigs = res.signals, bi = 0;
      var lastEval = -1000000, lastReview = -1000000;

      function log(bb, type, text, action) { journal.push({ bar: bb, time: t[bb] + TF_SEC[0], type: type, text: text, action: action }); }

      function comboStats(c, from, to, now) {
        var w = 0, lo = 0, be = 0;
        for (var q = 0; q < baseSigs.length; q++) {
          var es = baseSigs[q];
          if (es.bar < from || es.bar >= to) continue;
          if (!comboPass(es, c)) continue;
          var v = simulateV(es, c.sl);
          if (!v.valid || v.closeBar > now) continue;
          if (v.result === 1) w++; else if (v.result === -1) lo++; else if (v.result === 3) be++;
        }
        var nn = w + lo + be;
        return { n: nn, w: w, l: lo, e: nn ? (w * p.rr - lo) / nn : 0 };
      }

      function closedSorted() {
        return known.filter(function (r) { return r.result === 1 || r.result === -1 || r.result === 3; })
          .sort(function (x, y) { return x.closeBar - y.closeBar || x.bar - y.bar; });
      }

      function triggered() {
        var cl = closedSorted();
        if (cl.length < 6) return false;
        var last6 = cl.slice(-6), nl = last6.filter(function (r) { return r.result === -1; }).length;
        var last3 = cl.slice(-3).every(function (r) { return r.result === -1; });
        return nl >= 4 || last3;
      }

      function evaluate(bb) {
        var cl = closedSorted(), last6 = cl.slice(-6);
        var losses = last6.filter(function (r) { return r.result === -1; }), nL = losses.length;
        var head = 'SL beruntun: kalah ' + nL + ' dari ' + last6.length + ' sinyal terakhir. ';

        // 1) anomali?
        var an = 0, why = { vol: 0, news: 0, spike: 0, stop: 0 };
        losses.forEach(function (r) {
          var isA = false;
          if (r.atrRatio >= 1.8) { why.vol++; isA = true; }
          if (r.newsNear) { why.news++; isA = true; }
          if (r.rangeAtr >= 2.2) { why.spike++; isA = true; }
          var cb = r.closeBar;
          if (cb <= lc && atr[cb - 1] > 0 && (h[cb] - l[cb]) >= 2.5 * atr[cb - 1]) { why.stop++; isA = true; }
          if (isA) an++;
        });
        if (nL > 0 && an / nL >= 0.6) {
          var ws = [];
          if (why.vol) ws.push(why.vol + ' saat volatilitas di atas 1,8× normal');
          if (why.news) ws.push(why.news + ' dekat jadwal berita');
          if (why.spike) ws.push(why.spike + ' dari candle lonjakan');
          if (why.stop) ws.push(why.stop + ' tersapu candle yang sangat panjang');
          pauseUntil = bb + 8; pauseCalm = true;
          log(bb, 'ANOMALI', head + an + ' dari ' + nL + ' kekalahan terjadi dalam kondisi tidak normal (' + ws.join(', ') + ').',
            'Sinyal dijeda minimal 2 jam sampai volatilitas kembali di bawah 1,4× normal. Parameter tidak diubah.');
          return;
        }

        // 2) pola berulang?
        var win = cl.filter(function (r) { return r.bar >= bb - 2000; }), best = null;
        var p0 = Math.max(0.2, win.length ? win.filter(function (r) { return r.result === 1; }).length / win.length : 1 / (1 + p.rr));
        ['h4', 'h1', 'setup', 'sesi', 'zona'].forEach(function (dim) {
          var groups = {};
          win.forEach(function (r) {
            var k = catKey(r, dim), gg = groups[k] || (groups[k] = { n: 0, w: 0, l: 0 });
            gg.n++; if (r.result === 1) gg.w++; else if (r.result === -1) gg.l++;
          });
          Object.keys(groups).forEach(function (k) {
            var gg = groups[k];
            if (gg.n < 8) return;
            var wr = gg.w / gg.n, ex = (gg.w * p.rr - gg.l) / gg.n;
            if (wr > 0.2 || ex > -0.4) return;
            // peluang hasil seburuk ini terjadi kebetulan bila sebenarnya sama dengan rata-rata
            if (1 - binomTail(gg.n, gg.w + 1, p0) >= 0.02) return;
            var share = losses.filter(function (r) { return catKey(r, dim) === k; }).length / Math.max(1, nL);
            if (share < 0.5) return;
            if (blocks.some(function (bl) { return bl.dim === dim && bl.key === k && bl.until >= bb; })) return;
            if (!best || ex < best.ex) best = { dim: dim, key: k, n: gg.n, w: gg.w, l: gg.l, ex: ex };
          });
        });
        if (best) {
          blocks.push({ dim: best.dim, key: best.key, until: bb + 192 });
          log(bb, 'POLA', head + 'Ditemukan pola berulang: ' + catText(best.dim, best.key) + ' kalah ' + best.l + ' dari ' + best.n +
            ' kali dalam ±3 minggu terakhir (ekspektansi ' + fmtE(best.ex) + '). Peluang ini hanya kebetulan kurang dari 2%.',
            'Jenis sinyal "' + catText(best.dim, best.key) + '" tidak dimunculkan selama 2 hari, lalu dinilai ulang.');
          return;
        }

        // 3) perlu penyesuaian kecil?
        var W = 1200, cur = comboStats(pol, bb - W, bb + 1, bb), cur0 = comboStats(pol, bb - 2 * W, bb - W, bb), tw = null;
        if (cur.n >= 5) {
          COMBOS.forEach(function (c) {
            if (sameCombo(c, pol)) return;
            var s1 = comboStats(c, bb - W, bb + 1, bb);
            if (s1.n < 10 || s1.e < 0.1 || s1.e - cur.e < 0.3) return;
            var s0 = comboStats(c, bb - 2 * W, bb - W, bb);
            if (s0.n >= 5 && cur0.n >= 5 && s0.e < cur0.e - 0.1) return;
            var strict = c.boost / 5 + c.trend + c.sl + c.tests;
            if (!tw || s1.e > tw.s1.e + 1e-9 || (Math.abs(s1.e - tw.s1.e) < 1e-9 && strict < tw.strict)) tw = { c: c, s1: s1, s0: s0, strict: strict };
          });
        }
        if (tw) {
          log(bb, 'PENYESUAIAN', head + 'Tidak ada anomali atau pola tunggal. Diuji ' + COMBOS.length + ' variasi parameter pada ±12 hari terakhir: ' +
            comboText(tw.c) + ' memberi ekspektansi ' + fmtE(tw.s1.e) + ' (n=' + tw.s1.n + ') dibanding ' + fmtE(cur.e) + ' (n=' + cur.n + ') dengan pengaturan sekarang, dan tidak memburuk di ±12 hari sebelumnya.',
            'Dipakai mulai sekarang: ' + comboText(tw.c) + '. Aturan utama Anda tetap berlaku.');
          pol = tw.c;
          return;
        }

        // 4) masih wajar
        var pw = cl.length >= 10 ? cl.filter(function (r) { return r.result === 1; }).length / cl.length : 1 / (1 + p.rr);
        var pr = binomTail(last6.length, nL, 1 - pw);
        log(bb, 'WAJAR', head + 'Tidak ditemukan anomali, pola berulang, atau penyesuaian yang terbukti lebih baik. Dengan tingkat menang ' +
          Math.round(pw * 100) + '%, kalah ' + nL + ' dari ' + last6.length + ' masih bisa terjadi secara kebetulan (peluang ' + Math.round(pr * 100) + '%).',
          'Tidak ada perubahan.');
      }

      function review(bb) {
        var W = 1200, sb1 = comboStats(BASE, bb - W, bb + 1, bb), sc1 = comboStats(pol, bb - W, bb + 1, bb);
        if (sb1.n >= 8 && (sc1.n < 5 || sb1.e >= sc1.e - 0.05)) {
          log(bb, 'NORMAL', 'Peninjauan berkala: pengaturan dasar sekarang sama baiknya (' + fmtE(sb1.e) + ', n=' + sb1.n + ') dengan penyesuaian (' +
            fmtE(sc1.e) + ', n=' + sc1.n + ').', 'Kembali ke pengaturan dasar.');
          pol = BASE;
        }
      }

      for (var bb = start; bb <= lc; bb++) {
        // hasil sinyal yang selesai sampai candle ini
        var newLoss = false;
        for (var pi = pending.length - 1; pi >= 0; pi--) {
          if (pending[pi].closeBar <= bb) {
            if (pending[pi].result === -1) newLoss = true;
            known.push(pending[pi]); pending.splice(pi, 1);
          }
        }
        if (pauseCalm && bb > pauseUntil && atrAvg[bb] > 0 && atr[bb] / atrAvg[bb] <= 1.4) {
          pauseCalm = false;
          log(bb, 'NORMAL', 'Volatilitas sudah kembali ' + (atr[bb] / atrAvg[bb]).toFixed(1) + '× normal.', 'Jeda selesai, sinyal kembali dimunculkan.');
        }
        if (newLoss && bb - lastEval >= 16 && triggered()) { evaluate(bb); lastEval = bb; }
        else if (!sameCombo(pol, BASE) && bb - lastEval >= 192 && bb - lastReview >= 192) { review(bb); lastReview = bb; }

        // sinyal jalur dasar di candle ini (jika ada) disaring dengan kebijakan saat ini
        while (bi < baseSigs.length && baseSigs[bi].bar < bb) bi++;
        if (bi >= baseSigs.length || baseSigs[bi].bar !== bb) continue;
        var cs = baseSigs[bi];
        if (bb <= pauseUntil || pauseCalm) { rej.jeda++; continue; }
        var blocked = false;
        for (var q = 0; q < blocks.length; q++) {
          if (blocks[q].until >= bb && catKey(cs, blocks[q].dim) === blocks[q].key) { blocked = true; break; }
        }
        if (blocked) { rej.pola++; continue; }
        if (!comboPass(cs, pol) || !cs.v[pol.sl].valid) { rej.aturan++; continue; }
        var v = simulateV(cs, pol.sl);
        var a = Object.assign({}, cs, { sl: v.sl, risk: v.risk, tp1: v.tp1, tp: v.tp, roomR: v.roomR, result: v.result, hit1R: v.hit1R,
          closeBar: v.closeBar, r: v.r, slBuf: v.buf, policy: comboText(pol), adaptive: true });
        sigs.push(a); pending.push(a);
      }

      var st = newStat(), base = newStat();
      sigs.forEach(function (x) { addStat(st, x); });
      res.signals.forEach(function (x) { addStat(base, x); });
      var lastA = sigs.length ? sigs[sigs.length - 1] : null;
      var activeBlocks = blocks.filter(function (bl) { return bl.until >= lc; }).map(function (bl) {
        return { text: catText(bl.dim, bl.key), until: t[bl.until] ? t[bl.until] : (t[lc] + (bl.until - lc) * TF_SEC[0]) };
      });
      return {
        enabled: true, signals: sigs, last: lastA, lastIsNew: !!lastA && lastA.bar === lc, stats: st, base: base,
        journal: journal, policy: pol, policyText: comboText(pol), isBase: sameCombo(pol, BASE),
        paused: lc <= pauseUntil || pauseCalm, blocks: activeBlocks, rej: rej
      };
    }

    // ---------------- kondisi saat ini
    var tnow = t[lc] + TF_SEC[0];
    buildActive(tnow);
    var zoneNow = p.zoneAtrMult * atr[lc];
    var idxs = [];
    for (var ai = 0; ai < actN; ai++) idxs.push(act[ai]);
    idxs.sort(function (x, y) { return lvP[x] - lvP[y]; });
    var zi = 0;
    while (zi < idxs.length) {
      var sw = 0, spw = 0, p0 = lvP[idxs[zi]], mask = 0, j = zi;
      while (j < idxs.length && lvP[idxs[j]] - p0 <= 2 * zoneNow) {
        var w = levelWeight(idxs[j], tnow);
        spw += lvP[idxs[j]] * w; sw += w; mask |= (1 << lvTf[idxs[j]]); j++;
      }
      res.zones.push({ price: sw > 0 ? spw / sw : p0, strength: sw, mask: mask });
      zi = j;
    }
    res.zoneHalf = zoneNow;
    res.price = c[n - 1];
    for (var q = 0; q < res.zones.length; q++) {
      var z = res.zones[q];
      if (z.strength < 3) continue;
      if (z.price < res.price && (!res.support || z.price > res.support.price)) res.support = z;
      if (z.price > res.price && (!res.resistance || z.price < res.resistance.price)) res.resistance = z;
    }
    res.h4State = h4State(tnow);
    res.h1State = h1State(tnow);
    res.adx = h1AdxAt(tnow);
    res.rsi = rsi[lc];
    res.atr = atr[lc];
    res.atrRatio = atrAvg[lc] > 0 ? atr[lc] / atrAvg[lc] : 0;
    res.lastClosed = lc;
    res.lastClosedTime = t[lc];
    res.startBar = start;
    res.sessionOkNow = sessionOk(p, nowBroker);
    res.newsBlockedNow = newsBlocked(nowBroker);
    if (newsOk) {
      var ni = newsIndexFrom(nowBroker);
      if (ni < newsT.length) { res.nextNewsTime = newsT[ni]; res.nextNewsName = newsName[ni] || 'Berita'; }
    }
    res.lastIsNew = !!res.last && res.last.bar === lc;
    res.ok = true;
    return res;
  };

  var api = {
    Engine: Engine, defaultParams: defaultParams, emptySeries: emptySeries, maskStr: maskStr, bucket: bucket,
    wilsonLow: wilsonLow, stateName: stateName, patternName: patternName, setupName: setupName, resultName: resultName,
    probInfo: probInfo, sessionOk: sessionOk, TF_NAME: TF_NAME, TF_SEC: TF_SEC, G: G, GATE_NAME: GATE_NAME, BUCKET_NAME: BUCKET_NAME
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SREngine = api;
})(this);
