// Game mode hub: the main menu shows game modes. Each mode opens a sub menu
// (Competitive: Team Editor, Store, Market, Play). Play lists 11v11 types.
import './hub.css';
import { state, getProfile, effectiveStats, overallOf } from './game/stats.js';
import { cup, resetCup } from './game/season.js';
import { openMarket } from './game/market.js';
import { ARC_MODES, getArcBest } from './game/modes.js';
import { mountTeamEditor, getTeamOverall } from './game/team-editor.js';
import matchPreview from './assets/previews/live-phone-match.webp';
import cupPreview from './assets/previews/local-merge-match-day.webp';
import streetPreview from './assets/previews/local-landscape-game.webp';
import challengePreview from './assets/previews/play-1.webp';

let api = {};
let root = null;
let screen = 'main';
let history = [];

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function cupStatus() {
  if (cup.done) return cup.champion ? `CHAMPIONS · ${cup.points} PTS` : `RUN OVER · ${cup.points} PTS`;
  return `MATCH ${cup.round + 1} OF 3 · ${cup.points} PTS`;
}
function cupDots() {
  const dots = [0, 1, 2].map((i) => {
    const r = cup.results[i];
    const cls = r === 'W' ? 'win' : r === 'D' ? 'draw' : r === 'L' ? 'lose' : 'todo';
    return `<i class="${cls}">${r || (i + 1)}</i>`;
  }).join('');
  return dots + (cup.trophies ? `<span class="cup-trophies">🏆 ×${cup.trophies}</span>` : '');
}
function activeStriker() {
  const id = state.active;
  const prof = getProfile(id);
  return { name: prof.name, ovr: overallOf(effectiveStats(id)) };
}

function card({ go, act, badge, title, blurb, meta, primary, mode, event, cupMatch }) {
  const attrs = [];
  if (go) attrs.push(`data-act="go" data-go="${go}"`);
  else if (act) attrs.push(`data-act="${act}"`);
  if (mode) attrs.push(`data-mode="${mode}"`);
  if (event) attrs.push(`data-event="${event}"`);
  if (cupMatch) attrs.push('data-cup="1"');
  if (primary) attrs.push('class="hub-card is-primary hub-primary"');
  else attrs.push('class="hub-card"');
  return `<button type="button" ${attrs.join(' ')}>` +
    `<span class="hc-badge">${badge}</span><span class="hc-title">${title}</span>` +
    `<span class="hc-blurb">${blurb}</span>${meta ? `<span class="hc-meta">${meta}</span>` : ''}</button>`;
}

// ------------------------------------------------------------------ screens
function renderMain() {
  const ev = api.getEvent ? api.getEvent() : 'classic';
  const evLabel = ev === 'winter' ? 'WINTER CUP EVENT · DOUBLE COINS' : 'NIGHT LEAGUE EVENT';
  const striker = activeStriker();
  const arc = Object.entries(ARC_MODES).map(([id, m]) => {
    const best = getArcBest(id);
    const meta = id === 'duel'
      ? `BEST: ${best} DUEL WIN${best === 1 ? '' : 'S'}`
      : `BEST: ${best} POINTS`;
    return card({ go: `arc-${id}`, badge: m.badge, title: esc(m.name).toUpperCase(), blurb: esc(m.blurb), meta });
  }).join('');
  return `<div class="hub-screen active" data-screen="main">
    <div class="hub-heading">
      <div class="eyebrow"><span class="pulse-dot"></span> ${evLabel}</div>
      <h2 class="hub-title">GAME MODES</h2>
      <p class="hub-sub">Pick a game mode. Competitive opens Team Editor, Store, Market and 11v11 Play.</p>
    </div>
    <div class="hub-section-label">FOOTBALL</div>
    <div class="hub-grid hub-grid-football">
      ${card({ go: 'competitive', badge: '11V11', title: 'COMPETITIVE', blurb: 'Team editor, store, market and different types of 11v11 play.', meta: 'PLAY · TEAM EDITOR · STORE · MARKET', primary: true })}
      ${card({ go: 'career', badge: 'FLARE CUP', title: 'CAREER', blurb: 'Win matches and lift the Flare Cup. 3 matches, 7 points to win.', meta: `${cupStatus()}${cup.trophies ? ` · 🏆 ×${cup.trophies}` : ''}` })}
      ${card({ go: 'street', badge: '5V5', title: 'STREET 5S', blurb: 'Fast 5v5 on the full pitch. Your striker, three outfield players and a keeper.', meta: '2:00 MATCH · NO OFFSIDE' })}
    </div>
    <div class="hub-section-label">STRIKER ARC CHALLENGES</div>
    <div class="hub-grid hub-grid-arc">${arc}</div>
    <div class="hub-section-label">YOUR STRIKER: ${esc(striker.name).toUpperCase()} · ${striker.ovr} OVR · COINS: ${api.getCoins ? api.getCoins() : 0}</div>
  </div>`;
}

