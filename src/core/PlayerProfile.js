const STORAGE_KEY = 'hollow_field_profile_v1';

export const CLOTHING_CATALOG = [
  // HEAD
  { id: 'head_none', slot: 'head', name: 'Bare Head', price: 0, color: 0x8f7460, accent: 0x2a221c, style: 'none' },
  { id: 'head_beanie', slot: 'head', name: 'Watch Beanie', price: 60, color: 0x23292d, accent: 0x15181b, style: 'beanie' },
  { id: 'head_helmet', slot: 'head', name: 'Combat Helmet', price: 140, color: 0x2c362c, accent: 0x1d231d, style: 'helmet' },
  { id: 'head_nvg', slot: 'head', name: 'Night Ops Helm', price: 260, color: 0x1a1e24, accent: 0x39ff88, style: 'nvg' },

  // TORSO
  { id: 'torso_hoodie', slot: 'torso', name: 'Survivor Hoodie', price: 0, color: 0x232b26, accent: 0x1a201c, style: 'hoodie' },
  { id: 'torso_vest', slot: 'torso', name: 'Tactical Vest', price: 120, color: 0x2b3029, accent: 0x454a3d, style: 'vest' },
  { id: 'torso_ghillie', slot: 'torso', name: 'Ghillie Jacket', price: 220, color: 0x293923, accent: 0x3c522d, style: 'ghillie' },
  { id: 'torso_hazmat', slot: 'torso', name: 'Biohazard Coat', price: 320, color: 0x7d6b1f, accent: 0x262624, style: 'vest' },

  // GLOVES
  { id: 'gloves_default', slot: 'gloves', name: 'Field Gloves', price: 0, color: 0x1a1a1d, accent: 0x2d2d32 },
  { id: 'gloves_night', slot: 'gloves', name: 'Night Gloves', price: 75, color: 0x11161f, accent: 0x2b3b52 },
  { id: 'gloves_leather', slot: 'gloves', name: 'Tactical Leather', price: 110, color: 0x472d1c, accent: 0x2b190f },
  { id: 'gloves_arctic', slot: 'gloves', name: 'Arctic Grips', price: 150, color: 0x8b959e, accent: 0x3e464d },

  // LEGS
  { id: 'legs_jeans', slot: 'legs', name: 'Worn Cargo', price: 0, color: 0x252c36, accent: 0x171b21 },
  { id: 'legs_tactical', slot: 'legs', name: 'Ops Trousers', price: 90, color: 0x272a24, accent: 0x181a16 },
  { id: 'legs_camo', slot: 'legs', name: 'Forest Camo', price: 160, color: 0x263522, accent: 0x1b2418 },
];

export const WEAPON_SKINS = [
  { id: 'matte', name: 'Matte Black', price: 0, metal: 0x3b4148, wood: 0x4b301f },
  { id: 'desert', name: 'Desert Tan', price: 90, metal: 0x8e795c, wood: 0x4f3d28 },
  { id: 'arctic', name: 'Arctic Wolf', price: 130, metal: 0xaab4be, wood: 0x363c42 },
  { id: 'crimson', name: 'Bloodline', price: 180, metal: 0x6e1f24, wood: 0x241214 },
  { id: 'gold', name: 'Gilded', price: 300, metal: 0xb8963c, wood: 0x332412 },
];

export const DEFAULT_TOUCH_LAYOUT = {
  joystick: { x: 13, y: 70, scale: 1.0, opacity: 0.9 },
  fireLeft: { x: 12, y: 38, scale: 0.88, opacity: 0.85 },
  fire: { x: 87, y: 58, scale: 1.05, opacity: 0.92 },
  aim: { x: 72, y: 58, scale: 0.92, opacity: 0.88 },
  reload: { x: 74, y: 78, scale: 1.0, opacity: 0.88 },
  light: { x: 82, y: 78, scale: 1.0, opacity: 0.88 },
  swap: { x: 90, y: 78, scale: 1.0, opacity: 0.88 },
  ping: { x: 90, y: 38, scale: 0.92, opacity: 0.88 },
  grenade: { x: 80, y: 40, scale: 0.92, opacity: 0.9 },
};

