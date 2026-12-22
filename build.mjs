// Превръща дизайна (src/design.dc.html) в React и сглобява public/app.js
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { build } from 'esbuild';

const src = readFileSync('src/design.dc.html', 'utf8');
let html = src.slice(src.indexOf('</helmet>') + 9, src.indexOf('</x-dc>'));
const at = src.indexOf('data-dc-script');
const logic = src.slice(src.indexOf('>\n', at) + 2, src.lastIndexOf('</script>'));
const css = src.slice(src.indexOf('<style>') + 7, src.indexOf('</style>'));

// телефонът на прототипа става цял екран
const swap = (a, b) => { if (!html.includes(a)) throw new Error('няма го в дизайна: ' + a); html = html.replaceAll(a, b); };
swap('width: 390px; height: 844px;', 'width: 100%; max-width: 560px; margin: 0 auto; height: 100%;');
swap('max-height: 806px', 'max-height: calc(100% - 24px)');
swap('<nav style="height: 74px;', '<nav style="height: calc(74px + env(safe-area-inset-bottom)); padding-bottom: env(safe-area-inset-bottom); box-sizing: border-box;');

const VOID = new Set(['img', 'input', 'br']);
const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const q = JSON.stringify;
const ent = s => s.replace(/&nbsp;/g, '\u00a0').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

function path(p, scope) {
  p = p.trim(); if (/^(true|false|null|\d+)$/.test(p)) return p;
  const [h, ...t] = p.split('.'); return (scope.has(h) ? h : 'v.' + h) + t.map(x => '?.' + x).join('');
}
function value(s, scope) {
  const whole = s.match(/^\{\{([^}]+)\}\}$/); if (whole) return path(whole[1], scope);
  if (!s.includes('{{')) return q(ent(s));
  return '[' + s.split(/(\{\{[^}]+\}\})/).filter(Boolean).map(x => x.startsWith('{{') ? path(x.slice(2, -2), scope) : q(ent(x))).join(',') + '].join("")';
}
function style(s, scope) {
  const out = []; let depth = 0, cur = '';
  for (const c of s) { if (c === '(') depth++; if (c === ')') depth--; if (c === ';' && !depth) { out.push(cur); cur = ''; } else cur += c; }
  out.push(cur);
  return '{' + out.filter(x => x.trim()).map(x => { const i = x.indexOf(':'); return camel(x.slice(0, i).trim()) + ':' + value(x.slice(i + 1).trim(), scope); }).join(',') + '}';
}
const NAMES = { class: 'className', for: 'htmlFor', autocomplete: 'autoComplete', inputmode: 'inputMode' };
function props(raw, scope) {
  const o = [];
  for (const m of raw.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) {
    const [, n, v = ''] = m; if (n.startsWith('hint-') || n === '/') continue;
    if (n === 'style') { o.push('style:' + style(v, scope)); continue; }
    const name = NAMES[n] || (/^(aria|data)-/.test(n) ? n : camel(n));
    o.push(q(name) + ':' + (n === 'rows' ? '+' : '') + value(v, scope));
  }
  return '{' + o.join(',') + '}';
}
const attr = (raw, n) => (raw.match(new RegExp('\\b' + n + '="([^"]*)"')) || [])[1];

let i = 0;
function children(end, scope) {
  const out = [];
  while (i < html.length) {
    if (html.startsWith('</', i)) { const j = html.indexOf('>', i), t = html.slice(i + 2, j); if (t !== end) throw new Error('очаквах </' + end + '>, а е </' + t + '> около: ' + html.slice(i - 80, i)); i = j + 1; return out; }
    if (html[i] === '<') {
      const m = html.slice(i).match(/^<([a-zA-Z0-9-]+)((?:\s+[^\s=>]+(?:="[^"]*")?)*)\s*(\/?)>/); if (!m) throw new Error('таг: ' + html.slice(i, i + 80));
      i += m[0].length; const [, t, raw, self] = m;
      if (t === 'sc-if') { const c = children(t, scope); out.push(`(${value(attr(raw, 'value'), scope)})?$F(${c.join(',')}):null`); continue; }
      if (t === 'sc-for') { const as = attr(raw, 'as'), c = children(t, new Set([...scope, as])); out.push(`(${value(attr(raw, 'list'), scope)}||[]).map((${as},$i)=>$K(${as}&&${as}.id||$i,${c.join(',')}))`); continue; }
      const c = VOID.has(t) || self ? [] : children(t, scope);
      out.push(`$h(${q(t)},${props(raw, scope)}${c.length ? ',' + c.join(',') : ''})`); continue;
    }
    let j = html.indexOf('<', i); if (j < 0) j = html.length; const text = html.slice(i, j); i = j;
    if (!text.trim() && (text.includes('\n') || !text)) continue;
    for (const x of text.replace(/\s+/g, ' ').split(/(\{\{[^}]+\}\})/)) if (x) out.push(x.startsWith('{{') ? path(x.slice(2, -2), scope) : q(ent(x)));
  }
  if (end) throw new Error('незатворен ' + end); return out;
}
const tree = children('', new Set());

mkdirSync('.build', { recursive: true });
writeFileSync('.build/app.js', `// генериран файл: промените се правят в src/design.dc.html
import React from 'react';
import { paint } from '../src/night.js';
let $N = false; const $h = (t, p, ...c) => React.createElement(t, $N ? paint(p) : p, ...c), $F = (...c) => $h(React.Fragment, null, ...c), $K = (key, ...c) => $h(React.Fragment, { key }, ...c);
export default function make() {
  class DCLogic extends React.Component { render() { const v = this.renderVals(); $N = !!v.night; return $F(${tree.join(',\n')}); } }
${logic}
  return Component;
}
`);
const faces = [['Sofia Sans', 'sofia-sans', [400, 500, 600, 700, 800]], ['Sofia Sans Extra Condensed', 'sofia-sans-extra-condensed', [600, 700, 800]]];
let ff = ''; mkdirSync('public/fonts', { recursive: true });
for (const [name, dir, ws] of faces) for (const w of ws) for (const [sub, range] of [['cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'], ['latin', 'U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+201C-201F']]) {
  const f = `${dir}-${sub}-${w}-normal.woff2`; copyFileSync(`node_modules/@fontsource/${dir}/files/${f}`, 'public/fonts/' + f);
  ff += `@font-face{font-family:'${name}';font-weight:${w};font-display:swap;src:url(/fonts/${f}) format('woff2');unicode-range:${range}}\n`;
}
writeFileSync('public/app.css', ff + css.trim() + `
html,body{height:100%;overflow:hidden;background:#EDF2F6;overscroll-behavior:none;-webkit-text-size-adjust:100%}
#root{height:var(--vh,100dvh)}
button,label{-webkit-tap-highlight-color:transparent}
button{touch-action:manipulation}
html.night,.night body{background:#0C1724;color-scheme:dark}
.night textarea,.night input{background:transparent}
.night ::placeholder{color:#9FB2C5;opacity:1}
`);
await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: ['safari15', 'chrome100'], define: { 'process.env.NODE_ENV': '"production"' }, outfile: 'public/app.js', legalComments: 'none' });
console.log('готово');
