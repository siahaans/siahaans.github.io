/* ms.js - tombol "Kirim ke OneDrive": file Data WO (sama dengan Excel Data, semua WO) ditaruh di OneDrive user
 * (folder "GPA Work Order", file "Data WO.xlsx", ditimpa setiap kali), lalu file itu dibuka di tab bantu (auth.html).
 * Tanpa library: login Microsoft = OAuth2 kode + PKCE (aplikasi SPA "GPA Work Order" di Entra, izin User.Read + Files.ReadWrite).
 * Token disimpan di browser ini (localStorage "msTok") dan dihapus saat Keluar (firebase.js). */
const TENANT = '35ed7596-2e73-4929-9cb7-4f94d604fd19', CLIENT = '51725d70-21d4-43d5-9e09-97d7a86c9c3a';
const SCOPE = 'offline_access User.Read Files.ReadWrite', AUTH = 'https://login.microsoftonline.com/' + TENANT + '/oauth2/v2.0/';
const G = 'https://graph.microsoft.com/v1.0', K = 'msTok', RT_AGE = 23 * 36e5;      // refresh token SPA berlaku 24 jam
export const FOLDER = 'GPA Work Order', FILE = 'Data WO.xlsx';
const XT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const REDIR = () => new URL('auth.html', location.href).href.replace(/[?#].*$/, '');

const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rnd = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
const tok = () => { try { return JSON.parse(localStorage.getItem(K) || 'null') } catch (e) { return null } };
const keep = j => {
  const o = tok() || {};
  localStorage.setItem(K, JSON.stringify({ at: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000, rt: j.refresh_token || o.rt, rtT: j.refresh_token ? Date.now() : o.rtT }));
  return j.access_token;
};
async function tokenCall(body) {
  const r = await fetch(AUTH + 'token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: CLIENT, scope: SCOPE, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Login Microsoft: ' + String(j.error_description || j.error || r.status).split(/\r?\n/)[0]);
  return j;
}

/* Satu kali klik = satu "job". Tab bantu dibuka SINKRON di handler klik (supaya tidak diblokir browser), lalu dikabari via BroadcastChannel. */
export function startJob() {
  const id = rnd(9), w = window.open('auth.html#job=' + id, '_blank');
  if (!w) throw new Error('Tab baru diblokir browser. Izinkan pop-up untuk situs ini lalu klik lagi.');
  let bc = null, last = { msg: 'Menyiapkan data WO...' };
  try { bc = new BroadcastChannel('gpaMs') } catch (e) { }
  const J = {
    id, w, bc,
    say(o) {
      last = o; if (bc) bc.postMessage({ job: id, ...o });
      if (o.go || o.err) try { localStorage.setItem('msJob', JSON.stringify({ job: id, ...o })) } catch (e) { }
    },
    close() { if (bc) bc.close(); bc = null },
  };
  if (bc) bc.addEventListener('message', e => { if (e.data && e.data.job === id && e.data.ready) J.say(last) });   // tab baru siap: kirim ulang status terakhir
  return J;
}

function waitAuth(J, state) {
  return new Promise((res, rej) => {
    let done = false;
    const fin = (f, v) => { if (done) return; done = true; clearTimeout(to); removeEventListener('storage', st); if (J.bc) J.bc.removeEventListener('message', bm); f(v) };
    const take = o => { if (o && o.q && new URLSearchParams(o.q).get('state') === state) fin(res, o.q) };
    const bm = e => take(e.data), st = e => { if (e.key === 'msAuthRes' && e.newValue) try { take(JSON.parse(e.newValue)) } catch (x) { } };
    if (J.bc) J.bc.addEventListener('message', bm);
    addEventListener('storage', st);
    const to = setTimeout(() => fin(rej, new Error('Login Microsoft tidak selesai dalam 5 menit. Klik lagi untuk mencoba.')), 300e3);
  });
}

async function token(J, fresh) {
  const t = tok();
  if (!fresh && t && t.at && Date.now() < t.exp) return t.at;
  if (!fresh && t && t.rt && Date.now() - (t.rtT || 0) < RT_AGE) { try { return keep(await tokenCall({ grant_type: 'refresh_token', refresh_token: t.rt })) } catch (e) { } }
  if (J.w.closed) throw new Error('Tab OneDrive ditutup sebelum login.');
  const ver = rnd(48), state = J.id + '.' + rnd(9);
  const ch = b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ver))));
  J.say({ msg: 'Membuka login Microsoft...' });
  J.w.location.href = AUTH + 'authorize?' + new URLSearchParams({ client_id: CLIENT, response_type: 'code', response_mode: 'query', redirect_uri: REDIR(), scope: SCOPE, state, code_challenge: ch, code_challenge_method: 'S256' });
  const p = new URLSearchParams(await waitAuth(J, state));
  if (p.get('error')) throw new Error('Login Microsoft: ' + String(p.get('error_description') || p.get('error')).split(/\r?\n/)[0]);
  return keep(await tokenCall({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: REDIR(), code_verifier: ver }));
}

async function graph(at, method, path, body, type) {
  const r = await fetch(G + path, { method, headers: { Authorization: 'Bearer ' + at, ...(type ? { 'Content-Type': type } : {}) }, body });
  const j = await r.json().catch(() => ({})), e = j.error || {};
  if (r.ok) return j;
  const msg = r.status === 423 || e.code === 'resourceLocked' || e.code === 'notAllowed' && /lock/i.test(e.message || '')
    ? 'File "' + FILE + '" sedang terkunci (mungkin dibuka di aplikasi Excel desktop). Tutup dulu lalu klik lagi.'
    : 'OneDrive: ' + (e.message || e.code || ('HTTP ' + r.status));
  throw Object.assign(new Error(msg), { status: r.status, code: e.code });
}
const enc = p => p.split('/').map(encodeURIComponent).join('/');
const upload = (at, blob) => graph(at, 'PUT', '/me/drive/root:/' + enc(FOLDER + '/' + FILE) + ':/content', blob, XT);
const mkdir = at => graph(at, 'POST', '/me/drive/root/children', JSON.stringify({ name: FOLDER, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }), 'application/json').catch(e => { if (e.status !== 409) throw e });

/* makeBlob(): () => Blob xlsx. Mengembalikan driveItem (webUrl = alamat file di Excel online). */
export async function sendToOneDrive(J, makeBlob) {
  try {
    let at = await token(J);
    J.say({ msg: 'Mengirim data WO ke OneDrive...' });
    const blob = await makeBlob();
    let it;
    try { it = await upload(at, blob) }
    catch (e) {
      if (e.status === 401) { at = await token(J, true); it = await upload(at, blob) }        // token dicabut / kedaluwarsa: login ulang sekali
      else if (e.status === 404) { await mkdir(at); it = await upload(at, blob) }            // folder belum ada
      else throw e;
    }
    J.say({ go: it.webUrl });
    return it;
  } catch (e) { J.say({ err: e.message }); throw e }
  finally { setTimeout(() => J.close(), 3000) }
}
export const msForget = () => { try { localStorage.removeItem(K); localStorage.removeItem('msJob'); localStorage.removeItem('msAuthRes') } catch (e) { } };
