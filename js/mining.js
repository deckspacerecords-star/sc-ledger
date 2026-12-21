import { usedInCard, fill } from './links.js';
import { star } from './favs.js';
import { miningData } from './api.js';
import { esc, price, age, debounce, store, SYSTEMS, chips, empty } from './util.js';

const pct = (v) => `<span class="${v > 0 ? 'good' : v < 0 ? 'bad' : 'muted'}">${v > 0 ? '+' : ''}${v}%</span>`;
const inSys = (r, sys) => sys === 'All' || r.sys === sys;
const nav = (on) => `<div class="chips">${[['Ores', '#/mining'], ['Refineries', '#/mining/refineries'], ['Methods', '#/mining/methods']]
  .map(([t, h]) => `<a class="chip${t === on ? ' on' : ''}" href="${h}">${t}</a>`).join('')}</div>`;

export function mining(view, section, id) {
  if (section === 'ore') return oreDetail(view, id);
  if (section === 'refinery') return refineryDetail(view, id);
  if (section === 'refineries') return refineryList(view);
  if (section === 'methods') return methodList(view);
  return oreList(view);
}

// ---------- Ores ----------

async function oreList(view) {
  const { ores } = await miningData();
  const st = store.get('mining', { q: '', sort: 'refined' });
  view.innerHTML = `
    <h1>Mining</h1>
    <p class="sub">${ores.length} mineable ores: what each sells for raw, what it's worth refined, and where it refines best. Prices in aUEC per SCU.</p>
    ${nav('Ores')}
    <div class="controls">
      <input type="search" id="q" placeholder="Search ores" value="${esc(st.q)}" autocomplete="off">
      <select id="sort" aria-label="Sort"><option value="refined">Sort: refined value</option><option value="raw">Sort: raw value</option><option value="name">Sort: name</option></select>
    </div>
    <div class="list" id="list"></div>`;
  view.querySelector('#sort').value = st.sort;
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const sorters = { refined: (a, b) => (b.refined?.maxSell || 0) - (a.refined?.maxSell || 0) || b.bestRaw - a.bestRaw, raw: (a, b) => b.bestRaw - a.bestRaw, name: (a, b) => a.name.localeCompare(b.name) };
    const rows = ores.filter((o) => !q || o.name.toLowerCase().includes(q)).sort(sorters[st.sort]);
    view.querySelector('#list').innerHTML = rows.length ? rows.map((o) => `
      <a class="row" href="#/mining/ore/${o.id}">
        <div class="main">
          <div class="title">${esc(o.name)}</div>
          <div class="meta">${o.bestYield ? `Best yield ${pct(o.bestYield.value)} at ${esc(o.bestYield.refinery)}` : 'No refinery yield reports'}</div>
        </div>
        <div class="side">
          <div class="big">${o.refined?.maxSell ? price(o.refined.maxSell) : '—'}<span class="unit">refined</span></div>
          <div class="small">${o.bestRaw ? price(o.bestRaw) : '—'}<span class="unit">raw</span></div>
        </div>
      </a>`).join('') : empty('No ores match.');
    store.set('mining', st);
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; draw(); }));
  view.querySelector('#sort').addEventListener('change', (e) => { st.sort = e.target.value; draw(); });
  draw();
}

async function oreDetail(view, id) {
  const { oreById } = await miningData();
  const o = oreById.get(Number(id));
  if (!o) { view.innerHTML = empty('Ore not found.'); return; }
  const st = { sys: store.get('sys', 'All'), tab: o.yields.length ? 'Refine at' : 'Sell raw' };
  const draw = () => {
    const yields = o.yields.filter((r) => inSys(r, st.sys));
    const raws = o.rawSells.filter((r) => inSys(r, st.sys));
    const refSells = (o.refined?.sells || []).filter((r) => inSys(r, st.sys)).sort((a, b) => b.price_sell - a.price_sell);
    const by = yields[0], br = raws[0], bf = refSells[0];
    const list = st.tab === 'Refine at'
      ? (yields.length ? yields.map((r) => `
        <a class="row" href="#/mining/refinery/${r.terminalId}">
          <div class="main"><div class="title">${esc(r.refinery)}</div><div class="meta">${esc(r.loc)}</div></div>
          <div class="side"><div class="big">${pct(r.value)}</div><div class="small">${age(r.date_modified)} ago</div></div>
        </a>`).join('') : empty('No refinery yield reports here.'))
      : st.tab === 'Sell raw'
        ? (raws.length ? raws.map((r) => `
        <div class="row static">
          <div class="main"><div class="title">${esc(r.terminal_name)}</div><div class="meta">${esc(r.loc)}</div></div>
          <div class="side"><div class="big">${price(r.price_sell)}</div><div class="small">${age(r.date_modified)} ago</div></div>
        </div>`).join('') : empty('Nowhere buys the raw ore here.'))
        : (refSells.length ? refSells.map((r) => `
        <div class="row static">
          <div class="main"><div class="title">${esc(r.terminal_name)}</div><div class="meta">${esc(r.loc)}</div></div>
          <div class="side"><div class="big">${price(r.price_sell)}</div><div class="small">${age(r.date_modified)} ago</div></div>
        </div>`).join('') : empty('Nowhere buys the refined material here.'));
    const notes = {
      'Refine at': 'Yield bonus or penalty each refinery applies to this ore, best first, as last reported by players.',
      'Sell raw': 'Terminals that buy the unrefined ore straight from your hold, highest price first.',
      'Sell refined': 'Terminals that buy the refined material, highest price first.',
    };
    view.innerHTML = `
      <a class="back" href="#/mining">‹ Mining</a>
      <h1>${esc(o.name)} ${star('ore', o.id)}</h1>
      <p class="sub">${esc(o.rawName)}${o.kind ? ' · ' + esc(o.kind) : ''}</p>
      ${chips(SYSTEMS, st.sys, 'data-sys')}
      <div class="stats">
        <div class="stat"><div class="k">Sell raw</div><div class="v">${br ? price(br.price_sell) : '—'}</div><div class="d">${esc(br?.terminal_name || 'No buyers here')}</div></div>
        <div class="stat"><div class="k">Sell refined</div><div class="v gold">${bf ? price(bf.price_sell) : '—'}</div><div class="d">${esc(bf?.terminal_name || 'No buyers here')}</div></div>
        <div class="stat"><div class="k">Best yield</div><div class="v">${by ? pct(by.value) : '—'}</div><div class="d">${esc(by?.refinery || 'No reports here')}</div></div>
      </div>
      ${chips(['Refine at', 'Sell raw', ...(o.refined ? ['Sell refined'] : [])], st.tab, 'data-tab')}
      <div class="list">${list}</div>
      <p class="note">${notes[st.tab]}</p>
      ${o.refined ? `<div class="list"><a class="row" href="#/trade/${o.refined.id}"><div class="main"><div class="title">${esc(o.refined.name)} prices</div><div class="meta">Every terminal that buys or sells the refined material</div></div><div class="side"><div class="swap">›</div></div></a></div>` : ''}
      <div id="xlinks"></div>`;
    fill(view, '#xlinks', usedInCard(o.name));
    view.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => { st.sys = b.dataset.sys; store.set('sys', st.sys); draw(); }));
    view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; draw(); }));
  };
  draw();
}

