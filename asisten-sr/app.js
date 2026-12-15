/* Asisten S/R - halaman web. Data: Twelve Data (gratis). Analisis: engine.js. */
(function () {
  'use strict';
  var E = window.SREngine;
  var TD = 'https://api.twelvedata.com/time_series';
  var NEWS_FEED = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
  var TF_API = ['15min', '1h', '4h', '1day', '1week'];
  var LS_CFG = 'asr.cfg.v1', LS_DATA = 'asr.data.v1', LS_NOTI = 'asr.lastNotified.v1', LS_NEWS = 'asr.news.v1';

  function $(id) { return document.getElementById(id); }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* penyimpanan penuh atau dimatikan */ } }
  function load(k, d) { try { var s = localStorage.getItem(k); return s ? JSON.parse(s) : d; } catch (e) { return d; } }

  var DEF = { key: '', sym: 'XAU/USD', off: 0, min: 70, strong: 80, minSR: 40, rr: 2, s1: 8, s2: 21, sess: true, news: true,
    newsMan: '', hist: 3000, onlyStrong: false, vib: true, wake: false, bars: 96, adapt: true };
  var cfg = Object.assign({}, DEF, load(LS_CFG, {}));

  var series = [null, null, null, null, null];
  var dataKey = '';
  var result = null, resultParams = null, view = null;
  var busy = false, timer = null, nextAt = 0, lastOkMs = 0, lastError = '';
  var audioCtx = null, wakeLock = null;
  var news = load(LS_NEWS, null);

  // ------------------------------------------------------------------ format
  function px(v) { return (v + (+cfg.off || 0)).toFixed(2); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(sec) { var d = new Date(sec * 1000); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fmtDayTime(sec) { var d = new Date(sec * 1000); return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + ' ' + fmtTime(sec); }
  function sigLabel(s, p) { return (s.dir > 0 ? 'BELI' : 'JUAL') + (s.score >= p.strongScore ? ' KUAT' : ''); }
  function isActive(vw, r) { return !!vw.last && vw.last.result === 0 && r.lastClosed - vw.last.bar <= 1; }
  function el(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function setStatus(kind, text) {
    $('dot').className = 'dot ' + kind;
    $('status').textContent = text;
  }

  // ------------------------------------------------------------------ parameter
  function params() {
    var p = E.defaultParams();
    p.minScore = cfg.min; p.strongScore = cfg.strong; p.minSRScore = cfg.minSR; p.rr = cfg.rr;
    p.sessionStart = cfg.s1; p.sessionEnd = cfg.s2; p.useSession = cfg.sess;
    p.historyBars = cfg.hist; p.maxSpread = 0;   // spread tidak tersedia dari sumber data
    p.adaptive = !!cfg.adapt;
    return p;
  }

  function fullCount(p) {
    var m15 = p.historyBars + 600;
    var h1 = Math.floor(m15 / 4) + p.levelLookback + 3 * p.emaFast + 3 * p.adxPeriod + 60;
    var h4 = Math.floor(m15 / 16) + p.levelLookback + 3 * p.emaSlow + 60;
    var d1 = Math.floor(m15 / 96) + p.dailyDays + 15;
    return [m15, h1, h4, d1, 10].map(function (x) { return Math.min(x, 5000); });
  }

  // ------------------------------------------------------------------ data Twelve Data
  function parseUtc(s) {
    var iso = s.length <= 10 ? s + 'T00:00:00Z' : s.replace(' ', 'T') + 'Z';
    return Math.floor(Date.parse(iso) / 1000);
  }

  function fromRows(rows) {
    var s = E.emptySeries(), last = null;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r[0] === last) {
        var k = s.n - 1;
        s.o[k] = r[1]; s.h[k] = r[2]; s.l[k] = r[3]; s.c[k] = r[4]; s.v[k] = r[5];
        continue;
      }
      s.tu.push(r[0]); s.t.push(r[0]); s.o.push(r[1]); s.h.push(r[2]); s.l.push(r[3]); s.c.push(r[4]); s.v.push(r[5]); s.spr.push(0);
      s.n++; last = r[0];
    }
    return s;
  }

  function toRows(s) {
    var rows = [];
    for (var i = 0; i < s.n; i++) rows.push([s.t[i], s.o[i], s.h[i], s.l[i], s.c[i], s.v[i]]);
    return rows;
  }

  function merge(a, b, keep) {
    var m = new Map();
    toRows(a).forEach(function (r) { m.set(r[0], r); });
    toRows(b).forEach(function (r) { m.set(r[0], r); });
    var rows = Array.from(m.values()).sort(function (x, y) { return x[0] - y[0]; });
    if (rows.length > keep) rows = rows.slice(rows.length - keep);
    return fromRows(rows);
  }

  function fetchSeries(tf, size) {
    var url = TD + '?symbol=' + encodeURIComponent(cfg.sym) + '&interval=' + TF_API[tf] + '&outputsize=' + size +
      '&timezone=UTC&apikey=' + encodeURIComponent(cfg.key);
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { throw new Error('Jawaban Twelve Data tidak terbaca (HTTP ' + r.status + ').'); });
    }).then(function (j) {
      if (!j || j.status === 'error' || !Array.isArray(j.values)) {
        var code = j && j.code, msg = (j && j.message) || 'Gagal mengambil data.';
        if (code === 401) msg = 'API key salah atau belum aktif. Cek lagi di menu API Keys Twelve Data.';
        else if (code === 429) msg = 'Batas permintaan Twelve Data tercapai. Tunggu 1 menit, atau besok bila jatah harian habis.';
        else if (code === 400 || code === 404) msg = 'Simbol "' + cfg.sym + '" tidak tersedia: ' + msg;
        var err = new Error(msg); err.api = true; throw err;
      }
      var rows = [];
      for (var i = 0; i < j.values.length; i++) {
        var x = j.values[i], t = parseUtc(String(x.datetime));
        var o = +x.open, h = +x.high, l = +x.low, c = +x.close, v = x.volume != null ? +x.volume : 0;
        if (!isFinite(t) || !(h > 0) || !(l > 0) || !isFinite(o) || !isFinite(c)) continue;
        rows.push([t, o, h, l, c, isFinite(v) ? v : 0]);
      }
      rows.sort(function (a, b) { return a[0] - b[0]; });
      return fromRows(rows);
    });
  }

  function saveCache() {
    if (!series[0]) return;
    save(LS_DATA, { key: dataKey, at: Date.now(), rows: series.map(function (s) { return s ? toRows(s) : null; }) });
  }

  function loadCache() {
    var c = load(LS_DATA, null);
    if (!c || c.key !== cfg.sym + '|' + cfg.hist || !Array.isArray(c.rows) || Date.now() - c.at > 5 * 86400000) return;
    series = c.rows.map(function (r) { return r ? fromRows(r) : null; });
    dataKey = c.key;
  }

  // ------------------------------------------------------------------ berita
  function parseManual(str) {
    var out = [];
    String(str || '').split(',').forEach(function (part) {
      var m = part.trim().match(/^(\d{1,2})[:.](\d{2})$/);
      if (m) { var hh = +m[1], mm = +m[2]; if (hh < 24 && mm < 60) out.push(hh * 60 + mm); }
    });
    return out;
  }

  function refreshNews() {
    if (!cfg.news) return Promise.resolve();
    var age = news ? Date.now() - news.at : Infinity;
    if (news && news.ok && age < 6 * 3600000) return Promise.resolve();
    if (news && !news.ok && age < 1800000) return Promise.resolve();
    return fetch(NEWS_FEED, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (arr) {
      var list = [], minT = Infinity;
      arr.forEach(function (e) {
        var t = Math.floor(Date.parse(e.date) / 1000);
        if (!isFinite(t)) return;
        if (t < minT) minT = t;
        if (String(e.country).toUpperCase() === 'USD' && String(e.impact) === 'High') list.push([t, String(e.title || 'Berita')]);
      });
      list.sort(function (a, b) { return a[0] - b[0]; });
      news = { at: Date.now(), ok: true, times: list.map(function (x) { return x[0]; }), names: list.map(function (x) { return x[1]; }), from: minT - 86400 };
      save(LS_NEWS, news);
    }).catch(function () {
      news = { at: Date.now(), ok: false };
      save(LS_NEWS, news);
    });
  }

  function newsList(nowS) {
    var times = [], names = [], from = Infinity, auto = false, manual = false;
    if (cfg.news && news && news.ok) {
      for (var i = 0; i < news.times.length; i++) { times.push(news.times[i]); names.push(news.names[i]); }
      from = news.from; auto = true;
    }
    var man = parseManual(cfg.newsMan);
    if (man.length) {
      var day0 = Math.floor(nowS / 86400) * 86400;
      man.forEach(function (m) { times.push(day0 + m * 60); names.push('Berita (manual) ' + pad2(Math.floor(m / 60)) + ':' + pad2(m % 60) + ' UTC'); });
      from = Math.min(from, day0); manual = true;
    }
    var idx = times.map(function (_, k) { return k; }).sort(function (a, b) { return times[a] - times[b]; });
    return { times: idx.map(function (k) { return times[k]; }), names: idx.map(function (k) { return names[k]; }),
      from: from === Infinity ? 0 : from, available: auto || manual, auto: auto, manual: manual };
  }

  // ------------------------------------------------------------------ pembaruan
  function update(force) {
    if (busy) return;
    if (!cfg.key) {
      setStatus('wait', 'Isi API key di Pengaturan');
      $('settings').open = true;
      scheduleNext();
      return;
    }
    busy = true;
    var p = params(), full = fullCount(p), key = cfg.sym + '|' + cfg.hist;
    if (key !== dataKey) { series = [null, null, null, null, null]; dataKey = key; }
    var nowS = Math.floor(Date.now() / 1000);

    var chain = Promise.resolve();
    [0, 1, 2, 3, 4].forEach(function (tf) {
      chain = chain.then(function () {
        var cur = series[tf];
        if (!cur || cur.n < 20) {
          setStatus('wait', 'Mengambil data ' + E.TF_NAME[tf] + ' (' + (tf + 1) + '/5)…');
          return fetchSeries(tf, full[tf]).then(function (s) {
            if (s.n === 0) throw new Error('Data ' + E.TF_NAME[tf] + ' kosong untuk ' + cfg.sym + '.');
            series[tf] = s;
          });
        }
        var lastT = cur.t[cur.n - 1];
        if ((force && tf === 0) || nowS >= lastT + E.TF_SEC[tf]) {
          var need = Math.ceil((nowS - lastT) / E.TF_SEC[tf]) + 3;
          var size = Math.min(5000, Math.max(tf <= 2 ? 30 : 5, need));
          if (need > 4000) size = full[tf];
          return fetchSeries(tf, size).then(function (s) { series[tf] = merge(cur, s, full[tf] + 200); });
        }
      });
    });

    chain.then(function () {
      saveCache();
      return refreshNews();
    }).then(function () {
      compute();
      lastOkMs = Date.now();
      lastError = '';
    }).catch(function (e) {
      var msg = e && e.message ? e.message : String(e);
      if (!(e && e.api) && (e instanceof TypeError)) {
        msg = 'Tidak bisa terhubung ke Twelve Data. Cek internet. Jika tetap gagal, browser memblokir akses data dari halaman ini.';
      }
      lastError = msg;
      setStatus('bad', msg);
      if (result) render();
    }).then(function () {
      busy = false;
      scheduleNext();
    });
  }

  function compute() {
    var p = params();
    var nowS = Math.floor(Date.now() / 1000);
    var nw = newsList(nowS);
    p.useNews = nw.available;
    var t0 = performance.now();
    var r = new E.Engine(p).run(series[0], series[1], series[2], series[3], series[4], 0.01, nowS, nw.times, nw.names, nw.from, nw.available);
    var ms = Math.round(performance.now() - t0);
    if (!r.ok) throw new Error(r.error);
    r.news = nw;
    result = r; resultParams = p;
    view = (p.adaptive && r.adaptive) ? { adaptive: true, signals: r.adaptive.signals, last: r.adaptive.last, lastIsNew: r.adaptive.lastIsNew }
                                      : { adaptive: false, signals: r.signals, last: r.last, lastIsNew: r.lastIsNew };
    setStatus('ok', 'Diperbarui ' + fmtTime(nowS) + ' · dihitung ' + ms + ' ms');
    handleAlert(r, p);
    render();
  }

  function scheduleNext() {
    clearTimeout(timer);
    var now = Date.now();
    nextAt = (Math.floor(now / 900000) + 1) * 900000 + 20000;   // 20 detik setelah candle M15 selesai
    timer = setTimeout(function () { update(false); }, nextAt - now);
    tick();
  }

  // ------------------------------------------------------------------ peringatan
  function beep() {
    if (!audioCtx) return;
    try {
      var t = audioCtx.currentTime;
      [[0, 784], [0.26, 1046], [0.52, 1318]].forEach(function (n) {
        var osc = audioCtx.createOscillator(), g = audioCtx.createGain();
        osc.frequency.value = n[1];
        osc.connect(g); g.connect(audioCtx.destination);
        g.gain.setValueAtTime(0.0001, t + n[0]);
        g.gain.exponentialRampToValueAtTime(0.35, t + n[0] + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + n[0] + 0.22);
        osc.start(t + n[0]); osc.stop(t + n[0] + 0.25);
      });
    } catch (e) { /* audio tidak tersedia */ }
  }

  function notify(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready.then(function (reg) {
      return reg.showNotification(title, { body: body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'asr-signal', renotify: true, vibrate: [300, 150, 300] });
    }).catch(function () {});
  }

  function probText(r, s, p) {
    if (view && view.adaptive && r.adaptive) {
      var st = r.adaptive.stats, na = st.win + st.loss;
      if (na >= p.minSample) return Math.round(100 * st.win / na) + '% (n=' + na + ' sinyal mode adaptif, batas bawah ' + Math.round(100 * E.wilsonLow(st.win, na)) + '%)';
    }
    var pi = E.probInfo(r, s, p.minSample);
    if (!pi.n) return 'belum ada data';
    return pi.pct + '% (n=' + pi.n + (pi.small ? ', sampel kecil' : ', batas bawah ' + pi.low + '%') + ')';
  }

  function handleAlert(r, p) {
    if (!view.last) return;
    var seen = +load(LS_NOTI, 0) || 0;
    if (view.last.time <= seen) return;
    save(LS_NOTI, view.last.time);
    if (!view.lastIsNew) return;                    // sinyal lama: cukup ditandai sudah dilihat
    if (cfg.onlyStrong && view.last.score < p.strongScore) return;
    var s = view.last;
    var title = sigLabel(s, p) + ' ' + cfg.sym + ' · Skor ' + Math.round(s.score);
    var body = E.setupName(s.setup) + ' · SL ' + px(s.sl) + ' · TP ' + px(s.tp) + ' · Peluang ' + probText(r, s, p);
    beep();
    if (cfg.vib && navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
    notify(title, body);
  }

  function enableAlerts() {
    try {
      if (!audioCtx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) audioCtx = new AC(); }
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* abaikan */ }
    beep();
    if (cfg.vib && navigator.vibrate) navigator.vibrate(200);
    var done = function () { $('btnAlerts').textContent = 'Bunyi aktif' + (('Notification' in window && Notification.permission === 'granted') ? ' + notifikasi' : ''); };
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().then(done, done);
    else done();
  }

  function applyWake() {
    if (!('wakeLock' in navigator)) return;
    if (cfg.wake && !document.hidden && !wakeLock) {
      navigator.wakeLock.request('screen').then(function (w) { wakeLock = w; w.addEventListener('release', function () { wakeLock = null; }); }).catch(function () {});
    } else if (!cfg.wake && wakeLock) { wakeLock.release(); wakeLock = null; }
  }

  // ------------------------------------------------------------------ tampilan
  function render() {
    if (!result) return;
    var r = result, p = resultParams;
    renderHero(r, p);
    drawChart();
    renderCards(r, p);
    renderDetail(r, p);
    renderAdaptive(r, p);
    renderStats(r, p);
    renderHist(r, p);
  }

  function renderHero(r, p) {
    var card = $('sigCard'), s = view.last, lv = $('sigLevels');
    card.className = 'sig';
    clear(lv);
    if (s && isActive(view, r)) {
      card.classList.add(s.dir > 0 ? 'buy' : 'sell');
      $('sigLabel').textContent = sigLabel(s, p);
      $('sigMeta').textContent = 'Skor ' + Math.round(s.score) + ' · ' + E.setupName(s.setup) + ' · ' + E.patternName(s.pattern) +
        ' · candle ' + fmtTime(s.time) + (s.counterTrend ? ' · melawan tren H4' : '');
      [['Masuk', s.entry], ['SL', s.sl], ['TP1 (1R)', s.tp1], ['TP2 (' + p.rr + 'R)', s.tp]].forEach(function (x) {
        var d = el('div'); d.appendChild(el('b', x[0])); d.appendChild(el('span', px(x[1]))); lv.appendChild(d);
      });
      $('sigProb').textContent = 'Peluang kena TP2 dari sinyal serupa: ' + probText(r, s, p);
    } else {
      $('sigLabel').textContent = 'Belum ada sinyal baru';
      var txt = 'Harga ' + px(r.price) + '. ';
      if (r.support) txt += 'Support terdekat ' + px(r.support.price) + '. ';
      if (r.resistance) txt += 'Resistance terdekat ' + px(r.resistance.price) + '. ';
      txt += 'Dicek lagi setiap candle 15 menit selesai.';
      if (view.adaptive && r.adaptive && (r.adaptive.paused || r.adaptive.blocks.length || !r.adaptive.isBase)) txt += ' ' + adaptiveStateText(r.adaptive) + '.';
      $('sigMeta').textContent = txt;
      $('sigProb').textContent = s ? ('Sinyal terakhir: ' + sigLabel(s, p) + ' ' + fmtDayTime(s.time) + ', ' + E.resultName(s.result) + '.') : '';
    }
  }

  function palette() {
    var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    return dark ? { bg: '#172630', ink: '#e9edef', muted: '#9fb0ba', rule: '#27384a', up: '#3fbf7f', dn: '#ff5a4f', slate: '#6fb3d3' }
                : { bg: '#e3ecf0', ink: '#121212', muted: '#55606a', rule: '#cfd9de', up: '#1f7a4d', dn: '#e3120b', slate: '#2e6f8e' };
  }

  function hexA(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function drawChart() {
    var cv = $('cv');
    var W = cv.clientWidth || 320;
    var H = Math.max(300, Math.min(460, Math.round(W * 0.62)));
    var dpr = window.devicePixelRatio || 1;
    cv.style.height = H + 'px';
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    var g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var P = palette();
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    if (!result || !series[0]) {
      g.fillStyle = P.muted; g.font = '14px Inter, sans-serif';
      g.fillText(lastError || 'Menunggu data…', 14, 28);
      return;
    }
    var r = result, s = series[0], p = resultParams;
    var N = Math.min(cfg.bars, s.n), start = s.n - N;
    var padL = 6, padR = 66, padT = 12, padB = 24;
    var cw = (W - padL - padR) / N;
    var lo = Infinity, hi = -Infinity, i;
    for (i = start; i < s.n; i++) { if (s.l[i] < lo) lo = s.l[i]; if (s.h[i] > hi) hi = s.h[i]; }
    var act = isActive(view, r) ? view.last : null;
    if (act) { lo = Math.min(lo, act.sl, act.tp); hi = Math.max(hi, act.sl, act.tp); }
    var span = hi - lo || 1;
    lo -= span * 0.06; hi += span * 0.06;
    var y = function (v) { return padT + (hi - v) / (hi - lo) * (H - padT - padB); };
    var x = function (k) { return padL + (k - start + 0.5) * cw; };

    // grid harga
    var raw = (hi - lo) / 5, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; }).find(function (m) { return m >= raw; }) || raw;
    g.font = '11px Inter, sans-serif'; g.textBaseline = 'middle';
    for (var v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      var yy = Math.round(y(v)) + 0.5;
      g.strokeStyle = P.rule; g.lineWidth = 1; g.beginPath(); g.moveTo(padL, yy); g.lineTo(W - padR, yy); g.stroke();
      g.fillStyle = P.muted; g.fillText(px(v), W - padR + 6, yy);
    }

    // zona
    var zh = r.zoneHalf || 0, price = r.price;
    var cand = r.zones.filter(function (z) { return z.strength >= 5 && z.price + zh >= lo && z.price - zh <= hi; })
      .sort(function (a, b) { return Math.abs(a.price - price) - Math.abs(b.price - price); });
    var zs = [];
    cand.forEach(function (z) {
      if (zs.length >= 6) return;
      for (var q = 0; q < zs.length; q++) {
        if (Math.abs(zs[q].price - z.price) < 2.2 * zh) { if (z.strength > zs[q].strength) zs[q] = z; return; }
      }
      zs.push(z);
    });
    zs.forEach(function (z) {
      var sup = z.price < price, col = sup ? P.up : P.dn;
      var y1 = y(z.price + zh), y2 = y(z.price - zh);
      g.fillStyle = hexA(col, 0.14); g.fillRect(padL, y1, W - padL - padR, y2 - y1);
      g.strokeStyle = hexA(col, 0.45); g.strokeRect(padL + 0.5, y1 + 0.5, W - padL - padR - 1, y2 - y1 - 1);
      g.fillStyle = col; g.font = '11px Inter, sans-serif'; g.textBaseline = 'middle';
      g.fillText((sup ? 'S ' : 'R ') + px(z.price) + ' · ' + z.strength.toFixed(1) + ' · ' + E.maskStr(z.mask), padL + 6, (y1 + y2) / 2);
    });

    // candle
    var bw = Math.max(1, Math.min(10, cw * 0.62));
    for (i = start; i < s.n; i++) {
      var up = s.c[i] >= s.o[i], col2 = up ? P.up : P.dn, xc = x(i);
      g.strokeStyle = col2; g.fillStyle = col2; g.lineWidth = 1;
      g.beginPath(); g.moveTo(Math.round(xc) + 0.5, y(s.h[i])); g.lineTo(Math.round(xc) + 0.5, y(s.l[i])); g.stroke();
      var yb1 = y(Math.max(s.o[i], s.c[i])), yb2 = y(Math.min(s.o[i], s.c[i]));
      g.fillRect(xc - bw / 2, yb1, bw, Math.max(1, yb2 - yb1));
    }

    // garis sinyal aktif
    if (act && act.bar >= start) {
      [[act.entry, P.ink, 'Masuk'], [act.sl, P.dn, 'SL'], [act.tp1, P.up, 'TP1'], [act.tp, P.up, 'TP2']].forEach(function (L) {
        var yl = y(L[0]);
        g.setLineDash([5, 4]); g.strokeStyle = L[1]; g.beginPath(); g.moveTo(x(act.bar), yl); g.lineTo(W - padR, yl); g.stroke(); g.setLineDash([]);
        g.fillStyle = L[1]; g.font = '600 11px Inter, sans-serif'; g.textAlign = 'right'; g.fillText(L[2], W - padR - 4, yl - 7); g.textAlign = 'left';
      });
    }

    // penanda sinyal
    view.signals.forEach(function (sg) {
      if (sg.bar < start || sg.bar >= s.n) return;
      var xs = x(sg.bar), colS = sg.dir > 0 ? P.up : P.dn;
      var ys = sg.dir > 0 ? y(s.l[sg.bar]) + 10 : y(s.h[sg.bar]) - 10;
      g.fillStyle = colS; g.beginPath();
      if (sg.dir > 0) { g.moveTo(xs, ys - 6); g.lineTo(xs - 6, ys + 5); g.lineTo(xs + 6, ys + 5); }
      else { g.moveTo(xs, ys + 6); g.lineTo(xs - 6, ys - 5); g.lineTo(xs + 6, ys - 5); }
      g.closePath(); g.fill();
      g.font = '600 11px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = sg.dir > 0 ? 'top' : 'bottom';
      g.fillText(String(Math.round(sg.score)), xs, sg.dir > 0 ? ys + 7 : ys - 7);
      g.textAlign = 'left'; g.textBaseline = 'middle';
    });

    // harga sekarang
    var yp = Math.round(y(price)) + 0.5;
    g.setLineDash([3, 3]); g.strokeStyle = P.slate; g.beginPath(); g.moveTo(padL, yp); g.lineTo(W - padR, yp); g.stroke(); g.setLineDash([]);
    g.fillStyle = P.slate; g.fillRect(W - padR + 2, yp - 9, padR - 4, 18);
    g.fillStyle = '#ffffff'; g.font = '600 11px Inter, sans-serif'; g.fillText(px(price), W - padR + 6, yp);

    // label waktu
    g.fillStyle = P.muted; g.font = '11px Inter, sans-serif'; g.textBaseline = 'alphabetic'; g.textAlign = 'center';
    var every = Math.max(1, Math.round(N / 5));
    for (i = s.n - 1; i >= start; i -= every) g.fillText(fmtTime(s.t[i]), x(i), H - 7);
    g.textAlign = 'left';
  }

  function kv(parent, k, v, cls) {
    var row = el('div', null, 'kv'); row.appendChild(el('span', k, 'muted')); row.appendChild(el('span', v, 'num ' + (cls || ''))); parent.appendChild(row);
  }

  function flt(parent, ok, text) {
    var row = el('div', null, 'flt');
    row.appendChild(el('i', ok === null ? '–' : ok ? 'OK' : 'X', ok === null ? 'muted' : ok ? 'up' : 'dn'));
    row.appendChild(el('span', text));
    parent.appendChild(row);
  }

  function utcToLocal(h) {
    var d = new Date(); d.setUTCHours(h, 0, 0, 0);
    return fmtTime(d.getTime() / 1000);
  }

  function renderCards(r, p) {
    var m = $('market'); clear(m);
    var tcls = function (st) { return st > 0 ? 'up' : st < 0 ? 'dn' : ''; };
    kv(m, 'Tren H4 (EMA 50/200)', E.stateName(r.h4State), tcls(r.h4State));
    kv(m, 'Tren H1 (EMA 50)', E.stateName(r.h1State), tcls(r.h1State));
    kv(m, 'ADX H1', r.adx.toFixed(1) + (r.adx >= p.adxTrend ? ' · trending' : r.adx < 20 ? ' · sideways' : ''));
    kv(m, 'RSI M15', r.rsi.toFixed(1));
    kv(m, 'ATR M15', r.atr.toFixed(2) + ' (' + r.atrRatio.toFixed(1) + '× normal)');

    var z = $('zones'); clear(z);
    var above = r.zones.filter(function (q) { return q.strength >= 3 && q.price > r.price; }).sort(function (a, b) { return a.price - b.price; }).slice(0, 2).reverse();
    var below = r.zones.filter(function (q) { return q.strength >= 3 && q.price < r.price; }).sort(function (a, b) { return b.price - a.price; }).slice(0, 2);
    above.forEach(function (q) { kv(z, 'Resistance ' + E.maskStr(q.mask), px(q.price) + ' · kuat ' + q.strength.toFixed(1), 'dn'); });
    kv(z, 'Harga sekarang', px(r.price));
    below.forEach(function (q) { kv(z, 'Support ' + E.maskStr(q.mask), px(q.price) + ' · kuat ' + q.strength.toFixed(1), 'up'); });

    var f = $('filters'); clear(f);
    var nowS = Math.floor(Date.now() / 1000);
    flt(f, p.useSession ? E.sessionOk(p, nowS) : null, 'Jam trading ' + pad2(p.sessionStart) + '–' + pad2(p.sessionEnd) + ' UTC (= ' + utcToLocal(p.sessionStart) + '–' + utcToLocal(p.sessionEnd % 24) + ' jam HP)');
    var okV = r.atrRatio >= p.minAtrRatio && r.atrRatio <= p.maxAtrRatio;
    flt(f, okV, 'Volatilitas ' + r.atrRatio.toFixed(1) + '× (batas ' + p.minAtrRatio + '–' + p.maxAtrRatio + ')');
    if (!r.news || !r.news.available) {
      flt(f, null, cfg.news ? 'Jadwal berita otomatis tidak tersedia. Isi jam berita manual di Pengaturan.' : 'Filter berita mati');
    } else if (r.nextNewsTime) {
      flt(f, !r.newsBlockedNow, 'Berita: ' + r.nextNewsName + ' · ' + fmtDayTime(r.nextNewsTime) + (r.news.auto ? '' : ' (manual)'));
    } else {
      flt(f, true, 'Berita: tidak ada jadwal penting terdekat');
    }
    flt(f, null, 'Spread: tidak tersedia dari sumber data, cek sendiri di MT5');
  }

  function renderDetail(r, p) {
    var d = $('detail'); clear(d); d.className = '';
    var s = view.last;
    if (!s) { d.className = 'muted'; d.textContent = 'Belum ada sinyal dengan skor ≥ ' + p.minScore + ' di ' + p.historyBars + ' candle terakhir.'; return; }
    var head = el('p', sigLabel(s, p) + ' · ' + fmtDayTime(s.time) + ' · ' + E.setupName(s.setup) + ' · ' + E.patternName(s.pattern) + ' · ' + E.resultName(s.result));
    head.style.margin = '0 0 12px';
    d.appendChild(head);
    var bars = el('div', null, 'bars');
    [['Zona S/R', s.srPts, 70], ['Tren', s.trendPts, 10], ['Momentum', s.momPts, 10], ['Rezim ADX', s.regimePts, 5], ['Ruang R:R', s.roomPts, 5], ['Total skor', s.score, 100]].forEach(function (b) {
      var row = el('div', null, 'brow');
      row.appendChild(el('span', b[0]));
      var tr = el('div', null, 'btrack'), fl = el('div', null, 'bfill');
      fl.style.width = Math.max(0, Math.min(100, 100 * b[1] / b[2])).toFixed(0) + '%';
      tr.appendChild(fl); row.appendChild(tr);
      row.appendChild(el('span', Math.round(b[1]) + '/' + b[2], 'num'));
      bars.appendChild(row);
    });
    d.appendChild(bars);
    if (s.adaptive && !/dasar/.test(s.policy)) d.appendChild(el('p', 'Disaring mode adaptif dengan: ' + s.policy + '.', 'small'));
    var info = el('p', 'Zona ' + px(s.level) + ' · kekuatan ' + s.strength.toFixed(1) + ' · TF ' + E.maskStr(s.tfMask) +
      ' · RSI ' + s.rsi.toFixed(1) + ' · ADX ' + s.adx.toFixed(1) + ' · SL ' + px(s.sl) + ' · TP2 ' + px(s.tp), 'small');
    d.appendChild(info);
    var tags = el('div', null, 'tags');
    [[s.roundNum > 0, 'angka bulat'], [s.flip, 'zona berbalik peran'], [s.retest, 'retest breakout'], [s.sweep, 'sweep likuiditas'],
     [s.volSpike, 'lonjakan volume'], [s.divergence, 'divergensi RSI'], [s.counterTrend, 'melawan tren H4']].forEach(function (t) { if (t[0]) tags.appendChild(el('span', t[1])); });
    if (tags.childNodes.length) d.appendChild(tags);
  }

  function adaptiveStateText(A) {
    if (A.paused) return 'Mode adaptif: sinyal dijeda karena pasar tidak normal';
    var parts = [];
    if (!A.isBase) parts.push('penyesuaian aktif (' + A.policyText + ')');
    A.blocks.forEach(function (b) { parts.push('"' + b.text + '" dimatikan sampai ' + fmtDayTime(b.until)); });
    return parts.length ? 'Mode adaptif: ' + parts.join('; ') : 'Mode adaptif: normal, memakai pengaturan dasar';
  }

  function renderAdaptive(r, p) {
    var st = $('adState'), cmp = $('adCmp'), note = $('adNote'), jr = $('adJournal');
    clear(cmp); clear(jr);
    if (!p.adaptive || !r.adaptive) {
      st.textContent = 'Mode adaptif mati. Aktifkan di Pengaturan.';
      note.textContent = '';
      return;
    }
    var A = r.adaptive;
    st.textContent = adaptiveStateText(A);
    function box(label, s0) {
      var n0 = s0.win + s0.loss, ev = n0 ? (s0.win * p.rr - s0.loss) / n0 : 0;
      if (Math.abs(ev) < 0.005) ev = 0;
      var d = el('div');
      d.appendChild(el('b', label));
      d.appendChild(el('span', n0 ? Math.round(100 * s0.win / n0) + '% kena TP' : '–'));
      d.appendChild(el('p', n0 ? ('n=' + n0 + ' · ekspektansi ' + (ev >= 0 ? '+' : '') + ev.toFixed(2) + 'R') : 'belum ada sinyal selesai', 'small'));
      cmp.appendChild(d);
    }
    box('Tanpa evaluasi (dasar)', A.base);
    box('Dengan evaluasi otomatis', A.stats);
    note.textContent = 'Keduanya dihitung maju candle demi candle pada ' + p.historyBars + ' candle yang sama; setiap keputusan hanya memakai hasil yang sudah terjadi saat itu. ' +
      'Sinyal yang disaring: ' + A.rej.jeda + ' karena jeda anomali, ' + A.rej.pola + ' karena pola, ' + A.rej.aturan + ' karena penyesuaian.';
    var list = A.journal.slice(-8).reverse();
    if (!list.length) { jr.appendChild(el('p', 'Belum ada SL beruntun yang memicu evaluasi.', 'muted')); return; }
    list.forEach(function (j) {
      var row = el('div', null, 'jr');
      var top = el('div'); top.appendChild(el('span', j.type, 'bd ' + j.type)); top.appendChild(el('span', fmtDayTime(j.time), 'muted num'));
      row.appendChild(top);
      row.appendChild(el('p', j.text));
      row.appendChild(el('p', j.action, 'act'));
      jr.appendChild(row);
    });
  }

  function renderStats(r, p) {
    var tb = $('stats'); clear(tb);
    for (var b = 0; b < 4; b++) {
      var a = r.all[b], n = a.win + a.loss, fin = n + a.expired, tr = el('tr');
      tr.appendChild(el('td', E.BUCKET_NAME[b]));
      tr.appendChild(el('td', String(n)));
      if (n === 0) { for (var k = 0; k < 4; k++) tr.appendChild(el('td', '–', 'muted')); tb.appendChild(tr); continue; }
      var ph = a.win / n, ev = ph * p.rr - (1 - ph);
      if (Math.abs(ev) < 0.005) ev = 0;
      tr.appendChild(el('td', Math.round(100 * ph) + '%'));
      tr.appendChild(el('td', Math.round(100 * E.wilsonLow(a.win, n)) + '%'));
      tr.appendChild(el('td', (fin ? Math.round(100 * a.hit1r / fin) : 0) + '%'));
      tr.appendChild(el('td', (ev >= 0 ? '+' : '') + ev.toFixed(2) + 'R', n < p.minSample ? 'muted' : ev > 0 ? 'up' : 'dn'));
      if (n < p.minSample) tr.className = 'muted';
      tb.appendChild(tr);
    }
    var days = Math.round(p.historyBars / 96);
    $('statTitle').textContent = 'Statistik peluang · ' + p.historyBars + ' candle (±' + days + ' hari)';
    var rj = r.rej, G = E.G;
    $('statNote').textContent = 'TP ' + p.rr + 'R vs SL, titik impas ' + Math.round(100 / (1 + p.rr)) + '%. Baris abu-abu = sampel di bawah ' + p.minSample +
      ', belum bisa diandalkan. Lolos filter: ' + r.candCount + ' setup, ' + r.sigCount + ' jadi sinyal. Ditolak: jebol ' + rj[G.BROKEN] +
      ', jam ' + rj[G.SESSION] + ', berita ' + rj[G.NEWS] + ', lonjakan ' + rj[G.SPIKE] + ', volatilitas ' + rj[G.VOLAT] + ', risiko ' + rj[G.RISK] +
      ', ruang ' + rj[G.ROOM] + ', skor S/R ' + rj[G.SRMIN] + '.';
  }

  function renderHist(r, p) {
    var tb = $('hist'); clear(tb);
    var list = view.signals.slice(-12).reverse();
    if (!list.length) { var tr0 = el('tr'); var td0 = el('td', 'Belum ada sinyal.', 'muted'); td0.colSpan = 5; tr0.appendChild(td0); tb.appendChild(tr0); return; }
    list.forEach(function (s) {
      var tr = el('tr');
      tr.appendChild(el('td', fmtDayTime(s.time)));
      tr.appendChild(el('td', sigLabel(s, p), s.dir > 0 ? 'up' : 'dn'));
      tr.appendChild(el('td', String(Math.round(s.score))));
      tr.appendChild(el('td', E.setupName(s.setup)));
      tr.appendChild(el('td', E.resultName(s.result), s.result === 1 ? 'up' : s.result === -1 ? 'dn' : 'muted'));
      tb.appendChild(tr);
    });
  }

  // ------------------------------------------------------------------ pengaturan
  function fillForm() {
    $('fKey').value = cfg.key; $('fSym').value = cfg.sym; $('fOff').value = cfg.off;
    $('fMin').value = cfg.min; $('fStrong').value = cfg.strong; $('fMinSR').value = cfg.minSR; $('fRR').value = cfg.rr;
    $('fS1').value = cfg.s1; $('fS2').value = cfg.s2; $('fSess').checked = cfg.sess; $('fNews').checked = cfg.news;
    $('fNewsMan').value = cfg.newsMan; $('fHist').value = String(cfg.hist); $('fOnlyStrong').checked = cfg.onlyStrong;
    $('fVib').checked = cfg.vib; $('fWake').checked = cfg.wake; $('selBars').value = String(cfg.bars); $('fAdapt').checked = cfg.adapt;
    sessHelp();
  }

  function num(id, def, mn, mx) { var v = parseFloat(String($(id).value).replace(',', '.')); if (!isFinite(v)) v = def; return Math.max(mn, Math.min(mx, v)); }

  function sessHelp() {
    var a = num('fS1', 8, 0, 23), b = num('fS2', 21, 0, 24);
    $('sessHelp').textContent = 'Di jam HP Anda: ' + utcToLocal(Math.round(a)) + '–' + utcToLocal(Math.round(b) % 24) + '. Bawaan 08–21 UTC = sesi London sampai New York.';
  }

  function readForm() {
    var c = Object.assign({}, cfg);
    c.key = $('fKey').value.trim(); c.sym = $('fSym').value.trim() || 'XAU/USD'; c.off = num('fOff', 0, -1000, 1000);
    c.min = Math.round(num('fMin', 70, 0, 100)); c.strong = Math.round(num('fStrong', 80, 0, 100)); c.minSR = Math.round(num('fMinSR', 40, 0, 70));
    c.rr = num('fRR', 2, 0.5, 10); c.s1 = Math.round(num('fS1', 8, 0, 23)); c.s2 = Math.round(num('fS2', 21, 0, 24));
    c.sess = $('fSess').checked; c.news = $('fNews').checked; c.newsMan = $('fNewsMan').value.trim();
    c.hist = parseInt($('fHist').value, 10) || 3000; c.onlyStrong = $('fOnlyStrong').checked; c.vib = $('fVib').checked; c.wake = $('fWake').checked; c.adapt = $('fAdapt').checked;
    return c;
  }

  // ------------------------------------------------------------------ mulai
  function tick() {
    var left = Math.max(0, nextAt - Date.now());
    var mm = Math.floor(left / 60000), ss = Math.floor(left % 60000 / 1000);
    $('next').textContent = busy ? 'Menghitung…' : 'Cek berikutnya ' + pad2(mm) + ':' + pad2(ss);
  }

  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var c = readForm();
    var refetch = c.sym !== cfg.sym || c.hist !== cfg.hist || c.key !== cfg.key;
    cfg = c; save(LS_CFG, cfg);
    $('saveMsg').textContent = 'Tersimpan.';
    setTimeout(function () { $('saveMsg').textContent = ''; }, 3000);
    applyWake();
    if (refetch || !result) update(true);
    else { try { compute(); } catch (err) { setStatus('bad', err.message); } }
  });
  ['fS1', 'fS2'].forEach(function (id) { $(id).addEventListener('input', sessHelp); });
  $('btnRefresh').addEventListener('click', function () { update(true); });
  $('btnAlerts').addEventListener('click', enableAlerts);
  $('selBars').addEventListener('change', function () { cfg.bars = parseInt(this.value, 10) || 96; save(LS_CFG, cfg); drawChart(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    applyWake();
    if (Date.now() >= nextAt - 2000 || Date.now() - lastOkMs > 16 * 60000) update(false);
  });
  if ('ResizeObserver' in window) { var ro = new ResizeObserver(function () { drawChart(); }); ro.observe($('cv')); }
  else window.addEventListener('resize', drawChart);
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawChart);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});

  fillForm();
  loadCache();
  if (cfg.key && series[0] && series[1] && series[2]) {
    try { compute(); setStatus('wait', 'Memakai data tersimpan, memperbarui…'); } catch (e) { /* data tersimpan tidak cukup */ }
  }
  drawChart();
  applyWake();
  setInterval(tick, 1000);
  update(false);
})();
