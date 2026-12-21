// Data layer. Prices come from the UEX community API; ship hardpoints and
// component stats come from the Star Citizen Wiki API. Both allow browser
// requests from any origin and need no key for these read-only endpoints.
const UEX = 'https://api.uexcorp.space/2.0/';
const WIKI = 'https://api.star-citizen.wiki/api/v2/';

const memo = new Map();
export let lastFetch = 0;
/** True while the newest answer came from the saved offline copy because the network failed. */
export let offline = false;
let force = false;

function cached(key, fn) {
  if (!memo.has(key)) {
    const p = fn().catch((e) => { memo.delete(key); throw e; });
    memo.set(key, p);
  }
  return memo.get(key);
}

/** Drop everything so the next view render refetches live prices. */
export function clearCache() { memo.clear(); force = true; setTimeout(() => { force = false; }, 30000); }

async function getJson(url, opts) {
  let res;
  // 'reload' tells the offline worker to skip its saved copy (the Refresh button).
  try { res = await fetch(url, force ? { ...opts, cache: 'reload' } : opts); } catch { throw new Error(navigator.onLine === false ? 'You are offline and this page has not been saved yet. Open it once while online.' : 'Network error — check your connection.'); }
  offline = res.headers.get('x-sw-offline') === '1';
  res.savedAt = Number(res.headers.get('x-sw-time')) || 0;
  if (opts?.onTime) opts.onTime(res.savedAt || Date.now());
  const body = await res.json().catch(() => null);
  if (!res.ok) { const e = new Error(body?.message || `Request failed (${res.status})`); e.status = res.status; e.body = body; throw e; }
  return body;
}

