import { gearItems, attachmentItems, magazineItems, magazineFor, consumableItems, wikiSources } from './api.js';
import { sourcesHtml } from './loadouts.js';
import { esc, num, price, compact, debounce, store, loading, empty, pack, unpack, shareLink } from './util.js';

const primary = (c) => (c.sub === 'Medium' || c.sub === 'Large') && c.stats.wtype;
const SLOTS = [
  { id: 'primary1', label: 'Primary weapon', group: 'Weapons', type: 'WeaponPersonal', kind: 'weapon', fits: primary },
  { id: 'primary2', label: 'Second weapon', group: 'Weapons', type: 'WeaponPersonal', kind: 'weapon', fits: primary },
  { id: 'sidearm', label: 'Sidearm', group: 'Weapons', type: 'WeaponPersonal', kind: 'weapon', fits: (c) => c.sub === 'Small' && c.stats.wtype },
  { id: 'helmet', label: 'Helmet', group: 'Armor', type: 'Char_Armor_Helmet', kind: 'armor' },
  { id: 'torso', label: 'Core', group: 'Armor', type: 'Char_Armor_Torso', kind: 'armor' },
  { id: 'arms', label: 'Arms', group: 'Armor', type: 'Char_Armor_Arms', kind: 'armor' },
  { id: 'legs', label: 'Legs', group: 'Armor', type: 'Char_Armor_Legs', kind: 'armor' },
  { id: 'undersuit', label: 'Undersuit', group: 'Armor', type: 'Char_Armor_Undersuit', kind: 'armor' },
  { id: 'backpack', label: 'Backpack', group: 'Armor', type: 'Char_Armor_Backpack', kind: 'pack' },
];

const carryText = (n) => (n ? `${compact(n)} µSCU` : '');
function statText(slot, s) {
  if (!s) return '';
  if (slot.kind === 'weapon') return [s.dps && `${num(s.dps)} DPS`, s.alpha && `${num(s.alpha)} dmg`, s.rpm && `${num(s.rpm)} RPM`, s.mag && `${s.mag} rds`].filter(Boolean).join(' · ');
  if (slot.kind === 'pack') return [carryText(s.carry) && 'Carries ' + carryText(s.carry), s.compat && `fits ${s.compat} cores`].filter(Boolean).join(' · ');
  return [`${s.dr || 0}% damage reduction`, s.tmin != null && `${s.tmin} to ${s.tmax} °C`, s.carry && carryText(s.carry)].filter(Boolean).join(' · ');
}
const power = (slot, s) => (slot.kind === 'weapon' ? s.dps || 0 : slot.kind === 'pack' ? s.carry || 0 : (s.dr || 0) * 1e6 + (s.carry || 0));
const spec = (slot, c) => [slot.kind === 'weapon' ? [c.stats.wclass, c.stats.wtype].filter(Boolean).join(' ') : c.sub !== 'UNDEFINED' && c.sub, c.maker].filter(Boolean).join(' · ');
const packFits = (pack, core) => !pack?.stats.compat || /all/i.test(pack.stats.compat) || !core || pack.stats.compat.toLowerCase().includes((core.sub || '').toLowerCase());
const saved = () => store.get('fpsLoadouts', []);
const snap = (c) => ({ key: c.key, uuid: c.uuid, name: c.name, variant: c.variant, sub: c.sub, maker: c.maker, stats: c.stats, mounts: c.mounts || [], magRef: c.magRef || null, att: {}, price: c.price, terminal: c.terminal, loc: c.loc, blueprint: c.blueprint });
const attFits = (m, a) => a.sub === m.sub && a.size >= m.min && a.size <= m.max && (m.req || []).every((t) => a.tags.includes(t));
/** Spare magazines carried for a weapon: 4 for a long gun, 2 for a sidearm, unless changed. */
const magCount = (slotId, c) => (c?.mag && typeof c.mag === 'object' && c.mag.name ? Math.max(0, Math.min(20, Math.round(Number(c.mags ?? (slotId === 'sidearm' ? 2 : 4))) || 0)) : 0);
const slotOfPick = (picks, c) => Object.keys(picks).find((k) => picks[k] === c) || '';
/** A pick plus whatever is mounted on it, and its spare magazines as one line. */
const withAtt = (c, slotId = '') => {
  const n = magCount(slotId, c);
  return [c, ...Object.values(c.att || {}), ...(n ? [{ ...c.mag, variant: '', name: `${c.mag.name} ×${n}`, price: (c.mag.price || 0) * n }] : [])];
};

