// Data layer. Prices come from the UEX community API; ship hardpoints and
// component stats come from the Star Citizen Wiki API. Both allow browser
// requests from any origin and need no key for these read-only endpoints.
const UEX = 'https://api.uexcorp.space/2.0/';
const WIKI = 'https://api.star-citizen.wiki/api/v2/';

const memo = new Map();
export let lastFetch = 0;

function cached(key, fn) {
  if (!memo.has(key)) {
    const p = fn().catch((e) => { memo.delete(key); throw e; });
    memo.set(key, p);
  }
  return memo.get(key);
}

/** Drop everything so the next view render refetches live prices. */
export function clearCache() { memo.clear(); }

async function getJson(url, opts) {
  let res;
  try { res = await fetch(url, opts); } catch { throw new Error('Network error — check your connection.'); }
  const body = await res.json().catch(() => null);
  if (!res.ok) { const e = new Error(body?.message || `Request failed (${res.status})`); e.status = res.status; e.body = body; throw e; }
  return body;
}

/** UEX endpoint. Price endpoints skip the HTTP cache: UEX marks responses cacheable for a day. */
export function uex(path, live = false) {
  return cached('uex:' + path, async () => {
    const body = await getJson(UEX + path, live ? { cache: 'no-store' } : undefined);
    if (body?.status !== 'ok') throw new Error(body?.message || 'UEX returned an error');
    if (live) lastFetch = Date.now();
    return body.data;
  });
}

function place(t) {
  const parts = [t.star_system_name, t.moon_name || t.planet_name, t.city_name || t.space_station_name || t.outpost_name];
  return parts.filter((p, i) => p && parts.indexOf(p) === i).join(' · ');
}

export function terminals() {
  return cached('terminals', async () => {
    const map = new Map();
    for (const t of await uex('terminals')) map.set(t.id, { id: t.id, name: t.name, sys: t.star_system_name || '', loc: place(t) });
    return map;
  });
}

const withLoc = (rows, terms) => rows.map((r) => {
  const t = terms.get(r.id_terminal);
  return { ...r, sys: t?.sys || '', loc: t?.loc || '' };
});

const KIND_FIX = { 'man-made': 'Man-made', minteral: 'Mineral', mineral: 'Mineral' };

