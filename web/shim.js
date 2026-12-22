/* Stand-alone version: replaces the Claude artifact runtime (claude.use) with Supabase.
   index.html stays the single source of the screens; tools/build-web.js joins the two.
   The URL and publishable key below are public by design: access is controlled by
   row level security: private.members lists who may read, and only admins may write.
   Staff can change one thing, this month's progress on receivables, via set_progress. */
(() => {
'use strict';
const URL_ = 'https://xcysldulfzymproyfghp.supabase.co';
const KEY = 'sb_publishable_dYXCujAJMiZCWSSnuAZ2Mw_BRv4sJvJ';
// two shared accounts, one per role; their passwords are the passphrases
const LOGINS = ['daicho@shinkucho.invalid', 'kanri@shinkucho.invalid'];
const BUCKET = 'files', SIGN_SEC = 7200, RESIGN_MS = 3600e3;
const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif' };
const sb = window.supabase.createClient(URL_, KEY);
const fail = (code, message) => Object.assign(new Error(message || code), { code });
const byId = id => document.getElementById(id);

/* ---------- files: private bucket, opened through short-lived signed links ---------- */
const urls = new Map(); // id -> {u, at}
window.blobUrl = id => { const x = urls.get(id); return x ? x.u : ''; };
async function sign(ids, force) {
  ids = [...new Set(ids)].filter(id => id && (force || !urls.has(id)));
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(ids.slice(i, i + 200), SIGN_SEC);
    if (error) throw error;
    for (const r of data) if (r.signedUrl) urls.set(r.path, { u: r.signedUrl, at: Date.now() });
  }
}
const docIds = d => ((d && d.lines) || []).flatMap(l => Object.values(l.docs || {}).map(x => x && x.id));
const assets = {
  async upload(file) {
    const ext = (/\.([a-z0-9]+)$/i.exec(file.name || '') || [])[1];
    const type = Object.values(TYPES).includes(file.type) ? file.type : TYPES[(ext || '').toLowerCase()];
    if (!type) throw fail('unsupported_type', 'この種類のファイルは添付できません（PDFか写真を選んでください）');
    const id = crypto.randomUUID();
    const { error } = await sb.storage.from(BUCKET).upload(id, file, { contentType: type });
    if (error) throw error;
    await sign([id]).catch(() => {});
    return { id, contentType: type, sizeBytes: file.size };
  },
  async delete(id) { const { error } = await sb.storage.from(BUCKET).remove([id]); if (error) throw error; urls.delete(id); }
};

/* ---------- data: one row per document, kept in step with the server ---------- */
const cache = new Map(); // path -> {data|null, ts}
const subs = [];         // {match, emit}
const time = s => Date.parse(s) || 0;
let ready = false;
function put(path, data, ts) { // returns false when what we hold is as new or newer
  const old = cache.get(path);
  if (old && ts <= old.ts) return false;
  cache.set(path, { data, ts });
  return true;
}
const change = path => ({ path, data: cache.get(path).data });
function emit(paths) { for (const s of subs) { const l = paths.filter(s.match); if (l.length) s.emit(l.map(change)); } }
let queue = Promise.resolve();
const later = f => (queue = queue.then(f).catch(e => console.error(e)));

async function fetchAll() {
  const rows = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await sb.from('docs').select('path,data,updated_at').order('path').range(from, from + 499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}
async function sync() {
  const before = new Map(cache), rows = await fetchAll(), changed = [], seen = new Set();
  for (const r of rows) { seen.add(r.path); if (put(r.path, r.data, time(r.updated_at))) changed.push(r.path); }
  for (const [p, x] of before) if (x.data && !seen.has(p) && cache.get(p) === x) { cache.set(p, { data: null, ts: x.ts }); changed.push(p); }
  const all = rows.flatMap(r => docIds(r.data));
  await sign(all).catch(e => console.error(e));
  return changed;
}
const resync = () => ready && later(async () => emit(await sync()));

function listen() {
  let joined = false;
  sb.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => later(async () => {
    const del = p.eventType === 'DELETE', row = del ? p.old : p.new;
    if (!row || !row.path) return;
    if (!del && row.data === undefined) return resync(); // row too large for a realtime message
    if (!put(row.path, del ? null : row.data, time(del ? p.commit_timestamp : row.updated_at))) return;
    await sign(docIds(row.data)).catch(() => {});
    emit([row.path]);
  })).subscribe(st => { if (st === 'SUBSCRIBED') { if (joined) resync(); joined = true; } });
}
let first = null;
const start = () => first || (first = later(async () => { await sync(); ready = true; listen(); }).then(() => { if (!ready) { first = null; throw fail('unavailable'); } }));

// staff: send only the progress figures that differ from what the server holds
async function setProgress(path, data) {
  const old = (cache.get(path) || {}).data, lines = (data && data.lines) || [];
  if (!path.startsWith('ar/') || !old || old.lines.length !== lines.length) throw fail('stale');
  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i].cur ?? null;
    if (cur === (old.lines[i].cur ?? null)) continue;
    const { data: r, error } = await sb.rpc('set_progress', { p_path: path, p_line: i, p_site: lines[i].site || '', p_cur: cur });
    if (error) { resync(); throw error; }
    put(path, r.data, time(r.updated_at));
  }
  emit([path]);
}

