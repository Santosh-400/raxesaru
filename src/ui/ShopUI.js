import { CLOTHING_CATALOG, WEAPON_SKINS } from '../core/PlayerProfile.js';
import { CharacterPreview } from '../player/CharacterRig.js';

/**
 * Armory / Shop modal with:
 *  - Live 3D rotating CharacterPreview
 *  - Outfits tab (Head, Torso, Gloves, Legs)
 *  - Weapons tab (Pistol & Shotgun Damage/Mag/Reload upgrades + Skins)
 */
export class ShopUI {
  constructor(profile, parent = document.body, options = {}) {
    this.profile = profile;
    this.onChange = options.onChange ?? null;
    this.onClose = options.onClose ?? null;
    this.activeTab = 'outfits';
    this.selectedWeapon = 'pistol';
    this.isOpen = false;
    this.preview = null;

    this.root = document.createElement('div');
    this.root.className = 'shop-modal';
    this.root.innerHTML = `
      <div class="shop-card">
        <div class="shop-header">
          <div>
            <h2>ARMORY</h2>
            <div class="shop-coins" data-el="coins">● 150</div>
          </div>
          <div class="shop-tabs">
            <button type="button" class="shop-tab is-active" data-tab="outfits">OUTFITS</button>
            <button type="button" class="shop-tab" data-tab="weapons">WEAPONS</button>
          </div>
          <button type="button" class="shop-close" data-el="close">✕</button>
        </div>

        <div class="shop-body">
          <div class="shop-preview" data-el="preview"></div>
          <div class="shop-content" data-el="content"></div>
        </div>
      </div>
    `;

    this.els = {
      coins: this.root.querySelector('[data-el="coins"]'),
      content: this.root.querySelector('[data-el="content"]'),
      preview: this.root.querySelector('[data-el="preview"]'),
      close: this.root.querySelector('[data-el="close"]'),
      tabs: [...this.root.querySelectorAll('.shop-tab')],
    };

    this.els.close.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    });
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });

    this.els.tabs.forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.activeTab = btn.dataset.tab;
        this.els.tabs.forEach((t) => t.classList.toggle('is-active', t === btn));
        this.render();
      });
    });

    this._unsubscribe = this.profile.subscribe(() => {
      this.els.coins.textContent = `● ${this.profile.coins}`;
      this.preview?.applyOutfit(this.profile.data.equippedOutfit);
    });

    parent.appendChild(this.root);
  }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.root.classList.add('is-open');

    if (!this.preview) {
      this.preview = new CharacterPreview(this.els.preview);
    }
    this.preview.applyOutfit(this.profile.data.equippedOutfit);
    this.preview.start();
    this.render();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.remove('is-open');
    this.preview?.stop();
    this.onClose?.();
  }

  render() {
    this.els.coins.textContent = `● ${this.profile.coins}`;
    if (this.activeTab === 'outfits') {
      this._renderOutfits();
    } else {
      this._renderWeapons();
    }
  }

  _renderOutfits() {
    const slots = [
      { key: 'head', label: 'HEAD' },
      { key: 'torso', label: 'TORSO' },
      { key: 'gloves', label: 'GLOVES' },
      { key: 'legs', label: 'LEGS' },
    ];

    this.els.content.innerHTML = slots
      .map((s) => {
        const items = CLOTHING_CATALOG.filter((c) => c.slot === s.key);
        const equippedId = this.profile.data.equippedOutfit[s.key];
        return `
          <div class="shop-section">
            <div class="shop-section__title">${s.label}</div>
            <div class="shop-grid">
              ${items
                .map((item) => {
                  const owned = this.profile.hasClothing(item.id);
                  const equipped = equippedId === item.id;
                  const canAfford = this.profile.coins >= item.price;
                  const hex = `#${item.color.toString(16).padStart(6, '0')}`;
                  const label = equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `● ${item.price}`;
                  return `
                    <button type="button" class="shop-item ${equipped ? 'is-equipped' : ''}" data-cloth="${item.id}" ${!owned && !canAfford ? 'disabled' : ''}>
                      <span class="shop-swatch" style="background:${hex}"></span>
                      <span class="shop-item__name">${item.name}</span>
                      <span class="shop-item__meta">${label}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>
        `;
      })
      .join('');

    this.els.content.querySelectorAll('[data-cloth]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        if (btn.disabled) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.profile.buyOrEquipClothing(btn.dataset.cloth)) {
          this.onChange?.();
          this.render();
        }
      });
    });
  }

  _renderWeapons() {
    const wId = this.selectedWeapon;
    const up = this.profile.data.weaponUpgrades[wId];
    const owned = this.profile.hasWeapon(wId);
    const maxLvl = Math.max(up.damageLvl, up.magLvl, up.reloadLvl);
    const stats = [
      { key: 'damageLvl', label: 'DAMAGE', desc: '+22% per lvl' },
      { key: 'magLvl', label: 'MAG SIZE', desc: wId === 'shotgun' ? '+2 shells' : wId === 'rifle' ? '+6 rounds' : '+4 rounds' },
      { key: 'reloadLvl', label: 'RELOAD', desc: '-16% time' },
    ];

    this.els.content.innerHTML = `
      <div class="shop-subtabs">
        <button type="button" class="shop-subtab ${wId === 'pistol' ? 'is-active' : ''}" data-w="pistol">PISTOL</button>
        <button type="button" class="shop-subtab ${wId === 'shotgun' ? 'is-active' : ''}" data-w="shotgun">SHOTGUN</button>
        <button type="button" class="shop-subtab ${wId === 'rifle' ? 'is-active' : ''}" data-w="rifle">${this.profile.hasWeapon('rifle') ? 'ASSAULT RIFLE' : '🔒 RIFLE'}</button>
      </div>

      ${
        !owned
          ? `
        <div class="shop-upgrade-row">
          <div>
            <div class="shop-upgrade-row__name">FULL-AUTO ASSAULT RIFLE</div>
            <div class="shop-upgrade-row__desc">~9.5 rps full-auto · 30-round mag · 120 reserve</div>
          </div>
          <button type="button" class="shop-buy-btn" data-unlock-rifle="1" ${this.profile.coins < 250 ? 'disabled' : ''}>
            UNLOCK • 250
          </button>
        </div>
      `
          : ''
      }

      <div class="shop-attachments">
        <span class="${maxLvl >= 2 ? 'is-unlocked' : ''}">LVL 2: EXT MAG</span>
        <span class="${maxLvl >= 3 ? 'is-unlocked' : ''}">LVL 3: RED DOT</span>
        <span class="${maxLvl >= 4 ? 'is-unlocked' : ''}">LVL 4: ${wId === 'shotgun' ? 'MUZZLE BRAKE' : 'SUPPRESSOR'}</span>
      </div>

      <div class="shop-section">
        <div class="shop-section__title">UPGRADES</div>
        <div class="shop-upgrades">
          ${stats
            .map((st) => {
              const lvl = up[st.key];
              const cost = this.profile.getUpgradeCost(lvl);
              const disabled = cost === null || this.profile.coins < cost;
              return `
                <div class="shop-upgrade-row">
                  <div>
                    <div class="shop-upgrade-row__name">${st.label} <span>LVL ${lvl}/4</span></div>
                    <div class="shop-upgrade-row__desc">${st.desc}</div>
                  </div>
                  <button type="button" class="shop-buy-btn" data-up="${st.key}" ${disabled ? 'disabled' : ''}>
                    ${cost === null ? 'MAX' : `● ${cost}`}
                  </button>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="shop-section">
        <div class="shop-section__title">SKINS</div>
        <div class="shop-grid">
          ${WEAPON_SKINS.map((sk) => {
            const owned = this.profile.data.ownedSkins.includes(sk.id);
            const equipped = up.skin === sk.id;
            const hex = `#${sk.metal.toString(16).padStart(6, '0')}`;
            const label = equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `● ${sk.price}`;
            return `
              <button type="button" class="shop-item ${equipped ? 'is-equipped' : ''}" data-skin="${sk.id}" ${!owned && this.profile.coins < sk.price ? 'disabled' : ''}>
                <span class="shop-swatch" style="background:${hex}"></span>
                <span class="shop-item__name">${sk.name}</span>
                <span class="shop-item__meta">${label}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    this.els.content.querySelectorAll('[data-w]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.selectedWeapon = btn.dataset.w;
        this.render();
      });
    });

    this.els.content.querySelectorAll('[data-unlock-rifle]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        if (btn.disabled) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.profile.unlockWeapon('rifle', 250)) {
          this.onChange?.();
          this.render();
        }
      });
    });

    this.els.content.querySelectorAll('[data-up]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        if (btn.disabled) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.profile.upgradeWeapon(wId, btn.dataset.up)) {
          this.onChange?.();
          this.render();
        }
      });
    });

    this.els.content.querySelectorAll('[data-skin]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        if (btn.disabled) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.profile.buyOrEquipSkin(wId, btn.dataset.skin)) {
          this.onChange?.();
          this.render();
        }
      });
    });
  }

  dispose() {
    this._unsubscribe?.();
    this.preview?.dispose();
    this.root.remove();
  }
}
