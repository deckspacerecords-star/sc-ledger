import { vehicleData, wikiVehicle } from './api.js';
import { esc, num, compact, store, loading } from './util.js';

const MAX = 3;
// [label, getter(v, w) -> number|string|null, format, 'hi'|'lo'|'' which is better]
const fmtQt = (n) => (n ? (n / 1e6).toFixed(0) + ' Mm/s' : '');
const ROWS = [
  ['Cost'],
  ['Buy price', (v) => v.minBuy || null, (n) => compact(n), 'lo'],
  ['Rent per day', (v) => v.minRent || null, (n) => compact(n), 'lo'],
  ['Claim time', (v, w) => w?.insurance?.claim_time || null, (n) => n.toFixed(1) + ' min', 'lo'],
  ['Size and crew'],
  ['Role', (v, w) => w?.role || w?.career || null],
  ['Cargo', (v, w) => w?.cargo_capacity ?? v.scu ?? null, (n) => num(n) + ' SCU', 'hi'],
  ['Crew', (v, w) => (w?.crew ? (w.crew.min === w.crew.max || !w.crew.min ? String(w.crew.max || w.crew.min) : `${w.crew.min}–${w.crew.max}`) : v.crew || null)],
  ['Length', (v, w) => w?.sizes?.length || v.length || null, (n) => num(n) + ' m', ''],
  ['Mass', (v, w) => w?.mass_total || v.mass || null, (n) => compact(n) + ' kg', ''],
  ['Speed'],
  ['Cruise (SCM)', (v, w) => w?.speed?.scm || null, (n) => num(n) + ' m/s', 'hi'],
  ['Top speed', (v, w) => w?.speed?.max || null, (n) => num(n) + ' m/s', 'hi'],
  ['Pitch / yaw / roll', (v, w) => (w?.agility?.pitch ? `${num(w.agility.pitch)} / ${num(w.agility.yaw)} / ${num(w.agility.roll)}` : null)],
  ['Quantum speed', (v, w) => w?.quantum?.quantum_speed || null, fmtQt, 'hi'],
  ['Quantum range', (v, w) => w?.quantum?.quantum_range || null, (n) => (n / 1e9).toFixed(0) + ' Gm', 'hi'],
  ['Toughness'],
  ['Hull', (v, w) => w?.health || null, (n) => compact(n) + ' HP', 'hi'],
  ['Shields', (v, w) => w?.shield_hp || w?.shield?.hp || null, (n) => compact(n) + ' HP', 'hi'],
  ['Shield regen', (v, w) => w?.shield?.regeneration || null, (n) => compact(n) + ' /s', 'hi'],
  ['Firepower (stock)'],
  ['Pilot DPS', (v, w) => w?.weaponry?.pilot_dps || null, (n) => num(n), 'hi'],
  ['Pilot sustained', (v, w) => w?.weaponry?.pilot_sustained_dps || null, (n) => num(n), 'hi'],
  ['Turret DPS', (v, w) => w?.weaponry?.turret_dps || null, (n) => num(n), 'hi'],
  ['Missiles', (v, w) => w?.weapon_snapshot?.missile_count ?? null, (n) => num(n), 'hi'],
];