export async function fpsBuilder(view, savedId) {
  // A link made with Share carries the whole kit after "s=".
  const shared = savedId?.startsWith('s=') ? await unpack(savedId.slice(2)).catch(() => ({ bad: true })) : null;
  const existing = shared ? null : savedId ? saved().find((l) => l.id === savedId) : null;
  const st = { id: existing?.id || null, name: existing?.name || '', picks: { ...(existing?.picks || {}) }, extras: {}, shared: !!shared };
  const takeExtras = (x) => { for (const e of Object.values(x && typeof x === 'object' ? x : {})) if (e && typeof e === 'object' && e.uuid && e.name && Number(e.n) > 0) st.extras[e.uuid] = { ...e }; };
  takeExtras(existing?.extras);
  if (shared && !shared.bad) takeExtras(shared.x);
  if (shared && !shared.bad && shared.p && typeof shared.p === 'object') {
    st.name = String(shared.n || '').slice(0, 40);
    for (const s of SLOTS) {
      const c = shared.p[s.id];
      if (!c || typeof c !== 'object' || !c.name) continue;
      st.picks[s.id] = { ...c, stats: c.stats && typeof c.stats === 'object' ? c.stats : {}, mounts: Array.isArray(c.mounts) ? c.mounts.filter((m) => m && m.id) : [], att: c.att && typeof c.att === 'object' ? Object.fromEntries(Object.entries(c.att).filter(([, a]) => a && typeof a === 'object' && a.name)) : {} };
    }
  }
  const badLink = shared && (shared.bad || (!shared.p && !shared.x));

  // Give every weapon its magazine. Older saves and bare picks only know the weapon, so look the rest up.
  let fillingMags = false, magsFailed = false;
  const fillMags = async () => {
    const need = SLOTS.filter((s) => s.kind === 'weapon' && st.picks[s.id] && st.picks[s.id].mag === undefined);
    if (!need.length || fillingMags || magsFailed) return;
    fillingMags = true;
    for (const s of need) st.picks[s.id].magWait = true;
    try {
      const mags = await magazineItems();
      let guns = null;
      for (const s of need) {
        const c = st.picks[s.id];
        if (!c) continue;
        if (!c.magRef) { guns = guns || await gearItems('WeaponPersonal'); c.magRef = guns.find((g) => g.key === c.key || g.name === c.name)?.magRef || null; }
        c.mag = magazineFor(c.magRef, mags);
      }
    } catch { magsFailed = true; /* no magazine rows this visit, rather than retrying on every redraw */ }
    for (const s of need) if (st.picks[s.id]) delete st.picks[s.id].magWait;
    fillingMags = false;
    if (view.isConnected) draw();
  };
  let busy = '';

  const pool = (slot) => gearItems(slot.type).then((list) => list.filter((c) => !slot.fits || slot.fits(c)));

  const totals = () => {
    const t = { cost: 0, unpriced: 0, dps: 0, carry: 0, dr: [], filled: 0, rounds: 0, any: 0 };
    for (const slot of SLOTS) {
      const c = st.picks[slot.id];
      if (!c) continue;
      t.filled++; t.any++;
      for (const x of withAtt(c, slot.id)) { if (x.price) t.cost += x.price; else t.unpriced++; }
      if (slot.kind === 'weapon') { t.dps = Math.max(t.dps, c.stats.dps || 0); t.rounds += magCount(slot.id, c) * (c.mag?.cap || 0); }
      if (c.stats.carry) t.carry += c.stats.carry;
      if (['helmet', 'torso', 'arms', 'legs'].includes(slot.id)) t.dr.push(c.stats.dr || 0);
    }
    for (const e of Object.values(st.extras)) { const n = Math.max(0, Math.min(20, Math.round(Number(e?.n)) || 0)); if (!n) continue; t.any++; if (e.price) t.cost += e.price * n; else t.unpriced++; }
    return t;
  };

  const maxSpec = async (shopsOnly) => {
    busy = 'Loading every weapon and armor piece…';
    draw();
    try {
      const ok = (c) => !shopsOnly || c.price;
      const rank = (slot, list) => list.filter(ok).sort((a, b) => power(slot, b.stats) - power(slot, a.stats) || (a.price || Infinity) - (b.price || Infinity));
      const pools = await Promise.all(SLOTS.map((s) => pool(s)));
      const by = Object.fromEntries(SLOTS.map((s, i) => [s.id, pools[i]]));
      // Rocket launchers top raw DPS but make poor everyday primaries, so rank rifle-class weapons.
      const guns = rank(SLOTS[0], by.primary1.filter((c) => c.sub === 'Medium'));
      if (guns[0]) st.picks.primary1 = snap(guns[0]);
      if (guns[1]) st.picks.primary2 = snap(guns[1]);
      // Full suits (power armor, exploration suits) come as "heavy undersuits" and don't take separate armor.
      const fullSuits = new Set(by.undersuit.filter((c) => c.sub === 'Heavy').map((c) => c.name.split(' ')[0]));
      for (const slot of SLOTS.slice(2)) {
        let list = rank(slot, by[slot.id]);
        if (slot.kind === 'armor') list = list.filter((c) => !fullSuits.has(c.name.split(' ')[0]));
        if (slot.id === 'backpack') list = list.filter((c) => packFits(c, st.picks.torso));
        if (list[0]) st.picks[slot.id] = snap(list[0]);
      }
    } finally { busy = ''; }
    if (view.isConnected) draw();
  };

  const extraRow = (e, n) => `<div class="row slot att${n ? ' changed' : ''}" style="cursor:default;margin-left:0">
            <div class="main">
              <div class="title">${esc(e.name)}</div>
              <div class="meta wrap">${esc(e.kind)}${e.desc ? ' · ' + esc(e.desc) : ''}</div>
              <div class="meta wrap">${e.price ? `${price(e.price)} each · ${esc(e.terminal)}` : e.blueprint ? 'Not in shops · craft or missions' : 'Not sold in shops'}</div>
            </div>
            <div class="side"><div class="magstep"><button data-extra="${esc(e.uuid)}|-1" aria-label="One fewer ${esc(e.name)}" ${n ? '' : 'disabled'}>−</button><b>${n}</b><button data-extra="${esc(e.uuid)}|1" aria-label="One more ${esc(e.name)}" ${n < 20 ? '' : 'disabled'}>+</button></div><div class="small">${n && e.price ? price(e.price * n) : ''}</div></div>
          </div>`;
  const extraCount = (e) => Math.max(0, Math.min(20, Math.round(Number(e?.n)) || 0));
  const extraLines = () => Object.values(st.extras).filter((e) => extraCount(e)).map((e) => ({ ...e, variant: '', name: `${e.name} ×${extraCount(e)}`, price: (e.price || 0) * extraCount(e) }));
  let cons = null, consErr = '', consOpen = false;
  consumableItems().then((l) => { cons = l; if (view.isConnected) draw(); }, (e) => { consErr = e.message; if (view.isConnected) draw(); });

  const draw = () => {
    fillMags();
    const t = totals();
    const avgDr = t.dr.length ? Math.round(t.dr.reduce((a, b) => a + b, 0) / t.dr.length) : 0;
    const list = savedId ? [] : saved();
    const picked = SLOTS.filter((s) => st.picks[s.id]);
    const extras = extraLines();
    const byShop = new Map();
    for (const c of [...picked.flatMap((s) => withAtt(st.picks[s.id], s.id)), ...extras]) {
      const k = c.terminal ? `${c.terminal}|${c.loc}` : '';
      if (!byShop.has(k)) byShop.set(k, []);
      byShop.get(k).push(c);
    }
    const clash = st.picks.backpack && !packFits(st.picks.backpack, st.picks.torso);
    view.innerHTML = `
      <a class="back" href="#/loadouts">‹ Loadouts</a>
      <h1>FPS loadout</h1>
      <p class="sub">Build an on-foot kit: three weapons and a full suit of armor, priced from live shop data.</p>
      <div class="chips"><a class="chip" href="#/loadouts">Ships</a><a class="chip on" href="#/loadouts/fps">FPS gear</a></div>
      ${list.length ? `<h2>Saved FPS loadouts</h2><div class="list">${list.map((l) => `
        <a class="row" href="#/loadouts/fps/${esc(l.id)}">
          <div class="main"><div class="title">${esc(l.name)}</div><div class="meta">${Object.keys(l.picks).length} of ${SLOTS.length} slots filled</div></div>
          <div class="side"><div class="big gold">${l.cost ? compact(l.cost) : '—'}</div><div class="small">aUEC</div></div>
        </a>`).join('')}</div><h2>New loadout</h2>` : ''}
      <div class="stats">
        <div class="stat"><div class="k">Total cost</div><div class="v gold">${t.cost ? compact(t.cost) : '0'}</div><div class="d">${t.filled} of ${SLOTS.length} slots${t.unpriced ? ` · ${t.unpriced} not in shops` : ''}</div></div>
        <div class="stat"><div class="k">Best weapon</div><div class="v">${t.dps ? num(t.dps) : '—'}</div><div class="d">DPS</div></div>
        <div class="stat"><div class="k">Armor</div><div class="v">${t.dr.length ? avgDr + '%' : '—'}</div><div class="d">avg damage reduction</div></div>
        <div class="stat"><div class="k">Carry</div><div class="v">${t.carry ? compact(t.carry) : '—'}</div><div class="d">µSCU total</div></div>
      </div>
      ${badLink ? '<p class="note bad" style="margin:0 0 8px">That share link could not be read.</p>' : st.shared ? '<p class="note" style="margin:0 0 8px;color:var(--gold)">Shared loadout. Prices are from when it was shared. Tap Save to keep it on this device.</p>' : ''}
      <div class="namebar">
        <input type="text" id="name" maxlength="40" placeholder="Name this loadout" value="${esc(st.name)}">
        <button class="btn" id="save" ${t.any ? '' : 'disabled'}>${st.id ? 'Update' : 'Save'}</button>
      </div>
      <div class="btn-row" style="margin-top:0">
        <button class="btn" id="max" ${busy ? 'disabled' : ''}>${busy ? 'Loading gear…' : 'Max spec'}</button>
        <button class="btn ghost" id="maxshop" ${busy ? 'disabled' : ''}>Max spec, shops only</button>
        ${t.any ? '<button class="btn ghost" id="reset">Clear all</button>' : ''}
        ${t.any ? '<button class="btn ghost" id="share">Share</button>' : ''}
        ${st.id ? '<button class="btn danger" id="delete">Delete</button>' : ''}
      </div>
      ${busy ? `<p class="note" style="margin:0 0 8px">${esc(busy)}</p>` : ''}
      ${clash ? `<p class="note bad" style="margin:0 0 8px">This backpack only fits ${esc(st.picks.backpack.stats.compat)} cores.</p>` : ''}
      ${['Weapons', 'Armor'].map((g) => `<h2>${g}</h2><div class="list">${SLOTS.filter((s) => s.group === g).map((s) => {
        const c = st.picks[s.id];
        return `<button class="row slot${c ? ' changed' : ''}" data-slot="${s.id}">
          <div class="main">
            <div class="title">${c ? esc(c.name) : `<span class="muted">Choose ${esc(s.label.toLowerCase())}</span>`}</div>
            <div class="meta">${esc(s.label)}${c ? ' · ' + esc(spec(s, c)) : ''}</div>
            ${c ? `<div class="meta">${esc(statText(s, c.stats))}</div>` : ''}
          </div>
          <div class="side"><div class="swap">${c ? 'Swap' : 'Pick'} ›</div><div class="small">${c?.price ? price(c.price) : ''}</div></div>
        </button>${(c?.mounts || []).map((m) => {
          const a = c.att?.[m.id];
          return `<button class="row slot att${a ? ' changed' : ''}" data-att="${s.id}|${m.id}">
            <div class="main">
              <div class="title">${a ? esc(a.name) : '<span class="muted">Stock</span>'}</div>
              <div class="meta">${esc(m.label)} · S${m.min}${m.max > m.min ? '–' + m.max : ''}${a?.desc ? ' · ' + esc(a.desc) : ''}</div>
            </div>
            <div class="side"><div class="swap">${a ? 'Swap' : 'Add'} ›</div><div class="small">${a?.price ? price(a.price) : ''}</div></div>
          </button>`;
        }).join('')}${c?.mag ? (() => {
          const n = magCount(s.id, c), m = c.mag;
          return `<div class="row slot att${n ? ' changed' : ''}" style="cursor:default">
            <div class="main">
              <div class="title">${esc(m.name)}</div>
              <div class="meta wrap">Spare ammo${m.cap ? ` · ${num(m.cap)} rounds each · ${num(n * m.cap)} spare rounds` : ''}</div>
              <div class="meta wrap">${m.price ? `${price(m.price)} each · ${esc(m.terminal)}` : m.blueprint ? 'Not in shops · craft or missions' : 'Not sold in shops'}</div>
            </div>
            <div class="side"><div class="magstep"><button data-mag="${s.id}|-1" aria-label="One fewer magazine" ${n ? '' : 'disabled'}>−</button><b>${n}</b><button data-mag="${s.id}|1" aria-label="One more magazine" ${n < 20 ? '' : 'disabled'}>+</button></div><div class="small">${n && m.price ? price(m.price * n) : ''}</div></div>
          </div>`;
        })() : s.kind === 'weapon' && c?.magWait ? '<div class="row slot att" style="cursor:default"><div class="main"><div class="meta">Finding its magazine…</div></div></div>' : ''}`;
      }).join('')}</div>`).join('')}
      <h2>Grenades and med pens</h2>
      <div class="list">${consErr ? `<div class="error">${esc(consErr)}</div>` : !cons ? '<div class="row slot att" style="cursor:default;margin-left:0"><div class="main"><div class="meta">Loading grenades and med pens…</div></div></div>' : (() => {
        const have = Object.values(st.extras).filter((e) => extraCount(e));
        const rest = cons.filter((e) => !extraCount(st.extras[e.uuid]));
        return have.map((e) => extraRow(e, extraCount(e))).join('')
          + `<details id="consmore" ${consOpen || !have.length ? 'open' : ''}><summary class="note" style="cursor:pointer;margin:6px 0">${have.length ? 'Add more' : 'Tap + to add to this loadout'} · ${rest.length} available</summary>${rest.map((e) => extraRow(e, 0)).join('')}</details>`;
      })()}</div>
      ${picked.length || extras.length ? `<h2>Shopping list</h2><div class="list">${[...byShop.entries()].map(([k, items]) => `
        <div class="row route">
          <div class="head"><span class="title">${k ? esc(items[0].terminal) : 'Not sold in shops'}</span><span class="gold"><b>${k ? price(items.reduce((n, c) => n + c.price, 0)) : ''}</b></span></div>
          ${k ? `<div class="meta">${esc(items[0].loc)}</div>
          <div class="legs">${items.map((c) => `<div class="leg"><span>${esc(c.variant || c.name)}</span><span>${price(c.price)}</span></div>`).join('')}</div>`
          : items.map((c) => `<div class="src"><div class="title">${esc(c.name)}</div><div data-src="${esc(c.uuid)}" data-bp="${esc(c.blueprint || '')}"><div class="meta">Finding where to get it…</div></div></div>`).join('')}
        </div>`).join('')}</div>` : ''}
      <p class="note">Prices are for the cheapest colour of each piece on sale. Each gear list downloads the first time you open its slot. Weapons keep their stock optic, barrel and underbarrel until you add your own; max spec leaves attachments to you. Grenades and med pens are yours to add; max spec leaves them alone. Each weapon comes with one loaded magazine; spare magazines start at 4 for a long gun and 2 for a sidearm.</p>`;

    view.querySelector('#name').addEventListener('input', (e) => { st.name = e.target.value; });
    view.querySelector('#save').addEventListener('click', () => {
      const all = saved();
      st.id = st.id || Date.now().toString(36);
      st.shared = false;
      st.name = st.name.trim() || 'FPS loadout';
      const rec = { id: st.id, name: st.name, picks: st.picks, extras: st.extras, cost: totals().cost, updated: Date.now() };
      const i = all.findIndex((l) => l.id === st.id);
      if (i >= 0) all[i] = rec; else all.unshift(rec);
      store.set('fpsLoadouts', all);
      savedId = st.id;
      history.replaceState(null, '', `#/loadouts/fps/${st.id}`);
      draw();
      const b = view.querySelector('#save'); b.textContent = 'Saved ✓'; setTimeout(() => { if (b.isConnected) b.textContent = 'Update'; }, 1400);
    });
    view.querySelector('#max').addEventListener('click', () => maxSpec(false));
    view.querySelector('#maxshop').addEventListener('click', () => maxSpec(true));
    view.querySelector('#reset')?.addEventListener('click', () => { st.picks = {}; st.extras = {}; draw(); });
    const shareUrl = async () => {
      const name = st.name.trim() || 'FPS loadout';
      return { title: name, url: `${location.origin}${location.pathname}#/loadouts/fps/s=${await pack({ n: name, p: st.picks, x: st.extras })}` };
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
      store.set('fpsLoadouts', saved().filter((l) => l.id !== st.id));
      location.hash = '#/loadouts/fps';
    });
    view.querySelectorAll('[data-slot]').forEach((b) => b.addEventListener('click', () => pick(SLOTS.find((s) => s.id === b.dataset.slot))));
    view.querySelector('#consmore')?.addEventListener('toggle', (e) => { consOpen = e.currentTarget.open; });
    view.querySelectorAll('[data-extra]').forEach((b) => b.addEventListener('click', () => {
      const [id, d] = b.dataset.extra.split('|');
      const e = st.extras[id] || (cons || []).find((c) => c.uuid === id);
      if (!e) return;
      const n = Math.max(0, Math.min(20, extraCount(st.extras[id]) + Number(d)));
      if (n) st.extras[id] = { ...e, n }; else delete st.extras[id];
      const y = scrollY; draw(); scrollTo(0, y);
    }));
    view.querySelectorAll('[data-mag]').forEach((b) => b.addEventListener('click', () => {
      const [sid, d] = b.dataset.mag.split('|'), c = st.picks[sid];
      if (!c) return;
      c.mags = Math.max(0, Math.min(20, magCount(sid, c) + Number(d)));
      draw();
    }));
    view.querySelectorAll('[data-att]').forEach((b) => b.addEventListener('click', () => { const [sid, mid] = b.dataset.att.split('|'); pickAtt(sid, mid); }));
    view.querySelectorAll('[data-src]').forEach((el) => {
      wikiSources(el.dataset.src, el.dataset.bp).then((src) => { if (el.isConnected) el.innerHTML = sourcesHtml(src); },
        () => { if (el.isConnected) el.innerHTML = '<div class="meta">Could not load sources.</div>'; });
    });
  };

  const pick = (slot) => {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    const ui = { sort: 'price', chip: 'All', q: '' };
    let built = false;
    const close = () => { wrap.remove(); removeEventListener('hashchange', close); };
    addEventListener('hashchange', close);
    const chipOf = (c) => (slot.kind === 'weapon' ? c.stats.wtype : c.sub === 'UNDEFINED' ? '' : c.sub);
    const render = (list, err) => {
      const cur = st.picks[slot.id];
      const tags = list ? ['All', ...[...new Set(list.map(chipOf).filter(Boolean))].sort()] : [];
      const q = ui.q.trim().toLowerCase();
      const rows = (list || []).filter((c) => (ui.chip === 'All' || chipOf(c) === ui.chip) && (!q || c.name.toLowerCase().includes(q)))
        .sort((a, b) => (ui.sort === 'stat' ? power(slot, b.stats) - power(slot, a.stats) : (a.price || Infinity) - (b.price || Infinity)) || a.name.localeCompare(b.name));
      const body = err ? `<div class="error">${esc(err)}</div>` : !list ? loading('Loading gear…') : rows.length ? rows.slice(0, 150).map((c) => `
        <button class="row${c.key === cur?.key ? ' sel' : ''}" data-key="${esc(c.key)}">
          <div class="main">
            <div class="title">${esc(c.name)}${c.variants > 1 ? ` <span class="tag">${c.variants} styles</span>` : ''}</div>
            <div class="meta">${esc(spec(slot, c))}</div>
            <div class="meta">${esc(statText(slot, c.stats))}</div>
          </div>
          <div class="side"><div class="big">${c.price ? price(c.price) : '<span class="muted">—</span>'}</div><div class="small">${esc(c.price ? c.terminal : c.blueprint ? 'craft · missions' : 'not in shops')}</div></div>
        </button>`).join('') + (rows.length > 150 ? '<p class="note">Showing the first 150. Search to narrow it down.</p>' : '') : empty('Nothing matches.');
      if (built && list) { wrap.querySelector('#plist').innerHTML = body; bind(rows); return; }
      built = !!list;
      wrap.innerHTML = `<div class="sheet" role="dialog" aria-label="Choose ${esc(slot.label)}">
        <div class="sheet-head"><h3>${esc(slot.label)}</h3><button class="icon-btn" id="x" aria-label="Close">✕</button></div>
        <div class="controls" style="margin:0 0 8px">
          <input type="search" id="pq" placeholder="Search" autocomplete="off" value="${esc(ui.q)}">
          <select id="psort"><option value="price">Sort: cheapest</option><option value="stat">Sort: strongest</option></select>
          ${cur ? '<button class="btn ghost" id="clear">Remove</button>' : ''}
        </div>
        <div class="chips" id="pchips">${tags.map((t) => `<button class="chip${t === ui.chip ? ' on' : ''}" data-chip="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <div class="list" id="plist">${body}</div>
      </div>`;
      wrap.querySelector('#psort').value = ui.sort;
      wrap.querySelector('#psort').addEventListener('change', (e) => { ui.sort = e.target.value; render(list, err); });
      wrap.querySelector('#pq').addEventListener('input', debounce((e) => { ui.q = e.target.value; render(list); }));
      wrap.querySelector('#x').addEventListener('click', close);
      wrap.querySelector('#clear')?.addEventListener('click', () => { delete st.picks[slot.id]; close(); draw(); });
      wrap.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => {
        ui.chip = b.dataset.chip;
        wrap.querySelectorAll('[data-chip]').forEach((x) => x.classList.toggle('on', x === b));
        render(list);
      }));
      bind(rows);
    };
    const bind = (rows) => wrap.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => {
      st.picks[slot.id] = snap(rows.find((r) => r.key === b.dataset.key));
      close(); draw();
    }));
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.body.appendChild(wrap);
    render();
    pool(slot).then((l) => { if (wrap.isConnected) render(l); }, (e) => { if (wrap.isConnected) render(null, e.message); });
  };

  // Attachment picker for one mount on one weapon.
  const pickAtt = (slotId, mountId) => {
    const weapon = st.picks[slotId], mount = weapon?.mounts.find((m) => m.id === mountId);
    if (!mount) return;
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    const close = () => { wrap.remove(); removeEventListener('hashchange', close); };
    addEventListener('hashchange', close);
    const render = (list, err) => {
      const cur = weapon.att?.[mountId];
      const rows = (list || []).filter((a) => attFits(mount, a)).sort((a, b) => (a.price || Infinity) - (b.price || Infinity) || a.name.localeCompare(b.name));
      wrap.innerHTML = `<div class="sheet" role="dialog" aria-label="Choose ${esc(mount.label)}">
        <div class="sheet-head"><h3>${esc(mount.label)} <span class="muted" style="font-weight:400">· ${esc(weapon.name)}</span></h3><button class="icon-btn" id="x" aria-label="Close">✕</button></div>
        ${cur ? '<div class="controls" style="margin:0 0 8px"><button class="btn ghost" id="clear">Back to stock</button></div>' : ''}
        <div class="list">${err ? `<div class="error">${esc(err)}</div>` : !list ? loading('Loading attachments…') : rows.length ? rows.map((a) => `
          <button class="row${a.key === cur?.key ? ' sel' : ''}" data-key="${esc(a.key)}">
            <div class="main">
              <div class="title">${esc(a.name)}</div>
              <div class="meta">S${a.size}${a.maker ? ' · ' + esc(a.maker) : ''}</div>
              <div class="meta wrap">${esc(a.desc)}</div>
            </div>
            <div class="side"><div class="big">${a.price ? price(a.price) : '<span class="muted">—</span>'}</div><div class="small">${esc(a.price ? a.terminal : a.blueprint ? 'craft · missions' : 'not in shops')}</div></div>
          </button>`).join('') : empty('No attachments fit this mount.')}</div>
      </div>`;
      wrap.querySelector('#x').addEventListener('click', close);
      wrap.querySelector('#clear')?.addEventListener('click', () => { delete weapon.att[mountId]; close(); draw(); });
      wrap.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => {
        weapon.att = { ...(weapon.att || {}), [mountId]: rows.find((r) => r.key === b.dataset.key) };
        close(); draw();
      }));
    };
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.body.appendChild(wrap);
    render();
    attachmentItems().then((l) => { if (wrap.isConnected) render(l); }, (e) => { if (wrap.isConnected) render(null, e.message); });
  };

  draw();
}