function renderCompetitive() {
  const striker = activeStriker();
  return `<div class="hub-screen active" data-screen="competitive">
    <div class="hub-subhead"><div><div class="eyebrow">COMPETITIVE · 11V11</div><h2 class="hub-title">COMPETITIVE</h2></div></div>
    <p class="hub-sub">Your club for 11v11 football. Pick your players, change kits, sign new players and play. Striker: ${esc(striker.name)} · ${striker.ovr} OVR.</p>
    <div class="hub-grid hub-grid-menu">
      ${card({ go: 'play', badge: '11V11', title: 'PLAY', blurb: 'Night League, Winter Cup and the Flare Cup.', meta: 'DIFFERENT TYPES OF 11V11', primary: true })}
      ${card({ act: 'team', badge: 'SQUAD', title: 'TEAM EDITOR', blurb: 'Pick your starting players from the ones you own.', meta: `TEAM OVR ${getTeamOverall()}` })}
      ${card({ act: 'shop', badge: 'KITS', title: 'STORE', blurb: 'Kits and ball skins. Spend the coins you earn in matches.', meta: `${api.getCoins ? api.getCoins() : 0} COINS` })}
      ${card({ act: 'market', badge: 'CLUB', title: 'MARKET', blurb: 'Players, packs, cleats and training. Local only for now: no online buying or selling yet.', meta: 'NO SERVER · LOCAL MARKET' })}
    </div>
  </div>`;
}

function renderPlay() {
  return `<div class="hub-screen active" data-screen="play">
    <div class="hub-subhead"><div><div class="eyebrow">COMPETITIVE · PLAY</div><h2 class="hub-title">11V11 PLAY</h2></div></div>
    <p class="hub-sub">Pick a type of 11v11 match.</p>
    <div class="hub-grid hub-grid-play">
      <div class="hub-option">
        <div><span class="hub-option-tag">NIGHT LEAGUE</span><h3>Floodlit 11v11</h3>
          <p>2:00 match under the lights with your equipped kits. Normal coin payouts.</p></div>
        <button type="button" class="btn btn-primary hub-primary" data-act="start" data-mode="match" data-event="classic">PLAY</button>
      </div>
      <div class="hub-option">
        <div><span class="hub-option-tag">WINTER CUP</span><h3>Snow 11v11</h3>
          <p>Snow pitch, frost kits and double coins for goals and wins.</p></div>
        <button type="button" class="btn btn-primary" data-act="start" data-mode="match" data-event="winter">PLAY</button>
      </div>
      <div class="hub-option">
        <div><span class="hub-option-tag">FLARE CUP</span><h3>3-match cup</h3>
          <p>Win 7 points in three 11v11 matches to lift the cup and earn a trophy.</p>
          <div class="hub-cup-line"><span class="hub-cup-dots">${cupDots()}</span><span class="hub-cup-status">${cupStatus()}</span></div></div>
        <button type="button" class="btn btn-primary" data-act="start" data-mode="match" data-event="classic" data-cup="1">${cup.done ? 'START NEW CUP' : 'PLAY CUP MATCH'}</button>
      </div>
    </div>
  </div>`;
}

