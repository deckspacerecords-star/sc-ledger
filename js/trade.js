import { usedInCard, fill } from './links.js';
import { star } from './favs.js';
import { commodityData } from './api.js';
import { esc, num, price, compact, age, debounce, store, SYSTEMS, chips, empty } from './util.js';

const inSys = (r, sys) => sys === 'All' || r.sys === sys;

// ---------- Commodity list ----------

const tradeNav = (on) => `<div class="chips">${[['Prices', '#/trade'], ['Routes', '#/routes']].map(([t, h]) => `<a class="chip${t === on ? ' on' : ''}" href="${h}">${t}</a>`).join('')}</div>`;

export async function tradeList(view) {
  const { commodities } = await commodityData();
  const kinds = ['All kinds', ...new Set(commodities.map((c) => c.kind))].sort((a, b) => (a === 'All kinds' ? -1 : b === 'All kinds' ? 1 : a.localeCompare(b)));
  const st = store.get('trade', { q: '', kind: 'All kinds', sort: 'name' });

  view.innerHTML = `
    <h1>Commodities</h1>
    <p class="sub">${commodities.length} commodities with live terminal prices, in aUEC per SCU.</p>
    ${tradeNav('Prices')}
    <div class="controls">
      <input type="search" id="q" placeholder="Search commodities" value="${esc(st.q)}" autocomplete="off">
      <select id="kind" aria-label="Kind">${kinds.map((k) => `<option${k === st.kind ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select>
      <select id="sort" aria-label="Sort">
        <option value="name">Sort: name</option><option value="margin">Sort: best margin</option>
        <option value="sell">Sort: sell price</option><option value="buy">Sort: buy price</option>
      </select>
    </div>
    <div class="list" id="list"></div>`;
  view.querySelector('#sort').value = st.sort;

  const draw = () => {
    const q = st.q.trim().toLowerCase();
    let rows = commodities.filter((c) => (st.kind === 'All kinds' || c.kind === st.kind) && (!q || c.name.toLowerCase().includes(q) || (c.code || '').toLowerCase().includes(q)));
    const sorters = { margin: (a, b) => b.margin - a.margin, sell: (a, b) => b.maxSell - a.maxSell, buy: (a, b) => (a.minBuy || Infinity) - (b.minBuy || Infinity) };
    if (sorters[st.sort]) rows = [...rows].sort(sorters[st.sort]);
    view.querySelector('#list').innerHTML = rows.length ? rows.map((c) => `
      <a class="row" href="#/trade/${c.id}">
        <div class="main">
          <div class="title">${esc(c.name)} ${c.illegal ? '<span class="tag warn">Illegal</span>' : ''}</div>
          <div class="meta">${esc(c.code || '')} · ${esc(c.kind)}${c.margin > 0 ? ` · <span class="good">+${num(c.margin)}/SCU</span>` : ''}</div>
        </div>
        <div class="side">
          <div class="big">${c.maxSell ? price(c.maxSell) : '—'}<span class="unit">sell</span></div>
          <div class="small">${c.minBuy ? price(c.minBuy) : '—'}<span class="unit">buy</span></div>
        </div>
      </a>`).join('') : empty('No commodities match.');
    store.set('trade', st);
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; draw(); }));
  view.querySelector('#kind').addEventListener('change', (e) => { st.kind = e.target.value; draw(); });
  view.querySelector('#sort').addEventListener('change', (e) => { st.sort = e.target.value; draw(); });
  draw();
}

// ---------- Commodity detail ----------

export async function tradeDetail(view, id) {
  const { byId } = await commodityData();
  const c = byId.get(Number(id));
  if (!c) { view.innerHTML = empty('Commodity not found.'); return; }
  const st = { sys: store.get('sys', 'All'), side: c.sells.length ? 'Sell' : 'Buy' };

  const draw = () => {
    const buys = c.buys.filter((r) => inSys(r, st.sys)).sort((a, b) => a.price_buy - b.price_buy);
    const sells = c.sells.filter((r) => inSys(r, st.sys)).sort((a, b) => b.price_sell - a.price_sell);
    const bb = buys[0], bs = sells[0];
    const margin = bb && bs ? bs.price_sell - bb.price_buy : 0;
    const rows = st.side === 'Buy' ? buys : sells;
    view.innerHTML = `
      <a class="back" href="#/trade">‹ Commodities</a>
      <h1>${esc(c.name)} ${c.illegal ? '<span class="tag warn">Illegal</span>' : ''} ${star('commodity', c.id)}</h1>
      <p class="sub">${esc(c.code || '')} · ${esc(c.kind)}</p>
      ${chips(SYSTEMS, st.sys, 'data-sys')}
      <div class="stats">
        <div class="stat"><div class="k">Cheapest buy</div><div class="v">${bb ? price(bb.price_buy) : '—'}</div><div class="d">${esc(bb?.terminal_name || 'Not sold here')}</div></div>
        <div class="stat"><div class="k">Best sell</div><div class="v">${bs ? price(bs.price_sell) : '—'}</div><div class="d">${esc(bs?.terminal_name || 'No buyers here')}</div></div>
        <div class="stat"><div class="k">Margin / SCU</div><div class="v ${margin > 0 ? 'good' : ''}">${margin > 0 ? '+' + num(margin) : '—'}</div><div class="d">${margin > 0 ? Math.round((margin / bb.price_buy) * 100) + '% return' : ''}</div></div>
      </div>
      ${chips(['Sell', 'Buy'], st.side, 'data-side')}
      <div class="list">${rows.length ? rows.map((r) => {
        const p = st.side === 'Buy' ? r.price_buy : r.price_sell;
        const scu = st.side === 'Buy' ? r.scu_buy : r.scu_sell;
        return `<div class="row static">
          <div class="main"><div class="title">${esc(r.terminal_name)}</div><div class="meta">${esc(r.loc)}</div></div>
          <div class="side"><div class="big">${price(p)}</div><div class="small">${scu > 0 ? compact(scu) + ' SCU · ' : ''}${age(r.date_modified)} ago</div></div>
        </div>`;
      }).join('') : empty(st.side === 'Buy' ? 'No terminal sells this here.' : 'No terminal buys this here.')}</div>
      <p class="note">${st.side === 'Buy' ? 'Where you can buy it, cheapest first. SCU is reported stock.' : 'Where you can sell it, highest price first. SCU is reported demand.'}</p>
      <div id="xlinks"></div>`;
    fill(view, '#xlinks', usedInCard(c.name));
    view.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => { st.sys = b.dataset.sys; store.set('sys', st.sys); draw(); }));
    view.querySelectorAll('[data-side]').forEach((b) => b.addEventListener('click', () => { st.side = b.dataset.side; draw(); }));
  };
  draw();
}

// ---------- Trade routes ----------

export async function routes(view) {
  const { commodities } = await commodityData();
  const st = store.get('routes', { scu: 96, budget: 500000, sys: 'All', illegal: false });

  view.innerHTML = `
    <h1>Trade routes</h1>
    <p class="sub">Most profitable buy-low, sell-high runs for your hold and wallet, from current terminal prices.</p>
    ${tradeNav('Routes')}
    <div class="controls">
      <label class="field">Cargo (SCU)<input type="number" id="scu" min="1" inputmode="numeric" value="${Number(st.scu)}"></label>
      <label class="field">Budget (aUEC)<input type="number" id="budget" min="0" step="1000" inputmode="numeric" value="${Number(st.budget)}"></label>
    </div>
    <div id="sys"></div>
    <label class="check"><input type="checkbox" id="illegal" ${st.illegal ? 'checked' : ''}> Include illegal goods</label>
    <div class="list" id="list"></div>
    <p class="note">Estimates only: quantity is capped by your hold, your budget, and the stock and demand players last reported.</p>`;

  const draw = () => {
    view.querySelector('#sys').innerHTML = chips(SYSTEMS, st.sys, 'data-sys');
    view.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => { st.sys = b.dataset.sys; draw(); }));
    const cargo = Math.max(1, Number(st.scu) || 1), budget = Math.max(0, Number(st.budget) || 0);
    const out = [];
    for (const c of commodities) {
      if (c.illegal && !st.illegal) continue;
      const found = [];
      for (const b of c.buys) {
        if (!inSys(b, st.sys)) continue;
        for (const s of c.sells) {
          if (!inSys(s, st.sys) || s.id_terminal === b.id_terminal) continue;
          const m = s.price_sell - b.price_buy;
          if (m <= 0) continue;
          let qty = Math.min(cargo, Math.floor(budget / b.price_buy));
          if (b.scu_buy > 0) qty = Math.min(qty, b.scu_buy);
          if (s.scu_sell > 0) qty = Math.min(qty, s.scu_sell);
          if (qty >= 1) found.push({ c, b, s, m, qty, profit: qty * m });
        }
      }
      found.sort((x, y) => y.profit - x.profit);
      out.push(...found.slice(0, 2)); // keep the list varied
    }
    out.sort((x, y) => y.profit - x.profit);
    view.querySelector('#list').innerHTML = out.length ? out.slice(0, 40).map((r) => `
      <div class="row route">
        <div class="head">
          <a class="title" href="#/trade/${r.c.id}">${esc(r.c.name)} ${r.c.illegal ? '<span class="tag warn">Illegal</span>' : ''}</a>
          <span class="good"><b>+${compact(r.profit)}</b><span class="unit">aUEC</span></span>
        </div>
        <div class="legs">
          <div class="leg"><span><span class="tag blue">Buy</span> ${esc(r.b.terminal_name)} <span class="muted">· ${esc(r.b.loc)}</span></span><span>${price(r.b.price_buy)}</span></div>
          <div class="leg"><span><span class="tag gold">Sell</span> ${esc(r.s.terminal_name)} <span class="muted">· ${esc(r.s.loc)}</span></span><span>${price(r.s.price_sell)}</span></div>
        </div>
        <div class="foot">${num(r.qty)} SCU · +${num(r.m)}/SCU · costs ${compact(r.qty * r.b.price_buy)} · ${Math.round((r.m / r.b.price_buy) * 100)}% return · prices ${age(Math.min(r.b.date_modified, r.s.date_modified))} old</div>
      </div>`).join('') : empty('No profitable routes for these settings.');
    store.set('routes', st);
  };
  view.querySelector('#scu').addEventListener('input', debounce((e) => { st.scu = e.target.value; draw(); }, 250));
  view.querySelector('#budget').addEventListener('input', debounce((e) => { st.budget = e.target.value; draw(); }, 250));
  view.querySelector('#illegal').addEventListener('change', (e) => { st.illegal = e.target.checked; draw(); });
  draw();
}
