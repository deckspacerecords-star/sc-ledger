import { vehicleData, wikiVehicle, wikiItems, wikiSources } from './api.js';
import { esc, num, price, compact, debounce, store, loading, empty, pack, unpack, shareLink } from './util.js';

// Component types shown in the builder, in display order.
const TYPES = {
  WeaponGun: 'Weapons', Missile: 'Missiles', Shield: 'Shields', PowerPlant: 'Power plants',
  Cooler: 'Coolers', QuantumDrive: 'Quantum drive', Radar: 'Radar', WeaponMining: 'Mining lasers',
};

const pretty = (name) => {
  const s = String(name).replace(/^\$/, '').replace(/^hardpoint_/i, '').replace(/_/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Walk the ship's port tree and pull out the component slots worth showing. */
function slotsOf(ports, shipTags) {
  const out = [];
  (function walk(list, path, top, tags) {
    for (const p of list || []) {
      const id = path + '/' + p.name;
      const e = p.equipped_item;
      const here = [...tags, ...(p.port_tags || [])];
      if (e && TYPES[e.type] && e.name && !e.name.includes('PLACEHOLDER')) {
        const size = e.size || p.sizes?.max || 1;
        let min = Math.max(1, p.sizes?.min ?? size), max = Math.max(min, p.sizes?.max ?? size);
        if (max - min > 2) min = max = size;
        const sizes = []; for (let s = min; s <= max; s++) sizes.push(s);
        out.push({
          id, parent: path, label: pretty(top ?? p.name), type: e.type, sizes, tags: here, editable: !!p.editable, count: 1,
          stock: { uuid: e.uuid, name: e.name, size, grade: e.grade || '', cls: e.class || '', maker: e.manufacturer?.name || '' },
        });
      }
      walk(p.ports, id, top ?? p.name, here);
    }
  })(ports, '', null, shipTags || []);
  // A rack of identical missiles becomes one slot with a count.
  const merged = [], seen = new Map();
  for (const s of out) {
    const k = s.type === 'Missile' ? s.parent + '|' + s.stock.uuid : null;
    if (k && seen.has(k)) { seen.get(k).count++; continue; }
    if (k) seen.set(k, s);
    merged.push(s);
  }
  return merged;
}

function statText(type, s) {
  if (!s) return '';
  if (type === 'WeaponGun' && s.dps) return `${num(s.dps)} DPS · ${num(s.sustained || 0)} sustained · ${num(s.alpha)} alpha`;
  if (type === 'Shield' && s.shieldHp) return `${num(s.shieldHp)} HP · ${num(s.regen)}/s regen`;
  if (type === 'PowerPlant' && s.power) return `${num(s.power)} power`;
  if (type === 'Cooler' && s.cooling) return `${num(s.cooling)} cooling`;
  if (type === 'QuantumDrive' && s.qdText) return s.qdText;
  if (type === 'Missile' && s.missileDmg) return `${num(s.missileDmg)} dmg${s.sub ? ' · ' + s.sub : ''}`;
  return '';
}
const sortStat = (type, s) => s?.sustained || s?.dps || s?.shieldHp || s?.power || s?.cooling || s?.qdSpeed || s?.missileDmg || 0;
const spec = (c) => [`S${c.size}`, c.grade && c.cls ? `Grade ${c.grade}` : '', c.cls, c.stats?.sub, c.maker].filter(Boolean).join(' · ');

const saved = () => store.get('loadouts', []);
const snap = (c) => ({ uuid: c.uuid, name: c.name, size: c.size, grade: c.grade, cls: c.cls, maker: c.maker, stats: c.stats, price: c.price, terminal: c.terminal, loc: c.loc, blueprint: c.blueprint || '' });

/** "How to get it" for a part no shop sells: blueprint missions, crafting inputs, ships that carry it. */
export function sourcesHtml(src) {
  const parts = [];
  if (src.craft) {
    const c = src.craft;
    parts.push(`<div class="src-h">Craft it${c.time ? ` · ${esc(c.time)}` : ''}</div>`
      + (c.ingredients.length ? `<div class="meta wrap">Needs ${c.ingredients.map((i) => `${esc(i.name)} ${esc(i.qty)}`).join(', ')}</div>` : ''));
    if (c.byDefault) parts.push('<div class="meta wrap">Blueprint is known by default.</div>');
    for (const g of c.groups) {
      if (!g.missions.length) continue;
      parts.push(`<div class="src-h">Blueprint from missions${g.label ? ` · ${esc(g.label.toLowerCase())}` : ''}${g.chance != null && g.chance < 1 ? ` (${Math.round(g.chance * 100)}%)` : ''}</div>`
        + `<div class="legs">${g.missions.map((m) => `<div class="leg"><a class="swap" href="#/missions/${esc(m.id)}">${esc(m.title)} ›</a><span class="muted">${esc([m.giver, m.systems.join('/'), m.legal === 'Illegal' ? 'illegal' : ''].filter(Boolean).join(' · '))}</span></div>`).join('')}</div>`);
    }
    if (!c.byDefault && !c.groups.some((g) => g.missions.length)) parts.push('<div class="meta wrap">No mission is recorded as awarding this blueprint.</div>');
    if (c.id) parts.push(`<a class="swap" href="#/items/craft/${esc(c.id)}">Open crafting plan ›</a>`);
  }
  if (src.ships.length) parts.push(`<div class="src-h">Comes fitted on</div><div class="meta wrap">${src.ships.map(esc).join(', ')}</div>`);
  if (!parts.length) parts.push('<div class="meta wrap">No shop, blueprint, mission or stock ship is recorded for this part. It is most likely loot or an event or pledge reward.</div>');
  parts.push('<a class="swap" href="#/items/loot">Hidden loot sites ›</a>');
  return parts.join('');
}

// ---------- Loadouts home: saved builds + ship picker ----------

export async function loadoutHome(view) {
  const { vehicles, byId } = await vehicleData();
  const ships = vehicles.filter((v) => !v.concept && !v.addon);
  let q = '';
  view.innerHTML = `
    <h1>Loadouts</h1>
    <p class="sub">Pick a ship to see its stock components, swap in anything that fits, and get a priced shopping list.</p>
    <div class="chips"><a class="chip on" href="#/loadouts">Ships</a><a class="chip" href="#/loadouts/fps">FPS gear</a></div>
    <div id="saved"></div>
    <p class="note" style="margin:8px 0 0"><a href="#/loadouts/move">Move or back up loadouts ›</a></p>
    <h2>Start from a ship</h2>
    <div class="controls"><input type="search" id="q" placeholder="Search ${ships.length} flyable ships" autocomplete="off"></div>
    <div class="list" id="list"></div>`;

  const drawSaved = () => {
    const list = saved();
    view.querySelector('#saved').innerHTML = list.length ? `<h2>Saved loadouts</h2><div class="list">${list.map((l) => `
      <a class="row" href="#/loadouts/${l.vehicleId}/${esc(l.id)}">
        <div class="main"><div class="title">${esc(l.name)}</div><div class="meta">${esc(byId.get(l.vehicleId)?.fullName || l.ship)} · ${Object.keys(l.swaps).length} change${Object.keys(l.swaps).length === 1 ? '' : 's'}</div></div>
        <div class="side"><div class="big gold">${l.cost ? compact(l.cost) : '—'}</div><div class="small">aUEC</div></div>
      </a>`).join('')}</div>` : '';
  };
  const draw = () => {
    const s = q.trim().toLowerCase();
    const rows = ships.filter((v) => !s || v.fullName.toLowerCase().includes(s)).slice(0, s ? 60 : 30);
    view.querySelector('#list').innerHTML = rows.length ? rows.map((v) => `
      <a class="row" href="#/loadouts/${v.id}">
        <div class="main"><div class="title">${esc(v.name)}</div><div class="meta">${esc(v.maker)}</div></div>
        <div class="side"><span class="swap" style="color:var(--accent)">Build ›</span></div>
      </a>`).join('') + (!s && ships.length > rows.length ? '<p class="note">Search to find any other ship.</p>' : '') : empty('No ships match.');
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { q = e.target.value; draw(); }));
  drawSaved(); draw();
}

// ---------- Builder ----------

export async function loadoutBuilder(view, vehicleId, savedId) {
  const { byId } = await vehicleData();
  const v = byId.get(Number(vehicleId));
  if (!v) { view.innerHTML = empty('Ship not found.'); return; }
  view.innerHTML = `<a class="back" href="#/loadouts">‹ Loadouts</a><h1>${esc(v.fullName)}</h1>${loading('Loading hardpoints…')}`;

  let ship;
  try { ship = await wikiVehicle(v); } catch (e) {
    if (!view.isConnected || !view.querySelector('.loading')) return;
    view.querySelector('.loading').outerHTML = `<div class="error">${esc(e.message)}</div>`;
    return;
  }
  const slots = slotsOf(ship.ports, ship.port_tags);
  // Ship-specific parts carry required tags; they only fit mounts that offer every one of them.
  const fits = (s, c) => c.name === s.stock.name || (c.req || []).every((t) => s.tags.includes(t));
  const poolFor = (s) => (pools.get(poolKey(s)) || []).filter((c) => fits(s, c));
  // A link made with Share carries the whole build after "s=".
  const shared = savedId?.startsWith('s=') ? await unpack(savedId.slice(2)).catch(() => ({ bad: true })) : null;
  const existing = shared ? null : savedId ? saved().find((l) => l.id === savedId) : null;
  const st = { id: existing?.id || null, name: existing?.name || '', swaps: { ...(existing?.swaps || {}) }, shared: !!shared };
  if (shared && !shared.bad && shared.w && typeof shared.w === 'object') {
    st.name = String(shared.n || '').slice(0, 40);
    const ok = new Set(slots.map((s) => s.id));
    for (const [k, c] of Object.entries(shared.w)) if (ok.has(k) && c && typeof c === 'object' && c.name) st.swaps[k] = c;
  }
  const badLink = shared && (shared.bad || !Object.keys(st.swaps).length && !shared.w);
  const pools = new Map(); // "type|sizes" -> candidates once loaded
  const poolKey = (s) => s.type + '|' + s.sizes.join(',');
  let alive = true;
  const stillHere = () => alive && view.isConnected && view.dataset.builder === String(v.id);
  view.dataset.builder = String(v.id);

  const current = (s) => {
    const sw = st.swaps[s.id];
    if (sw) return sw;
    const pool = pools.get(poolKey(s));
    const hit = pool?.find((c) => c.uuid === s.stock.uuid) || pool?.find((c) => c.name === s.stock.name);
    return { ...s.stock, stats: hit?.stats, price: hit?.price || 0, terminal: hit?.terminal || '', loc: hit?.loc || '' };
  };

  const totals = () => {
    const t = { dps: 0, shield: 0, missile: 0, cost: 0, unpriced: 0, qd: '' };
    for (const s of slots) {
      const c = current(s);
      t.dps += (c.stats?.dps || 0) * s.count;
      t.shield += (c.stats?.shieldHp || 0) * s.count;
      t.missile += (c.stats?.missileDmg || 0) * s.count;
      if (s.type === 'QuantumDrive' && c.stats?.qdText) t.qd = c.stats.qdText;
      if (st.swaps[s.id]) { if (c.price) t.cost += c.price * s.count; else t.unpriced += s.count; }
    }
    return t;
  };

  const maxSpec = (shopsOnly) => {
    for (const s of slots) {
      const pool = poolFor(s);
      // Skip fixed slots and bespoke parts that the compatible list doesn't include.
      if (!s.editable || !pool.some((c) => c.name === s.stock.name)) continue;
      let best = null, bv = 0;
      for (const c of pool) {
        const val = sortStat(s.type, c.stats);
        if (!val || (shopsOnly && !c.price && c.name !== s.stock.name)) continue; // the stock part is already yours
        if (!best || val > bv || (val === bv && (c.price || Infinity) < (best.price || Infinity))) { best = c; bv = val; }
      }
      if (!best) continue;
      if (best.name === s.stock.name) delete st.swaps[s.id]; else st.swaps[s.id] = snap(best);
    }
    draw();
  };

  const draw = () => {
    const t = totals();
    const pending = slots.some((s) => !pools.has(poolKey(s)));
    const dash = pending ? '…' : '—';
    const groups = Object.entries(TYPES).map(([type, title]) => [title, slots.filter((s) => s.type === type)]).filter(([, l]) => l.length);
    const changed = slots.filter((s) => st.swaps[s.id]);
    const byShop = new Map();
    for (const s of changed) {
      const c = st.swaps[s.id], k = c.terminal ? `${c.terminal}|${c.loc}` : '';
      if (!byShop.has(k)) byShop.set(k, []);
      byShop.get(k).push({ s, c });
    }
    view.innerHTML = `
      <a class="back" href="#/loadouts">‹ Loadouts</a>
      <h1>${esc(v.fullName)}</h1>
      <p class="sub">${esc([ship.role, ship.career, ship.version ? 'data ' + String(ship.version).split('-')[0] : ''].filter(Boolean).join(' · '))}</p>
      <div class="stats">
        <div class="stat"><div class="k">Gun DPS</div><div class="v">${t.dps ? num(t.dps) : dash}</div><div class="d">all guns, burst</div></div>
        <div class="stat"><div class="k">Shields</div><div class="v">${t.shield ? num(t.shield) : dash}</div><div class="d">HP total</div></div>
        <div class="stat"><div class="k">Missiles</div><div class="v">${t.missile ? compact(t.missile) : dash}</div><div class="d">total damage</div></div>
        <div class="stat"><div class="k">Quantum</div><div class="v" style="font-size:16px">${esc(t.qd || dash)}</div><div class="d">drive speed</div></div>
        <div class="stat"><div class="k">Upgrade cost</div><div class="v gold">${t.cost ? compact(t.cost) : '0'}</div><div class="d">${changed.length} change${changed.length === 1 ? '' : 's'}${t.unpriced ? ` · ${t.unpriced} not in shops` : ''}</div></div>
      </div>
      ${badLink ? '<p class="note bad" style="margin:0 0 8px">That share link could not be read, so this is the stock loadout.</p>' : st.shared ? '<p class="note" style="margin:0 0 8px;color:var(--gold)">Shared loadout. Prices are from when it was shared. Tap Save to keep it on this device.</p>' : ''}
      <div class="namebar">
        <input type="text" id="name" maxlength="40" placeholder="Name this loadout" value="${esc(st.name)}">
        <button class="btn" id="save">${st.id ? 'Update' : 'Save'}</button>
      </div>
      <div class="btn-row" style="margin-top:0">
        <button class="btn" id="max" ${pending ? 'disabled' : ''}>${pending ? 'Loading parts…' : 'Max spec'}</button>
        <button class="btn ghost" id="maxshop" ${pending ? 'disabled' : ''}>Max spec, shops only</button>
        ${changed.length ? '<button class="btn ghost" id="reset">Reset to stock</button>' : ''}
        ${changed.length ? '<button class="btn ghost" id="share">Share</button>' : ''}
        ${st.id ? '<button class="btn danger" id="delete">Delete</button>' : ''}
      </div>
      ${groups.length ? groups.map(([title, list]) => `<h2>${title}</h2><div class="list">${list.map((s) => {
        const c = current(s), sw = !!st.swaps[s.id];
        return `<button class="row slot${sw ? ' changed' : ''}${s.editable ? '' : ' locked'}" data-slot="${esc(s.id)}" ${s.editable ? '' : 'disabled'}>
          <div class="main">
            <div class="title">${s.count > 1 ? s.count + '× ' : ''}${esc(c.name)} ${sw ? '<span class="tag gold">Swapped</span>' : ''}</div>
            <div class="meta">${esc(s.label)} · ${esc(spec(c))}</div>
            <div class="meta">${esc(statText(s.type, c.stats))}</div>
          </div>
          <div class="side">${s.editable ? `<div class="swap">Swap ›</div>` : '<div class="small">Fixed</div>'}<div class="small">${c.price ? price(c.price * s.count) : ''}</div></div>
        </button>`;
      }).join('')}</div>`).join('') : empty('This vehicle has no swappable components listed.')}
      ${changed.length ? `<h2>Shopping list</h2><div class="list">${[...byShop.entries()].map(([k, list]) => `
        <div class="row route">
          <div class="head"><span class="title">${k ? esc(list[0].c.terminal) : 'Not sold in shops'}</span><span class="gold"><b>${k ? price(list.reduce((n, x) => n + x.c.price * x.s.count, 0)) : ''}</b></span></div>
          ${k ? `<div class="meta">${esc(list[0].c.loc)}</div>
          <div class="legs">${list.map(({ s, c }) => `<div class="leg"><span>${s.count > 1 ? s.count + '× ' : ''}${esc(c.name)}</span><span>${price(c.price * s.count)}</span></div>`).join('')}</div>`
          : [...new Map(list.map((x) => [x.c.uuid, x])).values()].map(({ c }) => {
            const n = list.filter((x) => x.c.uuid === c.uuid).reduce((a, x) => a + x.s.count, 0);
            return `<div class="src"><div class="title">${n > 1 ? n + '× ' : ''}${esc(c.name)}</div><div data-src="${esc(c.uuid)}" data-bp="${esc(c.blueprint || '')}"><div class="meta">Finding where to get it…</div></div></div>`;
          }).join('')}
        </div>`).join('')}</div>` : ''}
      <p class="note">Fit is matched by component type and size. A few ships have bespoke mounts that only take their own parts.</p>`;

    view.querySelector('#name').addEventListener('input', (e) => { st.name = e.target.value; });
    view.querySelector('#save').addEventListener('click', () => {
      const list = saved();
      st.id = st.id || Date.now().toString(36);
      st.shared = false;
      st.name = st.name.trim() || `${v.name} build`;
      const rec = { id: st.id, vehicleId: v.id, ship: v.fullName, name: st.name, swaps: st.swaps, cost: totals().cost, updated: Date.now() };
      const i = list.findIndex((l) => l.id === st.id);
      if (i >= 0) list[i] = rec; else list.unshift(rec);
      store.set('loadouts', list);
      history.replaceState(null, '', `#/loadouts/${v.id}/${st.id}`);
      draw();
      const b = view.querySelector('#save'); b.textContent = 'Saved ✓'; setTimeout(() => { if (b.isConnected) b.textContent = 'Update'; }, 1400);
    });
    view.querySelector('#max').addEventListener('click', () => maxSpec(false));
    view.querySelector('#maxshop').addEventListener('click', () => maxSpec(true));
    view.querySelectorAll('[data-src]').forEach((el) => {
      wikiSources(el.dataset.src, el.dataset.bp).then((src) => { if (el.isConnected) el.innerHTML = sourcesHtml(src); },
        () => { if (el.isConnected) el.innerHTML = '<div class="meta">Could not load sources.</div>'; });
    });
    view.querySelector('#reset')?.addEventListener('click', () => { st.swaps = {}; draw(); });
    const shareUrl = async () => {
      const name = st.name.trim() || `${v.name} build`;
      return { title: `${name} · ${v.fullName}`, url: `${location.origin}${location.pathname}#/loadouts/${v.id}/s=${await pack({ n: name, w: st.swaps })}` };
    };
    // The link is built ahead of the tap: an iPhone only opens its share sheet straight from a tap, not after a wait.
    let ready = null, gen = 0;
    const prep = () => { const g = ++gen; ready = null; shareUrl().then((r) => { if (g === gen) ready = r; }, () => {}); };
    if (view.querySelector('#share')) { prep(); view.querySelector('#name').addEventListener('input', prep); }
    view.querySelector('#share')?.addEventListener('click', async () => {
      const r = ready || await shareUrl();
      shareLink(view.querySelector('#share'), r.title, r.url);
    });
    view.querySelector('#delete')?.addEventListener('click', () => {
      if (!confirm(`Delete “${st.name}”?`)) return;
      store.set('loadouts', saved().filter((l) => l.id !== st.id));
      location.hash = '#/loadouts';
    });
    view.querySelectorAll('[data-slot]').forEach((b) => b.addEventListener('click', () => pick(slots.find((s) => s.id === b.dataset.slot))));
  };

  // Component picker (bottom sheet)
  const pick = (slot) => {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    let sort = 'price';
    const close = () => { wrap.remove(); removeEventListener('hashchange', close); };
    addEventListener('hashchange', close);
    const render = (pool, err) => {
      const cur = current(slot);
      // Variants share a name; keep the one that is actually sold.
      const uniq = new Map();
      for (const c of pool || []) { const o = uniq.get(c.name); if (!o || (o.req?.length && !c.req?.length) || (!o.price && c.price && !c.req?.length)) uniq.set(c.name, c); }
      const rows = [...uniq.values()].sort((a, b) => (sort === 'stat'
        ? sortStat(slot.type, b.stats) - sortStat(slot.type, a.stats)
        : (a.price || Infinity) - (b.price || Infinity)) || a.name.localeCompare(b.name));
      wrap.innerHTML = `<div class="sheet" role="dialog" aria-label="Choose component">
        <div class="sheet-head"><h3>${esc(slot.label)} <span class="muted" style="font-weight:400">· ${esc(TYPES[slot.type])} S${slot.sizes.join('–S')}</span></h3><button class="icon-btn" id="x" aria-label="Close">✕</button></div>
        <div class="controls" style="margin-top:0">
          <select id="psort"><option value="price">Sort: cheapest</option><option value="stat">Sort: strongest</option></select>
          ${st.swaps[slot.id] ? '<button class="btn ghost" id="stock">Back to stock</button>' : ''}
        </div>
        <div class="list">${err ? `<div class="error">${esc(err)}</div>` : !pool ? loading('Finding compatible parts…') : rows.length ? rows.map((c) => `
          <button class="row${c.name === cur.name ? ' sel' : ''}" data-uuid="${esc(c.uuid)}">
            <div class="main">
              <div class="title">${esc(c.name)} ${c.name === slot.stock.name ? '<span class="tag">Stock</span>' : ''}</div>
              <div class="meta">${esc(spec(c))}</div>
              <div class="meta">${esc(statText(slot.type, c.stats))}</div>
            </div>
            <div class="side"><div class="big">${c.price ? price(c.price) : '<span class="muted">—</span>'}</div><div class="small">${esc(c.price ? c.terminal : c.blueprint ? 'craft · missions' : 'loot / reward')}</div></div>
          </button>`).join('') : empty('No compatible parts found.')}</div>
      </div>`;
      wrap.querySelector('#psort').value = sort;
      wrap.querySelector('#psort').addEventListener('change', (e) => { sort = e.target.value; render(pool, err); });
      wrap.querySelector('#x').addEventListener('click', close);
      wrap.querySelector('#stock')?.addEventListener('click', () => { delete st.swaps[slot.id]; close(); draw(); });
      wrap.querySelectorAll('[data-uuid]').forEach((b) => b.addEventListener('click', () => {
        const c = rows.find((r) => r.uuid === b.dataset.uuid);
        if (c.name === slot.stock.name) delete st.swaps[slot.id];
        else st.swaps[slot.id] = snap(c);
        close(); draw();
      }));
    };
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.body.appendChild(wrap);
    render(pools.has(poolKey(slot)) ? poolFor(slot) : undefined);
    if (!pools.has(poolKey(slot))) wikiItems(slot.type, slot.sizes).then((p) => { if (wrap.isConnected) render(p.filter((c) => fits(slot, c))); }, (e) => { if (wrap.isConnected) render(null, e.message); });
  };

  draw();
  addEventListener('hashchange', () => { alive = false; }, { once: true });

  // Fetch stats and prices for every slot type in the background so totals fill in.
  const keys = new Map(slots.map((s) => [poolKey(s), s]));
  for (const [k, s] of keys) {
    wikiItems(s.type, s.sizes).then((pool) => {
      pools.set(k, pool);
      if (stillHere() && !document.querySelector('.sheet-wrap') && document.activeElement?.id !== 'name') draw();
    }, () => { pools.set(k, []); });
  }
}
