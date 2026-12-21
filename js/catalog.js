import { craftedCard, fill } from './links.js';
import { vehicleData, itemData, hiddenSites, siteMissions, missionsForSite } from './api.js';
import { star } from './favs.js';
import { esc, num, price, compact, age, debounce, store, chips, empty, SYSTEMS } from './util.js';

const img = (src, cls) => (src ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="${cls}"></div>`);
const PAGE = 80;

// ---------- Ships ----------

export async function shipList(view) {
  const { vehicles } = await vehicleData();
  const st = store.get('ships', { q: '', show: 'All', sort: 'name' });
  let shown = PAGE;
  const forSale = vehicles.filter((v) => v.minBuy).length;

  view.innerHTML = `
    <h1>Ships & vehicles</h1>
    <p class="sub">${vehicles.length} ships and vehicles · ${forSale} sold in-game for aUEC right now.</p>
    <div class="chips"><a class="chip on" href="#/ships">All ships</a><a class="chip" href="#/ships/compare">Compare</a></div>
    <div class="controls">
      <input type="search" id="q" placeholder="Search ships or manufacturers" value="${esc(st.q)}" autocomplete="off">
      <select id="sort" aria-label="Sort"><option value="name">Sort: name</option><option value="cheap">Sort: price, low first</option><option value="dear">Sort: price, high first</option><option value="scu">Sort: cargo</option></select>
    </div>
    <div id="chips"></div>
    <div class="list" id="list"></div>`;
  view.querySelector('#sort').value = st.sort;

  const draw = () => {
    view.querySelector('#chips').innerHTML = chips(['All', 'For sale', 'Rentable', 'Ground'], st.show, 'data-show');
    view.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => { st.show = b.dataset.show; shown = PAGE; draw(); }));
    const q = st.q.trim().toLowerCase();
    let rows = vehicles.filter((v) => (!q || v.fullName.toLowerCase().includes(q) || v.maker.toLowerCase().includes(q))
      && (st.show === 'All' || (st.show === 'For sale' && v.minBuy) || (st.show === 'Rentable' && v.minRent) || (st.show === 'Ground' && v.ground)));
    const sorters = {
      cheap: (a, b) => (a.minBuy || Infinity) - (b.minBuy || Infinity), dear: (a, b) => b.minBuy - a.minBuy, scu: (a, b) => b.scu - a.scu,
    };
    if (sorters[st.sort]) rows = [...rows].sort(sorters[st.sort]);
    view.querySelector('#list').innerHTML = (rows.length ? rows.slice(0, shown).map((v) => `
      <a class="row" href="#/ships/${v.id}">
        ${img(v.photo, 'thumb')}
        <div class="main">
          <div class="title">${esc(v.name)} ${v.concept ? '<span class="tag">Concept</span>' : ''}</div>
          <div class="meta">${esc(v.maker)}${v.scu ? ` · ${num(v.scu)} SCU` : ''}${v.crew ? ` · crew ${esc(v.crew)}` : ''}</div>
        </div>
        <div class="side">
          <div class="big">${v.minBuy ? compact(v.minBuy) : '<span class="muted">—</span>'}</div>
          <div class="small">${v.minBuy ? 'aUEC' : v.minRent ? 'rent ' + compact(v.minRent) : 'not sold'}</div>
        </div>
      </a>`).join('') : empty('No ships match.'))
      + (rows.length > shown ? `<button class="btn ghost more" id="more">Show more (${rows.length - shown})</button>` : '');
    view.querySelector('#more')?.addEventListener('click', () => { shown += PAGE; draw(); });
    store.set('ships', st);
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; shown = PAGE; draw(); }));
  view.querySelector('#sort').addEventListener('change', (e) => { st.sort = e.target.value; draw(); });
  draw();
}

const shopRows = (rows, key, none) => (rows.length ? rows.map((r) => `
  <div class="row static">
    <div class="main"><div class="title">${esc(r.terminal_name)}</div><div class="meta">${esc(r.loc)}</div></div>
    <div class="side"><div class="big">${price(r[key])}</div><div class="small">${age(r.date_modified)} ago</div></div>
  </div>`).join('') : empty(none));

export async function shipDetail(view, id) {
  const { byId } = await vehicleData();
  const v = byId.get(Number(id));
  if (!v) { view.innerHTML = empty('Ship not found.'); return; }
  const dims = [v.length, v.width, v.height].every((n) => n > 0) ? `${v.length} × ${v.width} × ${v.height} m` : '—';
  view.innerHTML = `
    <a class="back" href="#/ships">‹ Ships</a>
    ${v.photo ? img(v.photo, 'hero') : ''}
    <h1 style="margin-top:12px">${esc(v.fullName)} ${star('ship', v.id)}</h1>
    <p class="sub">${esc(v.maker)}${v.concept ? ' · concept, not yet flyable' : ''}${v.ground ? ' · ground vehicle' : ''}</p>
    <div class="stats">
      <div class="stat"><div class="k">Buy from</div><div class="v gold">${v.minBuy ? compact(v.minBuy) : '—'}</div><div class="d">${v.minBuy ? 'aUEC in-game' : 'Not sold in-game'}</div></div>
      <div class="stat"><div class="k">Rent from</div><div class="v">${v.minRent ? compact(v.minRent) : '—'}</div><div class="d">${v.minRent ? 'aUEC per day' : 'Not rentable'}</div></div>
      <div class="stat"><div class="k">Cargo</div><div class="v">${num(v.scu)}</div><div class="d">SCU</div></div>
      <div class="stat"><div class="k">Crew</div><div class="v">${esc(v.crew || '—')}</div><div class="d">${v.pad ? 'Pad ' + esc(v.pad) : ''}</div></div>
      <div class="stat"><div class="k">Size</div><div class="v" style="font-size:15px">${dims}</div><div class="d">${v.mass ? compact(v.mass) + ' kg' : ''}</div></div>
    </div>
    <div class="btn-row">
      ${v.concept || v.addon ? '' : `<a class="btn" href="#/loadouts/${v.id}">Build a loadout</a>`}
      <button class="btn ghost" id="cmpadd">Compare</button>
      ${/^https:\/\/robertsspaceindustries\.com\//.test(v.store) ? `<a class="btn ghost" href="${esc(v.store)}" target="_blank" rel="noopener noreferrer">Pledge store page</a>` : ''}
    </div>
    <h2>Where to buy</h2><div class="list">${shopRows(v.buys, 'price_buy', 'No in-game shop sells this right now.')}</div>
    <h2>Where to rent (per day)</h2><div class="list">${shopRows(v.rents, 'price_rent', 'No rental desk offers this right now.')}</div>`;
  view.querySelector('#cmpadd').addEventListener('click', () => {
    const ids = [...new Set([...store.get('compare', []).map(Number), v.id])].slice(-3);
    location.hash = '#/ships/compare/' + ids.join(',');
  });
}

// ---------- Items ----------

export const itemsNav = (on) => `<div class="chips">${[['Shop prices', '#/items'], ['Hidden loot sites', '#/items/loot'], ['Crafting', '#/items/craft'], ['Decor', '#/items/decor']]
  .map(([t, h]) => `<a class="chip${t === on ? ' on' : ''}" href="${h}">${t}</a>`).join('')}</div>`;

/** Places that stay off the starmap until a mission or a close fly-by reveals them. */
export async function lootSites(view, find) {
  const { sites, bodies, kinds, total } = await hiddenSites();
  const st = { body: null, ...store.get('loot', { q: '', sys: 'All', kind: 'All types' }) };
  if (find) { st.q = find; st.sys = 'All'; st.kind = 'All types'; st.withMission = false; }
  st.body = null; // null = everywhere, '' = deep space, otherwise a planet or moon
  let missions = null, missionErr = '';
  const forSite = (s) => (missions ? missionsForSite(missions, s) : []);
  const missionSheet = (s) => {
    const list = forSite(s);
    const byGiver = new Map();
    for (const m of list) { if (!byGiver.has(m.giver)) byGiver.set(m.giver, []); byGiver.get(m.giver).push(m); }
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    const close = () => { wrap.remove(); removeEventListener('hashchange', close); };
    addEventListener('hashchange', close);
    wrap.innerHTML = `<div class="sheet" role="dialog" aria-label="Missions for ${esc(s.name)}">
      <div class="sheet-head"><h3>${esc(s.name)} ${star('site', [s.name, s.parent, s.sys].join('|'), { name: s.name, kind: s.kind, sys: s.sys, parent: s.parent })}</h3><button class="icon-btn" id="x" aria-label="Close">✕</button></div>
      <div class="list">
        <p class="sub" style="margin:0 0 10px">${esc([s.kind, s.sys, s.parent !== s.sys ? s.parent : ''].filter(Boolean).join(' · '))}</p>
        ${list.length ? `<p class="note" style="margin:0 0 10px">Accept one of these in the Contracts app on your mobiGlas. It marks one ${esc(s.kind.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()))} on your map; the game picks which one when you accept, so you may need to take it more than once to get this exact site.</p>
        ${[...byGiver].map(([giver, ms]) => `<div class="src"><div class="src-h">${esc(giver || 'Open contract')}</div><div class="legs">${ms.map((m) => `<div class="leg">
          <div><a class="swap" href="#/missions/${esc(m.id)}"><strong>${esc(m.title)}</strong> ›</a></div>
          <div class="meta wrap">${esc([m.systems.length ? 'Offered in ' + m.systems.join(', ') : 'Any system', m.standing ? 'needs rank ' + m.standing : 'no rank needed', m.legal ? '' : 'illegal', m.combat ? 'combat' : '', m.reward ? price(m.reward) + ' aUEC' : ''].filter(Boolean).join(' · '))}</div>
        </div>`).join('')}</div></div>`).join('')}`
    : `<p class="note" style="margin:0">${esc(missionErr ? 'Couldn\'t load missions: ' + missionErr : missions ? 'No contract in the game data sends you to this kind of site. ' + (s.kind === 'Contested zone' ? 'Contested zones sit inside Pyro\'s outlaw stations and need keycards rather than a mission.' : 'It has to be found by flying there and scanning.') : 'Missions are still loading. Close this and try again in a moment.')}</p>`}
      </div></div>`;
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('#x').addEventListener('click', close);
    document.body.appendChild(wrap);
  };
  if (!['All types', ...kinds].includes(st.kind)) st.kind = 'All types';
  view.innerHTML = `
    <h1>Hidden loot sites</h1>
    <p class="sub">${num(total)} places the starmap hides until a mission marks them or you find them yourself: abandoned facilities, derelict outposts, shuttered stations and contested zones.</p>
    ${itemsNav('Hidden loot sites')}
    <div class="controls">
      <input type="search" id="q" placeholder="Search by site, planet or moon" value="${esc(st.q)}" autocomplete="off">
      <select id="kind" aria-label="Type">${['All types', ...kinds].map((k) => `<option${k === st.kind ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select>
    </div>
    <div id="sys"></div>
    <div class="chips" id="mfilter"></div>
    <h2>System map</h2>
    <div id="map"></div>
    <div id="where"></div>
    <div class="list" id="list"></div>
    <p class="note">Tap a site to see the contracts that put that kind of site on your map, and who offers them.</p>
    <p class="note">The map shows which planet or moon each site is on. The game's data has no surface coordinates for them, so fly to the body, then scan or follow a mission marker to find the exact spot.</p>
    <p class="note">Locations come from the game's own map data. It records where these sites are, not which crates spawn there, so treat each as a place to search for weapons, armor and components rather than a guaranteed drop.</p>`;
  const draw = () => {
    view.querySelector('#sys').innerHTML = chips(SYSTEMS, st.sys, 'data-sys');
    view.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => { st.sys = b.dataset.sys; st.body = null; draw(); }));
    const q = st.q.trim().toLowerCase();
    const inKind = sites.filter((s) => st.kind === 'All types' || s.kind === st.kind);
    const count = (sys, body) => inKind.filter((s) => s.sys === sys && s.body === body).reduce((n, s) => n + s.count, 0);
    const node = (sys, body, label, cls, sub) => {
      const n = count(sys, body);
      return `<button class="body ${cls}${n ? '' : ' none'}${st.body === body && st.bodySys === sys ? ' on' : ''}" data-body="${esc(body)}" data-bsys="${esc(sys)}" ${n ? '' : 'disabled'}>
        <span class="dot"></span><span class="bname">${esc(label)}</span>${sub ? `<span class="bsub">${esc(sub)}</span>` : ''}<span class="bcount">${n || '–'}</span></button>`;
    };
    view.querySelector('#map').innerHTML = SYSTEMS.slice(1).filter((sys) => st.sys === 'All' || st.sys === sys).map((sys) => {
      // Only bodies that have a hidden site, or a moon that does.
      const planets = bodies.filter((b) => b.sys === sys && !b.moon && (count(sys, b.name) || bodies.some((m) => m.moon && m.parent === b.name && count(sys, m.name))));
      return `<div class="sysmap"><div class="sysname">${esc(sys)}</div><div class="orbit">
        <div class="col">${node(sys, '', 'Deep space', 'star', 'stations, belts')}</div>
        ${planets.map((p) => `<div class="col">${node(sys, p.name, p.name, 'planet', p.designation)}${bodies.filter((b) => b.moon && b.parent === p.name).map((m) => node(sys, m.name, m.name, 'moon', '')).join('')}</div>`).join('')}
      </div></div>`;
    }).join('');
    view.querySelectorAll('[data-body]').forEach((b) => b.addEventListener('click', () => {
      const same = st.body === b.dataset.body && st.bodySys === b.dataset.bsys;
      st.body = same ? null : b.dataset.body; st.bodySys = same ? null : b.dataset.bsys;
      draw();
      if (!same) view.querySelector('#where').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    view.querySelector('#where').innerHTML = st.body != null ? `<div class="btn-row"><span class="tag blue" style="padding:6px 10px;font-size:13px">Showing ${esc(st.body || 'deep space')} · ${esc(st.bodySys)}</span><button class="btn ghost" id="allbodies" style="height:32px">Show all</button></div>` : '';
    view.querySelector('#allbodies')?.addEventListener('click', () => { st.body = null; draw(); });
    view.querySelector('#mfilter').innerHTML = `<button class="chip${st.withMission ? ' on' : ''}" id="mf">${missions ? 'Only sites a mission reveals' : missionErr ? 'Missions unavailable' : 'Loading missions…'}</button>`;
    view.querySelector('#mf').addEventListener('click', () => { if (!missions) return; st.withMission = !st.withMission; draw(); });
    const rows = inKind.filter((s) => (st.sys === 'All' || s.sys === st.sys) && (!st.withMission || !missions || forSite(s).length) && (st.body == null || (s.body === st.body && s.sys === st.bodySys))
      && (!q || s.name.toLowerCase().includes(q) || s.parent.toLowerCase().includes(q)));
    let last = '';
    view.querySelector('#list').innerHTML = rows.length ? rows.map((s) => {
      const head = [s.sys, s.parent !== s.sys ? s.parent : ''].filter(Boolean).join(' · ');
      const h = head !== last ? `<h2>${esc(head)}</h2>` : '';
      last = head;
      const nm = forSite(s).length;
      return `${h}<button class="row" data-site="${rows.indexOf(s)}">
        <div class="main">
          <div class="title">${esc(s.name)}${s.count > 1 ? ` <span class="tag">×${s.count}</span>` : ''}</div>
          <div class="meta">${esc([s.kind, s.designation].filter(Boolean).join(' · '))}</div>
          ${s.desc ? `<div class="meta wrap">${esc(s.desc)}</div>` : ''}
        </div>
        <div class="side">${missions ? (nm ? `<div class="big">${nm}</div><div class="small">mission${nm > 1 ? 's' : ''} ›</div>` : '<div class="small">no mission ›</div>') : ''}</div>
      </button>`;
    }).join('') : empty('No hidden sites match.');
    view.querySelectorAll('[data-site]').forEach((b) => b.addEventListener('click', () => missionSheet(rows[b.dataset.site])));
    store.set('loot', { q: st.q, sys: st.sys, kind: st.kind, withMission: !!st.withMission });
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; draw(); }));
  view.querySelector('#kind').addEventListener('change', (e) => { st.kind = e.target.value; draw(); });
  draw();
  siteMissions().then((m) => { missions = m; }, (e) => { missionErr = e.message; }).then(() => { if (view.querySelector('#mfilter')) draw(); });
}

export async function itemList(view) {
  const { items, sections } = await itemData();
  const st = store.get('items', { q: '', section: 'All sections', category: 'All categories', sort: 'name' });
  let shown = PAGE;

  view.innerHTML = `
    <h1>Items</h1>
    <p class="sub">${num(items.length)} items with shop prices: ship components, weapons, armor, clothing and more.</p>
    ${itemsNav('Shop prices')}
    <div class="controls">
      <input type="search" id="q" placeholder="Search items" value="${esc(st.q)}" autocomplete="off">
      <select id="section" aria-label="Section">${['All sections', ...sections].map((s) => `<option${s === st.section ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <select id="category" aria-label="Category"></select>
      <select id="sort" aria-label="Sort"><option value="name">Sort: name</option><option value="cheap">Sort: price, low first</option><option value="dear">Sort: price, high first</option></select>
    </div>
    <div class="list" id="list"></div>`;
  view.querySelector('#sort').value = st.sort;

  const draw = () => {
    const inSection = items.filter((i) => st.section === 'All sections' || i.section === st.section);
    const cats = ['All categories', ...[...new Set(inSection.map((i) => i.category))].sort()];
    if (!cats.includes(st.category)) st.category = 'All categories';
    const catSel = view.querySelector('#category');
    catSel.innerHTML = cats.map((c) => `<option${c === st.category ? ' selected' : ''}>${esc(c)}</option>`).join('');
    catSel.hidden = st.section === 'All sections';
    const q = st.q.trim().toLowerCase();
    let rows = inSection.filter((i) => (st.category === 'All categories' || i.category === st.category) && (!q || i.name.toLowerCase().includes(q)));
    const sorters = { cheap: (a, b) => (a.minBuy || Infinity) - (b.minBuy || Infinity), dear: (a, b) => b.minBuy - a.minBuy };
    if (sorters[st.sort]) rows = [...rows].sort(sorters[st.sort]);
    view.querySelector('#list').innerHTML = (rows.length ? rows.slice(0, shown).map((i) => `
      <a class="row" href="#/items/${i.id}">
        <div class="main"><div class="title">${esc(i.name)}</div><div class="meta">${esc(i.section)} · ${esc(i.category)}</div></div>
        <div class="side"><div class="big">${i.minBuy ? price(i.minBuy) : '<span class="muted">—</span>'}</div><div class="small">${i.rows.length} shop${i.rows.length === 1 ? '' : 's'}</div></div>
      </a>`).join('') : empty('No items match.'))
      + (rows.length > shown ? `<button class="btn ghost more" id="more">Show more (${num(rows.length - shown)})</button>` : '');
    view.querySelector('#more')?.addEventListener('click', () => { shown += PAGE; draw(); });
    store.set('items', st);
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; shown = PAGE; draw(); }));
  view.querySelector('#section').addEventListener('change', (e) => { st.section = e.target.value; st.category = 'All categories'; shown = PAGE; draw(); });
  view.querySelector('#category').addEventListener('change', (e) => { st.category = e.target.value; shown = PAGE; draw(); });
  view.querySelector('#sort').addEventListener('change', (e) => { st.sort = e.target.value; draw(); });
  draw();
}

export async function itemDetail(view, id) {
  const { byId } = await itemData();
  const it = byId.get(Number(id));
  if (!it) { view.innerHTML = empty('Item not found.'); return; }
  const buys = it.rows.filter((r) => r.price_buy > 0).sort((a, b) => a.price_buy - b.price_buy);
  const sells = it.rows.filter((r) => r.price_sell > 0).sort((a, b) => b.price_sell - a.price_sell);
  view.innerHTML = `
    <a class="back" href="#/items">‹ Items</a>
    <h1>${esc(it.name)} ${star('item', it.id)}</h1>
    <p class="sub">${esc(it.section)} · ${esc(it.category)}</p>
    <div class="stats">
      <div class="stat"><div class="k">Cheapest</div><div class="v gold">${price(it.minBuy)}</div><div class="d">${esc(buys[0]?.terminal_name || '')}</div></div>
      <div class="stat"><div class="k">Most expensive</div><div class="v">${price(buys.at(-1)?.price_buy)}</div><div class="d">${esc(buys.at(-1)?.terminal_name || '')}</div></div>
      <div class="stat"><div class="k">Shops</div><div class="v">${buys.length}</div><div class="d">stocking it</div></div>
    </div>
    <h2>Where to buy</h2><div class="list">${shopRows(buys, 'price_buy', 'No shop sells this right now.')}</div>
    ${sells.length ? `<h2>Where to sell</h2><div class="list">${shopRows(sells, 'price_sell', '')}</div>` : ''}
    <div id="xlinks"></div>`;
  fill(view, '#xlinks', craftedCard(it.name));
}
