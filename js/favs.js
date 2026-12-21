import { commodityData, vehicleData, itemData, miningData } from './api.js';
import { esc, price, compact, store, loading } from './util.js';

// Favourites live on this device: { commodity: [id], ship: [id], item: [id], ore: [id], site: [{id,...}], mission: [{id,...}] }.
const TYPES = ['commodity', 'ship', 'item', 'ore', 'site', 'mission'];
const all = () => ({ ...Object.fromEntries(TYPES.map((t) => [t, []])), ...store.get('favs', {}) });
const idOf = (x) => String(typeof x === 'object' ? x.id : x);

export const favs = {
  list: (type) => all()[type] || [],
  has: (type, id) => (all()[type] || []).some((x) => idOf(x) === String(id)),
  any: () => TYPES.some((t) => (all()[t] || []).length),
  /** Add or remove; `info` is kept for types the home screen can't look up by id. */
  toggle(type, id, info) {
    const f = all(), on = f[type].some((x) => idOf(x) === String(id));
    f[type] = on ? f[type].filter((x) => idOf(x) !== String(id)) : [...f[type], info ? { ...info, id: String(id) } : String(id)];
    store.set('favs', f);
    return !on;
  },
};

/** A star button. `info` is optional JSON-able detail saved with the favourite. */
export function star(type, id, info) {
  const on = favs.has(type, id);
  return `<button class="star${on ? ' on' : ''}" data-fav="${esc(type)}" data-fav-id="${esc(id)}"${info ? ` data-fav-info="${esc(JSON.stringify(info))}"` : ''} aria-pressed="${on}" aria-label="Favourite" title="Favourite">${on ? '★' : '☆'}</button>`;
}

// One listener for every star in the app.
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-fav]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const on = favs.toggle(b.dataset.fav, b.dataset.favId, b.dataset.favInfo ? JSON.parse(b.dataset.favInfo) : null);
  b.classList.toggle('on', on); b.textContent = on ? '★' : '☆'; b.setAttribute('aria-pressed', on);
  if (location.hash.startsWith('#/home')) dispatchEvent(new HashChangeEvent('hashchange'));
}, true);

const row = (href, title, meta, big, small, starHtml) => `<div class="favrow"><a class="row" href="${href}">
  <div class="main"><div class="title">${esc(title)}</div><div class="meta">${esc(meta)}</div></div>
  <div class="side"><div class="big">${big}</div><div class="small">${esc(small)}</div></div></a>${starHtml}</div>`;

export async function home(view) {
  const f = all();
  if (!favs.any()) {
    view.innerHTML = `
      <h1>Favourites</h1>
      <p class="sub">Nothing starred yet. Open any commodity, ship, item, ore, mission or hidden loot site and tap the ☆ next to its name. Its current price will show here every time you open the app.</p>
      <div class="list">
        ${[['#/trade', 'Commodities', 'Buy and sell prices at every terminal'], ['#/ships', 'Ships & vehicles', 'In-game purchase and rental prices'], ['#/items', 'Items', 'Weapons, armor and components in shops'], ['#/mining', 'Mining', 'Ore prices and refinery yields'], ['#/missions', 'Missions', 'Contracts, rewards and blueprints'], ['#/items/loot', 'Hidden loot sites', 'Places the starmap hides']]
    .map(([h, t, m]) => `<a class="row" href="${h}"><div class="main"><div class="title">${t}</div><div class="meta">${m}</div></div><div class="side"><div class="swap">›</div></div></a>`).join('')}
      </div>`;
    return;
  }
  view.innerHTML = loading();
  const [trade, ships, items, mine] = await Promise.all([
    f.commodity.length ? commodityData() : null, f.ship.length ? vehicleData() : null,
    f.item.length ? itemData() : null, f.ore.length ? miningData() : null,
  ]);
  const sec = (title, rows) => (rows.length ? `<h2>${title}</h2><div class="list">${rows.join('')}</div>` : '');
  const gone = (type, id) => row('#/home', 'No longer listed', 'Tap the star to remove it', '—', '', star(type, id));
  view.innerHTML = `
    <h1>Favourites</h1>
    <p class="sub">Current prices for everything you starred, in aUEC.</p>
    ${sec('Commodities', f.commodity.map((id) => {
    const c = trade.byId.get(Number(id));
    if (!c) return gone('commodity', id);
    const bestSell = [...c.sells].sort((a, b) => b.price_sell - a.price_sell)[0];
    return row(`#/trade/${c.id}`, c.name, c.minBuy ? `Buy from ${price(c.minBuy)} · sell best at ${bestSell?.terminal_name || '—'}` : `Sell best at ${bestSell?.terminal_name || '—'}`,
      `<span class="gold">${price(c.maxSell)}</span>`, c.margin > 0 ? `+${price(c.margin)} / SCU` : 'best sell', star('commodity', id));
  }))}
    ${sec('Ships', f.ship.map((id) => {
    const v = ships.byId.get(Number(id));
    if (!v) return gone('ship', id);
    return row(`#/ships/${v.id}`, v.fullName, v.minBuy ? v.buys[0].terminal_name : v.minRent ? `Rent from ${price(v.minRent)} a day` : 'Not sold in-game',
      `<span class="gold">${v.minBuy ? compact(v.minBuy) : '—'}</span>`, v.minBuy && v.minRent ? `rent ${compact(v.minRent)}` : '', star('ship', id));
  }))}
    ${sec('Items', f.item.map((id) => {
    const it = items.byId.get(Number(id));
    if (!it) return gone('item', id);
    const cheapest = it.rows.filter((r) => r.price_buy > 0).sort((a, b) => a.price_buy - b.price_buy)[0];
    return row(`#/items/${it.id}`, it.name, cheapest ? `${cheapest.terminal_name} · ${cheapest.loc}` : it.category, `<span class="gold">${price(it.minBuy)}</span>`, it.category, star('item', id));
  }))}
    ${sec('Ores', f.ore.map((id) => {
    const o = mine.oreById.get(Number(id));
    if (!o) return gone('ore', id);
    return row(`#/mining/ore/${o.id}`, o.name, o.bestYield ? `Refine at ${o.bestYield.refinery}` : 'No refinery yield reports',
      `<span class="gold">${price(o.refined?.maxSell || o.bestRaw)}</span>`, o.refined?.maxSell ? 'refined / SCU' : 'raw / SCU', star('ore', id));
  }))}
    ${sec('Missions', f.mission.map((m) => row(`#/missions/${m.id}`, m.title || 'Mission', [m.giver, m.systems].filter(Boolean).join(' · '), m.reward ? `<span class="gold">${compact(m.reward)}</span>` : '', m.reward ? 'aUEC' : '', star('mission', m.id))))}
    ${sec('Hidden loot sites', f.site.map((s) => row(`#/items/loot/${encodeURIComponent(s.name || '')}`, s.name || 'Site', [s.kind, s.sys, s.parent !== s.sys ? s.parent : ''].filter(Boolean).join(' · '), '', '', star('site', s.id))))}
    <p class="note">Favourites are saved on this device only.</p>`;
}
