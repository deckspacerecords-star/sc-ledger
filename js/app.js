import { clearCache, gameVersion } from './api.js';
import * as api from './api.js';
import { esc, loading, offlineState, offlineNote } from './util.js';
import { tradeList, tradeDetail, routes } from './trade.js';
import { shipList, shipDetail, itemList, itemDetail, lootSites, itemsNav } from './catalog.js';
import { loadoutHome, loadoutBuilder } from './loadouts.js';
import { movePage } from './move.js';
import { decorPage } from './decor.js';
import { mining } from './mining.js';
import { fpsBuilder } from './fps.js';
import { home, favs } from './favs.js';
import { missionList, missionPage } from './missions.js';
import { craftList, craftPlan } from './craft.js';
import { shipCompare } from './compare.js';

const view = document.getElementById('view');
const statusText = document.getElementById('status-text');
const refreshBtn = document.getElementById('refresh');
let version = '';
let token = 0;

const ROUTES = {
  home: (v) => home(v),
  missions: (v, id) => (id ? missionPage(v, id) : missionList(v)),
  trade: (v, id) => (id ? tradeDetail(v, id) : tradeList(v)),
  routes: (v) => routes(v),
  mining: (v, id, sub) => mining(v, id, sub),
  ships: (v, id, sub) => (id === 'compare' ? shipCompare(v, sub) : id ? shipDetail(v, id) : shipList(v)),
  items: (v, id, sub) => (id === 'decor' ? decorPage(v, itemsNav('Decor')) : id === 'loot' ? lootSites(v, sub) : id === 'craft' ? (sub ? craftPlan(v, sub) : craftList(v)) : id ? itemDetail(v, id) : itemList(v)),
  loadouts: (v, id, sub) => (id === 'move' ? movePage(v, sub) : id === 'fps' ? fpsBuilder(v, sub) : id ? loadoutBuilder(v, id, sub) : loadoutHome(v)),
};

function showStatus() {
  const t = api.lastFetch;
  const mins = t ? Math.round((Date.now() - t) / 60000) : null;
  const ago = mins == null ? '' : mins < 1 ? 'just now' : mins < 90 ? `${mins}m ago` : mins < 2880 ? `${Math.round(mins / 60)}h ago` : `${Math.round(mins / 1440)}d ago`;
  const off = api.offline || navigator.onLine === false;
  statusText.textContent = off ? ['Offline', ago && 'prices from ' + ago].filter(Boolean).join(' · ')
    : [version && 'Live ' + version, ago && 'updated ' + ago].filter(Boolean).join(' · ') || 'Loading…';
  statusText.classList.toggle('off', off);
}

async function render() {
  const [, tab = 'trade', id, sub] = location.hash.split('/').map(decodeURIComponent);
  const handler = ROUTES[tab] || ROUTES.trade;
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === (tab === 'routes' ? 'trade' : ROUTES[tab] ? tab : 'trade')));
  const mine = ++token;
  delete view.dataset.builder;
  view.innerHTML = loading(tab === 'items' ? (id === 'loot' ? 'Loading map locations…' : id === 'craft' ? 'Loading blueprints…' : 'Loading item prices (large download)…') : tab === 'missions' ? 'Loading missions…' : undefined);
  scrollTo(0, 0);
  // Views render into a detached node so a slow load can't overwrite a newer page.
  const stage = document.createElement('main');
  try {
    await handler(stage, id, sub);
    if (mine !== token) return;
    view.replaceChildren();
    await handler(view, id, sub); // data is cached now; bind the real node
    if (mine === token && tab === 'home') view.insertAdjacentHTML('beforeend', offlineNote());
  } catch (e) {
    if (mine !== token) return;
    view.innerHTML = `<div class="error">${esc(e.message || 'Something went wrong.')}<div class="btn-row" style="justify-content:center"><button class="btn ghost" id="retry">Try again</button></div></div>`;
    view.querySelector('#retry').addEventListener('click', render);
  }
  showStatus();
}

refreshBtn.addEventListener('click', async () => {
  refreshBtn.classList.add('spin');
  clearCache();
  await render();
  refreshBtn.classList.remove('spin');
});

addEventListener('hashchange', render);
addEventListener('online', () => { showStatus(); });
addEventListener('offline', showStatus);
const markOffline = () => {
  document.documentElement.dataset.offline = offlineState();
  const n = document.querySelector('#offnote');
  if (n) n.outerHTML = offlineNote();
};
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', markOffline);
}
markOffline();
setInterval(showStatus, 30000);
gameVersion().then((v) => { version = v; showStatus(); });
if (!location.hash) history.replaceState(null, '', favs.any() ? '#/home' : '#/trade');
render();