/** UEX endpoint. Price endpoints skip the HTTP cache: UEX marks responses cacheable for a day. */
export function uex(path, live = false) {
  return cached('uex:' + path, async () => {
    let at = 0;
    const body = await getJson(UEX + path, live ? { cache: 'no-store', onTime: (t) => { at = t; } } : undefined);
    if (body?.status !== 'ok') throw new Error(body?.message || 'UEX returned an error');
    if (live) lastFetch = at;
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
  if (w?.damage) { s.dps = w.damage.burst || 0; s.sustained = w.damage.sustained_60s || 0; s.alpha = w.damage.alpha_total || 0; s.sub = w.type || ''; }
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
    blueprint: it.blueprint?.[0]?.uuid || '', req: it.required_tags || [],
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

/**
 * How to get a component that no shop sells: the crafting blueprint and the
 * missions that award it, plus the ships that carry the part as stock.
 */
export function wikiSources(uuid, blueprintUuid) {
  return cached('wikiSources:' + uuid, async () => {
    const out = { craft: null, ships: [] };
    const jobs = [
      getJson(WIKI + 'items/' + encodeURIComponent(uuid) + '?include=vehicles').then((b) => {
        out.ships = [...new Set((b.data?.vehicles || []).map((v) => v.name).filter(Boolean))].sort();
      }).catch(() => {}),
    ];
    if (blueprintUuid) {
      jobs.push(getJson(WIKI + 'blueprints/' + encodeURIComponent(blueprintUuid)).then(async (b) => {
        const d = b.data || {};
        const groups = (d.unlocking_missions_grouped || []).map((g) => ({
          label: g.label || '', chance: g.chance,
          missions: (g.missions || []).map((m) => ({ title: m.title, id: String(m.web_url || '').split('/').pop(), giver: '', systems: [], legal: '' })),
        }));
        // Look up who gives each mission and where (a handful of small requests).
        const all = groups.flatMap((g) => g.missions).slice(0, 12);
        await Promise.all(all.map((m) => getJson(WIKI + 'missions/' + encodeURIComponent(m.id)).then((r) => {
          m.giver = r.data?.mission_giver || r.data?.faction?.name || '';
          m.systems = r.data?.star_systems || [];
          m.legal = r.data?.legality_label || '';
        }).catch(() => {})));
        out.craft = {
          id: blueprintUuid, time: d.craft_time_label || '', byDefault: !!d.is_available_by_default, groups,
          ingredients: (d.ingredients || []).map((i) => ({ name: i.name, qty: i.quantity_scu != null ? `${Math.round(i.quantity_scu * 100) / 100} SCU` : i.quantity != null ? `×${i.quantity}` : '' })),
        };
      }).catch(() => {}));
    }
    await Promise.all(jobs);
    return out;
  });
}

const LOOT_KINDS = [
  [/^Onyx Facility/i, 'ASD research facility'],
  [/^QV (Logistics|Breaker|Extraction) Station/i, 'Shuttered QV station'],
  [/^Derelict Outpost/i, 'Derelict outpost'],
  [/Contested Zone/i, 'Contested zone'],
  [/Lazarus Complex/i, 'Lazarus complex'],
  [/Mission Location/i, 'Mission site'],
];
const NOT_LOOT = /clinic|c l i n i c|hospital|medical|medstation|care center|orison general|jump point|placeholder|uninitialized|hangar|convention|exhibition|defensecon|vision center|admin center|area18 central|brushwood|hartmoore|^p\d/i;

// Which contracts send you to each kind of hidden site. The game data has no
// mission-to-site link, so these match on the contract's name and briefing.
const SITE_MISSIONS = [
  ['ASD research facility', /ASD|FacilityDelv|Onyx|Lazarus/],
  ['Lazarus complex', /ASD|FacilityDelv|Onyx|Lazarus/],
  ['Shuttered QV station', /\bQV\b|Rockcracker/],
  ['Derelict outpost', /Derelict_?Outposts?|Derelict_Settlements?|_Derelicts_/i],
  ['Mission site', /Glaciem|Keeger/],
];
const QV_SUB = { Breaker: /Breaker|Rockcracker/, Logistics: /Logistics/, Extraction: /Extraction/ };

/** Every crafting blueprint, with its recipe (17 requests). */
export function blueprintData() {
  return cached('blueprintData', async () => {
    const q = 'blueprints?limit=100&page=';
    const first = await getJson(WIKI + q + 1);
    const pages = Math.min(first.meta?.last_page || 1, 30);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => getJson(WIKI + q + (i + 2))));
    const blueprints = [first, ...rest].flatMap((b) => b.data || []).filter((b) => b.output_name && !/PLACEHOLDER/.test(b.output_name)).map((b) => ({
      id: b.uuid, name: b.output_name, type: (b.output?.type_label || 'Other').replace(/\s*\(Armor\)/, ''), seconds: b.craft_time_seconds || 0, time: b.craft_time_label || '',
      byDefault: !!b.is_available_by_default, missions: b.unlocking_missions_count || 0,
      ingredients: (b.ingredients || []).map((i) => ({ name: i.name, scu: i.quantity_scu || 0, count: i.quantity || 0 })),
    })).sort((a, b) => a.name.localeCompare(b.name));
    return { blueprints, types: [...new Set(blueprints.map((b) => b.type))].sort() };
  });
}

/** One blueprint in full: recipe, unlocking missions, and what the finished item costs in shops. */
export function blueprintDetail(id) {
  return cached('blueprint:' + id, async () => {
    let d;
    try { d = (await getJson(WIKI + 'blueprints/' + encodeURIComponent(id))).data; } catch { return null; }
    if (!d) return null;
    // Which part of the item each material goes into, and the stat its quality raises.
    const parts = new Map();
    for (const g of d.requirement_groups || []) for (const c of g.children || []) parts.set(c.name, { part: g.name || '', boosts: (g.modifiers || []).map((m) => m.label).filter(Boolean).join(', ') });
    let shop = null;
    if (d.output_item_uuid) {
      try {
        const it = (await getJson(WIKI + 'items/' + encodeURIComponent(d.output_item_uuid))).data;
        const best = (it?.uex_prices?.purchase || []).filter((p) => p.price_buy > 0).sort((a, b) => a.price_buy - b.price_buy)[0];
        if (best) shop = { price: best.price_buy, terminal: best.terminal_name || '' };
      } catch { /* price is optional */ }
    }
    return {
      name: d.output_name, type: d.output?.type_label || '', grade: d.output?.grade || '', seconds: d.craft_time_seconds || 0, time: d.craft_time_label || '',
      byDefault: !!d.is_available_by_default, shop,
      ingredients: (d.ingredients || []).map((i) => ({ name: i.name, scu: i.quantity_scu || 0, count: i.quantity || 0, ...(parts.get(i.name) || {}) })),
      returns: (d.dismantle_returns || []).map((r) => `${Math.round((r.quantity_scu || 0) * 100) / 100} SCU ${r.name}`),
      groups: (d.unlocking_missions_grouped || []).map((g) => ({ label: g.label || '', chance: g.chance, missions: (g.missions || []).map((m) => ({ title: cleanTitle(m.title), id: String(m.web_url || '').split('/').pop(), scope: m.reward_scope || '' })) })).filter((g) => g.missions.length),
    };
  });
}

/** Every contract record in the game files (about 1,800, 19 requests). */
function rawMissions() {
  return cached('rawMissions', async () => {
    const q = 'missions?limit=100&page=';
    const first = await getJson(WIKI + q + 1);
    const pages = Math.min(first.meta?.last_page || 1, 30);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => getJson(WIKI + q + (i + 2))));
    return [first, ...rest].flatMap((b) => b.data || []);
  });
}

