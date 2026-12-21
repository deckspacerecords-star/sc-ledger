export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const num = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');

/** aUEC price, or a dash when there is none. */
export const price = (n) => (Number(n) > 0 ? num(n) : '—');

export function compact(n) {
  n = Number(n) || 0;
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (a >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return num(n);
}

/** Short relative age from a unix timestamp (seconds) or ISO string. */
export function age(ts) {
  if (!ts) return '';
  const t = typeof ts === 'number' ? ts * 1000 : Date.parse(ts);
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return 'now';
  if (s < 3600) return Math.round(s / 60) + 'm';
  if (s < 86400 * 2) return Math.round(s / 3600) + 'h';
  if (s < 86400 * 60) return Math.round(s / 86400) + 'd';
  return Math.round(s / (86400 * 30)) + 'mo';
}

export function debounce(fn, ms = 150) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const store = {
  get(k, d) { try { const v = localStorage.getItem('scl:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('scl:' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};

export const SYSTEMS = ['All', 'Stanton', 'Pyro', 'Nyx'];

export function chips(values, current, attr = 'data-chip') {
  return `<div class="chips">${values.map((v) => `<button class="chip${v === current ? ' on' : ''}" ${attr}="${esc(v)}">${esc(v)}</button>`).join('')}</div>`;
}

export const loading = (msg = 'Loading live data…') => `<div class="loading">${esc(msg)}</div>`;
export const empty = (msg) => `<div class="empty">${esc(msg)}</div>`;
