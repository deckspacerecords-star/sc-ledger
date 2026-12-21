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

// ---------- Share links ----------
// A loadout travels inside the link itself: JSON, compressed where the browser can, as URL-safe base64.

const b64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = (str) => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function pack(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') { try { return 'z' + b64(await pipe(raw, new CompressionStream('deflate-raw'))); } catch { /* fall through */ } }
  return 'j' + b64(raw);
}

/** Text from a link is untrusted: cap its size and strip anything that could become markup. */
const clean = (v, depth = 0) => {
  if (depth > 12) return null;
  if (typeof v === 'string') return v.replace(/[<>]/g, '').slice(0, 300);
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean' || v == null) return v;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => clean(x, depth + 1));
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v).slice(0, 200).map(([k, x]) => [String(k).replace(/[<>"'&]/g, '').slice(0, 80), clean(x, depth + 1)]));
  return null;
};

export async function unpack(str, big) {
  if (!str || str.length > (big ? 600000 : 60000)) throw new Error('bad link');
  let bytes = unb64(str.slice(1));
  if (str[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  else if (str[0] !== 'j') throw new Error('bad link');
  if (bytes.length > (big ? 3000000 : 200000)) throw new Error('bad link');
  const obj = clean(JSON.parse(new TextDecoder().decode(bytes)));
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('bad link');
  return obj;
}

/** Hand a link to the phone's share sheet, or copy it. Reports what happened on the button. */
export async function shareLink(btn, title, url) {
  const done = (t) => { const old = btn.dataset.label || btn.textContent; btn.dataset.label = old; btn.textContent = t; setTimeout(() => { if (btn.isConnected) btn.textContent = old; }, 1800); };
  // Phones and tablets: the system share sheet (Messages, Discord, AirDrop, Copy).
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, url }); return; } catch (e) { if (e?.name === 'AbortError') return; /* sheet refused: copy instead */ }
  }
  try { await navigator.clipboard.writeText(url); done('Link copied ✓'); return; } catch { /* older browser or no permission */ }
  // Last resort: a hidden field and the old copy command, then a box to copy from by hand.
  try {
    const ta = document.createElement('textarea');
    ta.value = url; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, url.length);
    const ok = document.execCommand('copy'); ta.remove();
    if (ok) { done('Link copied ✓'); return; }
  } catch { /* fall through */ }
  prompt('Copy this link to share the loadout:', url);
}

/** Whether this device has the app saved for offline use. */
export function offlineState() {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  return navigator.serviceWorker.controller ? 'ready' : 'pending';
}
export function offlineNote() {
  const s = offlineState();
  const text = s === 'ready' ? 'Offline mode is on. Pages and prices you have opened on this device will load without a connection.'
    : s === 'pending' ? 'Offline mode is being set up. Close and reopen the app once while online to finish.'
      : 'Offline mode is not available in this browser.';
  return `<p class="note" id="offnote" data-state="${s}">${s === 'ready' ? '● ' : '○ '}${text}</p>`;
}
