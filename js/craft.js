import { blueprintData, blueprintDetail, commodityData, miningData, missionData } from './api.js';
import { esc, num, price, compact, debounce, store, empty } from './util.js';

const PAGE = 60;
const key = (n) => String(n || '').replace(/\s*\((raw|ore)\)\s*$/i, '').toLowerCase();
const scu = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US');

/** Cheapest place to buy each commodity, by lower-cased name. */
function buyIndex(trade) {
  const m = new Map();
  for (const c of trade.commodities) {
    const best = [...c.buys].sort((a, b) => a.price_buy - b.price_buy)[0];
    m.set(key(c.name), { id: c.id, name: c.name, buy: best || null });
  }
  return m;
}

/** Materials cost for one craft, counting only what shops sell by the SCU. */
function costOf(bp, idx) {
  let cost = 0, gather = 0;
  for (const i of bp.ingredients) {
    const b = idx.get(key(i.name))?.buy;
    if (i.scu && b) cost += i.scu * b.price_buy; else gather++;
  }
  return { cost, gather };
}

export const craftNav = (on) => `<div class="chips">${[['Shop prices', '#/items'], ['Hidden loot sites', '#/items/loot'], ['Crafting', '#/items/craft'], ['Decor', '#/items/decor']]
  .map(([t, h]) => `<a class="chip${t === on ? ' on' : ''}" href="${h}">${t}</a>`).join('')}</div>`;

