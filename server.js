// Сървър на приложението. Само Node 22.13+, без други пакети.
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomInt, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { propose, ask, learn } from './ai.js';
import { SEED } from './seed.js';
import { readSchedule } from './schedule.js';

const HERE = dirname(fileURLToPath(import.meta.url)), PUB = join(HERE, 'public');
const env = process.env, PORT = +(env.PORT || 3000), DB_FILE = env.DB_FILE || join(HERE, 'data', 'app.db');
mkdirSync(dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY, ord REAL, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS contacts(id TEXT PRIMARY KEY, ord REAL, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY, ord REAL, name TEXT NOT NULL, role TEXT, ed INTEGER NOT NULL DEFAULT 0, pin TEXT);
CREATE TABLE IF NOT EXISTS shifts(day TEXT, person TEXT, v TEXT, PRIMARY KEY(day, person));
CREATE TABLE IF NOT EXISTS lists(k TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS marks(scope TEXT, item TEXT, json TEXT NOT NULL, PRIMARY KEY(scope, item));
CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY, mime TEXT, data BLOB, at TEXT);
CREATE TABLE IF NOT EXISTS devices(token TEXT PRIMARY KEY, at TEXT);
CREATE TABLE IF NOT EXISTS approvals(device TEXT REFERENCES devices(token) ON DELETE CASCADE, person TEXT REFERENCES people(id) ON DELETE CASCADE, at TEXT, PRIMARY KEY(device, person));
CREATE TABLE IF NOT EXISTS fails(k TEXT PRIMARY KEY, n INTEGER, until INTEGER);
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, at TEXT, person TEXT, what TEXT, key TEXT, before TEXT, after TEXT);`);

const one = (q, ...a) => db.prepare(q).get(...a), all = (q, ...a) => db.prepare(q).all(...a), run = (q, ...a) => db.prepare(q).run(...a);
const meta = (k, v) => v === undefined ? one('SELECT v FROM meta WHERE k=?', k)?.v : run('INSERT INTO meta VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, String(v));
const sha = s => createHash('sha256').update(s).digest('hex');
const hash = p => { const s = randomBytes(16); return s.toString('hex') + ':' + scryptSync(p, s, 32).toString('hex'); };
const same = (p, h) => { const [s, x] = (h || '').split(':'); return !!x && timingSafeEqual(scryptSync(p, Buffer.from(s, 'hex'), 32), Buffer.from(x, 'hex')); };
const pin6 = () => String(randomInt(0, 1e6)).padStart(6, '0'), nowIso = () => new Date().toISOString();
const bump = () => meta('rev', +(meta('rev') || 0) + 1);
const tx = f => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

/* първо пускане, или смяна на кода с DEPT_CODE / на ПИН-а с ADMIN_PIN */
if (!meta('rev')) tx(() => {
  SEED.entries.forEach((e, i) => run('INSERT INTO entries VALUES(?,?,?)', e.id, i, JSON.stringify(e)));
  SEED.contacts.forEach((e, i) => run('INSERT INTO contacts VALUES(?,?,?)', e.id, i, JSON.stringify(e)));
  const code = env.DEPT_CODE || pin6(), pin = env.ADMIN_PIN || pin6();
  if (!/^\d{6}$/.test(code) || !/^\d{6}$/.test(pin)) throw new Error('DEPT_CODE и ADMIN_PIN трябва да са по 6 цифри');
  meta('code', hash(code)); run('INSERT INTO people(id,ord,name,role,ed,pin) VALUES(?,?,?,?,1,?)', 'admin', 0, env.ADMIN_NAME || 'Администратор', 'Редактор', hash(pin)); meta('rev', 1);
  console.log(`\nПърво пускане. Запиши си тези числа, няма да се покажат пак:\n  Код на отделението (за всеки нов телефон): ${env.DEPT_CODE ? '(от DEPT_CODE)' : code}\n  ПИН на „${env.ADMIN_NAME || 'Администратор'}“: ${env.ADMIN_PIN ? '(от ADMIN_PIN)' : pin}\n`);
}); else {
  if (/^\d{6}$/.test(env.DEPT_CODE || '') && !same(env.DEPT_CODE, meta('code'))) { meta('code', hash(env.DEPT_CODE)); run('DELETE FROM devices'); console.log('Кодът на отделението е сменен. Всички телефони го въвеждат наново.'); }
}

for (const [k, v] of Object.entries(SEED.lists)) run('INSERT OR IGNORE INTO lists VALUES(?,?)', k, JSON.stringify(v));

if (!all('PRAGMA table_info(people)').some(c => c.name === 'gone')) db.exec('ALTER TABLE people ADD COLUMN gone INTEGER NOT NULL DEFAULT 0');
/* хората и смените идват от schedule-maker, ако е на същия сървър; кой е редактор и ПИН-ът остават тук */
function linked() {
  const x = readSchedule(); if (!x || meta('sched') === x.sig) return x;
  tx(() => { const ids = new Set(x.people.map(p => p.id)); x.people.forEach((p, i) => run('INSERT INTO people(id,ord,name,role,ed,gone) VALUES(?,?,?,?,0,0) ON CONFLICT(id) DO UPDATE SET ord=excluded.ord, name=excluded.name, role=excluded.role, gone=0', p.id, i + 10, p.t, p.r));
    for (const p of all("SELECT id FROM people WHERE id LIKE 's-%' AND gone=0")) if (!ids.has(p.id)) run('UPDATE people SET gone=1 WHERE id=?', p.id);
    meta('sched', x.sig); bump(); });
  return x;
}

if (process.argv.includes('--init')) { db.close(); process.exit(0); } // само създава базата

/* всеки ден копие на базата, пазят се последните 14 */
const BACK = env.BACKUP_DIR || join(dirname(DB_FILE), 'backups'); mkdirSync(BACK, { recursive: true });
function backup() { try { const f = join(BACK, 'app-' + new Date().toISOString().slice(0, 10) + '.db'); if (existsSync(f)) return; db.prepare('VACUUM INTO ?').run(f); readdirSync(BACK).filter(x => /^app-\d{4}-\d\d-\d\d\.db$/.test(x)).sort().slice(0, -14).forEach(x => unlinkSync(join(BACK, x))); } catch (e) { console.error('Копието на базата не стана:', e.message); } }
backup(); setInterval(backup, 36e5).unref();

class Bad extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
/* грешни опити: след limit заключва за 15 минути, после двойно */
function guard(k, limit) { const f = one('SELECT * FROM fails WHERE k=?', k); if (f && f.until > Date.now()) throw new Bad('Твърде много грешни опити. Пробвай след ' + Math.ceil((f.until - Date.now()) / 60000) + ' мин.', 429);
  return ok => { if (ok) return run('DELETE FROM fails WHERE k=?', k); const n = (f?.n || 0) + 1; run('INSERT INTO fails VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n, until=excluded.until', k, n, n % limit ? 0 : Date.now() + 9e5 * 2 ** Math.min(6, n / limit - 1)); }; }

/* проверка на съдържанието: приема се само познатото */
const S = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const ID = /^[\w-]{1,40}$/, COL = ['yellow', 'red', 'green', 'blue'];
function block(b) {
  if (!b || typeof b !== 'object') return null; const t = S(b.t, 2000);
  switch (b.k) {
    case 'p': case 'c': case 'h': case 't': return { k: b.k, t };
    case 'need': return { k: 'need', t, ...(S(b.r, 1000).trim() ? { r: S(b.r, 1000) } : {}) };
    case 'n': return { k: 'n', t, col: COL.includes(b.col) ? b.col : 'yellow' };
    case 'i': return { k: 'i', t: S(b.t, 200), src: /^\/photo\/[a-f0-9]{24}$/.test(b.src || '') ? b.src : '', pos: ['left', 'right', 'full'].includes(b.pos) ? b.pos : 'right' };
    case 'l': return /^https?:\/\/[^\s"<>]+$/i.test(b.url || '') ? { k: 'l', t, url: S(b.url, 500) } : ID.test(b.to || '') ? { k: 'l', t, to: b.to } : null;
  } return null;
}
function entry(e) {
  if (!ID.test(e?.id || '') || !['how', 'find', 'problems'].includes(e.s) || !S(e.t, 200).trim()) throw new Bad('Невалидно описание');
  return { id: e.id, s: e.s, t: S(e.t, 200).trim(), sum: S(e.sum, 300).trim(), ...(e.tag && e.s === 'problems' ? { tag: 'Сега' } : {}), ...(e.flag ? { flag: true } : {}), b: (Array.isArray(e.b) ? e.b : []).slice(0, 80).map(block).filter(Boolean) };
}
const SCOPE = /^(stock|\d{4}-\d\d-\d\d[DN])$/;
const row = x => { if (!ID.test(x?.id || '') || !S(x.t, 120).trim()) throw new Bad('Невалиден ред'); return { id: x.id, ...(x.g ? { g: true } : {}), t: S(x.t, 120).trim() }; };
const mark = (scope, v) => scope === 'stock' ? { n: Math.max(1, Math.min(99, Math.round(+v.n) || 1)), ...(v.ok ? { ok: true } : {}) } : { by: S(v.by, 80), at: /^\d\d:\d\d$/.test(v.at) ? v.at : '' };
const log = (person, what, key, before, after) => run('INSERT INTO history(at,person,what,key,before,after) VALUES(?,?,?,?,?,?)', nowIso(), person, what, key, before ?? null, after ?? null);

function data(dev) {
  const from = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10), sched = {};
  const lk = linked(); if (lk) { for (const d in lk.sched) if (d >= from) sched[d] = lk.sched[d]; } else for (const x of all('SELECT * FROM shifts WHERE day>=?', from)) (sched[x.day] ||= {})[x.person] = x.v;
  const sn = new Map((lk?.people || []).map(p => [p.id, p.sn]));
  const marks = {}, since = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  for (const x of all("SELECT * FROM marks WHERE scope='stock' OR scope>=?", since)) (marks[x.scope] ||= {})[x.item] = JSON.parse(x.json);
  return { rev: +meta('rev'), marks, lists: Object.fromEntries(all('SELECT * FROM lists').map(x => [x.k, JSON.parse(x.json)])), entries: all('SELECT json FROM entries ORDER BY ord').map(x => JSON.parse(x.json)), support: all('SELECT json FROM contacts ORDER BY ord').map(x => JSON.parse(x.json)),
    link: lk ? { pub: lk.pub } : null, team: all('SELECT id,name,role,ed FROM people WHERE gone=0 ORDER BY ord').map(x => ({ id: x.id, t: x.name, ...(sn.has(x.id) ? { sn: sn.get(x.id) } : {}), r: x.role || '', ed: !!x.ed })), sched, okd: Object.fromEntries(all('SELECT person FROM approvals WHERE device=?', dev).map(x => [x.person, true])), ai: !!env.ANTHROPIC_API_KEY };
}
const editor = (dev, id) => !!one('SELECT 1 x FROM approvals a JOIN people p ON p.id=a.person WHERE a.device=? AND a.person=? AND p.ed=1 AND p.gone=0', dev, id || '');
const mustEdit = (dev, id) => { if (!editor(dev, id)) throw new Bad('Само одобрен редактор може да прави това', 403); };

function sync(dev, m) {
  const ed = editor(dev, m.as), who = ed ? m.as : 'колега';
  return tx(() => {
    for (const { e: raw } of (m.entries?.put || []).slice(0, 300).reverse()) {
      const old = one('SELECT * FROM entries WHERE id=?', String(raw?.id)); let e = entry(raw);
      if (!ed) { // всеки може да съобщи нов проблем или да каже, че нещо не е вярно
        if (old) { if (!raw.flag) throw new Bad('Само редактор може да променя', 403); e = { ...JSON.parse(old.json), flag: true }; }
        else if (e.s !== 'problems') throw new Bad('Само редактор може да добавя', 403); else e.tag = 'Сега';
      }
      const j = JSON.stringify(e); if (old?.json === j) continue;
      if (old) run('UPDATE entries SET json=? WHERE id=?', j, e.id); else run('INSERT INTO entries VALUES(?,?,?)', e.id, (one('SELECT min(ord) o FROM entries').o ?? 0) - 1, j);
      log(who, 'описание', e.id, old?.json, j);
    }
    const rest = m.entries?.del?.length || m.contacts || m.sched || m.lists; if (rest && !ed) throw new Bad('Само редактор може да променя', 403);
    for (const id of m.entries?.del || []) { const old = one('SELECT json FROM entries WHERE id=?', String(id)); if (old) { run('DELETE FROM entries WHERE id=?', String(id)); log(who, 'описание', String(id), old.json); } }
    for (const x of m.contacts?.put || []) {
      if (!ID.test(x?.id || '') || !S(x.t, 100).trim()) throw new Bad('Невалиден телефон'); const old = one('SELECT json FROM contacts WHERE id=?', x.id), j = JSON.stringify({ id: x.id, t: S(x.t, 100).trim(), d: S(x.d, 200).trim(), tel: S(x.tel, 40).replace(/[^\d+*#,() /-]/g, '').trim() });
      if (old) run('UPDATE contacts SET json=? WHERE id=?', j, x.id); else run('INSERT INTO contacts VALUES(?,?,?)', x.id, (one('SELECT max(ord) o FROM contacts').o ?? 0) + 1, j); log(who, 'телефон', x.id, old?.json, j);
    }
    for (const id of m.contacts?.del || []) { const old = one('SELECT json FROM contacts WHERE id=?', String(id)); run('DELETE FROM contacts WHERE id=?', String(id)); log(who, 'телефон', String(id), old?.json); }
    for (const [k, v] of Object.entries(m.lists || {})) {
      const old = one('SELECT json FROM lists WHERE k=?', k); if (!old || !Array.isArray(v)) throw new Bad('Непознат списък'); const j = JSON.stringify(v.slice(0, 400).map(row));
      run('UPDATE lists SET json=? WHERE k=?', j, k); log(who, 'списък', k, old.json, j);
    }
    for (const [scope, item, v] of (m.marks || []).slice(0, 500)) { // отмята всеки
      if (!SCOPE.test(scope) || !ID.test(item)) throw new Bad('Невалидна отметка'); const old = one('SELECT json FROM marks WHERE scope=? AND item=?', scope, item), j = v ? JSON.stringify(mark(scope, v)) : null;
      if (j) run('INSERT INTO marks VALUES(?,?,?) ON CONFLICT(scope,item) DO UPDATE SET json=excluded.json', scope, item, j); else run('DELETE FROM marks WHERE scope=? AND item=?', scope, item);
      if (scope !== 'stock') log(S(m.as, 40) || 'колега', 'задача', scope + ' ' + item, old?.json, j);
    }
    if (m.sched?.length && readSchedule()) throw new Bad('Графикът се променя в schedule-maker', 409);
    for (const [day, person, v] of m.sched || []) {
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || !one('SELECT 1 x FROM people WHERE id=?', String(person))) continue; const old = one('SELECT v FROM shifts WHERE day=? AND person=?', day, person);
      if (v === 'D' || v === 'N') run('INSERT INTO shifts VALUES(?,?,?) ON CONFLICT(day,person) DO UPDATE SET v=excluded.v', day, person, v); else run('DELETE FROM shifts WHERE day=? AND person=?', day, person);
      log(who, 'смяна', day + ' ' + person, old?.v, v || null);
    }
    bump(); return { rev: +meta('rev') };
  });
}

const aiUse = new Map();
/* колко пъти на час от един телефон и общо на ден, за да не изненада сметката */
function limit(k, n) { const h = (aiUse.get(k) || []).filter(t => t > Date.now() - (k === 'all' ? 864e5 : 36e5)); if (h.length >= n) throw new Bad(k === 'all' ? 'Днес AI получи твърде много въпроси. Пробвай утре.' : 'Твърде много въпроси към AI. Пробвай след малко.', 429); return () => aiUse.set(k, [...h, Date.now()]); }
/* стил на писане: на всеки STYLE_EVERY нови описания AI препрочита всички и обновява наученото.
   Съобщенията на колеги за текущи проблеми не се броят, те не са писани като описания. */
const EVERY = Math.max(1, +env.STYLE_EVERY || 5), written = () => all('SELECT json FROM entries ORDER BY ord').map(x => JSON.parse(x.json)).filter(e => !(e.s === 'problems' && e.tag));
const fresh = l => { const seen = new Set(JSON.parse(meta('styleSeen') || '[]')); return l.filter(e => !seen.has(e.id)).length; };
const style = () => ({ own: meta('styleOwn') || '', learned: meta('styleLearned') || '', left: Math.max(1, EVERY - fresh(written())), every: EVERY });
let learning = null, lastTry = 0;
function relearn() {
  return learning ||= (async () => { const l = written(), before = meta('styleLearned') || ''; if (!l.length) throw new Bad('Още няма описания, от които да се учи');
    const t = await learn({ entries: l, own: meta('styleOwn') || '', learned: before });
    tx(() => { meta('styleLearned', t); meta('styleSeen', JSON.stringify(l.map(e => e.id))); log('AI', 'стил', 'научено', before, t); });
  })().finally(() => { learning = null; });
}
function maybeLearn() { if (!env.ANTHROPIC_API_KEY || learning || Date.now() - lastTry < 6e5 || fresh(written()) < EVERY) return; relearn().then(() => { lastTry = 0; }, e => { lastTry = Date.now(); console.error('Стилът не се обнови:', e.message); }); }
setTimeout(maybeLearn, 3000).unref(); setInterval(maybeLearn, 9e5).unref();

const routes = {
  'POST /api/style': (dev, m) => { mustEdit(dev, m.as); return style(); },
  'POST /api/style/save': (dev, m) => { mustEdit(dev, m.as); const own = S(m.own, 4000).trim(), old = meta('styleOwn') || ''; if (own !== old) tx(() => { meta('styleOwn', own); log(m.as, 'стил', 'указания', old, own); }); return style(); },
  'POST /api/style/learn': async (dev, m) => { mustEdit(dev, m.as); if (!env.ANTHROPIC_API_KEY) throw new Bad('AI още не е включен на сървъра.', 503); limit('s:' + dev, 10)();
    try { await relearn(); } catch (e) { if (e instanceof Bad) throw e; console.error('Стилът не се обнови:', e.message); throw new Bad('AI не отговори. Пробвай пак.', 502); } return style(); },
  'POST /api/pin': (dev, m) => {
    const p = one('SELECT * FROM people WHERE id=? AND ed=1 AND gone=0', String(m.id)); if (!p) throw new Bad('Няма такъв редактор', 404);
    const done = guard('pin:' + p.id, 5), ok = same(String(m.pin), p.pin); done(ok); if (!ok) throw new Bad('Грешен ПИН', 403);
    run('INSERT OR REPLACE INTO approvals VALUES(?,?,?)', dev, p.id, nowIso()); log(p.id, 'одобрен телефон', dev.slice(0, 8)); return { ok: true };
  },
  'POST /api/unapprove': (dev, m) => { run('DELETE FROM approvals WHERE device=? AND person=?', dev, String(m.id)); return { ok: true }; },
  'POST /api/sync': (dev, m) => { const r = sync(dev, m); if (m.entries?.put?.length) setImmediate(maybeLearn); return r; },
  'POST /api/person': (dev, m) => { mustEdit(dev, m.as); const x = m.person || {}, pin = String(m.pin || ''), name = S(x.t, 80).trim(); if (!ID.test(x.id || '') || !name) throw new Bad('Напиши име');
    const lk = linked(); return tx(() => { const old = one('SELECT * FROM people WHERE id=?', x.id); if (lk && !old) throw new Bad('Хората се добавят в schedule-maker', 409); if (lk && x.id.startsWith('s-')) { x.t = old.name; x.r = old.role; }
      if (pin && !/^\d{6}$/.test(pin)) throw new Bad('ПИН-ът е от 6 цифри'); if (x.ed && !pin && !old?.pin) throw new Bad('Редакторът има нужда от ПИН');
      if (old?.ed && !x.ed && one('SELECT count(*) n FROM people WHERE ed=1 AND gone=0').n < 2) throw new Bad('Трябва да остане поне един редактор');
      const h = !x.ed ? null : pin ? hash(pin) : old.pin;
      if (old) run('UPDATE people SET name=?, role=?, ed=?, pin=? WHERE id=?', S(x.t, 80).trim(), S(x.r, 80).trim(), x.ed ? 1 : 0, h, x.id); else run('INSERT INTO people(id,ord,name,role,ed,pin) VALUES(?,?,?,?,?,?)', x.id, (one('SELECT max(ord) o FROM people').o ?? 0) + 1, name, S(x.r, 80).trim(), x.ed ? 1 : 0, h);
      if (old && (pin || !x.ed)) run('DELETE FROM approvals WHERE person=? AND NOT (person=? AND device=?)', x.id, x.ed ? m.as : '', dev); // нов ПИН: старите телефони вече не са одобрени
      if (pin) run('DELETE FROM fails WHERE k=?', 'pin:' + x.id);
      log(m.as, 'човек', x.id, old && JSON.stringify([old.name, old.role, old.ed]), JSON.stringify([name, x.r, !!x.ed, pin ? 'нов ПИН' : ''])); bump(); return { ok: true }; }); },
  'POST /api/person/delete': (dev, m) => { mustEdit(dev, m.as); if (m.id === m.as) throw new Bad('Не можеш да махнеш себе си'); if (String(m.id).startsWith('s-') && linked()) throw new Bad('Хората се махат в schedule-maker', 409); return tx(() => { const old = one('SELECT name FROM people WHERE id=?', String(m.id)); run('DELETE FROM people WHERE id=?', String(m.id)); run('DELETE FROM shifts WHERE person=? AND day>=?', String(m.id), nowIso().slice(0, 10)); log(m.as, 'човек', String(m.id), old?.name); bump(); return { ok: true }; }); },
  'POST /api/ai': async (dev, m) => {
    mustEdit(dev, m.as); if (!env.ANTHROPIC_API_KEY) throw new Bad('AI още не е включен на сървъра. Можеш да добавиш на ръка.', 503);
    const h = (aiUse.get(dev) || []).filter(t => t > Date.now() - 36e5); if (h.length >= 40) throw new Bad('Твърде много заявки към AI. Пробвай след малко.', 429); aiUse.set(dev, [...h, Date.now()]);
    const text = S(m.text, 8000).trim(); if (!text) throw new Bad('Няма текст'); const d = data(dev);
    return propose({ text, id: String(m.id || ''), section: m.section, entries: d.entries, contacts: d.support.map(x => x.t), style: style() });
  },
  /* пита всеки с кода на отделението; нищо не се записва */
  'POST /api/ask': async (dev, m) => {
    if (!env.ANTHROPIC_API_KEY) throw new Bad('AI още не е включен на сървъра.', 503);
    const q = S(m.q, 500).trim(); if (q.length < 2) throw new Bad('Напиши въпрос'); const a = limit('q:' + dev, 30), b = limit('all', +env.ASK_PER_DAY || 400); a(); b();
    const d = data(dev); return ask({ q, entries: d.entries, contacts: d.support, lists: d.lists });
  }
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex', 'Permissions-Policy': 'microphone=(self), camera=(self)',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" };
const body = (req, max) => new Promise((ok, no) => { const c = []; let n = 0; req.on('data', x => { n += x.length; if (n > max) { no(new Bad('Файлът е твърде голям', 413)); req.destroy(); } else c.push(x); }); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), key = req.method + ' ' + url.pathname;
  const send = (code, d, h = {}) => { const j = Buffer.isBuffer(d) ? d : JSON.stringify(d); res.writeHead(code, { ...HEAD, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...h }); res.end(j); };
  try {
    const tok = (req.headers.cookie || '').match(/(?:^|;\s*)ed=([\w-]{40,})/)?.[1], dev = tok ? sha(tok) : '', known = dev && one('SELECT 1 x FROM devices WHERE token=?', dev);
    if (key === 'GET /health') return send(200, { ok: true });
    if (url.pathname.startsWith('/api/') && req.method === 'POST' && req.headers['x-app'] !== 'speshno') throw new Bad('Непозната заявка', 403);
    if (key === 'POST /api/enter') {
      const ip = env.TRUST_PROXY ? (req.headers['x-forwarded-for'] || '').split(',').pop().trim() : req.socket.remoteAddress, a = guard('ip:' + ip, 8), b = guard('all', 60);
      const ok = same(String(JSON.parse(await body(req, 1e3)).code), meta('code')); a(ok); if (!ok) { b(false); throw new Bad('Грешен код', 403); }
      const t = randomBytes(32).toString('base64url'), d = sha(t); run('INSERT INTO devices VALUES(?,?)', d, nowIso());
      const https = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
      return send(200, data(d), { 'Set-Cookie': `ed=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000${https ? '; Secure' : ''}` });
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/photo/')) {
      if (!known) throw new Bad('Въведи кода на отделението', 401);
      if (key === 'GET /api/data') linked(); if (key === 'GET /api/data') return url.searchParams.get('rev') === meta('rev') ? send(200, { same: true }) : send(200, data(dev));
      if (key === 'POST /api/photo') { const d = await body(req, 4e6), mime = d[0] === 0xff && d[1] === 0xd8 ? 'image/jpeg' : d.subarray(1, 4).toString() === 'PNG' ? 'image/png' : d.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : ''; if (!mime) throw new Bad('Това не е снимка');
        const id = randomBytes(12).toString('hex'); run('INSERT INTO photos VALUES(?,?,?,?)', id, mime, d, nowIso()); return send(200, { src: '/photo/' + id }); }
      if (req.method === 'GET' && url.pathname.startsWith('/photo/')) { const p = one('SELECT * FROM photos WHERE id=?', url.pathname.slice(7)); if (!p) throw new Bad('Няма такава снимка', 404); return send(200, Buffer.from(p.data), { 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=31536000, immutable' }); }
      if (routes[key]) return send(200, await routes[key](dev, JSON.parse((await body(req, 3e6)).toString() || '{}')));
      throw new Bad('Няма такъв адрес', 404);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Bad('Няма такъв адрес', 404);
    let f = normalize(join(PUB, decodeURIComponent(url.pathname))); if (!f.startsWith(PUB)) throw new Bad('Няма такъв адрес', 404); if (!extname(f)) f = join(PUB, 'index.html'); if (!existsSync(f)) throw new Bad('Няма такъв файл', 404);
    send(200, readFileSync(f), { 'Content-Type': MIME[extname(f)] || 'application/octet-stream', 'Cache-Control': f.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  } catch (e) { if (!res.headersSent && !res.destroyed) send(e.code >= 400 ? e.code : e instanceof SyntaxError ? 400 : 500, { error: e.code >= 400 ? e.message : 'Нещо се обърка на сървъра' }); if (!(e.code >= 400)) console.error(e); }
}).listen(PORT, env.HOST || undefined, () => console.log('Приложението работи на http://localhost:' + PORT));
