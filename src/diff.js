// Сравнява старите и новите редове: m показва новото, промененото и махнатото
const sig = b => JSON.stringify([b.k, b.t || '', b.r || '', b.col || '', b.src || '', b.to || '', b.url || '']);
export function diff(a, b) {
  const A = a.map(sig), B = b.map(sig), L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? 1 + L[i + 1][j + 1] : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let del = [], add = [], i = 0, j = 0;
  const flush = () => { for (const y of add) { const k = del.findIndex(x => x.k === y.k); if (k >= 0) { const [old] = del.splice(k, 1); out.push({ ...y, m: 'chg', ok: true, old }); } else out.push({ ...y, m: 'new', ok: true }); } del.forEach(x => out.push({ ...x, m: 'del', ok: true })); del = []; add = []; };
  while (i < a.length || j < b.length) { if (i < a.length && j < b.length && A[i] === B[j]) { flush(); out.push(b[j]); i++; j++; } else if (j >= b.length || (i < a.length && L[i + 1][j] >= L[i][j + 1])) del.push(a[i++]); else add.push(b[j++]); }
  flush(); return out;
}
