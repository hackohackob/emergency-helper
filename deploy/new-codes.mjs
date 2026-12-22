// Издава нов код на отделението и нов ПИН на първия редактор. Показва ги само тук. Одобрените телефони остават, без тези на редактора.
//   ssh hackohackob.com 'cd ~/emergency-helper && node --env-file=.env deploy/new-codes.mjs'
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { randomBytes, randomInt, scryptSync } from 'node:crypto';
const file = process.env.DB_FILE; if (!file || !existsSync(file)) { console.error('Не намирам базата. Пусни го с --env-file=.env от папката на приложението.'); process.exit(1); }
const six = () => String(randomInt(0, 1e6)).padStart(6, '0'), hash = p => { const s = randomBytes(16); return s.toString('hex') + ':' + scryptSync(p, s, 32).toString('hex'); };
const db = new DatabaseSync(file); db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
const who = db.prepare("SELECT id, name FROM people WHERE id='admin' AND ed=1").get() || db.prepare('SELECT id, name FROM people WHERE ed=1 ORDER BY ord').get(), code = six(), pin = six();
db.prepare("INSERT INTO meta VALUES('code',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(hash(code));
if (who) { db.prepare('UPDATE people SET pin=? WHERE id=?').run(hash(pin), who.id); db.prepare('DELETE FROM approvals WHERE person=?').run(who.id); }
db.exec('DELETE FROM fails; COMMIT'); db.close();
console.log(`\nЗапиши си ги, няма да се покажат пак:\n  Код на отделението: ${code}${who ? `\n  ПИН на ${who.name}: ${pin}` : ''}\n`);
