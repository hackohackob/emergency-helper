// Пуска приложението с празна база и гледа дали тръгва и дали пази данните от непознати.
import test from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'speshno-')), PORT = 20000 + process.pid % 20000, U = `http://127.0.0.1:${PORT}`;
let srv;
test.before(async () => {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env: { ...process.env, PORT, HOST: '127.0.0.1', DB_FILE: join(dir, 'app.db'), DEPT_CODE: '112112', ADMIN_PIN: '123456', ADMIN_NAME: 'Тест', SCHEDULE_DIR: 'off', ANTHROPIC_API_KEY: '' }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(U + '/health')).ok) return; } catch {} await new Promise(r => setTimeout(r, 200)); }
  throw new Error('Приложението не тръгна');
});
test.after(() => { srv.kill(); rmSync(dir, { recursive: true, force: true }); });
const enter = code => fetch(U + '/api/enter', { method: 'POST', headers: { 'X-App': 'speshno' }, body: JSON.stringify({ code }) });

test('страницата и файловете се отварят', async () => { for (const p of ['/', '/app.js', '/app.css', '/sw.js']) assert.equal((await fetch(U + p)).status, 200, p); });
test('без код няма данни', async () => {
  assert.equal((await fetch(U + '/api/data')).status, 401);
  assert.equal((await fetch(U + '/api/sync', { method: 'POST', headers: { 'X-App': 'speshno' }, body: '{}' })).status, 401);
  assert.equal((await enter('000000')).status, 403);
});
test('с код данните идват', async () => {
  const r = await enter('112112'); assert.equal(r.status, 200);
  const d = await fetch(U + '/api/data', { headers: { Cookie: r.headers.get('set-cookie').split(';')[0] } }); assert.equal(d.status, 200);
  assert.ok((await d.json()).team.some(x => x.t === 'Тест'));
});
