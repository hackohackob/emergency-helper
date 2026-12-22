// Нощен вид: през нощната смяна цветовете от дизайна се сменят с тъмни.
// Променливите се наследяват, затова текстът върху жълто или оранжево си остава тъмен.
const DARK = { '--i': '#EAF1F8', '--m': '#B3C3D3', '--r': '#FF9CA7', '--b': '#8FB6FF', '--g': '#55D6A5', '--p': '#CBB0FF' };
const LIGHT = { '--i': '#0F2438', '--m': '#33475B', '--r': '#8A1C2B', '--b': '#0F3F9E', '--g': '#0A5A3D', '--p': '#4F2C7A' };
const TEXT = { '#0F2438': 'i', '#33475B': 'm', '#52667A': 'm', '#8A1C2B': 'r', '#B01C30': 'r', '#1F5FE0': 'b', '#0B7A53': 'g', '#0A6344': 'g', '#6B3FA0': 'p', '#8A5A00': 'm' };
const BACK = { '#fff': '#1A2C3F', '#EDF2F6': '#0C1724', '#E1E9F0': '#2C4259', '#D5DFE8': '#34495F', '#C5D2DF': '#4A6078', '#0F2438': '#36587D', '#0F2439': '#13253A', '#FFE9A8': '#4D3E10', '#FBC9CE': '#55202A', '#FFD9DC': '#55202A', '#FDECEE': '#55202A', '#E1EAFF': '#1D3663', '#CFDEFF': '#1D3663', '#CDE9DD': '#134433', '#D5F2E3': '#134433', '#BFE8D6': '#134433', '#E3F5EC': '#134433', '#D9EEF0': '#134049' };
const BRIGHT = new Set(['#FFB81C', '#FFC933', '#FF8A3D', '#8FD8B9']);
const LINE = { '#0F2438': '#8CA3BA', '#52667A': '#8CA3BA', '#D3DDE7': '#2C4259', '#E1E9F0': '#2C4259', '#C5D2DF': '#4A6078', '#fff': '#1A2C3F', '#0B7A53': '#2FA877', '#0E6E7A': '#3BB3C0' };
const text = c => TEXT[c] ? `var(--${TEXT[c]})` : c;

export function paint(p) {
  if (!p) return p; const q = { ...p }, s = p.style;
  if (p.stroke) q.stroke = text(p.stroke);
  if (s) {
    const z = q.style = { ...s }, bg = s.background; if (s.color) z.color = text(s.color);
    if (BACK[bg]) { z.background = BACK[bg]; Object.assign(z, DARK); z.color ||= 'var(--i)'; }
    else if (BRIGHT.has(bg)) { Object.assign(z, LIGHT); z.color ||= 'var(--i)'; }
    for (const k of ['border', 'borderTop', 'borderBottom']) if (typeof s[k] === 'string') z[k] = s[k].replace(/#[0-9A-Fa-f]{3,6}/, c => LINE[c] || c);
  }
  return q;
}