export async function craftList(view) {
  const [{ blueprints, types }, trade] = await Promise.all([blueprintData(), commodityData()]);
  const idx = buyIndex(trade);
  for (const b of blueprints) if (!b.est) b.est = costOf(b, idx);
  const st = store.get('craft', { q: '', type: 'All types', src: 'All', sort: 'name' });
  if (!['All types', ...types].includes(st.type)) st.type = 'All types';
  let shown = PAGE;
  view.innerHTML = `
    <h1>Crafting planner</h1>
    <p class="sub">${num(blueprints.length)} blueprints. Pick one to see how to get it, what it needs, and where to buy or mine each material.</p>
    ${craftNav('Crafting')}
    <div class="controls">
      <input type="search" id="q" placeholder="Search blueprints or materials" value="${esc(st.q)}" autocomplete="off">
      <select id="type" aria-label="Type">${['All types', ...types].map((t) => `<option${t === st.type ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <select id="sort" aria-label="Sort">${[['name', 'Sort: name'], ['cheap', 'Sort: cheapest materials'], ['fast', 'Sort: fastest craft']].map(([v, t]) => `<option value="${v}"${v === st.sort ? ' selected' : ''}>${t}</option>`).join('')}</select>
    </div>
    <div class="chips" id="src"></div>
    <div class="list" id="list"></div>
    <p class="note">Cost counts materials that shops sell by the SCU at their cheapest current price. Materials no shop sells have to be mined or gathered and are not in the figure.</p>`;
  const SRC = { All: () => true, 'From a mission': (b) => b.missions > 0, 'Known from the start': (b) => b.byDefault, 'All materials in shops': (b) => !b.est.gather };
  const draw = () => {
    view.querySelector('#src').innerHTML = Object.keys(SRC).map((s) => `<button class="chip${s === st.src ? ' on' : ''}" data-src="${s}">${s}</button>`).join('');
    view.querySelectorAll('[data-src]').forEach((b) => b.addEventListener('click', () => { st.src = b.dataset.src; shown = PAGE; draw(); }));
    const q = st.q.trim().toLowerCase();
    const rows = blueprints.filter((b) => (st.type === 'All types' || b.type === st.type) && (SRC[st.src] || SRC.All)(b)
      && (!q || b.name.toLowerCase().includes(q) || b.ingredients.some((i) => i.name.toLowerCase().includes(q))));
    rows.sort(st.sort === 'cheap' ? (a, b) => (a.est.gather - b.est.gather) || (a.est.cost - b.est.cost) || a.name.localeCompare(b.name)
      : st.sort === 'fast' ? (a, b) => a.seconds - b.seconds || a.name.localeCompare(b.name) : (a, b) => a.name.localeCompare(b.name));
    view.querySelector('#list').innerHTML = rows.length ? `<div class="count">${num(rows.length)} blueprint${rows.length === 1 ? '' : 's'}</div>` + rows.slice(0, shown).map((b) => `
      <a class="row" href="#/items/craft/${b.id}">
        <div class="main">
          <div class="title">${esc(b.name)}</div>
          <div class="meta">${esc([b.type, b.time].filter(Boolean).join(' · '))}</div>
          <div class="meta">${esc(b.ingredients.map((i) => i.name).join(', '))}</div>
        </div>
        <div class="side"><div class="big">${b.est.cost ? compact(b.est.cost) : '<span class="muted">—</span>'}</div><div class="small">${b.est.gather ? `+ ${b.est.gather} to gather` : 'all in shops'}</div></div>
      </a>`).join('') + (rows.length > shown ? `<button class="btn ghost" id="more">Show more (${num(rows.length - shown)} left)</button>` : '') : empty('No blueprints match.');
    view.querySelector('#more')?.addEventListener('click', () => { shown += PAGE; draw(); });
    store.set('craft', st);
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; shown = PAGE; draw(); }));
  view.querySelector('#type').addEventListener('change', (e) => { st.type = e.target.value; shown = PAGE; draw(); });
  view.querySelector('#sort').addEventListener('change', (e) => { st.sort = e.target.value; draw(); });
  draw();
}

export async function craftPlan(view, id) {
  const [d, trade, mine] = await Promise.all([blueprintDetail(id), commodityData(), miningData()]);
  if (!d) { view.innerHTML = empty('Blueprint not found.'); return; }
  const idx = buyIndex(trade);
  const ores = new Map(mine.ores.map((o) => [key(o.name), o]));
  let known = null; // mission lookup, filled in after first paint
  let n = 1;
  const draw = () => {
    let cost = 0, gather = 0;
    const mats = d.ingredients.map((i) => {
      const c = idx.get(key(i.name)), ore = ores.get(key(i.name)), b = c?.buy;
      const need = i.scu ? `${scu(i.scu * n)} SCU` : `×${num(i.count * n)}`;
      const line = i.scu && b ? i.scu * n * b.price_buy : 0;
      if (line) cost += line; else gather++;
      const how = line ? `Buy at ${b.terminal_name} · ${price(b.price_buy)} per SCU`
        : ore ? `Mine it${ore.bestYield ? ` · refine at ${ore.bestYield.refinery}` : ''}`
          : i.scu ? 'No shop sells this right now; mine or loot it' : 'Hand-mined or gathered; not sold by the piece';
      const href = line ? `#/trade/${c.id}` : ore ? `#/mining/ore/${ore.id}` : c ? `#/trade/${c.id}` : '';
      const inner = `<div class="main"><div class="title">${esc(i.name)} <span class="tag">${need}</span></div>
          <div class="meta wrap">${esc(how)}</div>${line && b.loc ? `<div class="meta">${esc(b.loc)}</div>` : ''}${i.part ? `<div class="meta">${esc(i.part)}${i.boosts ? ' · quality raises ' + esc(i.boosts) : ''}</div>` : ''}</div>
        <div class="side"><div class="big">${line ? price(line) : '<span class="muted">gather</span>'}</div><div class="small">${href ? '›' : ''}</div></div>`;
      return href ? `<a class="row" href="${href}">${inner}</a>` : `<div class="row static">${inner}</div>`;
    });
    const secs = d.seconds * n;
    const time = secs >= 3600 ? `${Math.floor(secs / 3600)}h ${Math.round((secs % 3600) / 60)}m` : secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60 ? (secs % 60) + 's' : ''}` : `${secs}s`;
    const shop = d.shop;
    view.innerHTML = `
      <a class="back" href="#/items/craft">‹ Crafting</a>
      <h1>${esc(d.name)}</h1>
      <p class="sub">${esc([d.type, d.grade && 'grade ' + d.grade].filter(Boolean).join(' · '))}</p>
      <div class="btn-row" style="align-items:center">
        <button class="btn ghost" id="less" ${n <= 1 ? 'disabled' : ''} aria-label="Fewer">−</button>
        <strong>Craft ×${n}</strong>
        <button class="btn ghost" id="more" aria-label="More">+</button>
      </div>
      <div class="stats">
        <div class="stat"><div class="k">Materials</div><div class="v gold">${cost ? compact(cost) : '—'}</div><div class="d">${gather ? `aUEC + ${gather} to gather` : 'aUEC, all in shops'}</div></div>
        <div class="stat"><div class="k">Craft time</div><div class="v">${esc(time.trim())}</div><div class="d">${n > 1 ? esc(d.time) + ' each' : ''}</div></div>
        <div class="stat"><div class="k">Buy it instead</div><div class="v">${shop ? compact(shop.price * n) : '—'}</div><div class="d">${esc(shop ? shop.terminal : 'Not sold in shops')}</div></div>
        <div class="stat"><div class="k">Saving</div><div class="v ${shop && !gather ? (shop.price * n - cost >= 0 ? 'good' : 'bad') : ''}">${shop && !gather ? compact(shop.price * n - cost) : '—'}</div><div class="d">${shop && gather ? 'needs gathered materials' : shop ? 'by crafting' : ''}</div></div>
      </div>
      <h2>1. Get the blueprint</h2>
      ${d.byDefault ? '<p class="sub">You know this blueprint from the start. Nothing to unlock.</p>'
    : d.groups.length ? d.groups.map((g) => `<div class="src"><div class="src-h">${esc(g.label || 'Mission reward')}${g.chance && g.chance < 1 ? ` · ${Math.round(g.chance * 100)}% chance` : ''}</div><div class="list" style="margin-top:6px">${g.missions.map((m) => {
      const k = known?.get(m.id);
      return `<a class="row" href="#/missions/${m.id}"><div class="main"><div class="title">${esc(m.title)}</div><div class="meta">${esc(k ? [k.giver || 'Open contract', k.systems.join(', ') || 'Any system', k.standing && 'rank ' + k.standing].filter(Boolean).join(' · ') : m.scope || '')}</div></div><div class="side"><div class="swap">›</div></div></a>`;
    }).join('')}</div></div>`).join('')
      : '<p class="sub">No mission in the game files awards this blueprint. It most likely comes from loot, reputation or an event.</p>'}
      <h2>2. Gather materials</h2>
      <div class="list">${mats.join('')}</div>
      <h2>3. Craft it</h2>
      <p class="sub">Takes ${esc(d.time || time)} per item at a crafting bench.${d.returns.length ? ` Dismantling one gives back ${esc(d.returns.join(', '))}.` : ''}</p>
      <p class="note">Shop prices are the cheapest current buy price. Material quality changes the finished item's stats; the plan assumes any quality will do.</p>`;
    view.querySelector('#less').addEventListener('click', () => { n = Math.max(1, n - 1); draw(); });
    view.querySelector('#more').addEventListener('click', () => { n = Math.min(99, n + 1); draw(); });
  };
  draw();
  if (d.groups.length) missionData().then((md) => { known = md.byId; if (view.querySelector('#less')) draw(); }).catch(() => {});
}