export function getClothingById(id) {
  return CLOTHING_CATALOG.find((c) => c.id === id) || CLOTHING_CATALOG[0];
}

export function getSkinById(id) {
  return WEAPON_SKINS.find((s) => s.id === id) || WEAPON_SKINS[0];
}

export const GRAPHICS_PRESETS = {
  low: { label: 'LOW', dpr: 0.85, shadows: false, shadowSize: 512, grassScale: 0.25, groundFog: false, grain: 0.0 },
  medium: { label: 'MED', dpr: 1.0, shadows: true, shadowSize: 512, grassScale: 0.45, groundFog: true, grain: 0.0 },
  high: { label: 'HIGH', dpr: 1.25, shadows: true, shadowSize: 1024, grassScale: 0.85, groundFog: true, grain: 0.055 },
  ultra: { label: 'ULTRA', dpr: 1.5, shadows: true, shadowSize: 2048, grassScale: 1.0, groundFog: true, grain: 0.055 },
};

function createDefaultData(defaultQuality = 'high') {
  return {
    coins: 150, // Starter stipend so player can try the Armory immediately
    bestWave: 1,
    totalKills: 0,
    graphicsQuality: defaultQuality,
    ownedClothes: ['head_none', 'torso_hoodie', 'gloves_default', 'legs_jeans'],
    equippedOutfit: {
      head: 'head_none',
      torso: 'torso_hoodie',
      gloves: 'gloves_default',
      legs: 'legs_jeans',
    },
    ownedSkins: ['matte'],
    ownedWeapons: ['pistol', 'shotgun'],
    weaponUpgrades: {
      pistol: { damageLvl: 1, magLvl: 1, reloadLvl: 1, skin: 'matte' },
      shotgun: { damageLvl: 1, magLvl: 1, reloadLvl: 1, skin: 'matte' },
      rifle: { damageLvl: 1, magLvl: 1, reloadLvl: 1, skin: 'matte' },
    },
    touchLayout: structuredClone
      ? structuredClone(DEFAULT_TOUCH_LAYOUT)
      : JSON.parse(JSON.stringify(DEFAULT_TOUCH_LAYOUT)),
  };
}

/**
 * Persistent localStorage player profile tracking coins, clothing,
 * weapon upgrades/skins, and custom mobile touch HUD layout.
 */
export class PlayerProfile {
  constructor(options = {}) {
    this.defaultQuality = options.defaultQuality ?? 'high';
    this.listeners = new Set();
    this.data = this._load();
  }

