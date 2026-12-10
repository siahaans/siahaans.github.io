/* sandbox.js - Sandbox (admin): tempat percobaan input realisasi berdasarkan BKM & timesheet.
 * Tahap sekarang (tanpa menyimpan apa pun):
 *   1. pilih WO (pemilihnya di wo.js),
 *   2. tampilkan rencana unit dari WO itu: tanggal, shift, pekerjaan, paddock, unit, implement, jumlah unit, rencana HM/KM/Rit,
 *      plus ringkasan per unit.
 * Input: dokumen hasil xlDoc() (wo.js). Nama pekerjaan tanpa kode aktivitas. */
import { num, has, okIso, clean } from './util.js?v=22';

const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }), fx = x => NF.format(Math.round((x || 0) * 100) / 100);
const DAY = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const dTxt = iso => { if (!okIso(iso)) return '-'; const [y, m, d] = iso.split('-').map(Number); return DAY[new Date(y, m - 1, d).getDay()] + ', ' + d + ' ' + MON[m - 1] + ' ' + y; };

function h(tag, cls, text, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function table(parent, cols) {
  const w = h('div', 'rp-tw', null, parent), t = h('table', 'rp-t sb-t', null, w), tr = h('tr', null, null, h('thead', null, null, t));
  cols.forEach(c => h('th', c[1] || '', c[0], tr));
  return { t, tb: h('tbody', null, null, t) };
}

/* rencana unit per baris operasi (baris tanpa rencana unit dilewati) */
export function unitPlan(X) {
  const out = [];
  (X.rows || []).forEach((r, i) => {
    const us = (r.units || []).filter(u => !u.x && (has(u.code) || has(u.impl) || num(u.est) > 0 || num(u.jlh) > 0));
    if (!us.length) return;
    out.push({
      i, date: okIso(r.date) ? r.date : okIso(X.start) ? X.start : '', shift: String(r.shift || '').trim(),
      job: clean(r.desc) || '-', pad: String(r.paddock || '').trim() || '-',
      units: us.map(u => ({ code: String(u.code || '').trim() || '-', impl: String(u.impl || '').trim() || '-', jlh: num(u.jlh), est: num(u.est), sat: u.estu || 'HM' })),
    });
  });
  return out.sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || (a.shift || '9').localeCompare(b.shift || '9') || a.i - b.i);
}

export function renderSandbox(el, X) {
  el.textContent = '';
  // info WO
  const info = h('div', 'sb-info', null, el);
  const kv = (k, v) => { const d = h('div', null, null, info); h('span', null, k, d); h('b', null, v || '-', d); };
  const jobs = [...new Set((X.rows || []).map(r => clean(r.desc)).filter(Boolean))];
  kv('No WO', X.no); kv('Department', X.dept); kv('Status', X.closed ? 'Closed' : 'Open');
  kv('Pekerjaan', jobs.join(', ')); kv('Mandor Shift 1', X.m1); kv('Mandor Shift 2', X.m2);
  kv('Forecast', okIso(X.start) ? dTxt(X.start) + (okIso(X.end) && X.end !== X.start ? '  s/d  ' + dTxt(X.end) : '') : '-');

  const P = unitPlan(X);
  const sec = h('section', 'rp-sec', null, el);
  h('h3', null, '2. Rencana unit & HM', sec);
  if (!P.length) { h('p', 'rp-empty', 'WO ini belum punya rencana unit (kolom Kode Unit / Est HM masih kosong).', sec); return; }
  h('p', 'rp-sub', P.reduce((n, r) => n + r.units.length, 0) + ' rencana unit di ' + new Set(P.map(r => r.date)).size + ' tanggal. Diurutkan per tanggal lalu shift.', sec);

  const { tb } = table(sec, [['Tanggal'], ['Shift', 'sb-c'], ['Pekerjaan'], ['Paddock'], ['Kode Unit'], ['Implement'], ['Jlh Unit', 'rn'], ['Rencana', 'rn'], ['Satuan', 'sb-c']]);
  const tot = new Map();
  let prevDate = null;
  P.forEach(r => {
    r.units.forEach((u, k) => {
      const tr = h('tr', k === r.units.length - 1 ? 'sb-last' : '', null, tb);
      if (!k) {
        const span = n => { n.rowSpan = r.units.length; return n; };
        const dc = span(h('td', 'sb-d', r.date === prevDate ? '' : dTxt(r.date), tr));
        if (r.date !== prevDate) dc.classList.add('sb-new');
        span(h('td', 'sb-c', r.shift ? 'Shift ' + r.shift : '-', tr));
        span(h('td', 'rnm', r.job, tr));
        span(h('td', null, r.pad, tr));
        if (r.date !== prevDate) tr.classList.add('sb-day');
        prevDate = r.date;
      }
      h('td', 'sb-u', u.code, tr); h('td', null, u.impl, tr);
      h('td', 'rn', u.jlh ? fx(u.jlh) : '-', tr); h('td', 'rn', u.est ? fx(u.est) : '-', tr); h('td', 'sb-c', u.sat, tr);
      tot.set(u.sat, (tot.get(u.sat) || 0) + u.est);
    });
  });
  const tf = h('tfoot', null, null, tb.parentNode);
  [...tot].forEach(([sat, v], i) => {
    const tr = h('tr', 'tot', null, tf), c = h('td', 'rnm', i ? '' : 'Total rencana', tr); c.colSpan = 7;
    h('td', 'rn', fx(v), tr); h('td', 'sb-c', sat, tr);
  });

  // ringkasan per unit
  const sec2 = h('section', 'rp-sec', null, el);
  h('h3', null, 'Ringkasan per unit', sec2);
  h('p', 'rp-sub', 'Total rencana tiap unit di WO ini, untuk dicocokkan dengan timesheet.', sec2);
  const U = new Map();
  P.forEach(r => r.units.forEach(u => {
    const k = u.code + '|' + u.impl + '|' + u.sat;
    let e = U.get(k); if (!e) U.set(k, e = { ...u, est: 0, days: new Set(), shifts: new Set() });
    e.est += u.est; e.days.add(r.date); if (r.shift) e.shifts.add(r.shift);
  }));
  const s2 = table(sec2, [['Kode Unit'], ['Implement'], ['Shift', 'sb-c'], ['Hari kerja', 'rn'], ['Total rencana', 'rn'], ['Satuan', 'sb-c']]);
  [...U.values()].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }) || a.impl.localeCompare(b.impl)).forEach(e => {
    const tr = h('tr', null, null, s2.tb);
    h('td', 'sb-u', e.code, tr); h('td', null, e.impl, tr); h('td', 'sb-c', [...e.shifts].sort().join(', ') || '-', tr);
    h('td', 'rn', String([...e.days].filter(Boolean).length), tr); h('td', 'rn', fx(e.est), tr); h('td', 'sb-c', e.sat, tr);
  });
}