function renderCareer() {
  return `<div class="hub-screen active" data-screen="career">
    <div class="hub-subhead"><div><div class="eyebrow">CAREER · FLARE CUP</div><h2 class="hub-title">CAREER</h2></div></div>
    <p class="hub-sub">Three 11v11 matches. Win = 3 points, draw = 1 point. 7 points wins the Flare Cup. Each cup win pays bonus coins and a trophy. Progress is saved on this device.</p>
    <div class="hub-grid hub-grid-play">
      <div class="hub-option hub-option-wide">
        <div><span class="hub-option-tag">FLARE CUP SEASON</span>
          <h3>${cup.done ? (cup.champion ? 'Cup champions!' : 'Cup run over') : `Match ${cup.round + 1} of 3`}</h3>
          <p>${cup.done ? (cup.champion ? 'You lifted the cup. Start a new season to defend it.' : 'You did not reach 7 points. Start a new cup and go again.') : 'Play the next 11v11 cup match from the Competitive play list.'}</p>
          <div class="hub-cup-line"><span class="hub-cup-dots">${cupDots()}</span><span class="hub-cup-status">${cupStatus()}</span></div>
        </div>
        <div class="hub-option-actions">
          <button type="button" class="btn btn-primary hub-primary" data-act="start" data-mode="match" data-event="classic" data-cup="1">${cup.done ? 'START NEW SEASON' : 'PLAY NEXT MATCH'}</button>
          <button type="button" class="btn btn-ghost" data-act="newcup">NEW CUP</button>
        </div>
      </div>
    </div>
    <div class="hub-grid hub-grid-menu">
      ${card({ act: 'team', badge: 'SQUAD', title: 'TEAM EDITOR', blurb: 'Pick your starting players for the cup run.', meta: `TEAM OVR ${getTeamOverall()}` })}
      ${card({ go: 'competitive', badge: 'CLUB', title: 'COMPETITIVE HUB', blurb: 'Store, Market and 11v11 play types.', meta: 'STORE · MARKET · PLAY' })}
    </div>
  </div>`;
}

function renderStreet() {
  return `<div class="hub-screen active" data-screen="street">
    <div class="hub-subhead"><div><div class="eyebrow">GAME MODE · 5V5</div><h2 class="hub-title">STREET 5S</h2></div></div>
    <p class="hub-sub">5v5 football on the full pitch. You control your striker, with three outfield team mates and a keeper. 2:00 match. No offside. Same coins and goals as a normal match.</p>
    <div class="hub-grid hub-grid-menu">
      ${card({ act: 'start', mode: 'street', badge: '5V5', title: 'PLAY STREET 5S', blurb: 'Your striker, three outfield players and a keeper. 2:00 match. No offside.', meta: '5-A-SIDE FOOTBALL', primary: true })}
      ${card({ act: 'team', badge: 'SQUAD', title: 'TEAM EDITOR', blurb: 'Pick your striker and outfield players.', meta: `TEAM OVR ${getTeamOverall()}` })}
    </div>
  </div>`;
}

function renderTeam() {
  return `<div class="hub-screen active hub-team-screen" data-screen="team">
    <div id="team-editor-page"></div>
  </div>`;
}