const snap = d => ({ id: d.path.slice(d.path.indexOf('/') + 1), exists: !!d.data, data: () => d.data });
const db = {
  collection: k => ({
    onSnapshot(cb, onErr) {
      const wrap = l => cb({ metadata: { fromCache: false }, docChanges: () => l.map(d => ({ type: d.data ? 'modified' : 'removed', doc: snap(d) })) });
      const match = p => p.startsWith(k + '/');
      start().then(() => { wrap([...cache.keys()].filter(match).map(change).filter(d => d.data)); subs.push({ match, emit: wrap }); }).catch(e => onErr && onErr(e));
    }
  }),
  doc: path => ({
    onSnapshot(cb, onErr) {
      const match = p => p === path;
      start().then(() => { cb(snap(cache.has(path) ? change(path) : { path, data: null })); subs.push({ match, emit: l => cb(snap(l[0])) }); }).catch(e => onErr && onErr(e));
    },
    async set(data) {
      if (role === 'staff') return setProgress(path, data);
      if (data && data.__del) return this.delete();
      const { data: r, error } = await sb.from('docs').upsert({ path, data }).select('updated_at').single();
      if (error) throw error.code === '42501' ? fail('invalid_argument', error.message) : error;
      if (put(path, JSON.parse(JSON.stringify(data)), time(r.updated_at))) emit([path]);
    },
    async delete() {
      const { error } = await sb.from('docs').delete().eq('path', path);
      if (error) throw error;
      const x = cache.get(path); if (x) { cache.set(path, { data: null, ts: x.ts }); emit([path]); }
    }
  })
};
// phones drop the connection in the background, so catch up when the app comes back
let lastSign = Date.now();
function wake() {
  if (document.visibilityState !== 'visible') return;
  resync();
  if (Date.now() - lastSign > RESIGN_MS) { lastSign = Date.now(); sign([...urls.keys()], true).catch(() => { lastSign = 0; }); }
}
document.addEventListener('visibilitychange', wake);
addEventListener('online', wake);
setInterval(() => { if (Date.now() - lastSign > RESIGN_MS) wake(); }, 60e3);

window.claude = { use: async name => name === 'db' ? db : name === 'assets' ? assets : null };

/* ---------- first import: the person picks seed.json, which is never on the site ---------- */
window.pickSeed = () => new Promise((ok, no) => {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
  i.onchange = async () => { try { const d = JSON.parse(await i.files[0].text()); if (!d.ym || !d.ar || !d.ap) throw 0; ok(d); } catch (e) { no(e); } };
  i.oncancel = () => no(new Error('cancelled')); i.click();
});

/* ---------- passphrase screen ---------- */
let running = false, role = null;
function run() {
  if (running) return; running = true;
  byId('gate').remove(); document.body.classList.remove('locked');
  const s = document.createElement('script'); s.src = 'app.js'; document.body.appendChild(s);
}
async function member() { const { data, error } = await sb.rpc('my_role'); if (error) throw error; role = window.LEDGER_ROLE = data || null; return !!data; }
window.switchLogin = () => sb.auth.signOut({ scope: 'local' }); // the page reloads on SIGNED_OUT
function message(t) { byId('gateMsg').textContent = t; }
async function enter() {
  if (await member()) return run();
  await sb.auth.signOut({ scope: 'local' });
  message('このログインには、まだ台帳を見る許可がありません。');
}
byId('gateForm').addEventListener('submit', async e => {
  e.preventDefault();
  const b = byId('gateBtn'), pw = byId('gatePw');
  if (!pw.value) { pw.focus(); return; }
  b.disabled = true; message('');
  try {
    let error;
    for (const email of LOGINS) {
      ({ error } = await sb.auth.signInWithPassword({ email, password: pw.value }));
      if (!error || error.code !== 'invalid_credentials') break;
    }
    if (error) message(error.code === 'invalid_credentials' ? '合言葉が違います。' : error.status === 429 ? '何度も間違えたため、しばらく待ってからもう一度お試しください。' : 'つながりませんでした。通信を確認してください。');
    else { pw.value = ''; await enter(); }
  } catch (_) { message('つながりませんでした。通信を確認してください。'); }
  b.disabled = false;
});
sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && running) location.reload(); });
sb.auth.getSession().then(async ({ data }) => {
  if (data.session) await enter();
}).catch(() => message('つながりませんでした。通信を確認して、開き直してください。')).finally(() => { const g = byId('gate'); if (g) g.classList.add('on'); });
})();