export function commodityData() {
  return cached('commodityData', async () => {
    const [list, rows, terms] = await Promise.all([uex('commodities'), uex('commodities_prices_all', true), terminals()]);
    const by = new Map();
    for (const r of withLoc(rows, terms)) {
      if (!by.has(r.id_commodity)) by.set(r.id_commodity, []);
      by.get(r.id_commodity).push(r);
    }
    const commodities = list.filter((c) => c.is_visible !== 0 && by.has(c.id)).map((c) => {
      const pr = by.get(c.id);
      const buys = pr.filter((r) => r.price_buy > 0), sells = pr.filter((r) => r.price_sell > 0);
      const minBuy = buys.length ? Math.min(...buys.map((r) => r.price_buy)) : 0;
      const maxSell = sells.length ? Math.max(...sells.map((r) => r.price_sell)) : 0;
      return {
        id: c.id, name: c.name, code: c.code, kind: KIND_FIX[(c.kind || '').toLowerCase()] || c.kind || 'Other',
        illegal: !!c.is_illegal, avgBuy: c.price_buy, avgSell: c.price_sell, minBuy, maxSell,
        margin: minBuy && maxSell ? maxSell - minBuy : 0, buys, sells,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    return { commodities, byId: new Map(commodities.map((c) => [c.id, c])) };
  });
}

export function vehicleData() {
  return cached('vehicleData', async () => {
    const [list, buy, rent, terms] = await Promise.all([
      uex('vehicles'), uex('vehicles_purchases_prices_all', true), uex('vehicles_rentals_prices_all', true), terminals(),
    ]);
    const group = (rows) => {
      const m = new Map();
      for (const r of withLoc(rows, terms)) { if (!m.has(r.id_vehicle)) m.set(r.id_vehicle, []); m.get(r.id_vehicle).push(r); }
      return m;
    };
    const b = group(buy), r = group(rent);
    const vehicles = list.map((v) => {
      const buys = (b.get(v.id) || []).filter((x) => x.price_buy > 0).sort((x, y) => x.price_buy - y.price_buy);
      const rents = (r.get(v.id) || []).filter((x) => x.price_rent > 0).sort((x, y) => x.price_rent - y.price_rent);
      return {
        id: v.id, uuid: v.uuid || '', name: v.name, fullName: v.name_full || v.name, maker: v.company_name || '',
        scu: v.scu || 0, crew: v.crew || '', mass: v.mass, length: v.length, width: v.width, height: v.height,
        pad: v.pad_type || '', photo: v.url_photo || '', store: v.url_store || '', concept: !!v.is_concept,
        ground: !!v.is_ground_vehicle, addon: !!v.is_addon, version: v.game_version || '',
        buys, rents, minBuy: buys[0]?.price_buy || 0, minRent: rents[0]?.price_rent || 0,
      };
    }).sort((x, y) => x.name.localeCompare(y.name));
    return { vehicles, byId: new Map(vehicles.map((v) => [v.id, v])) };
  });
}

export function itemData() {
  return cached('itemData', async () => {
    const [rows, cats, terms] = await Promise.all([uex('items_prices_all', true), uex('categories'), terminals()]);
    const catById = new Map(cats.map((c) => [c.id, c]));
    const by = new Map();
    for (const r of withLoc(rows, terms)) {
      let it = by.get(r.id_item);
      if (!it) {
        const c = catById.get(r.id_category);
        it = { id: r.id_item, name: r.item_name, section: c?.section || 'Other', category: c?.name || 'Other', rows: [], minBuy: 0, maxSell: 0 };
        by.set(r.id_item, it);
      }
      it.rows.push(r);
      if (r.price_buy > 0 && (!it.minBuy || r.price_buy < it.minBuy)) it.minBuy = r.price_buy;
      if (r.price_sell > it.maxSell) it.maxSell = r.price_sell;
    }
    const items = [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
    const sections = [...new Set(items.map((i) => i.section))].sort();
    return { items, byId: by, sections };
  });
}

/** Raw ore sale prices, refinery yield bonuses per ore, and refining methods. */
export function miningData() {
  return cached('miningData', async () => {
    const [list, rawRows, yieldRows, methods, terms, trade] = await Promise.all([
      uex('commodities'), uex('commodities_raw_prices_all', true), uex('refineries_yields', true), uex('refineries_methods'), terminals(), commodityData(),
    ]);
    const byId = new Map(list.map((c) => [c.id, c]));
    const refinedByName = new Map(trade.commodities.map((c) => [c.name.toLowerCase(), c]));
    const base = (n) => n.replace(/\s*\((raw|ore)\)\s*$/i, '');
    const ores = new Map();
    const ore = (id) => {
      const c = byId.get(id);
      if (!c || !c.is_raw) return null;
      if (!ores.has(id)) {
        const refined = trade.byId.get(c.id_parent) || refinedByName.get(base(c.name).toLowerCase()) || null;
        ores.set(id, { id, name: base(c.name), rawName: c.name, kind: c.kind || '', refined, rawSells: [], yields: [], bestRaw: 0, bestYield: null });
      }
      return ores.get(id);
    };
    for (const r of withLoc(rawRows, terms)) {
      const o = r.price_sell > 0 && ore(r.id_commodity);
      if (o) { o.rawSells.push(r); o.bestRaw = Math.max(o.bestRaw, r.price_sell); }
    }
    const refineries = new Map();
    for (const r of withLoc(yieldRows, terms)) {
      const o = ore(r.id_commodity);
      if (!o) continue;
      const name = r.terminal_name.replace(/^Refinement (Processing|Center) - /, '');
      const y = { oreId: o.id, ore: o.name, terminalId: r.id_terminal, refinery: name, loc: r.loc, sys: r.sys, value: r.value, date_modified: r.date_modified };
      o.yields.push(y);
      if (!refineries.has(r.id_terminal)) refineries.set(r.id_terminal, { id: r.id_terminal, name, loc: r.loc, sys: r.sys, yields: [] });
      refineries.get(r.id_terminal).yields.push(y);
    }
    for (const o of ores.values()) {
      o.rawSells.sort((a, b) => b.price_sell - a.price_sell);
      o.yields.sort((a, b) => b.value - a.value);
      o.bestYield = o.yields[0] || null;
    }
    for (const r of refineries.values()) r.yields.sort((a, b) => b.value - a.value);
    return {
      ores: [...ores.values()].sort((a, b) => a.name.localeCompare(b.name)), oreById: ores,
      refineries: [...refineries.values()].sort((a, b) => a.name.localeCompare(b.name)), refineryById: refineries,
      methods: [...methods].sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

export const gameVersion =() => uex('game_versions').then((v) => v?.live || '').catch(() => '');

// ---------- Star Citizen Wiki (loadouts) ----------

async function wikiVehicleTry(key) {
  const url = WIKI + 'vehicles/' + encodeURIComponent(key);
  try { return (await getJson(url)).data; } catch (e) {
    // Data for the newest patch can lag; the 404 lists versions that do exist.
    const older = e.body?.available_versions?.[0];
    if (e.status === 404 && older) return (await getJson(url + '?version=' + encodeURIComponent(older))).data;
    throw e;
  }
}

/** Full ship record with its port tree. Tries the shared UUID, then names. */
export function wikiVehicle(v) {
  return cached('wikiVehicle:' + v.id, async () => {
    const keys = [...new Set([v.uuid, v.name, v.fullName].filter(Boolean))];
    let last;
    for (const k of keys) { try { return await wikiVehicleTry(k); } catch (e) { last = e; if (e.status !== 404) break; } }
    throw last?.status === 404 ? new Error('No loadout data is published for this ship yet.') : last;
  });
}

function statsOf(it) {
  const s = {};
  const w = it.vehicle_weapon;
  if (w?.damage) { s.dps = w.damage.burst || 0; s.alpha = w.damage.alpha_total || 0; s.sub = w.type || ''; }
  if (it.shield) { s.shieldHp = it.shield.max_health || 0; s.regen = it.shield.regen_rate || 0; }
  if (it.power_plant) s.power = it.power_plant.power_segment_generation || 0;
  if (it.cooler) s.cooling = it.cooler.coolant_segment_generation || 0;
  if (it.quantum_drive) { s.qdSpeed = it.quantum_drive.standard_jump?.drive_speed || 0; s.qdText = it.quantum_drive.standard_jump?.drive_speed_formatted || ''; }
  if (it.missile) { s.missileDmg = it.missile.damage_total || 0; s.sub = it.missile.signal_type || ''; }
  return s;
}

function toCandidate(it) {
  const shops = (it.uex_prices?.purchase || []).filter((p) => p.price_buy > 0).sort((a, b) => a.price_buy - b.price_buy)
    .map((p) => ({ price: p.price_buy, terminal: p.terminal_name, loc: [p.starmap_location?.star_system_name, p.starmap_location?.name].filter(Boolean).join(' · '), updated: p.date_updated }));
  return {
    uuid: it.uuid, name: it.name, size: it.size, grade: it.grade || '', cls: it.class || '', maker: it.manufacturer?.name || '',
    stats: statsOf(it), price: shops[0]?.price || 0, terminal: shops[0]?.terminal || '', loc: shops[0]?.loc || '', shops,
  };
}

/** Every component of a type that fits the given sizes, with stats and cheapest shop. */
export function wikiItems(type, sizes) {
  const key = type + '|' + sizes.join(',');
  return cached('wikiItems:' + key, async () => {
    const q = `items?filter%5Btype%5D=${encodeURIComponent(type)}&filter%5Bsize%5D=${sizes.join(',')}&limit=100`;
    const all = [];
    for (let page = 1; page <= 4; page++) {
      const body = await getJson(WIKI + q + '&page=' + page);
      all.push(...(body.data || []));
      if (page >= (body.meta?.last_page || 1)) break;
    }
    return all.map(toCandidate);
  });
}