function renderArc(id) {
  const m = ARC_MODES[id];
  const best = getArcBest(id);
  const bestLine = id === 'duel' ? `${best} DUEL WIN${best === 1 ? '' : 'S'}` : `${best} POINTS`;
  return `<div class="hub-screen active" data-screen="arc-${id}">
    <div class="hub-subhead"><div><div class="eyebrow">STRIKER ARC · ${m.badge}</div><h2 class="hub-title">${esc(m.name).toUpperCase()}</h2></div></div>
    <p class="hub-sub">${esc(m.blurb)}</p>
    <div class="hub-grid hub-grid-menu">
      ${card({ act: 'start', mode: id, badge: m.badge, title: `PLAY ${esc(m.name).toUpperCase()}`, blurb: esc(m.hint), meta: `BEST: ${bestLine}`, primary: true })}
      ${card({ act: 'team', badge: 'SQUAD', title: 'TEAM EDITOR', blurb: 'Pick the players for your team. Your striker takes the kicks.', meta: `TEAM OVR ${getTeamOverall()} · ${esc(activeStriker().name).toUpperCase()}` })}
    </div>
    <div class="hub-section-label">CONTROLS</div>
    <p class="hub-sub">${esc(m.hint)} On touch: drag the joystick to aim, hold SHOOT to charge and release. Bend with the stick while charging. Z / C on a keyboard.</p>
  </div>`;
}

const SCREENS = {
  main: renderMain,
  competitive: renderCompetitive,
  play: renderPlay,
  team: renderTeam,
  career: renderCareer,
  street: renderStreet,
  'arc-gauntlet': () => renderArc('gauntlet'),
  'arc-blitz': () => renderArc('blitz'),
  'arc-duel': () => renderArc('duel'),
  'arc-dribble': () => renderArc('dribble'),
};

// ------------------------------------------------------------------ navigation
const TAB_SETS = {
  competitive: [
    ['COMPETITIVE', 'tab', 'competitive'], ['PLAY', 'tab', 'play'], ['TEAM EDITOR', 'tab', 'team'],
    ['STORE', 'shop'], ['MARKET', 'market'],
  ],
  play: [
    ['COMPETITIVE', 'tab', 'competitive'], ['PLAY', 'tab', 'play'], ['TEAM EDITOR', 'tab', 'team'],
    ['STORE', 'shop'], ['MARKET', 'market'],
  ],
  team: [
    ['COMPETITIVE', 'tab', 'competitive'], ['PLAY', 'tab', 'play'], ['TEAM EDITOR', 'tab', 'team'],
    ['STORE', 'shop'], ['MARKET', 'market'],
  ],
  career: [['CAREER', 'tab', 'career'], ['TEAM EDITOR', 'tab', 'team'], ['COMPETITIVE', 'tab', 'competitive']],
  street: [['STREET 5S', 'tab', 'street'], ['TEAM EDITOR', 'tab', 'team'], ['COMPETITIVE', 'tab', 'competitive']],
  'arc-gauntlet': [['GAUNTLET', 'tab', 'arc-gauntlet'], ['TEAM EDITOR', 'tab', 'team'], ['COMPETITIVE', 'tab', 'competitive']],
  'arc-blitz': [['TARGET BLITZ', 'tab', 'arc-blitz'], ['TEAM EDITOR', 'tab', 'team'], ['COMPETITIVE', 'tab', 'competitive']],
  'arc-duel': [['KEEPER DUEL', 'tab', 'arc-duel'], ['TEAM EDITOR', 'tab', 'team'], ['COMPETITIVE', 'tab', 'competitive']],
  'arc-dribble': [['DRIBBLE & SHOOT', 'tab', 'arc-dribble'], ['TEAM EDITOR', 'tab', 'team'], ['COMPETITIVE', 'tab', 'competitive']],
};

function renderTabs() {
  const tabs = TAB_SETS[screen];
  if (!tabs) return '';
  const buttons = tabs.map(([label, act, target]) => {
    const active = (act === 'go' || act === 'tab') && target === screen ? ' is-active' : '';
    const attrs = act === 'tab' ? `data-act="tab" data-go="${target}"` : `data-act="${act}"`;
    return `<button type="button" class="hub-tab${active}" ${attrs}>${label}</button>`;
  }).join('');
  return `<nav class="hub-tabs" aria-label="Menu tabs"><button type="button" class="hub-tab hub-tab-back" data-act="menu">‹ MENU</button>${buttons}</nav>`;
}