  _load() {
    const defaults = createDefaultData(this.defaultQuality);
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        coins: Number.isFinite(parsed.coins) ? Math.max(0, Math.floor(parsed.coins)) : defaults.coins,
        bestWave: Number.isFinite(parsed.bestWave) ? Math.max(1, Math.floor(parsed.bestWave)) : 1,
        totalKills: Number.isFinite(parsed.totalKills) ? Math.max(0, Math.floor(parsed.totalKills)) : 0,
        graphicsQuality: GRAPHICS_PRESETS[parsed.graphicsQuality]
          ? parsed.graphicsQuality
          : defaults.graphicsQuality,
        ownedClothes: Array.isArray(parsed.ownedClothes) ? parsed.ownedClothes : defaults.ownedClothes,
        equippedOutfit: { ...defaults.equippedOutfit, ...(parsed.equippedOutfit || {}) },
        ownedSkins: Array.isArray(parsed.ownedSkins) ? parsed.ownedSkins : defaults.ownedSkins,
        ownedWeapons: Array.isArray(parsed.ownedWeapons) ? parsed.ownedWeapons : defaults.ownedWeapons,
        weaponUpgrades: {
          pistol: { ...defaults.weaponUpgrades.pistol, ...(parsed.weaponUpgrades?.pistol || {}) },
          shotgun: { ...defaults.weaponUpgrades.shotgun, ...(parsed.weaponUpgrades?.shotgun || {}) },
          rifle: { ...defaults.weaponUpgrades.rifle, ...(parsed.weaponUpgrades?.rifle || {}) },
        },
        touchLayout: {
          ...defaults.touchLayout,
          ...(parsed.touchLayout || {}),
        },
      };
    } catch {
      return defaults;
    }
  }

  save() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore quota / privacy mode errors
    }
    for (const cb of this.listeners) cb(this.data);
  }

  subscribe(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  get coins() {
    return this.data.coins;
  }

  addCoins(amount) {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.data.coins += Math.floor(amount);
    this.save();
  }

  spendCoins(amount) {
    if (this.data.coins < amount) return false;
    this.data.coins -= amount;
    this.save();
    return true;
  }

  hasClothing(id) {
    return this.data.ownedClothes.includes(id);
  }

  buyOrEquipClothing(id) {
    const item = getClothingById(id);
    if (!item) return false;
    if (!this.hasClothing(id)) {
      if (!this.spendCoins(item.price)) return false;
      this.data.ownedClothes.push(id);
    }
    this.data.equippedOutfit[item.slot] = item.id;
    this.save();
    return true;
  }

  hasWeapon(id) {
    if (id === 'pistol' || id === 'shotgun') return true;
    return this.data.ownedWeapons.includes(id);
  }

  unlockWeapon(id, price = 250) {
    if (this.hasWeapon(id)) return true;
    if (!this.spendCoins(price)) return false;
    this.data.ownedWeapons.push(id);
    this.save();
    return true;
  }

  getUpgradeCost(currentLvl) {
    // Max level 4 (Lvl 2 = 60, Lvl 3 = 120, Lvl 4 = 200)
    if (currentLvl >= 4) return null;
    return [0, 60, 120, 200][currentLvl] ?? 240;
  }

  upgradeWeapon(weaponId, statKey) {
    const w = this.data.weaponUpgrades[weaponId];
    if (!w || !['damageLvl', 'magLvl', 'reloadLvl'].includes(statKey)) return false;
    const lvl = w[statKey];
    const cost = this.getUpgradeCost(lvl);
    if (cost === null || !this.spendCoins(cost)) return false;
    w[statKey] = lvl + 1;
    this.save();
    return true;
  }

  buyOrEquipSkin(weaponId, skinId) {
    const skin = getSkinById(skinId);
    if (!skin || !this.data.weaponUpgrades[weaponId]) return false;
    if (!this.data.ownedSkins.includes(skinId)) {
      if (!this.spendCoins(skin.price)) return false;
      this.data.ownedSkins.push(skinId);
    }
    this.data.weaponUpgrades[weaponId].skin = skinId;
    this.save();
    return true;
  }

  getMaxWeaponLevel(weaponId) {
    const w = this.data.weaponUpgrades[weaponId];
    if (!w) return 1;
    return Math.max(w.damageLvl, w.magLvl, w.reloadLvl);
  }

  setTouchLayout(layout) {
    this.data.touchLayout = layout;
    this.save();
  }

  get bestWave() {
    return this.data.bestWave || 1;
  }

  get totalKills() {
    return this.data.totalKills || 0;
  }

  recordWave(wave) {
    if (wave > (this.data.bestWave || 1)) {
      this.data.bestWave = Math.floor(wave);
      this.save();
    }
  }

  recordKill() {
    this.data.totalKills = (this.data.totalKills || 0) + 1;
    this.save();
  }

  get graphicsQuality() {
    return this.data.graphicsQuality || this.defaultQuality;
  }

  setGraphicsQuality(quality) {
    if (!GRAPHICS_PRESETS[quality]) return;
    this.data.graphicsQuality = quality;
    this.save();
  }

  resetTouchLayout() {
    this.data.touchLayout = JSON.parse(JSON.stringify(DEFAULT_TOUCH_LAYOUT));
    this.save();
    return this.data.touchLayout;
  }
}