const cleanTitle = (t) => String(t || '').replace(/\[(\w+)\]/g, '…').replace(/<[^>]+>/g, '').trim();
const cleanStanding = (n) => (/PLACEHOLDER/.test(n || '') ? '' : n || '');

/** Released contracts, with same-named variants from one giver folded together. */
export function missionData() {
  return cached('missionData', async () => {
    const by = new Map();
    for (const m of await rawMissions()) {
      if (m.released === false || m.not_for_release || !m.title || /^\[[^\]]*\|/.test(m.title) || /PLACEHOLDER/.test(m.title)) continue;
      const title = cleanTitle(m.title), giver = m.mission_giver || m.faction?.name || '';
      const key = title + '|' + giver;
      const o = by.get(key);
      if (o) {
        for (const s of m.star_systems || []) if (!o.systems.includes(s)) o.systems.push(s);
        o.reward = Math.max(o.reward, m.reward_min || 0); o.blueprints ||= !!m.has_blueprints; o.combat ||= !!m.has_combat; o.hauling ||= !!m.has_hauling;
        o.ids.push(m.uuid); o.variants++;
        // Open the variant with the most to show: blueprints first, then pay.
        const score = (m.has_blueprints ? 1e12 : 0) + (m.reward_min || 0);
        if (score > o.score) { o.score = score; o.id = m.uuid; o.standing = cleanStanding(m.min_standing_name) || o.standing; }
        continue;
      }
      by.set(key, {
        id: m.uuid, ids: [m.uuid], title, giver, systems: [...(m.star_systems || [])], standing: cleanStanding(m.min_standing_name), reward: m.reward_min || 0,
        legal: !m.illegal, combat: !!m.has_combat, hauling: !!m.has_hauling, blueprints: !!m.has_blueprints, once: !!m.once_only, variants: 1,
        score: (m.has_blueprints ? 1e12 : 0) + (m.reward_min || 0),
      });
    }
    const missions = [...by.values()].sort((a, b) => a.title.localeCompare(b.title));
    for (const m of missions) m.systems.sort();
    const byId = new Map();
    for (const m of missions) for (const id of m.ids) byId.set(id, m);
    return { missions, byId, givers: [...new Set(missions.map((m) => m.giver).filter(Boolean))].sort() };
  });
}