function showcase() {
  const data = screen === 'street'
    ? [streetPreview, 'STREET FOOTBALL', '5V5 · FAST MATCHES']
    : screen.startsWith('arc-')
      ? [challengePreview, 'STRIKER ARC', 'SKILL CHALLENGES · SHOTS · DRIBBLES']
      : screen === 'career'
        ? [cupPreview, 'FLARE CUP', 'THREE MATCHES · ONE TROPHY']
        : screen === 'play' || screen === 'team'
          ? [matchPreview, screen === 'team' ? 'YOUR STARTING XI' : 'NIGHT LEAGUE', screen === 'team' ? 'BUILD YOUR TEAM' : '11V11 · FLOODLIT FOOTBALL']
          : [matchPreview, 'FLARE FC', '11V11 · STREET 5S · STRIKER ARC'];
  return `<aside class="hub-showcase" aria-label="Game preview">
    <img src="${data[0]}" alt="${data[1]} gameplay preview" />
    <div class="showcase-shade"></div>
    <div class="showcase-caption"><span class="showcase-live"><i></i> GAME PREVIEW</span><b>${data[1]}</b><small>${data[2]}</small></div>
  </aside>`;
}

function render() {
  if (!root) return;
  const fn = SCREENS[screen] || renderMain;
  root.innerHTML = `<div class="hub-layout${screen === 'team' ? ' is-team' : ''}">
    <section class="hub-main">${renderTabs()}${fn()}</section>
    ${showcase()}
  </div>`;
  root.dataset.screen = screen;
  if (screen === 'team') mountTeamEditor(root.querySelector('#team-editor-page'));
}

function go(name) {
  if (!SCREENS[name]) return;
  if (name !== screen) history.push(screen);
  screen = name;
  render();
  const menu = document.getElementById('menu');
  if (menu) menu.scrollTop = 0;
}

function back() {
  const prev = history.pop() || 'main';
  screen = SCREENS[prev] ? prev : 'main';
  render();
}

function pressPrimary() {
  if (!root) return false;
  const el = root.querySelector('.hub-primary') || root.querySelector('button');
  if (!el) return false;
  el.click();
  return true;
}

function onMenuShown() {
  render();
}

function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'go') { go(b.dataset.go); return; }
  if (act === 'tab') { go(b.dataset.go); return; }
  if (act === 'menu') { screen = 'main'; history = []; render(); return; }
  if (act === 'back') { back(); return; }
  if (act === 'start') {
    const modeId = b.dataset.mode || 'match';
    const opts = {};
    if (b.dataset.event) opts.event = b.dataset.event;
    if (b.dataset.cup === '1') opts.cup = true;
    api.startGame(modeId, opts);
    return;
  }
  if (act === 'team') { go('team'); return; }
  if (act === 'shop') { if (api.openShop) api.openShop(); return; }
  if (act === 'market') { openMarket('players'); return; }
  if (act === 'newcup') { resetCup(); render(); return; }
  if (act === 'settings') { if (api.openSettings) api.openSettings(); }
}

export function initHub(hostApi = {}) {
  api = hostApi;
  root = document.getElementById('hub-root');
  if (!root) return;
  root.addEventListener('click', onClick);
  window.addEventListener('flare-market-change', () => render());
  window.addEventListener('flare-lineup-change', () => render());
  window.addEventListener('flare-cup-change', () => render());
  render();
}

if (typeof window !== 'undefined') {
  window.__flareHub = {
    open: (name = 'main') => { screen = SCREENS[name] ? name : 'main'; history = []; render(); },
    back, navigate: go, pressPrimary, onMenuShown, get screen() { return screen; },
  };
}
