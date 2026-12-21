// Decor: everything for making a ship feel lived in, and how to get each piece.
import { decorData, commodityData } from './api.js';
import { esc, price, compact, debounce, store, chips, loading, empty } from './util.js';

const KINDS = ['All', 'Plushies', 'Plants', 'Wall art', 'Models and figures', 'Furniture', 'Cockpit flair', 'Trophies and keepsakes', 'Hunting trophies'];
const HOWS = ['Any source', 'Shops', 'Hunting', 'Loot', 'Events', 'Store or rewards'];
const HOW_TEXT = {
  Hunting: (e) => `Hunt or harvest: ${e.animal}`,
  Loot: () => 'Found as loot',
  Events: (e) => `Event item: ${e.event}`,
  'Store or rewards': () => 'No in-game shop recorded',
};
const img = (src) => (src ? `<img class="thumb" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="thumb"></div>');

export async function decorPage(view, nav) {
  const st = { q: '', kind: 'All', how: 'Any source', mine: false, ...store.get('decorView', {}) };
  if (!KINDS.includes(st.kind)) st.kind = 'All';
  if (!HOWS.includes(st.how)) st.how = 'Any source';
  let open = '';
  const mine = () => store.get('decor', {});
  view.innerHTML = `
    <h1>Decor</h1>
    <p class="sub">Plushies, plants, posters, models, furniture and hunting trophies for making a ship feel like home, with how to get each one.</p>
    ${nav}
    <div class="controls"><input type="search" id="q" placeholder="Search decor" autocomplete="off" value="${esc(st.q)}"></div>
    <div id="kinds"></div>
    <div id="hows"></div>
    <div id="summary"></div>
    <div class="list" id="list">${loading('Loading decor…')}</div>
    <p class="note">Most decor is not sold in game. "No in-game shop recorded" usually means a pledge-store, subscriber or event reward. The game data does not say where each animal lives; a trophy's name gives the habitat (cave, tundra, savannah, irradiated).</p>`;

  let data, sell = new Map();
  try { data = await decorData(); } catch (e) { view.querySelector('#list').innerHTML = `<div class="error">${esc(e.message)}</div>`; return; }
  // Animal parts are also trade goods: show what they sell for.
  commodityData().then(({ commodities }) => { for (const c of commodities) if (c.maxSell) sell.set(c.name, c); if (view.isConnected) draw(); }, () => {});

  const howLine = (e) => {
    const c = sell.get(e.name);
    const worth = c ? ` · sells for up to ${compact(c.maxSell)}/SCU` : '';
    const shop = e.price ? `${esc(e.terminal)}${e.loc ? ' · ' + esc(e.loc) : ''}` : '';
    return e.animal ? esc(HOW_TEXT.Hunting(e)) + worth + (shop ? ` · also sold at ${shop}` : '') : shop || esc(HOW_TEXT[e.how](e)) + worth;
  };

  const draw = () => {
    const saved = mine();
    view.querySelector('#kinds').innerHTML = chips(KINDS, st.kind, 'data-kind');
    view.querySelector('#hows').innerHTML = chips([...HOWS, 'My list'], st.mine ? 'My list' : st.how, 'data-how');
    const q = st.q.trim().toLowerCase();
    const rows = data.items.filter((e) => (st.kind === 'All' || e.kind === st.kind) && (st.mine ? saved[e.id] : st.how === 'Any source' || e.how === st.how)
      && (!q || e.name.toLowerCase().includes(q) || e.animal.toLowerCase().includes(q)));
    const list = Object.keys(saved).map((id) => data.byId.get(id)).filter(Boolean);
    const cost = list.reduce((n, e) => n + (e.price || 0), 0);
    view.querySelector('#summary').innerHTML = `<p class="note" style="margin:0 0 8px">${rows.length} of ${data.items.length} pieces${list.length ? ` · my list: ${list.length} piece${list.length === 1 ? '' : 's'}, ${cost ? price(cost) + ' in shops' : 'none sold in shops'}` : ''}</p>`;
    view.querySelector('#list').innerHTML = rows.length ? rows.slice(0, 200).map((e) => `
      <div class="row decor${saved[e.id] ? ' changed' : ''}" data-open="${esc(e.id)}" style="cursor:pointer;flex-wrap:wrap">
        ${img(e.photo)}
        <div class="main">
          <div class="title">${esc(e.name)}</div>
          <div class="meta">${esc(e.kind)}</div>
          <div class="meta wrap">${howLine(e)}</div>
        </div>
        <div class="side"><div class="big">${e.price ? price(e.price) : '<span class="muted">—</span>'}</div><button class="star${saved[e.id] ? ' on' : ''}" data-mine="${esc(e.id)}" aria-label="${saved[e.id] ? 'Remove from' : 'Add to'} my list" aria-pressed="${!!saved[e.id]}">${saved[e.id] ? '★' : '☆'}</button></div>
        ${open === e.id ? `<div class="meta wrap" style="flex-basis:100%;margin-top:8px">${e.photo ? `<img src="${esc(e.photo)}" alt="" referrerpolicy="no-referrer" style="width:100%;max-height:260px;object-fit:contain;border-radius:8px;background:var(--panel-2);margin-bottom:8px">` : ''}${esc(e.desc || 'No description in the game data.')}${sell.get(e.name) ? ` <a href="#/trade/${sell.get(e.name).id}">Where to sell it ›</a>` : ''}${e.uexId ? ` <a href="#/items/${e.uexId}">All shops ›</a>` : ''}</div>` : ''}
      </div>`).join('') + (rows.length > 200 ? '<p class="note">Showing the first 200. Search or filter to narrow it down.</p>' : '')
      : empty(st.mine ? 'Nothing on your list yet. Tap ☆ on a piece to add it.' : 'No decor matches.');
    view.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { st.kind = b.dataset.kind; draw(); }));
    view.querySelectorAll('[data-how]').forEach((b) => b.addEventListener('click', () => { st.mine = b.dataset.how === 'My list'; if (!st.mine) st.how = b.dataset.how; draw(); }));
    view.querySelectorAll('[data-mine]').forEach((b) => b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const s = mine(); if (s[b.dataset.mine]) delete s[b.dataset.mine]; else s[b.dataset.mine] = 1;
      store.set('decor', s);
      const y = scrollY; draw(); scrollTo(0, y);
    }));
    view.querySelectorAll('[data-open]').forEach((r) => r.addEventListener('click', (ev) => {
      if (ev.target.closest('a')) return;
      open = open === r.dataset.open ? '' : r.dataset.open;
      const y = scrollY; draw(); scrollTo(0, y);
    }));
    store.set('decorView', { kind: st.kind, how: st.how, mine: st.mine });
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; draw(); }));
  draw();
}