/** Full record for one contract: briefing, blueprints, rewards, prerequisites and where it is offered. */
export function missionDetail(id) {
  return cached('mission:' + id, async () => {
    let m;
    try { m = (await getJson(WIKI + 'missions/' + encodeURIComponent(id))).data; } catch { return null; }
    if (!m) return null;
    const text = String(m.description || '').replace(/<[^>]+>/g, '').replace(/\[(\w+)(\|\w+)?\]/g, '…').replace(/\\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const ships = new Set();
    for (const s of m.combat?.spawns || []) if (!/all/i.test(s.group_name || '')) for (const sh of s.ships || []) ships.add(sh.name);
    const total = m.combat?.summary?.total;
    const rep = (m.reputation_gained || [])[0];
    const offered = [...new Set((m.starmap_locations || []).filter((g) => g.purpose === 'availability').flatMap((g) => g.locations || [])
      .filter((l) => l.name && !/PLACEHOLDER|UNINITIALIZED/.test(l.name) && !/Star$|SolarSystem|Asteroid/.test(l.type || '')).map((l) => l.name))].sort();
    return {
      title: cleanTitle(m.title), giver: m.mission_giver || m.faction?.name || '', type: m.mission_type || '', systems: m.star_systems || [],
      legal: !m.illegal, once: !!m.once_only, shareable: !!m.shareable, hauling: !!m.has_hauling, combat: !!m.has_combat,
      reward: m.reward_min || 0, standing: cleanStanding(m.min_standing_name), maxStanding: cleanStanding(m.max_standing_name),
      enemies: total ? (total.min === total.max ? String(total.max) : `${total.min}–${total.max}`) : (m.enemy_count_max ? `${m.enemy_count_min || 1}–${m.enemy_count_max}` : ''),
      rep: rep?.amount || m.reputation_amount || 0, repWith: rep?.faction || '',
      blueprints: (m.blueprints || []).map((p) => ({ chance: Math.round(p.drop_chance_percent ?? (p.drop_chance || 0) * 100), items: (p.items || []).filter((i) => i.name).map((i) => ({ name: i.name, bp: String(i.blueprint_link || '').split('/').pop() })) })).filter((p) => p.items.length),
      items: (m.reward_items || []).map((i) => ({ name: i.name, amount: i.amount || 1 })).filter((i) => i.name),
      prereqs: [...new Map((m.prerequisite_groups || []).flatMap((g) => g.missions || []).map((p) => [p.uuid, { id: p.uuid, title: cleanTitle(p.title), type: p.mission_type || '' }])).values()],
      offered, enemyShips: [...ships].sort(), text: /[a-z]{4}/i.test(text) ? text : '', cooldown: m.cooldown_label && !/^1 seconds?$/.test(m.cooldown_label) ? m.cooldown_label : '', minutes: m.time_to_complete_minutes || 0,
    };
  });
}

/** Contracts that lead to each kind of hidden site: kind -> [{title, giver, systems, standing, legal, sub}]. */
export function siteMissions() {
  return cached('siteMissions', async () => {
    const out = {};
    for (const m of await rawMissions()) {
      if (m.released === false || m.not_for_release || !m.title || /^\[[^\]]*\|/.test(m.title)) continue;
      const title = m.title.replace(/\[(\w+)\]/g, '…');
      const text = [m.title, m.debug_name, m.description].join(' ');
      for (const [kind, re] of SITE_MISSIONS) {
        if (!re.test(text)) continue;
        const giver = m.mission_giver || m.faction?.name || '';
        const list = (out[kind] ||= []);
        const subs = kind === 'Shuttered QV station' ? Object.keys(QV_SUB).filter((k) => QV_SUB[k].test(text)) : [];
        const old = list.find((x) => x.title === title && x.giver === giver);
        if (old) { for (const sys of m.star_systems || []) if (!old.systems.includes(sys)) old.systems.push(sys); continue; }
        const standing = /PLACEHOLDER/.test(m.min_standing_name || '') ? '' : m.min_standing_name || '';
        list.push({ id: m.uuid, title, giver, systems: [...(m.star_systems || [])], standing, legal: !m.illegal, combat: !!m.has_combat, reward: m.reward_min || 0, subs });
      }
    }
    for (const l of Object.values(out)) l.sort((a, b) => a.giver.localeCompare(b.giver) || a.title.localeCompare(b.title));
    return out;
  });
}

/** The contracts from siteMissions() that can lead to one site. */
export function missionsForSite(all, site) {
  const sub = Object.keys(QV_SUB).find((k) => site.name.includes(k));
  return (all?.[site.kind] || []).filter((m) => (!m.systems.length || m.systems.includes(site.sys)) && (!sub || !m.subs.length || m.subs.includes(sub)));
}

/** Map locations flagged hidden on the starmap that are explorable sites, not clinics or asteroids. */
export function hiddenSites() {
  return cached('hiddenSites', async () => {
    const first = await getJson(WIKI + 'locations?limit=200&page=1');
    const pages = Math.min(first.meta?.last_page || 1, 20);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => getJson(WIKI + 'locations?limit=200&page=' + (i + 2))));
    const all = [first, ...rest].flatMap((b) => b.data || []);
    const groups = new Map();
    // Planets and moons, in orbital order, for the system map.
    const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
    const sysOf = (l) => String(l.system || '').replace(/ System$/, '');
    const bodies = all.filter((l) => /^(Planet|Moon)$/.test(l.type?.name || '') && l.name && !/PLACEHOLDER|UNINITIALIZED/.test(l.name)).map((l) => {
      const m = /\s([IVX]+)([a-z]?)$/.exec(l.designation || '') || /(\d+)([a-z]?)$/.exec(l.designation || '');
      const n = m ? (ROMAN[m[1]] || Number(m[1]) || 99) : 99;
      return { name: l.name, sys: sysOf(l), moon: l.type.name === 'Moon', parent: l.parent?.name || '', designation: l.designation || '', order: n * 100 + (m?.[2] ? m[2].charCodeAt(0) - 96 : 0) };
    }).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    const bodyNames = new Set(bodies.map((b) => b.name));
    for (const l of all) {
      const type = l.type?.name || '';
      if (!l.hide_in_starmap || /^Asteroid|SolarSystem|JumpPoint|Star$/.test(type) || !l.name || NOT_LOOT.test(l.name)) continue;
      const kind = LOOT_KINDS.find(([re]) => re.test(l.name))?.[1];
      if (!kind) continue; // hidden hospitals, arenas and event halls aren't loot sites
      const sys = sysOf(l);
      const parent = l.parent?.name && !/PLACEHOLDER|UNINITIALIZED/.test(l.parent.name) ? l.parent.name : '';
      const desc = /PLACEHOLDER|UNINITIALIZED/.test(l.description || '') ? '' : (l.description || '').split('\n')[0];
      const key = [l.name, parent, sys].join('|');
      const g = groups.get(key);
      if (g) { g.count++; g.missions = Math.max(g.missions, l.mission_count || 0); }
      else groups.set(key, { name: l.name, kind, sys, parent, body: bodyNames.has(parent) ? parent : '', designation: l.designation || '', desc, missions: l.mission_count || 0, count: 1 });
    }
    const sites = [...groups.values()].sort((a, b) => a.sys.localeCompare(b.sys) || a.parent.localeCompare(b.parent) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return { sites, bodies, kinds: [...new Set(sites.map((s) => s.kind))].sort(), total: sites.reduce((n, s) => n + s.count, 0) };
  });
}

