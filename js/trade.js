import { usedInCard, fill } from './links.js';
import { star } from './favs.js';
import { commodityData, vehicleData } from './api.js';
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

const short = (loc) => String(loc || '').split(' · ').pop();

export async function routes(view) {
  const [{ commodities }, { vehicles }] = await Promise.all([commodityData(), vehicleData()]);
  const st = { mode: 'Single runs', ship: '', from: '', ...store.get('routes', { scu: 96, budget: 500000, sys: 'All', illegal: false }) };
  const haulers = vehicles.filter((v) => v.scu > 0 && !v.concept).sort((a, b) => a.name.localeCompare(b.name));
  if (st.ship && !haulers.some((v) => String(v.id) === String(st.ship))) st.ship = '';
  // Every place with a trade terminal, grouped by system for the "starting from" list.
  const places = new Map();
  for (const c of commodities) for (const r of [...c.buys, ...c.sells]) if (r.loc) places.set(r.loc, r.sys);
  const placeList = [...places].sort((a, b) => a[0].localeCompare(b[0]));
  if (st.from && !places.has(st.from)) st.from = '';

  view.innerHTML = `
    <h1>Trade routes</h1>
    <p class="sub">Most profitable runs for your ship and wallet, from current terminal prices.</p>
    ${tradeNav('Routes')}
    <div class="controls">
      <label class="field" style="flex-basis:100%">Your ship<select id="ship"><option value="">Custom cargo size</option>${haulers.map((v) => `<option value="${v.id}"${String(v.id) === String(st.ship) ? ' selected' : ''}>${esc(v.name)} · ${num(v.scu)} SCU</option>`).join('')}</select></label>
      <label class="field">Cargo (SCU)<input type="number" id="scu" min="1" inputmode="numeric" value="${Number(st.scu)}"></label>
      <label class="field">Budget (aUEC)<input type="number" id="budget" min="0" step="1000" inputmode="numeric" value="${Number(st.budget)}"></label>
      <label class="field" style="flex-basis:100%">Starting from<select id="from"><option value="">Anywhere</option>${SYSTEMS.slice(1).map((sys) => `<optgroup label="${sys}">${placeList.filter(([, s2]) => s2 === sys).map(([loc]) => `<option value="${esc(loc)}"${loc === st.from ? ' selected' : ''}>${esc(loc.split(' · ').slice(1).join(' · ') || loc)}</option>`).join('')}</optgroup>`).join('')}</select></label>
    </div>
    <div id="mode"></div>
    <div id="sys"></div>
    <label class="check"><input type="checkbox" id="illegal" ${st.illegal ? 'checked' : ''}> Include illegal goods</label>
    <div class="list" id="list"></div>
    <p class="note" id="rnote"></p>`;

  /** Every profitable buy-here, sell-there pair for the current settings. */
  const pairs = (cargo, budget) => {
    const out = [];
    for (const c of commodities) {
      if (c.illegal && !st.illegal) continue;
      for (const b of c.buys) {
        if (!inSys(b, st.sys)) continue;
        for (const s of c.sells) {
          if (!inSys(s, st.sys) || s.id_terminal === b.id_terminal) continue;
          const m = s.price_sell - b.price_buy;
          if (m <= 0) continue;
          let qty = Math.min(cargo, Math.floor(budget / b.price_buy));
          if (b.scu_buy > 0) qty = Math.min(qty, b.scu_buy);
          if (s.scu_sell > 0) qty = Math.min(qty, s.scu_sell);
          if (qty >= 1) out.push({ c, b, s, m, qty, profit: qty * m });
        }
      }
    }
    return out;
  };
  const leg = (r, n) => `
        <div class="leg"><span>${n ? `<span class="tag">${n}</span> ` : ''}<span class="tag blue">Buy</span> ${n ? `<a href="#/trade/${r.c.id}">${esc(r.c.name)}</a> at ` : ''}${esc(r.b.terminal_name)} <span class="muted">· ${esc(n ? short(r.b.loc) : r.b.loc)}</span></span><span>${price(r.b.price_buy)}</span></div>
        <div class="leg"><span>${n ? '<span class="tag" style="visibility:hidden">' + n + '</span> ' : ''}<span class="tag gold">Sell</span> ${esc(r.s.terminal_name)} <span class="muted">· ${esc(n ? short(r.s.loc) : r.s.loc)}</span></span><span>${price(r.s.price_sell)}</span></div>`;

  const single = (all) => {
    const by = new Map();
    for (const r of all) {
      if (st.from && r.b.loc !== st.from) continue;
      if (!by.has(r.c.id)) by.set(r.c.id, []);
      by.get(r.c.id).push(r);
    }
    const out = [];
    for (const found of by.values()) { found.sort((x, y) => y.profit - x.profit); out.push(...found.slice(0, st.from ? 3 : 2)); } // keep the list varied
    out.sort((x, y) => y.profit - x.profit);
    return out.length ? out.slice(0, 40).map((r) => `
      <div class="row route">
        <div class="head">
          <a class="title" href="#/trade/${r.c.id}">${esc(r.c.name)} ${r.c.illegal ? '<span class="tag warn">Illegal</span>' : ''}</a>
          <span class="good"><b>+${compact(r.profit)}</b><span class="unit">aUEC</span></span>
        </div>
        <div class="legs">${leg(r)}</div>
        <div class="foot">${num(r.qty)} SCU · +${num(r.m)}/SCU · costs ${compact(r.qty * r.b.price_buy)} · ${Math.round((r.m / r.b.price_buy) * 100)}% return · prices ${age(Math.min(r.b.date_modified, r.s.date_modified))} old</div>
      </div>`).join('') : empty(st.from ? `Nothing profitable to buy at ${short(st.from)} for these settings. Try Loops, or a bigger budget.` : 'No profitable routes for these settings.');
  };

  const loops = (all) => {
    // Best single cargo between each pair of places; terminals in one place count as one stop.
    const edge = new Map(); // from -> Map(to -> best pair)
    for (const r of all) {
      const a = r.b.loc, b = r.s.loc;
      if (!a || !b || a === b) continue;
      if (!edge.has(a)) edge.set(a, new Map());
      const cur = edge.get(a).get(b);
      if (!cur || r.profit > cur.profit) edge.get(a).set(b, r);
    }
    const found = new Map();
    const add = (stops) => {
      // Same loop from a different starting stop is one loop: rotate to the chosen start, else the first name.
      const names = stops.map((r) => r.b.loc);
      const at = st.from ? names.indexOf(st.from) : names.indexOf([...names].sort()[0]);
      if (st.from && at < 0) return;
      const rot = [...stops.slice(at), ...stops.slice(0, at)];
      const key = rot.map((r) => r.b.loc).join('>');
      if (!found.has(key)) found.set(key, { legs: rot, profit: rot.reduce((n, r) => n + r.profit, 0) });
    };
    for (const [a, outs] of edge) {
      for (const [b, ab] of outs) {
        const back = edge.get(b);
        if (!back) continue;
        if (back.has(a) && a < b) add([ab, back.get(a)]);
        for (const [c, bc] of back) {
          if (c === a) continue;
          const ca = edge.get(c)?.get(a);
          if (ca) add([ab, bc, ca]);
        }
      }
    }
    // Rank by profit per stop so a long loop has to earn its extra leg, and keep the list varied.
    const ranked = [...found.values()].sort((x, y) => y.profit / y.legs.length - x.profit / x.legs.length);
    const seen = new Map(), out = [];
    for (const l of ranked) {
      const top = l.legs.reduce((m, r) => (r.profit > m.profit ? r : m));
      const k = top.b.loc + '>' + top.s.loc + '>' + top.c.id;
      if ((seen.get(k) || 0) >= 2) continue;
      seen.set(k, (seen.get(k) || 0) + 1);
      out.push(l);
      if (out.length >= 25) break;
    }
    return out.length ? out.map((l) => `
      <div class="row route">
        <div class="head">
          <span class="title" style="white-space:normal">${esc([...l.legs.map((r) => short(r.b.loc)), short(l.legs[0].b.loc)].join(' → '))}</span>
          <span class="good"><b>+${compact(l.profit)}</b><span class="unit">aUEC</span></span>
        </div>
        <div class="legs">${l.legs.map((r, i) => leg(r, i + 1)).join('')}</div>
        <div class="foot">${l.legs.length} stops · ${l.legs.map((r) => `${num(r.qty)} SCU +${compact(r.profit)}`).join(' · ')} · prices up to ${age(Math.min(...l.legs.flatMap((r) => [r.b.date_modified, r.s.date_modified])))} old</div>
      </div>`).join('') : empty(st.from ? `No loop that pays on every leg passes through ${short(st.from)}. Try Single runs or All systems.` : 'No loop pays on every leg for these settings.');
  };

  const draw = () => {
    view.querySelector('#mode').innerHTML = chips(['Single runs', 'Loops'], st.mode, 'data-mode');
    view.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { st.mode = b.dataset.mode; draw(); }));
    view.querySelector('#sys').innerHTML = chips(SYSTEMS, st.sys, 'data-sys');
    view.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => { st.sys = b.dataset.sys; draw(); }));
    const cargo = Math.max(1, Number(st.scu) || 1), budget = Math.max(0, Number(st.budget) || 0);
    const all = pairs(cargo, budget);
    view.querySelector('#list').innerHTML = st.mode === 'Loops' ? loops(all) : single(all);
    view.querySelector('#rnote').textContent = st.mode === 'Loops'
      ? 'Loops carry a paying cargo on every leg and end where they began. Each leg assumes the same starting budget. The price data has no distances, so loops are ranked by profit per stop, not by flying time.'
      : 'Estimates only: quantity is capped by your hold, your budget, and the stock and demand players last reported.';
    store.set('routes', st);
  };
  view.querySelector('#ship').addEventListener('change', (e) => {
    st.ship = e.target.value;
    const v = haulers.find((x) => String(x.id) === st.ship);
    if (v) { st.scu = v.scu; view.querySelector('#scu').value = v.scu; }
    draw();
  });
  view.querySelector('#scu').addEventListener('input', debounce((e) => { st.scu = e.target.value; st.ship = ''; view.querySelector('#ship').value = ''; draw(); }, 250));
  view.querySelector('#budget').addEventListener('input', debounce((e) => { st.budget = e.target.value; draw(); }, 250));
  view.querySelector('#from').addEventListener('change', (e) => {
    st.from = e.target.value;
    if (st.from && st.sys !== 'All' && places.get(st.from) !== st.sys) st.sys = 'All';
    draw();
  });
  view.querySelector('#illegal').addEventListener('change', (e) => { st.illegal = e.target.checked; draw(); });
  draw();
}
