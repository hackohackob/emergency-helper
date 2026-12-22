// Чете хората и публикуваните смени от schedule-maker на същия сървър. Само чете, никога не пише там.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const ROLE = { N: 'Медицинска сестра', DA: 'Лекарски асистент', P: 'Парамедик', HA: 'Здравен асистент' }, ORDER = Object.keys(ROLE);
const YM = /(?<!\d)(20\d\d-(?:0[1-9]|1[0-2]))(?!\d)/, SKIP = /^(node_modules|\.git|public|static|.*(backup|\bbak\b|demo|test|old|tmp).*)$/i;
export const scheduleDir = () => { const d = process.env.SCHEDULE_DIR || join(homedir(), 'schedule-maker'); return d !== 'off' && existsSync(d) ? d : ''; };
const isObj = x => x && typeof x === 'object' && !Array.isArray(x), person = x => isObj(x) && typeof x.name === 'string' && x.name.trim() && ROLE[x.role] && x.id !== undefined;
const on = v => v === true || v === 1 || v === '1' || v === 'true';

/* търси в стойността хора и месеци по вида им, където и да са */
function scan(v, ym, found, depth = 0) {
  if (depth > 9 || v === null || v === undefined) return;
  if (typeof v === 'string') { if (/^\s*[[{]/.test(v)) try { scan(JSON.parse(v), ym, found, depth + 1); } catch {} return; }
  if (typeof v !== 'object') return;
  if (person(v)) { found.people.push(v); return; }
  if (isObj(v)) {
    const own = Object.values(v).map(x => typeof x === 'string' && x.length < 40 && (x.match(/(?<!\d)(20\d\d-(?:0[1-9]|1[0-2]))$/) || [])[1]).find(Boolean) || ym;
    const assign = typeof v.assign === 'string' ? (() => { try { return JSON.parse(v.assign); } catch { return null; } })() : v.assign;
    if (isObj(assign) && 'published' in v && own) { found.months.push({ ym: own, published: on(v.published), assign }); return; }
    for (const [k, x] of Object.entries(v)) scan(x, (k.match(YM) || [])[1] || (isObj(x) || typeof x === 'string' ? own : ym), found, depth + 1);
  } else for (const x of v) scan(x, ym, found, depth + 1);
}
function files(root) {
  const out = []; (function walk(d, n) { for (const f of readdirSync(d, { withFileTypes: true })) { if (SKIP.test(f.name)) continue; const p = join(d, f.name); if (f.isDirectory()) { if (n < 4) walk(p, n + 1); } else if (f.isFile() && /\.(json|db|sqlite3?)$/i.test(f.name) && !/^(package|package-lock|tsconfig|manifest)/.test(f.name)) { const s = statSync(p); let m = s.mtimeMs; if (existsSync(p + '-wal')) m = Math.max(m, statSync(p + '-wal').mtimeMs); if (s.size && s.size < 6e7) out.push({ p, m, k: p + m + s.size }); } } })(root, 0);
  return out.sort((a, b) => b.m - a.m); // най-новият файл е първи
}
function readFile(p) {
  const found = { people: [], months: [] }, ym = (basename(p).match(YM) || [])[1];
  if (extname(p).toLowerCase() === '.json') scan(JSON.parse(readFileSync(p, 'utf8')), ym, found);
  else { const db = new DatabaseSync(p, { readOnly: true }); try { for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) for (const row of db.prepare(`SELECT * FROM "${name.replace(/"/g, '""')}" LIMIT 20000`).all()) scan({ ...row }, undefined, found); } finally { db.close(); } }
  return found;
}
const safeId = id => { const s = String(id); return /^[\w-]{1,36}$/.test(s) ? 's-' + s : 's-' + createHash('sha256').update(s).digest('hex').slice(0, 16); };

let last = null, sig = '', checked = 0;
/* връща { people, sched, pub, sig } или null. При грешка пази последното добро */
export function readSchedule(force) {
  if (!force && Date.now() - checked < 10000) return last; checked = Date.now();
  const root = scheduleDir(); if (!root) return last;
  try {
    const list = files(root), s = list.map(f => f.k).join('|'); if (s === sig && last) return last;
    const people = new Map(), months = new Map(); let from = '';
    for (const f of list) { let r; try { r = readFile(f.p); } catch (e) { throw new Error(basename(f.p) + ': ' + e.message); }
      if (r.people.length && (!from || from === f.p)) { from = f.p; for (const x of r.people) if (!x.demo) people.set(String(x.id), x); }
      for (const m of r.months) if (!months.has(m.ym)) months.set(m.ym, m); }
    if (!people.size) return last;
    const act = [...people.values()].filter(x => x.active !== false && x.active !== 0 && x.active !== '0').sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role) || a.name.localeCompare(b.name, 'bg'));
    const short = n => { const w = n.trim().split(/\s+/); return w.length > 1 ? w[0] + ' ' + w[w.length - 1][0] + '.' : n; }, cnt = {}; act.forEach(x => { const k = short(x.name); cnt[k] = (cnt[k] || 0) + 1; });
    const sched = {}, pub = [], known = new Set(act.map(x => String(x.id)));
    for (const m of months.values()) { if (!m.published) continue; pub.push(m.ym); for (const [k, ids] of Object.entries(m.assign)) { const q = k.match(/^(\d{1,2})([DN])$/); if (!q || !Array.isArray(ids)) continue; const day = m.ym + '-' + q[1].padStart(2, '0'); for (const id of ids) if (known.has(String(id))) (sched[day] ||= {})[safeId(id)] = q[2]; } }
    sig = s; last = { people: act.map(x => ({ id: safeId(x.id), t: x.name.trim(), r: ROLE[x.role], sn: cnt[short(x.name)] > 1 ? x.name.trim() : short(x.name) })), sched, pub: pub.sort(), all: months.size, sig: createHash('sha256').update(JSON.stringify([act.map(x => [x.id, x.name, x.role]), pub, sched])).digest('hex') };
  } catch (e) { console.error('Графикът не се прочете сега:', e.message); }
  return last;
}