// ---------- FPS gear (personal weapons and armor) ----------

function gearStats(it) {
  const s = {};
  const w = it.personal_weapon;
  if (w) {
    s.dps = w.damage?.dps_total || 0; s.alpha = w.damage?.alpha_total || 0; s.rpm = w.rpm || 0;
    s.mag = w.magazine_size || 0; s.range = w.effective_range || w.range || 0; s.wclass = w.class || ''; s.wtype = w.type || '';
  }
  const c = it.clothing || it.suit_armor;
  if (c) {
    const m = c.damage_resistance_map?.physical;
    s.dr = m != null ? Math.round((1 - m) * 100) : 0;
    s.tmin = it.temperature_resistance?.min ?? null; s.tmax = it.temperature_resistance?.max ?? null;
  }
  if (it.inventory?.scu_converted) s.carry = it.inventory.scu_converted;
  const fit = (it.description_data || []).find((d) => d.name === 'Core Compatibility')?.value;
  if (fit) s.compat = fit;
  return s;
}

const MOUNTS = { optics_attach: ['Optic', 'IronSight'], barrel_attach: ['Barrel', 'Barrel'], underbarrel_attach: ['Underbarrel', 'BottomAttachment'] };

/** The optic, barrel and underbarrel mounts on a personal weapon. */
function mountsOf(it) {
  return (it.ports || []).filter((p) => MOUNTS[p.name] && p.type === 'WeaponAttachment').map((p) => ({
    id: p.name, label: MOUNTS[p.name][0], sub: MOUNTS[p.name][1],
    min: p.sizes?.min ?? 1, max: p.sizes?.max ?? p.sizes?.min ?? 1, req: p.required_tags || [],
  }));
}

/** Grenades, med pens and other throwables or injectors carried on a suit. */
export function consumableItems() {
  return cached('consumables', async () => {
    const [g, m] = await Promise.all([
      getJson(WIKI + 'items?filter%5Btype%5D=WeaponPersonal&filter%5Bsub_type%5D=Grenade&limit=100'),
      getJson(WIKI + 'items?filter%5Btype%5D=FPS_Consumable&limit=100'),
    ]);
    const by = new Map();
    for (const it of [...(g.data || []), ...(m.data || [])]) {
      if (!it.name || /PLACEHOLDER/.test(it.name) || it.sub_type === 'Hacking') continue;
      const c = toCandidate(it);
      const grenade = it.sub_type === 'Grenade';
      if (grenade && !c.price && !/grenade/i.test(it.name)) continue; // unsold flare colours and light sticks
      const dd = Object.fromEntries((it.description_data || []).map((d) => [d.name, d.value]));
      const text = typeof it.description === 'string' ? it.description : it.description?.en_EN || '';
      const use = (text.match(/(?:to help |designed to )([^.]+)\./) || [])[1] || '';
      const desc = grenade
        ? [it.grenade?.damage && `${Math.round(it.grenade.damage)} ${dd['Damage Type'] || ''} damage`.replace('  ', ' '), dd['Area of Effect'] && `${dd['Area of Effect']} blast`].filter(Boolean).join(' · ') || 'Throwable light'
        : use ? use[0].toUpperCase() + use.slice(1) : 'Medical consumable';
      const e = { uuid: c.uuid, name: it.name, kind: grenade ? (/grenade/i.test(it.name) ? 'Grenade' : 'Flare') : it.sub_type === 'OxygenCap' ? 'Oxygen' : 'Med pen', desc: desc.slice(0, 140),
        price: c.price, terminal: c.terminal, loc: c.loc, blueprint: c.blueprint };
      const o = by.get(e.name);
      if (!o || (e.price && (!o.price || e.price < o.price))) by.set(e.name, e);
    }
    const order = ['Grenade', 'Med pen', 'Oxygen', 'Flare'];
    return [...by.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (b.price > 0) - (a.price > 0) || a.name.localeCompare(b.name));
  });
}

