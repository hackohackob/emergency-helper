// Връзката между екраните и сървъра: зареждане, запис, снимки, глас, работа без интернет
import { diff } from './diff.js';
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
class Fail extends Error { constructor(m, code) { super(m); this.code = code; } }
async function call(path, opt = {}) {
  let r; try { r = await fetch(path, { credentials: 'same-origin', ...opt, headers: { 'X-App': 'speshno', ...(opt.headers || {}) } }); } catch { throw new Fail('Няма връзка с интернет', 0); }
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Fail(j.error || 'Нещо се обърка. Пробвай пак.', r.status); return j;
}
const post = (path, d) => call(path, { method: 'POST', body: JSON.stringify(d), headers: { 'Content-Type': 'application/json' } });
const pick = d => ({ entries: d.entries, support: d.support, team: d.team, sched: d.sched, okd: d.okd, lists: d.lists, marks: d.marks, link: d.link || null, ai: !!d.ai });

export const api = window.ED_APP = {
  data: null, gate: false, queue: get('queue', []), busy: false, me: get('me', ''),
  async boot() {
    try { this.data = await call('/api/data'); put('data', this.data); }
    catch (e) { if (e.code === 401) { this.gate = true; put('data', null); this.queue = []; put('queue', []); } else { this.data = get('data', null); if (!this.data) throw e; this.offline = true; } }
  },
  start() { if (!this.data) return { scr: 'pin', pinFor: '*', entries: [], support: [], team: [], sched: {}, okd: {}, lists: { stock: [], D: [], N: [] }, marks: {} }; const me = this.data.team.some(x => x.id === this.me) ? this.me : ''; return { ...pick(this.data), me }; },
  /* цветът около приложението следва смяната */
  sky(c) { const n = !!c.renderVals().night; if (n === this.dark) return; this.dark = n; document.documentElement.classList.toggle('night', n); },
  attach(c) { this.c = c; this.sky(c); setInterval(() => { if (!document.hidden) c.forceUpdate(); }, 60000); this.mark(c.state); this.offer(); setInterval(() => { if (!document.hidden) this.poll(); }, 15000); document.addEventListener('visibilitychange', () => { if (!document.hidden) { c.forceUpdate(); this.poll(); } }); addEventListener('online', () => this.poll()); if (this.offline) c.say('Няма интернет. Виждаш последното запазено.'); this.flush(); },
  /* инсталиране: Android и компютър дават бутон, при iPhone става от Споделяне */
  install() { const p = this.promptEv; if (!p) return; p.prompt(); p.userChoice.then(x => { this.promptEv = null; this.c.setState({ inst: '' }); if (x.outcome === 'accepted') this.c.say('Инсталирано'); }); },
  offer() { if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return; if (this.promptEv) this.c?.setState({ inst: 'btn' }); else if (/iPhone|iPad/.test(navigator.userAgent)) this.c?.setState({ inst: 'ios' }); },
  mark(s) { this.E = s.entries; this.C = s.support; this.D = s.sched; this.L0 = s.lists; this.M = s.marks; },
  /* всяка промяна на екрана се праща към сървъра */
  changed(c) {
    this.sky(c);
    const s = c.state; if (s.me !== this.me) { this.me = s.me; put('me', s.me); }
    if (!this.data) return; const m = {};
    const cmp = (a, b) => { const old = new Map(a.map(x => [x.id, x])), ids = new Set(b.map(x => x.id)); return { put: b.filter(x => old.get(x.id) !== x), del: a.filter(x => !ids.has(x.id)).map(x => x.id) }; };
    if (s.entries !== this.E) { const x = cmp(this.E, s.entries); if (x.put.length || x.del.length) m.entries = { put: x.put.map(e => ({ e })), del: x.del }; }
    if (s.support !== this.C) { const x = cmp(this.C, s.support); if (x.put.length || x.del.length) m.contacts = x; }
    const two = (A, B, none) => { const x = []; for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) { const a = A[k] || {}, b = B[k] || {}; if (a !== b) for (const p of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[p] !== b[p]) x.push([k, p, b[p] || none]); } return x; };
    if (s.sched !== this.D) { const x = two(this.D, s.sched, ''); if (x.length) m.sched = x; }
    if (s.marks !== this.M) { const x = two(this.M, s.marks, null); if (x.length) m.marks = x; }
    if (s.lists !== this.L0) { const x = {}; for (const k in s.lists) if (s.lists[k] !== this.L0[k]) x[k] = s.lists[k]; if (Object.keys(x).length) m.lists = x; }
    this.mark(s); if (Object.keys(m).length) { this.queue.push({ ...m, as: s.me }); put('queue', this.queue); this.flush(); }
  },
  async flush() {
    if (this.busy || !this.queue.length) return; this.busy = true;
    try { while (this.queue.length) { const x = await post('/api/sync', this.queue[0]); this.data.rev = x.rev - 1; this.queue.shift(); put('queue', this.queue); } }
    catch (e) { if (e.code === 0 || e.code >= 500) { if (!this.warned) this.c.say('Няма връзка. Ще се запази, щом се върне.'); this.warned = true; clearTimeout(this.rt); this.rt = setTimeout(() => this.flush(), 8000); } else { this.queue.shift(); put('queue', this.queue); if (e.code === 401) location.reload(); this.c.say(e.message); this.data.rev = -1; } this.busy = false; return; }
    this.busy = false; this.warned = false; this.poll();
  },
  async poll() {
    if (!this.data || this.busy) return; if (this.queue.length) return this.flush(); if (this.c.state.prev) return;
    try { const d = await call('/api/data?rev=' + this.data.rev); if (d.same || this.queue.length || this.busy || this.c.state.prev) return; this.apply(d); } catch (e) { if (e.code === 401) location.reload(); }
  },
  apply(d) { this.data = d; put('data', d); const s = pick(d); this.mark(s); this.c.setState(s); },
  async enter(code) { const d = await post('/api/enter', { code }); this.data = d; this.gate = false; put('data', d); const s = pick(d); this.mark(s); return s; },
  pin: (id, pin) => post('/api/pin', { id, pin }),
  unapprove: id => post('/api/unapprove', { id }).catch(() => {}),
  async person(person, pin) { await post('/api/person', { as: this.me, person, pin }); if (this.data) this.data.rev = -1; },
  async delPerson(id) { await post('/api/person/delete', { as: this.me, id }); this.data.rev = -1; },
  /* снимката се смалява на телефона; така се маха и мястото, записано в нея */
  async photo(file) {
    let img; try { img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(file); }); } catch { throw new Fail('Тази снимка не може да се отвори', 1); }
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .82)); return (await call('/api/photo', { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } })).src;
  },
  /* глас: слуша на къси части, защото Android повтаря думи при непрекъснато слушане */
  listen(live, done) {
    this.stop(true); const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return done('', 'Този браузър не слуша. Ползвай микрофона на клавиатурата.');
    const L = this.L = { text: '', part: '', on: true, live, done }; const join = () => (L.text + ' ' + L.part).trim();
    const go = () => { const r = L.r = new SR(); r.lang = 'bg-BG'; r.interimResults = true; r.continuous = false;
      r.onresult = e => { L.part = Array.from(e.results).map(x => x[0].transcript).join(' '); L.live(join()); };
      r.onerror = e => { if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) L.err = 'Няма достъп до микрофона. Напиши го или го разреши в браузъра.'; else if (e.error === 'network') L.err = 'Диктовката иска интернет'; };
      r.onend = () => { L.text = join(); L.part = ''; if (this.L !== L) return; if (L.on && !L.err) setTimeout(() => { if (this.L === L && L.on) try { go(); } catch {} }, 150); else { this.L = null; L.done(L.text, L.err); } };
      r.start(); };
    try { go(); } catch { this.L = null; done('', 'Диктовката не тръгна. Напиши го.'); }
  },
  stop(drop) { const L = this.L; if (!L) return; L.on = false; if (drop) { this.L = null; try { L.r.abort(); } catch {} return; } try { L.r.stop(); } catch {} setTimeout(() => { if (this.L === L) { this.L = null; L.done((L.text + ' ' + L.part).trim(), L.err); } }, 1500); },
  ask: q => post('/api/ask', { q }),
  style(what, own) { return post('/api/style' + (what ? '/' + what : ''), { as: this.me, own }); },
  async plan(id, text, section, entries) {
    const x = await post('/api/ai', { as: this.me, id, text, section });
    const ch = x.entries.map(e => { const o = entries.find(y => y.id === e.target); if (!o) return { on: true, isNew: true, e: { id: 'n' + Date.now() + Math.random().toString(36).slice(2, 6), s: e.s, t: e.t, sum: e.sum, ...(e.active ? { tag: 'Сега' } : {}), b: e.b } }; const { flag, ...y } = o; return { on: true, isNew: false, e: { ...y, t: e.t, sum: e.sum, ...(e.sum !== o.sum ? { sumOld: o.sum || 'празно' } : {}), b: diff(o.b, e.b) } }; });
    return { ask: x.check.length ? x.check : null, ch: [...ch.filter(y => !y.isNew), ...ch.filter(y => y.isNew)] };
  }
};
addEventListener('beforeinstallprompt', e => { e.preventDefault(); api.promptEv = e; api.offer(); });
addEventListener('appinstalled', () => api.c?.setState({ inst: '' }));
