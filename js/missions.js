import { missionData, missionDetail } from './api.js';
import { esc, num, compact, debounce, store, chips, empty, SYSTEMS } from './util.js';
import { star } from './favs.js';

const PAGE = 60;
const FLAGS = ['Blueprints', 'Combat', 'No combat', 'Hauling', 'Legal', 'Illegal', 'Solo once'];
const flagTest = {
  Blueprints: (m) => m.blueprints, Combat: (m) => m.combat, 'No combat': (m) => !m.combat, Hauling: (m) => m.hauling,
  Legal: (m) => m.legal, Illegal: (m) => !m.legal, 'Solo once': (m) => m.once,
};
const tags = (m) => [m.blueprints && '<span class="tag gold">Blueprint</span>', !m.legal && '<span class="tag warn">Illegal</span>', m.combat && '<span class="tag">Combat</span>', m.hauling && '<span class="tag">Hauling</span>'].filter(Boolean).join(' ');

export async function missionList(view) {
  const { missions, givers } = await missionData();
  const st = { flags: [], ...store.get('missions', { q: '', sys: 'All', giver: 'All givers', sort: 'name' }) };
  if (!['All givers', ...givers].includes(st.giver)) st.giver = 'All givers';
  let shown = PAGE;
  view.innerHTML = `
    <h1>Missions</h1>
    <p class="sub">${num(missions.length)} contracts from the game's files: who offers them, where, what rank they need and what they pay.</p>
    <div class="controls">
      <input type="search" id="q" placeholder="Search missions" value="${esc(st.q)}" autocomplete="off">
      <select id="giver" aria-label="Giver">${['All givers', ...givers].map((g) => `<option${g === st.giver ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select>
      <select id="sort" aria-label="Sort">${[['name', 'Sort: name'], ['reward', 'Sort: highest pay'], ['giver', 'Sort: giver']].map(([v, t]) => `<option value="${v}"${v === st.sort ? ' selected' : ''}>${t}</option>`).join('')}</select>
    </div>
    <div id="sys"></div>
    <div class="chips" id="flags"></div>
    <div class="list" id="list"></div>
    <p class="note">Contracts are accepted in the Contracts app on your mobiGlas. Pay is the base figure in the game files and is missing for many contracts; the game can scale it.</p>`;
  const draw = () => {
    view.querySelector('#sys').innerHTML = chips(SYSTEMS, st.sys, 'data-sys');
    view.querySelectorAll('[data-sys]').forEach((b) => b.addEventListener('click', () => { st.sys = b.dataset.sys; shown = PAGE; draw(); }));
    view.querySelector('#flags').innerHTML = FLAGS.map((f) => `<button class="chip${st.flags.includes(f) ? ' on' : ''}" data-flag="${f}">${f}</button>`).join('');
    view.querySelectorAll('[data-flag]').forEach((b) => b.addEventListener('click', () => {
      const f = b.dataset.flag, opposite = { Combat: 'No combat', 'No combat': 'Combat', Legal: 'Illegal', Illegal: 'Legal' }[f];
      st.flags = st.flags.includes(f) ? st.flags.filter((x) => x !== f) : [...st.flags.filter((x) => x !== opposite), f];
      shown = PAGE; draw();
    }));
    const q = st.q.trim().toLowerCase();
    const rows = missions.filter((m) => (st.sys === 'All' || !m.systems.length || m.systems.includes(st.sys))
      && (st.giver === 'All givers' || m.giver === st.giver) && st.flags.every((f) => flagTest[f](m))
      && (!q || m.title.toLowerCase().includes(q) || m.giver.toLowerCase().includes(q)));
    rows.sort(st.sort === 'reward' ? (a, b) => b.reward - a.reward || a.title.localeCompare(b.title)
      : st.sort === 'giver' ? (a, b) => a.giver.localeCompare(b.giver) || a.title.localeCompare(b.title) : (a, b) => a.title.localeCompare(b.title));
    view.querySelector('#list').innerHTML = rows.length ? `<div class="count">${num(rows.length)} contract${rows.length === 1 ? '' : 's'}</div>` + rows.slice(0, shown).map((m) => `
      <a class="row" href="#/missions/${m.id}">
        <div class="main">
          <div class="title">${esc(m.title)}</div>
          <div class="meta">${esc([m.giver || 'Open contract', m.systems.join(', ') || 'Any system', m.standing && 'rank ' + m.standing].filter(Boolean).join(' · '))}</div>
          ${tags(m) ? `<div class="meta">${tags(m)}</div>` : ''}
        </div>
        <div class="side"><div class="big">${m.reward ? compact(m.reward) : '<span class="muted">—</span>'}</div><div class="small">${m.reward ? 'aUEC' : ''}</div></div>
      </a>`).join('') + (rows.length > shown ? `<button class="btn ghost" id="more">Show more (${num(rows.length - shown)} left)</button>` : '') : empty('No missions match.');
    view.querySelector('#more')?.addEventListener('click', () => { shown += PAGE; draw(); });
    store.set('missions', { q: st.q, sys: st.sys, giver: st.giver, sort: st.sort });
  };
  view.querySelector('#q').addEventListener('input', debounce((e) => { st.q = e.target.value; shown = PAGE; draw(); }));
  view.querySelector('#giver').addEventListener('change', (e) => { st.giver = e.target.value; shown = PAGE; draw(); });
  view.querySelector('#sort').addEventListener('change', (e) => { st.sort = e.target.value; draw(); });
  draw();
}

export async function missionPage(view, id) {
  const [{ byId }, d] = await Promise.all([missionData(), missionDetail(id)]);
  if (!d) { view.innerHTML = empty('Mission not found.'); return; }
  const m = byId.get(id) || {};
  const title = m.title || d.title, giver = m.giver || d.giver, systems = m.systems?.length ? m.systems : d.systems;
  const stat = (k, v, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="d">${esc(sub || '')}</div></div>`;
  view.innerHTML = `
    <a class="back" href="#/missions">‹ Missions</a>
    <h1>${esc(title)} ${star('mission', id, { title, giver, systems: systems.join(', '), reward: d.reward })}</h1>
    <p class="sub">${esc([giver || 'Open contract', d.type, systems.join(', ') || 'Any system'].filter(Boolean).join(' · '))}</p>
    <div class="meta" style="margin:0 0 10px">${[!d.legal && '<span class="tag warn">Illegal</span>', d.once && '<span class="tag">One time only</span>', d.shareable && '<span class="tag">Shareable</span>', d.hauling && '<span class="tag">Hauling</span>'].filter(Boolean).join(' ')}</div>
    <div class="stats">
      ${stat('Pay', d.reward ? `<span class="gold">${compact(d.reward)}</span>` : '—', d.reward ? 'aUEC base' : 'Not in the game files')}
      ${stat('Rank needed', esc(d.standing || m.standing || 'None'), d.maxStanding ? 'up to ' + d.maxStanding : '')}
      ${stat('Enemies', d.enemies || (d.combat ? 'Yes' : 'None'), d.combat ? 'expected' : 'no combat listed')}
      ${stat('Reputation', d.rep ? '+' + num(d.rep) : '—', d.repWith)}
    </div>
    ${d.blueprints.length ? `<h2>Blueprints it can award</h2><p class="sub">Tap one for its crafting plan.</p>${d.blueprints.map((p) => `<div class="src"><div class="src-h">${p.chance >= 100 ? 'Guaranteed' : p.chance + '% chance'}${p.items.length > 1 ? ' · one of' : ''}</div><div class="legs">${p.items.map((i) => `<div class="leg">${i.bp ? `<a class="swap" href="#/items/craft/${esc(i.bp)}">${esc(i.name)} ›</a>` : `<span>${esc(i.name)}</span>`}</div>`).join('')}</div></div>`).join('')}` : ''}
    ${d.items.length ? `<h2>Item rewards</h2><div class="list">${d.items.map((i) => `<div class="row static"><div class="main"><div class="title">${esc(i.name)}</div></div><div class="side"><div class="big">×${num(i.amount)}</div></div></div>`).join('')}</div>` : ''}
    ${d.prereqs.length ? `<h2>Do first</h2><div class="list">${d.prereqs.map((p) => `<a class="row" href="#/missions/${p.id}"><div class="main"><div class="title">${esc(p.title)}</div><div class="meta">${esc(p.type || '')}</div></div><div class="side"><div class="swap">›</div></div></a>`).join('')}</div>` : ''}
    ${d.offered.length ? `<h2>Offered around</h2><p class="sub">${esc(d.offered.slice(0, 40).join(', '))}${d.offered.length > 40 ? ` and ${d.offered.length - 40} more` : ''}</p>` : ''}
    ${d.enemyShips.length ? `<h2>Ships you may face</h2><p class="sub">${esc(d.enemyShips.slice(0, 24).join(', '))}${d.enemyShips.length > 24 ? ' and more' : ''}</p>` : ''}
    ${d.text ? `<h2>Briefing</h2><div class="briefing">${esc(d.text)}</div>` : ''}
    <p class="note">${esc([d.cooldown && 'Comes back ' + d.cooldown + ' after you finish it.', d.minutes && 'Time limit about ' + d.minutes + ' minutes.'].filter(Boolean).join(' '))} Details come from the game's files; words in … are filled in by the game when you accept.</p>`;
}
