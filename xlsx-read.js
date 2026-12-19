/* xlsx-read.js - pembaca .xlsx ringan tanpa pustaka luar (dipakai impor Master Paddock, Sandbox timesheet).
 * readSheet(arrayBuffer[, namaSheet]) -> array baris (array nilai sel) dari sheet PERTAMA (atau sheet bernama itu); baris kosong dilewati,
 * nomor baris Excel aslinya ada di properti .r tiap baris. Tanggal/jam tetap angka seri Excel.
 * .xlsx = zip berisi XML; dibuka dengan DecompressionStream('deflate-raw') bawaan browser. */

const u16 = (b, o) => b[o] | b[o + 1] << 8, u32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;

async function unzip(buf) {
  const b = new Uint8Array(buf), files = {};
  let e = b.length - 22;
  while (e >= 0 && u32(b, e) !== 0x06054b50) e--;                 // akhir central directory
  if (e < 0) throw new Error('Bukan file .xlsx yang valid.');
  let p = u32(b, e + 16);
  for (let n = u16(b, e + 10), i = 0; i < n; i++) {
    if (u32(b, p) !== 0x02014b50) break;
    const meth = u16(b, p + 10), size = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), off = u32(b, p + 42);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    const start = off + 30 + u16(b, off + 26) + u16(b, off + 28);
    files[name] = { meth, data: b.subarray(start, start + size) };
    p += 46 + nl + xl + cl;
  }
  return async name => {
    const f = files[name]; if (!f) return null;
    if (f.meth === 0) return new TextDecoder().decode(f.data);
    const s = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new TextDecoder().decode(await new Response(s).arrayBuffer());
  };
}

const xml = t => new DOMParser().parseFromString(t, 'application/xml');
const colIdx = r => { let n = 0; for (const ch of r.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

export async function readSheet(buf, name) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Browser ini belum bisa membuka .xlsx. Simpan sebagai CSV lalu impor ulang.');
  const get = await unzip(buf);
  let path = 'xl/worksheets/sheet1.xml';
  const wb = await get('xl/workbook.xml'), rels = await get('xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    const all = [...xml(wb).getElementsByTagName('sheet')], want = String(name || '').trim().toLowerCase();
    const sh = want ? all.find(s => String(s.getAttribute('name') || '').trim().toLowerCase() === want) : all[0];
    if (want && !sh) throw new Error('Sheet "' + name + '" tidak ditemukan. Sheet yang ada: ' + all.map(s => s.getAttribute('name')).join(', ') + '.');
    const id = sh && (sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    const rel = [...xml(rels).getElementsByTagName('Relationship')].find(r => r.getAttribute('Id') === id);
    if (rel) { const tg = rel.getAttribute('Target'); path = tg.startsWith('/') ? tg.slice(1) : 'xl/' + tg.replace(/^\.\//, ''); }
  }
  const ssT = await get('xl/sharedStrings.xml'), ss = ssT ? [...xml(ssT).getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const shT = await get(path); if (!shT) throw new Error('Sheet tidak ditemukan di file.');
  const rows = [];
  for (const row of xml(shT).getElementsByTagName('row')) {
    const out = [];
    for (const c of row.getElementsByTagName('c')) {
      const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0], i = colIdx(c.getAttribute('r') || '');
      let val = '';
      if (t === 's') val = ss[+(v && v.textContent)] ?? '';
      else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map(x => x.textContent).join('');
      else if (t === 'str' || t === 'e') val = v ? v.textContent : '';
      else if (t === 'b') val = v && v.textContent === '1' ? 'TRUE' : 'FALSE';
      else if (v) { const n = Number(v.textContent); val = isFinite(n) ? n : v.textContent; }
      out[i < 0 ? out.length : i] = val;
    }
    for (let k = 0; k < out.length; k++) if (out[k] === undefined) out[k] = '';
    out.r = +row.getAttribute('r') || rows.length + 1;
    if (out.some(x => String(x).trim() !== '')) rows.push(out);
  }
  return rows;
}