// ---------- Refineries ----------

async function refineryList(view) {
  const { refineries } = await miningData();
  const st = { sys: store.get('sys', 'All') };
  const draw = () => {
    const rows = refineries.filter((r) => inSys(r, st.sys));
    view.innerHTML = `
      <h1>Mining</h1>
      <p class="sub">${refineries.length} refineries and the ores each one handles best.</p>
      ${nav('Refineries')}
      ${chips(SYSTEMS, st.sys, 'data-sys')}
      <div class="list">${rows.length ? rows.map((r) => {
        const top = r.yields.filter((y) => y.value > 0).slice(0, 3);
        return `<a class="row" href="#/mining/refinery/${r.id}">
          <div class="main">
            <div class="title">${esc(r.name)}</div>
            <div class="meta">${esc(r.loc)}</div>
            <div class="meta">${top.length ? top.map((y) => `${pct(y.value)} ${esc(y.ore)}`).join(' · ') : 'No bonus yields reported'}</div>
          </div>
          <div class="side"><div class="small">${r.yields.length} ores ›</div></div>
        </a>`;
      }).join('') : empty('No refineries in this system.')}</div>`;
    view.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => { st.sys = b.dataset.sys; store.set('sys', st.sys); draw(); }));
  };
  draw();
}

async function refineryDetail(view, id) {
  const { refineryById, oreById } = await miningData();
  const r = refineryById.get(Number(id));
  if (!r) { view.innerHTML = empty('Refinery not found.'); return; }
  const best = r.yields[0], worst = r.yields.at(-1);
  view.innerHTML = `
    <a class="back" href="#/mining/refineries">‹ Refineries</a>
    <h1>${esc(r.name)}</h1>
    <p class="sub">${esc(r.loc)}</p>
    <div class="stats">
      <div class="stat"><div class="k">Best ore here</div><div class="v">${pct(best.value)}</div><div class="d">${esc(best.ore)}</div></div>
      <div class="stat"><div class="k">Worst ore here</div><div class="v">${pct(worst.value)}</div><div class="d">${esc(worst.ore)}</div></div>
    </div>
    <h2>Yield by ore</h2>
    <div class="list">${r.yields.map((y) => {
      const o = oreById.get(y.oreId);
      return `<a class="row" href="#/mining/ore/${y.oreId}">
        <div class="main"><div class="title">${esc(y.ore)}</div><div class="meta">${o?.refined?.maxSell ? 'Refined sells up to ' + price(o.refined.maxSell) : 'No refined price'} · ${age(y.date_modified)} ago</div></div>
        <div class="side"><div class="big">${pct(y.value)}</div></div>
      </a>`;
    }).join('')}</div>
    <p class="note">Yield bonus or penalty this refinery applies to each ore, as last reported by players.</p>`;
}

// ---------- Methods ----------

async function methodList(view) {
  const { methods } = await miningData();
  const word = (n, w) => w[Math.max(1, Math.min(3, n)) - 1];
  const cls = (n, goodHigh) => (n === 2 ? 'muted' : (n === 3) === goodHigh ? 'good' : 'bad');
  view.innerHTML = `
    <h1>Mining</h1>
    <p class="sub">The ${methods.length} refining methods and how they trade yield against cost and time.</p>
    ${nav('Methods')}
    <div class="list">${methods.map((m) => `
      <div class="row static">
        <div class="main"><div class="title">${esc(m.name)}</div>
          <div class="meta">Yield <b class="${cls(m.rating_yield, true)}">${word(m.rating_yield, ['low', 'medium', 'high'])}</b> · Cost <b class="${cls(m.rating_cost, false)}">${word(m.rating_cost, ['low', 'medium', 'high'])}</b> · Speed <b class="${cls(m.rating_speed, true)}">${word(m.rating_speed, ['slow', 'medium', 'fast'])}</b></div>
        </div>
      </div>`).join('')}</div>
    <p class="note">Ratings are relative. Exact cost and time depend on the ore, the amount and the refinery's current workload.</p>`;
}
