// Move or back up saved loadouts. A phone keeps them per web address, so they travel as a code.
import { esc, store, pack, unpack } from './util.js';

const PUBLISHED = 'https://deckspacerecords-star.github.io/sc-ledger/';
const here = () => location.origin + location.pathname.replace(/index\.html$/, '');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Keep only records the builders can open. */
function tidy(data) {
  const ship = (Array.isArray(data.s) ? data.s : []).filter((l) => l && l.id && Number.isFinite(Number(l.vehicleId)) && l.swaps && typeof l.swaps === 'object')
    .map((l) => ({ ...l, id: String(l.id), vehicleId: Number(l.vehicleId), name: String(l.name || 'Loadout').slice(0, 40), ship: String(l.ship || ''), cost: Number(l.cost) || 0,
      swaps: Object.fromEntries(Object.entries(l.swaps).filter(([, c]) => c && typeof c === 'object' && c.name)) }));
  const fps = (Array.isArray(data.f) ? data.f : []).filter((l) => l && l.id && l.picks && typeof l.picks === 'object')
    .map((l) => ({ ...l, id: String(l.id), name: String(l.name || 'FPS loadout').slice(0, 40), cost: Number(l.cost) || 0,
      picks: Object.fromEntries(Object.entries(l.picks).filter(([, c]) => c && typeof c === 'object' && c.name).map(([k, c]) => [k, {
        ...c, stats: c.stats && typeof c.stats === 'object' ? c.stats : {}, mounts: Array.isArray(c.mounts) ? c.mounts.filter((m) => m && m.id) : [],
        att: c.att && typeof c.att === 'object' ? Object.fromEntries(Object.entries(c.att).filter(([, a]) => a && typeof a === 'object' && a.name)) : {} }])) }));
  return { ship, fps };
}

const codeOf = (text) => { const t = String(text || '').trim().replace(/\s+/g, ''); const i = t.lastIndexOf('/move/'); return i >= 0 ? t.slice(i + 6) : t; };

export async function movePage(view, incoming) {
  const mine = () => ({ ship: store.get('loadouts', []), fps: store.get('fpsLoadouts', []) });
  let msg = '', pending = null;

  const read = async (text) => {
    const code = codeOf(text);
    if (!code) { msg = '<p class="note bad">Paste a code first.</p>'; return null; }
    try { return tidy(await unpack(code, true)); } catch { msg = '<p class="note bad">That code could not be read. Copy the whole thing and try again.</p>'; return null; }
  };
  const add = (inc) => {
    const cur = mine(); let added = 0, had = 0;
    for (const [key, list, extra] of [['loadouts', cur.ship, inc.ship], ['fpsLoadouts', cur.fps, inc.fps]]) {
      const ids = new Set(list.map((l) => l.id));
      for (const l of extra) { if (ids.has(l.id)) had++; else { list.push(l); ids.add(l.id); added++; } }
      store.set(key, list);
    }
    msg = `<p class="note" style="color:var(--good, #5fd38d)">Added ${plural(added, 'loadout')}${had ? `, ${had} already here` : ''}. <a href="#/loadouts">See ship loadouts ›</a> <a href="#/loadouts/fps">See FPS loadouts ›</a></p>`;
  };

  if (incoming) { pending = await read(incoming); history.replaceState(null, '', '#/loadouts/move'); }

  const draw = async () => {
    const cur = mine(), n = cur.ship.length + cur.fps.length;
    const code = n ? await pack({ v: 1, s: cur.ship, f: cur.fps }) : '';
    const away = here() !== PUBLISHED;
    view.innerHTML = `
      <a class="back" href="#/loadouts">‹ Loadouts</a>
      <h1>Move loadouts</h1>
      <p class="sub">Your phone stores loadouts separately for each web address, and separately again for a home screen icon. This page carries them across.</p>
      ${msg}
      ${pending ? `<div class="row" style="display:block"><div class="title">${plural(pending.ship.length, 'ship loadout')} and ${plural(pending.fps.length, 'FPS loadout')} ready to add</div>
        <div class="meta" style="white-space:normal">${esc([...pending.ship, ...pending.fps].map((l) => l.name).slice(0, 12).join(', '))}</div>
        <div class="btn-row"><button class="btn" id="take">Add them here</button><button class="btn ghost" id="skip">Cancel</button></div></div>` : ''}
      <h2>Saved at this address</h2>
      <p class="note" style="margin-top:0">${plural(cur.ship.length, 'ship loadout')} and ${plural(cur.fps.length, 'FPS loadout')} at ${esc(location.host)}.</p>
      ${n ? `
        ${away ? `<div class="btn-row" style="margin-top:0"><a class="btn" id="send" href="${PUBLISHED}#/loadouts/move/${code}">Send them to the published app</a></div>
        <p class="note">Opens the published app with these loadouts ready to add. Nothing is removed from here.</p>` : ''}
        <h2>${away ? 'Or copy' : 'Copy'} as a code</h2>
        <textarea id="code" readonly rows="4" style="width:100%;font:12px ui-monospace,monospace;word-break:break-all">${code}</textarea>
        <div class="btn-row"><button class="btn ghost" id="copy">Copy code</button></div>` : ''}
      <h2>Add loadouts from a code</h2>
      <textarea id="paste" rows="4" placeholder="Paste a code here" style="width:100%;font:12px ui-monospace,monospace"></textarea>
      <div class="btn-row"><button class="btn" id="load">Add loadouts</button></div>
      <p class="note">Adding never replaces or deletes a loadout you already have. Treat a code like a backup: keep it in your notes and paste it back any time.</p>`;
    view.querySelector('#take')?.addEventListener('click', () => { add(pending); pending = null; draw(); });
    view.querySelector('#skip')?.addEventListener('click', () => { pending = null; msg = ''; draw(); });
    view.querySelector('#copy')?.addEventListener('click', async (e) => {
      const b = e.currentTarget, ta = view.querySelector('#code');
      let ok = false;
      try { await navigator.clipboard.writeText(code); ok = true; } catch { ta.focus(); ta.select(); ta.setSelectionRange(0, code.length); try { ok = document.execCommand('copy'); } catch { /* manual copy */ } }
      b.textContent = ok ? 'Copied ✓' : 'Selected: now tap Copy';
    });
    view.querySelector('#load').addEventListener('click', async () => {
      const inc = await read(view.querySelector('#paste').value);
      if (inc) { if (inc.ship.length + inc.fps.length) add(inc); else msg = '<p class="note bad">That code has no loadouts in it.</p>'; }
      draw();
    });
  };
  await draw();
}