/** Which magazine a personal weapon takes: the one it ships with, plus the tag any compatible one carries. */
function magRefOf(it) {
  const p = (it.ports || []).find((x) => x.name === 'magazine_attach');
  return p ? { uuid: p.equipped_item_uuid || '', tags: p.required_tags || [] } : null;
}

/** Magazines and batteries for personal weapons. */
export function magazineItems() {
  return cached('magazines', async () => {
    const d = await getJson(WIKI + 'items?filter%5Btype%5D=WeaponAttachment&filter%5Bsub_type%5D=Magazine&limit=100');
    return (d.data || []).filter((it) => it.name && !/PLACEHOLDER/.test(it.name)).map((it) => {
      const c = toCandidate(it);
      const cap = it.magazine?.max_ammo_count || 0;
      return { uuid: c.uuid, name: it.name.replace(/\s*\(\d+\s*cap\)/i, ''), cap: cap > 0 && cap < 20000 ? cap : 0, tags: it.tags || [],
        price: c.price, terminal: c.terminal, loc: c.loc, blueprint: c.blueprint };
    });
  });
}

/** The magazine for a weapon: the stock one, unless a same-fit one is the version shops sell. */
export function magazineFor(ref, mags) {
  if (!ref) return null;
  const stock = mags.find((m) => m.uuid === ref.uuid);
  const fit = mags.filter((m) => ref.tags.length && ref.tags.every((t) => m.tags.includes(t)) && (!stock || m.name === stock.name));
  const best = [stock, ...fit].filter(Boolean).sort((a, b) => (b.cap > 0) - (a.cap > 0) || (b.price > 0) - (a.price > 0) || (a.price || 0) - (b.price || 0))[0];
  return best ? { uuid: best.uuid, name: best.name, cap: best.cap, price: best.price, terminal: best.terminal, loc: best.loc, blueprint: best.blueprint } : null;
}

const EFFECTS = {
  damage_change: 'damage', fire_rate_change: 'fire rate', projectile_speed_change: 'projectile speed', heat_generation_change: 'heat',
  sound_radius_change: 'sound', muzzle_flash_change: 'muzzle flash', spread_change: 'spread', aim_recoil_change: 'recoil when aiming', visual_recoil_change: 'visual recoil',
};

/** Optics, barrels and underbarrel attachments, with skins folded together. */
export function attachmentItems() {
  return cached('attachments', async () => {
    const q = 'items?filter%5Btype%5D=WeaponAttachment&limit=100&page=';
    const first = await getJson(WIKI + q + 1);
    const pages = Math.min(first.meta?.last_page || 1, 8);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => getJson(WIKI + q + (i + 2))));
    const fams = new Map();
    for (const it of [first, ...rest].flatMap((b) => b.data || [])) {
      if (!['IronSight', 'Barrel', 'BottomAttachment'].includes(it.sub_type) || !it.name || /PLACEHOLDER/.test(it.name)) continue;
      const c = toCandidate(it);
      const dd = Object.fromEntries((it.description_data || []).map((d) => [d.name, d.value]));
      const fx = { ...(it.weapon_modifier?.base || {}), ...(it.stabilizer || {}) };
      if (it.weapon_modifier?.spread?.min_change) fx.spread_change = it.weapon_modifier.spread.min_change;
      const effects = Object.entries(EFFECTS).filter(([k]) => fx[k]).map(([k, label]) => `${fx[k] > 0 ? '+' : ''}${Math.round(fx[k] * 100)}% ${label}`);
      const key = it.sub_type + '|' + it.size + '|' + it.name.replace(/\s*["“][^"”]+["”]/, '').replace(/\s+/g, ' ').trim();
      const a = {
        key, uuid: c.uuid, name: key.split('|')[2].replace(/([a-z])\d$/, '$1'), sub: it.sub_type, size: it.size || 1, maker: c.maker, tags: it.tags || [],
        desc: [dd.Type, dd.Magnification, ...effects].filter(Boolean).join(' · '), zoom: it.iron_sight?.zoom_scale || 0,
        price: c.price, terminal: c.terminal, loc: c.loc, blueprint: c.blueprint, variant: c.name,
      };
      const o = fams.get(key);
      if (!o || (a.price && (!o.price || a.price < o.price))) fams.set(key, a);
    }
    return [...fams.values()].sort((a, b) => a.name.localeCompare(b.name));
  });
}

