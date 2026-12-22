// Само чете: показва как schedule-maker пази хората и смените, за да се чете графикът оттам.
// Не показва имена, пароли и лични линкове, само структура, дати и кратки кодове.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { homedir } from 'node:os';
const root = process.argv[2] || join(homedir(), 'schedule-maker'), SKIP = new Set(['node_modules', '.git', 'dist', '.cache']);
const SECRET = /pass|secret|token|key|hash|salt|cookie|session|link|phone|mail|egn|note|reason/i, CODE = /^(\d{4}-\d\d(-\d\d)?|[a-zа-я]{1,3}|day|night|published|draft|available|unavailable|vacation|sick|leave|absent|can|cannot|assigned|off|nurse|paramedic|main|extra|primary|secondary)$/i;
const out = s => console.log(s), files = [];
(function walk(d, n) { for (const f of readdirSync(d, { withFileTypes: true })) { if (SKIP.has(f.name)) continue; const p = join(d, f.name); if (f.isDirectory()) { if (n < 4) walk(p, n + 1); } else if (f.isFile() && files.length < 400) files.push(p); } })(root, 0);
out('## Файлове'); for (const f of files.filter(f => !/^\.env/.test(f.split('/').pop()))) { const s = statSync(f); out(`${relative(root, f)}  ${s.size}  ${s.mtime.toISOString().slice(0, 16)}`); }
out('\n## package.json'); try { const p = JSON.parse(readFileSync(join(root, 'package.json'))); out(JSON.stringify({ main: p.main, type: p.type, scripts: p.scripts, dependencies: p.dependencies })); } catch { out('няма'); }
out('\n## Имена на настройките (без стойности)'); for (const f of readdirSync(root).filter(x => /^\.env/.test(x))) out(f + ': ' + (readFileSync(join(root, f), 'utf8').match(/^[A-Z_0-9]+(?==)/gm) || []).join(', '));
const leaf = (v, k) => v === null ? 'null' : typeof v !== 'string' ? typeof v === 'number' && !SECRET.test(k) ? 'number, напр. ' + v : typeof v : !SECRET.test(k) && CODE.test(v) ? 'string, напр. ' + v : 'string(' + v.length + ')';
function shape(v, k = '', d = 0) {
  if (Array.isArray(v)) return v.length ? { [`[] ${v.length} бр.`]: d > 6 ? '...' : shape(v.reduce((a, b) => JSON.stringify(b ?? '').length > JSON.stringify(a ?? '').length ? b : a), k, d + 1) } : '[] празен';
  if (v && typeof v === 'object') { const ks = Object.keys(v); if (d > 6) return '{...}'; const dyn = ks.length > 3 && ks.every(x => /\d/.test(x) || x.length > 14); if (dyn || (ks.length > 40)) { const e = ks[0]; return { [`{ключ, ${ks.length} бр., вид ${e.replace(/[a-zа-я]/gi, 'x')}}`]: shape(v[e], e, d + 1) }; } return Object.fromEntries(ks.map(x => [/\d{4}-\d\d/.test(x) || x.length < 30 ? x : 'x'.repeat(8), shape(v[x], x, d + 1)])); }
  return leaf(v, k);
}
for (const f of files) { const ext = extname(f).toLowerCase(), size = statSync(f).size;
  if (ext === '.json' && !/package(-lock)?\.json$|tsconfig|manifest/.test(f) && size < 3e7) { out('\n## JSON ' + relative(root, f)); try { out(JSON.stringify(shape(JSON.parse(readFileSync(f))), null, 1).slice(0, 7000)); } catch (e) { out('не се чете: ' + e.message); } }
  if (['.db', '.sqlite', '.sqlite3'].includes(ext) && size) { out('\n## SQLite ' + relative(root, f)); try { const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(f, { readOnly: true });
    for (const t of db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) { out(t.sql + ';'); const n = db.prepare(`SELECT count(*) n FROM "${t.name}"`).get().n, r = db.prepare(`SELECT * FROM "${t.name}" ORDER BY rowid DESC LIMIT 1`).get(); out(`-- ${n} реда; ` + JSON.stringify(r ? Object.fromEntries(Object.entries(r).map(([k, v]) => { if (typeof v === 'string' && /^[[{]/.test(v)) try { return [k, shape(JSON.parse(v), k)]; } catch {} return [k, leaf(v, k)]; })) : null).slice(0, 3000)); } db.close(); } catch (e) { out('не се чете: ' + e.message); } } }
out('\n## Адреси в сървъра'); for (const f of files.filter(f => /\.(js|mjs|cjs|ts)$/.test(f) && !/\/(public|static)\//.test(f))) { const m = readFileSync(f, 'utf8').match(/\.(get|post|put|patch|delete)\(\s*['"`][^'"`]+['"`]|['"`]\/api\/[^'"`\s]*['"`]|(DATA|DB)[A-Z_]*\s*=\s*[^;\n]{0,120}/g); if (m) out(relative(root, f) + ': ' + [...new Set(m)].slice(0, 60).join('  ')); }