export async function shipCompare(view, idList) {
  const { vehicles, byId } = await vehicleData();
  let ids = (idList != null ? String(idList).split(',') : store.get('compare', [])).map(Number).filter((id) => byId.has(id)).slice(0, MAX);
  const wiki = new Map(); // id -> record | null (no data) | undefined (loading)
  const go = () => { store.set('compare', ids); history.replaceState(null, '', '#/ships/compare/' + ids.join(',')); draw(); load(); };
  const load = () => ids.forEach((id) => {
    if (wiki.has(id)) return;
    wiki.set(id, undefined);
    wikiVehicle(byId.get(id)).then((w) => wiki.set(id, w), () => wiki.set(id, null)).then(() => { if (view.querySelector('#cmp')) draw(); });
  });
  const draw = () => {
    const ships = ids.map((id) => byId.get(id));
    const cell = (row) => {
      const [, get, fmt, better] = row;
      const vals = ships.map((v) => { try { return get(v, wiki.get(v.id)); } catch { return null; } });
      const nums = vals.filter((x) => typeof x === 'number' && x > 0);
      const best = better && nums.length > 1 && new Set(nums).size > 1 ? (better === 'hi' ? Math.max(...nums) : Math.min(...nums)) : null;
      return vals.map((x, i) => `<td class="${x === best && best != null ? 'best' : ''}">${x == null || x === '' ? (wiki.get(ships[i].id) === undefined ? '…' : '—') : esc(typeof x === 'number' && fmt ? fmt(x) : x)}</td>`).join('');
    };
    view.innerHTML = `
      <a class="back" href="#/ships">‹ Ships</a>
      <h1>Compare ships</h1>
      <p class="sub">Up to ${MAX} ships side by side. The better figure in each row is highlighted.</p>
      ${ships.length ? `<div class="cmp-wrap"><table class="cmp" id="cmp">
        <thead><tr><th></th>${ships.map((v) => `<th><a href="#/ships/${v.id}">${esc(v.name)}</a><button class="x" data-rm="${v.id}" aria-label="Remove ${esc(v.name)}">✕</button></th>`).join('')}</tr></thead>
        <tbody>${ROWS.map((r) => (r.length === 1 ? `<tr class="grp"><th colspan="${ships.length + 1}">${r[0]}</th></tr>` : `<tr><th>${r[0]}</th>${cell(r)}</tr>`)).join('')}</tbody>
      </table></div>` : '<div class="empty" id="cmp">Add two or three ships to compare them.</div>'}
      <div class="btn-row">${ids.length < MAX ? '<button class="btn" id="add">Add a ship</button>' : ''}${ids.length ? '<button class="btn ghost" id="clear">Clear</button>' : ''}</div>
      ${ships.some((v) => wiki.get(v.id) === null) ? '<p class="note">Some ships have no detailed stats published yet, so only prices and size are shown for them.</p>' : ''}
      <p class="note">Prices are the cheapest in-game offer. Speed, shields and firepower are for the stock loadout.</p>`;
    view.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { ids = ids.filter((id) => id !== Number(b.dataset.rm)); go(); }));
    view.querySelector('#clear')?.addEventListener('click', () => { ids = []; go(); });
    view.querySelector('#add')?.addEventListener('click', pick);
  };
  const pick = () => {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    const close = () => { wrap.remove(); removeEventListener('hashchange', close); };
    addEventListener('hashchange', close);
    wrap.innerHTML = `<div class="sheet" role="dialog" aria-label="Choose a ship">
      <div class="sheet-head"><h3>Add a ship</h3><button class="icon-btn" id="x" aria-label="Close">✕</button></div>
      <div class="controls" style="margin:0 0 8px"><input type="search" id="sq" placeholder="Search ships or manufacturers" autocomplete="off"></div>
      <div class="list" id="sl">${loading()}</div></div>`;
    const list = () => {
      const q = wrap.querySelector('#sq').value.trim().toLowerCase();
      const rows = vehicles.filter((v) => !ids.includes(v.id) && !v.addon && (!q || v.fullName.toLowerCase().includes(q) || v.maker.toLowerCase().includes(q))).slice(0, 80);
      wrap.querySelector('#sl').innerHTML = rows.map((v) => `<button class="row" data-id="${v.id}"><div class="main"><div class="title">${esc(v.name)}</div><div class="meta">${esc(v.maker)}</div></div><div class="side"><div class="big">${v.minBuy ? compact(v.minBuy) : '<span class="muted">—</span>'}</div></div></button>`).join('') || '<div class="empty">No ships match.</div>';
      wrap.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => { ids = [...ids, Number(b.dataset.id)].slice(0, MAX); close(); go(); }));
    };
    wrap.querySelector('#sq').addEventListener('input', list);
    wrap.querySelector('#x').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.body.appendChild(wrap);
    list();
  };
  draw();
  load();
}
