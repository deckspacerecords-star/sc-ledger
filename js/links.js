// Cross-links between pages: what an item is crafted from, which missions
// award its blueprint, and which blueprints use a material.
import { blueprintData, blueprintDetail } from './api.js';
import { esc, num, store } from './util.js';

const norm = (n) => String(n || '').replace(/\s*\((raw|ore)\)\s*$/i, '').trim().toLowerCase();

/** "Crafting" section for an item page, or '' when no blueprint makes it. */
export async function craftedCard(name) {
  const { blueprints } = await blueprintData();
  const bp = blueprints.find((b) => norm(b.name) === norm(name));
  if (!bp) return '';
  const d = await blueprintDetail(bp.id).catch(() => null);
  const missions = (d?.groups || []).flatMap((g) => g.missions.map((m) => ({ ...m, label: g.label, chance: g.chance })));
  return `<h2>Crafting</h2><div class="list">
    <a class="row" href="#/items/craft/${bp.id}"><div class="main"><div class="title">Can be crafted</div>
      <div class="meta wrap">${esc(bp.ingredients.map((i) => i.name).join(', '))}${bp.time ? ' · ' + esc(bp.time) : ''}</div></div><div class="side"><div class="swap">Plan ›</div></div></a>
    ${missions.slice(0, 8).map((m) => `<a class="row" href="#/missions/${m.id}"><div class="main"><div class="title">${esc(m.title)}</div>
      <div class="meta">Awards the blueprint${m.chance && m.chance < 1 ? ` · ${Math.round(m.chance * 100)}% chance` : m.label ? ' · ' + esc(m.label.toLowerCase()) : ''}</div></div><div class="side"><div class="swap">›</div></div></a>`).join('')}
  </div>${d?.byDefault ? '<p class="note">You know this blueprint from the start.</p>' : missions.length ? '' : '<p class="note">No mission in the game files awards this blueprint.</p>'}`;
}

/** "Used in crafting" section for a commodity or ore page, or '' when nothing uses it. */
export async function usedInCard(name) {
  const { blueprints } = await blueprintData();
  const uses = blueprints.filter((b) => b.ingredients.some((i) => norm(i.name) === norm(name)));
  if (!uses.length) return '';
  const types = [...new Set(uses.map((b) => b.type))].slice(0, 5).join(', ');
  return `<h2>Used in crafting</h2><div class="list"><button class="row" data-craftq="${esc(name.replace(/\s*\((raw|ore)\)\s*$/i, ''))}">
    <div class="main"><div class="title">${num(uses.length)} blueprint${uses.length === 1 ? '' : 's'} need${uses.length === 1 ? 's' : ''} it</div><div class="meta wrap">${esc(types)}</div></div>
    <div class="side"><div class="swap">See them ›</div></div></button></div>`;
}

/** Fill a placeholder once its links have loaded; quietly leaves it empty on failure. */
export function fill(view, sel, promise) {
  promise.then((html) => { const el = view.querySelector(sel); if (el) el.innerHTML = html; }).catch(() => {});
}

// "See them" opens the crafting list searched for that material.
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-craftq]');
  if (!b) return;
  store.set('craft', { q: b.dataset.craftq, type: 'All types', src: 'All', sort: 'name' });
  location.hash = '#/items/craft';
});
