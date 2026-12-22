import React from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import make from '../.build/app.js';
const root = createRoot(document.getElementById('root')), vv = window.visualViewport;
const fit = () => { if (vv) { document.documentElement.style.setProperty('--vh', vv.height + 'px'); if (vv.scale === 1) scrollTo(0, 0); } }; if (vv) { vv.addEventListener('resize', fit); fit(); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
const go = () => api.boot().then(() => root.render(React.createElement(make())), () => root.render(React.createElement('div', { style: { padding: 28, fontFamily: "'Sofia Sans', sans-serif", fontSize: 19 } }, React.createElement('p', null, 'Няма връзка със сървъра.'), React.createElement('button', { onClick: go, style: { height: 52, padding: '0 20px', borderRadius: 12, background: '#0F2438', color: '#fff', fontWeight: 700, fontSize: 18 } }, 'Опитай пак'))));
go();
