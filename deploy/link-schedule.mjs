// Проверява връзката с schedule-maker и прехвърля първия редактор към неговия човек в графика.
//   node --env-file=.env deploy/link-schedule.mjs "Име Фамилия"
import { DatabaseSync } from 'node:sqlite';
import { readSchedule, scheduleDir } from '../schedule.js';
const x = readSchedule(true), name = process.argv.slice(2).join(' ').trim().toLowerCase();
if (!x) { console.error(scheduleDir() ? `Намерих ${scheduleDir()}, но не разпознах хората вътре. Прати резултата от deploy/inspect-schedule.mjs.` : 'Не намирам schedule-maker. Сложи SCHEDULE_DIR=/път/до/папката в .env'); process.exit(1); }
const n = Object.values(x.sched).reduce((a, d) => a + Object.keys(d).length, 0);
console.log(`Хора: ${x.people.length}\nПубликувани месеци: ${x.pub.join(', ') || 'няма'} (от общо ${x.all})\nСмени в тях: ${n}`);
for (const ym of x.pub.slice(-3)) console.log(`  ${ym}: ${Object.entries(x.sched).filter(([d]) => d.startsWith(ym)).reduce((a, [, d]) => a + Object.keys(d).length, 0)} смени`);
if (!name) process.exit(0);
const me = x.people.filter(p => p.t.toLowerCase() === name); if (me.length !== 1) { console.error('\nНе намирам точно един човек с това име. Нищо не промених.'); process.exit(1); }
const db = new DatabaseSync(process.env.DB_FILE); db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
const old = db.prepare("SELECT * FROM people WHERE id='admin' AND ed=1").get(), to = db.prepare('SELECT * FROM people WHERE id=?').get(me[0].id);
if (!old) { db.exec('ROLLBACK'); console.log('\nРедакторът вече е прехвърлен.'); process.exit(0); }
if (to) db.prepare('UPDATE people SET ed=1, pin=?, gone=0 WHERE id=?').run(old.pin, me[0].id); else db.prepare('INSERT INTO people(id,ord,name,role,ed,pin) VALUES(?,?,?,?,1,?)').run(me[0].id, 10, me[0].t, me[0].r, old.pin);
db.prepare('INSERT OR REPLACE INTO approvals(device,person,at) SELECT device,?,at FROM approvals WHERE person=?').run(me[0].id, 'admin'); db.prepare("DELETE FROM people WHERE id='admin'").run();
db.prepare("UPDATE meta SET v=v+1 WHERE k='rev'").run(); db.exec('COMMIT'); db.close();
console.log('\nГотово: редакторът вече е този човек от графика. ПИН-ът е същият.');