/**
 * Every item of one gear type, with colour and skin variants folded into a
 * single family that carries the base stats and the cheapest variant on sale.
 */
export function gearItems(type) {
  return cached('gear:' + type, async () => {
    const q = `items?filter%5Btype%5D=${encodeURIComponent(type)}&limit=100&page=`;
    const first = await getJson(WIKI + q + 1);
    const pages = Math.min(first.meta?.last_page || 1, 12);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => getJson(WIKI + q + (i + 2))));
    const all = [first, ...rest].flatMap((b) => b.data || []).filter((i) => i.name && !/PLACEHOLDER/.test(i.name));
    const norm = (n) => n.replace(/\s*["“][^"”]+["”]/, '').replace(/\s+/g, ' ').trim();
    const bases = [...new Set(all.filter((i) => i.is_base_variant).map((i) => norm(i.name)))].sort((a, b) => b.length - a.length);
    const fams = new Map();
    for (const it of all) {
      const n = norm(it.name);
      const c = toCandidate(it);
      const gs = gearStats(it);
      // No base variant to anchor on: fold items that share a two-word model name and identical stats.
      const key = bases.find((b) => n === b || n.startsWith(b + ' '))
        || '~' + n.split(' ').slice(0, 2).join(' ') + '|' + [it.sub_type, c.maker, gs.dps, gs.dr, gs.carry, gs.tmin, gs.tmax].join('|');
      let f = fams.get(key);
      if (!f) { f = { key, name: key.startsWith('~') ? n : key, sub: it.sub_type || '', maker: c.maker, stats: null, rep: null, variants: 0, best: null, anyBlueprint: '' }; fams.set(key, f); }
      else if (key.startsWith('~')) {
        // Family name = the words every member shares.
        const a = f.name.split(' '), b = n.split(' ');
        let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
        f.name = a.slice(0, Math.max(i, 2)).join(' ');
      }
      f.variants++;
      if (!f.rep || it.is_base_variant) { f.rep = c; f.stats = gs; f.sub = it.sub_type || f.sub; f.mounts = mountsOf(it); f.magRef = magRefOf(it); }
      if (c.price && (!f.best || c.price < f.best.price)) f.best = c;
      if (c.blueprint && !f.anyBlueprint) f.anyBlueprint = c.blueprint;
    }
    return [...fams.values()].map((f) => {
      const pick = f.best || f.rep;
      return {
        key: f.key, name: f.name, uuid: pick.uuid, variant: pick.name !== f.name ? pick.name : '', variants: f.variants, sub: f.sub, maker: f.maker,
        stats: f.stats, mounts: f.mounts || [], magRef: f.magRef || null, price: f.best?.price || 0, terminal: f.best?.terminal || '', loc: f.best?.loc || '', blueprint: pick.blueprint || f.anyBlueprint,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  });
}

// ---------- Decor: flair, plushies, plants, furniture and hunting trophies ----------

const DECOR_WORDS = /plush|poster|plant|model|figur|bobble|troph|flag|statue|sculpture|lamp|painting|hologram|replica|schematic|sign$|mug$|skull|medal|marker|coin display|patch collection|meditation|dashbot|neon/i;
const ANIMALS = [['Kopion', /kopion/i], ['Quasi Grazer', /quasi ?grazer/i], ['Valakkar', /valakkar/i], ['Marok', /marok/i], ['Yormandi', /yormandi/i], ['Stone Bug', /stone bug/i], ["Leyland's Tortoise", /tortoise/i]];
const decorKind = (it, animal, furniture) => {
  const n = it.name;
  if (animal) return 'Hunting trophies';
  if (/plush/i.test(n)) return 'Plushies';
  if (/plant|bloom|tree|bonsai|flower|cactus/i.test(n)) return 'Plants';
  if (/poster|painting|schematic|plaque|sign$|calendar|picture/i.test(n) || /^Flair_Wall/.test(it.sub_type || '') || it.type === 'Flair_Wall') return 'Wall art';
  if (furniture || /table|chair|stool|cot$|locker|jukebox|fish tank|beanbag|bed$|sofa|couch|sentinel 88g/i.test(n)) return 'Furniture';
  if (it.type === 'Flair_Cockpit') return 'Cockpit flair';
  if (/model|figur|bobble|dashbot|replica|sculpture|statue/i.test(n)) return 'Models and figures';
  return 'Trophies and keepsakes';
};

/** Everything meant for decorating a ship or hab, with how to get each piece. */
export function decorData() {
  return cached('decor', async () => {
    const page = (type, p = 1) => getJson(`${WIKI}items?filter%5Btype%5D=${type}&limit=100&page=${p}`);
    const flairTypes = ['Flair_Surface', 'Flair_Cockpit', 'Flair_Floor', 'Flair_Wall'];
    const [flair, misc1, shopRows] = await Promise.all([
      Promise.all(flairTypes.map((t) => page(t))),
      page('Misc'),
      Promise.all([75, 107].map((c) => uex('items_prices?id_category=' + c).catch(() => []))),
    ]);
    const miscRest = await Promise.all(Array.from({ length: Math.min(misc1.meta?.last_page || 1, 10) - 1 }, (_, i) => page('Misc', i + 2)));
    const by = new Map();
    const put = (e) => {
      const o = by.get(e.name);
      if (!o) { by.set(e.name, e); return; }
      // Same name twice: keep the better-documented copy, and any price or photo either one has.
      if (e.price && (!o.price || e.price < o.price)) Object.assign(o, { price: e.price, terminal: e.terminal, loc: e.loc });
      o.photo = o.photo || e.photo; o.desc = o.desc || e.desc; o.event = o.event || e.event; o.loot = o.loot || e.loot;
    };
    const add = (it) => {
      if (!it.name || /PLACEHOLDER|^[a-z0-9_]+$/.test(it.name) || /^@/.test(it.name)) return;
      const animal = it.sub_type === 'Harvestable' || /kopion horn|marok gem/i.test(it.name) ? (ANIMALS.find(([, re]) => re.test(it.name)) || [])[0] : '';
      const isFlair = flairTypes.includes(it.type);
      if (!isFlair && !animal && !(DECOR_WORDS.test(it.name) || /^Flair|^Trophy$/.test(it.sub_type || ''))) return;
      if (!isFlair && !animal && /kit$|pistol case|toolbox|skewer/i.test(it.name)) return;
      const c = toCandidate(it);
      const text = typeof it.description === 'string' ? it.description : it.description?.en_EN || '';
      put({
        id: it.uuid, name: it.name, kind: decorKind(it, animal), animal: animal || '', photo: it.images?.[0]?.thumbnail_url || '',
        desc: /^@/.test(text) ? '' : text.replace(/\s+/g, ' ').trim().slice(0, 400),
        price: c.price, terminal: c.terminal, loc: c.loc, event: (it.event_source || [])[0] || '', loot: !!it.is_lootable,
      });
    };
    for (const b of [...flair, misc1, ...miscRest]) for (const it of b.data || []) add(it);
    // Furniture and a few figures that only the shop price list knows about.
    const shop = new Map();
    for (const r of shopRows.flat()) {
      if (!(r.price_buy > 0)) continue;
      const o = shop.get(r.item_name);
      if (!o || r.price_buy < o.price) shop.set(r.item_name, { price: r.price_buy, terminal: r.terminal_name, loc: [r.star_system_name, r.city_name || r.space_station_name || r.outpost_name || r.moon_name || r.planet_name].filter(Boolean).join(' · '), uexId: r.id_item });
    }
    for (const [name, s] of shop) {
      const o = by.get(name);
      if (o) { if (!o.price || s.price < o.price) Object.assign(o, s); else o.uexId = s.uexId; } else by.set(name, { id: 'u' + s.uexId, name, kind: decorKind({ name }, '', true), animal: '', photo: '', desc: '', event: '', loot: false, ...s });
    }
    const items = [...by.values()].map((e) => ({ ...e, how: e.animal ? 'Hunting' : e.price ? 'Shops' : e.loot ? 'Loot' : e.event ? 'Events' : '' }))
      .filter((e) => e.how) // nothing recorded in game: pledge-store and subscriber flair is left out
      .sort((a, b) => a.name.localeCompare(b.name));
    return { items, byId: new Map(items.map((e) => [e.id, e])) };
  });
}
