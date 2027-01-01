// Shop, coins and loadout persistence. All data lives in localStorage so the
// player keeps coins, bought skins and the selected event between visits.
import { HOME_SKINS, AWAY_SKINS, BALL_SKINS, skinById, TEAMS } from './constants.js';

const SAVE_KEY = 'flare-save-v1';
const STARTER_COINS = 400;

export const SHOP_CATALOG = [
  { key: 'home', label: 'Home Kits', items: HOME_SKINS, defaultId: 'flare' },
  { key: 'away', label: 'Away Kits', items: AWAY_SKINS, defaultId: 'rivals' },
  { key: 'ball', label: 'Balls', items: BALL_SKINS, defaultId: 'classic' },
];

function defaultData() {
  return {
    coins: STARTER_COINS,
    owned: { home: ['flare'], away: ['rivals'], ball: ['classic'] },
    equipped: { home: 'flare', away: 'rivals', ball: 'classic' },
    event: 'winter',
  };
}

function load() {
  const base = defaultData();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return base;
    const d = JSON.parse(raw);
    const data = defaultData();
    if (Number.isFinite(d.coins)) data.coins = Math.max(0, Math.floor(d.coins));
    if (d.event === 'winter' || d.event === 'classic') data.event = d.event;
    for (const cat of SHOP_CATALOG) {
      const k = cat.key;
      if (Array.isArray(d.owned?.[k])) {
        for (const id of d.owned[k]) {
          if (cat.items.some((it) => it.id === id) && !data.owned[k].includes(id)) data.owned[k].push(id);
        }
      }
      const eq = d.equipped?.[k];
      if (eq && data.owned[k].includes(eq)) data.equipped[k] = eq;
    }
    return data;
  } catch (err) {
    return base;
  }
}

export class Shop {
  constructor() {
    this.data = load();
    this.save();
  }

  save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.data)); } catch (err) { /* storage full or blocked */ }
  }

  get coins() { return this.data.coins; }
  get event() { return this.data.event; }

  setEvent(event) {
    if (event !== 'winter' && event !== 'classic') return;
    this.data.event = event;
    this.save();
  }

  addCoins(amount) {
    const n = Math.max(0, Math.round(amount));
    if (!n) return 0;
    this.data.coins += n;
    this.save();
    return n;
  }

  isOwned(cat, id) { return this.data.owned[cat].includes(id); }
  isEquipped(cat, id) { return this.data.equipped[cat] === id; }

  buy(catKey, id) {
    const cat = SHOP_CATALOG.find((c) => c.key === catKey);
    if (!cat) return { ok: false, reason: 'missing' };
    const item = cat.items.find((it) => it.id === id);
    if (!item) return { ok: false, reason: 'missing' };
    if (item.event) return { ok: false, reason: 'event' };
    if (this.isOwned(catKey, id)) { this.data.equipped[catKey] = id; this.save(); return { ok: true, equipped: true }; }
    if (this.data.coins < item.price) return { ok: false, reason: 'coins' };
    this.data.coins -= item.price;
    this.data.owned[catKey].push(id);
    this.data.equipped[catKey] = id;
    this.save();
    return { ok: true, bought: true };
  }

  equip(catKey, id) {
    const cat = SHOP_CATALOG.find((c) => c.key === catKey);
    if (!cat) return false;
    const item = cat.items.find((it) => it.id === id);
    if (!item || item.event || !this.isOwned(catKey, id)) return false;
    this.data.equipped[catKey] = id;
    this.save();
    return true;
  }

  // Kits for the next match. The Winter Cup dresses both teams in their winter
  // skins and the snowball; Night League uses the loadout chosen in the shop.
  getLoadout(forceClassic = false) {
    const winter = !forceClassic && this.data.event === 'winter';
    if (winter) {
      const homeKit = skinById(HOME_SKINS, 'frostbite');
      const awayKit = skinById(AWAY_SKINS, 'glacier');
      const ballSkin = skinById(BALL_SKINS, 'snowball');
      return { winter: true, homeKit, awayKit, ballTint: ballSkin.tint, kitCss: [homeKit.colorCss, awayKit.colorCss] };
    }
    const homeKit = skinById(HOME_SKINS, this.data.equipped.home);
    const awayKit = skinById(AWAY_SKINS, this.data.equipped.away);
    const ballSkin = skinById(BALL_SKINS, this.data.equipped.ball);
    return { winter: false, homeKit, awayKit, ballTint: ballSkin.tint, kitCss: [TEAMS[0].colorCss, TEAMS[1].colorCss] };
  }
}
