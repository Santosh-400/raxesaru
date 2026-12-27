import { DEFAULT_TOUCH_LAYOUT } from '../core/PlayerProfile.js';

const CONTROL_KEYS = ['joystick', 'fireLeft', 'fire', 'aim', 'reload', 'light', 'swap', 'ping', 'grenade'];

/**
 * BGMI / PUBG Mobile-style multi-touch FPS controls with true per-finger tracking:
 *   - joystickTouchId  : left virtual joystick (outer edge triggers Sprint)
 *   - lookTouchId      : right-side camera drag zone (never steals button touches)
 *   - fireTouchId      : RIGHT FIRE button — hold to fire AND drag the SAME thumb to aim!
 *   - fireLeftTouchId  : LEFT FIRE button (claw) — hold to fire while aiming with right thumb!
 * Uses direct `touchstart` / `touchmove` / `touchend` / `touchcancel` ({ passive: false })
 * iterating `e.changedTouches` so 3-4 simultaneous fingers work effortlessly.
 */
export class TouchControls {
  constructor(parent = document.body, options = {}) {
    this.isMobile = options.isMobile ?? false;
    this.profile = options.profile ?? null;
    this.onLook = options.onLook ?? null;
    this.onFireStart = options.onFireStart ?? options.onFire ?? null;
    this.onFireEnd = options.onFireEnd ?? null;
    this.onFireTick = options.onFireTick ?? options.onFire ?? null;
    this.onReload = options.onReload ?? null;
    this.onFlashlightToggle = options.onFlashlightToggle ?? options.onToggleFlashlight ?? null;
    this.onSwapWeapon = options.onSwapWeapon ?? null;
    this.onPing = options.onPing ?? null;
    this.onGrenade = options.onGrenade ?? null;
    this.onAimToggle = options.onAimToggle ?? null;
    this.onFirstGesture = options.onFirstGesture ?? null;
    this.onEditClose = options.onEditClose ?? null;

    this.moveX = 0;
    this.moveY = 0;
    this.sprint = false;
    this.firing = false;
    this.active = false;
    this.editing = false;
    this.blocked = false;
    this.selectedKey = 'fire';

    this.layout = this._cloneLayout(this.profile?.data?.touchLayout || DEFAULT_TOUCH_LAYOUT);

    // Independent per-finger touch identifiers
    this.joystickTouchId = null;
    this.lookTouchId = null;
    this.fireTouchId = null;
    this.fireLeftTouchId = null;

    this._joyCenterX = 0;
    this._joyCenterY = 0;
    this._joyMaxRadius = 46;
    this._lookLastX = 0;
    this._lookLastY = 0;
    this._fireLastX = 0;
    this._fireLastY = 0;
    this._dragKey = null;

    this.root = document.createElement('div');
    this.root.className = 'touch-controls';
    this.root.innerHTML = `
      <div class="touch-look-zone" data-el="lookZone"></div>

      <div class="touch-joystick touch-draggable" data-key="joystick" data-el="joystick">
        <div class="touch-joystick__ring"></div>
        <div class="touch-joystick__knob" data-el="knob"></div>
      </div>

      <button type="button" class="touch-btn touch-btn--fire touch-btn--fire-left touch-draggable" data-key="fireLeft" data-el="fireLeft">FIRE</button>
      <button type="button" class="touch-btn touch-btn--fire touch-draggable" data-key="fire" data-el="fire">FIRE</button>
      <button type="button" class="touch-btn touch-draggable" data-key="aim" data-el="aim">AIM</button>
      <button type="button" class="touch-btn touch-draggable" data-key="reload" data-el="reload">R</button>
      <button type="button" class="touch-btn touch-draggable is-lit" data-key="light" data-el="light">LIGHT</button>
      <button type="button" class="touch-btn touch-draggable" data-key="swap" data-el="swap">1/2/3</button>
      <button type="button" class="touch-btn touch-draggable" data-key="ping" data-el="ping">PING</button>
      <button type="button" class="touch-btn touch-draggable" data-key="grenade" data-el="grenade">💣</button>

      <div class="hud-editor-bar" data-el="editorBar">
        <div class="hud-editor-bar__title">HUD EDITOR · <span data-el="selLabel">FIRE</span></div>
        <label>Size <input type="range" min="0.6" max="1.6" step="0.05" data-el="sizeSlider" /></label>
        <label>Opacity <input type="range" min="0.3" max="1.0" step="0.05" data-el="opacitySlider" /></label>
        <div class="hud-editor-bar__btns">
          <button type="button" data-el="resetBtn">RESET</button>
          <button type="button" class="is-save" data-el="saveBtn">SAVE</button>
        </div>
      </div>

      <div class="rotate-overlay" data-el="rotateOverlay">
        <div class="rotate-overlay__card">
          <div class="rotate-overlay__icon">📱↻</div>
          <p>Rotate to Landscape</p>
        </div>
      </div>
    `;

    this.els = {
      lookZone: this.root.querySelector('[data-el="lookZone"]'),
      joystick: this.root.querySelector('[data-el="joystick"]'),
      knob: this.root.querySelector('[data-el="knob"]'),
      fireLeft: this.root.querySelector('[data-el="fireLeft"]'),
      fire: this.root.querySelector('[data-el="fire"]'),
      aim: this.root.querySelector('[data-el="aim"]'),
      reload: this.root.querySelector('[data-el="reload"]'),
      light: this.root.querySelector('[data-el="light"]'),
      swap: this.root.querySelector('[data-el="swap"]'),
      ping: this.root.querySelector('[data-el="ping"]'),
      grenade: this.root.querySelector('[data-el="grenade"]'),
      editorBar: this.root.querySelector('[data-el="editorBar"]'),
      selLabel: this.root.querySelector('[data-el="selLabel"]'),
      sizeSlider: this.root.querySelector('[data-el="sizeSlider"]'),
      opacitySlider: this.root.querySelector('[data-el="opacitySlider"]'),
      resetBtn: this.root.querySelector('[data-el="resetBtn"]'),
      saveBtn: this.root.querySelector('[data-el="saveBtn"]'),
      rotateOverlay: this.root.querySelector('[data-el="rotateOverlay"]'),
    };

    parent.appendChild(this.root);
    this._applyLayout();
    this._bindEvents();
    this._updateOrientation();
  }

  _cloneLayout(src) {
    const out = {};
    for (const k of CONTROL_KEYS) {
      out[k] = { ...DEFAULT_TOUCH_LAYOUT[k], ...(src?.[k] || {}) };
    }
    return out;
  }

  _applyLayout() {
    for (const key of CONTROL_KEYS) {
      const el = this.els[key];
      const cfg = this.layout[key];
      if (!el || !cfg) continue;
      el.style.left = `${cfg.x}%`;
      el.style.top = `${cfg.y}%`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.opacity = `${cfg.opacity}`;
      el.style.transform = `translate(-50%, -50%) scale(${cfg.scale})`;
      el.classList.toggle('is-selected', this.editing && this.selectedKey === key);
    }
    this._syncSliders();
  }

  _syncSliders() {
    const cfg = this.layout[this.selectedKey];
    if (!cfg) return;
    this.els.selLabel.textContent = this.selectedKey.toUpperCase();
    this.els.sizeSlider.value = `${cfg.scale}`;
    this.els.opacitySlider.value = `${cfg.opacity}`;
  }

  _updateFiringState() {
    const wasFiring = this.firing;
    this.firing = this.fireTouchId !== null || this.fireLeftTouchId !== null;
    if (this.firing && !wasFiring) {
      this.onFireStart?.();
    } else if (!this.firing && wasFiring) {
      this.onFireEnd?.();
    }
  }

  setFlashlightState(enabled) {
    this.els.light.classList.toggle('is-lit', !!enabled);
  }

  setAimState(enabled) {
    this.els.aim.classList.toggle('is-lit', !!enabled);
  }

  setActive(active) {
    this.active = active;
    this.root.classList.toggle('is-active', active || this.editing);
    if (!active || this.blocked) {
      this._releaseAllTouches();
    }
  }

  setBlocked(blocked) {
    this.blocked = blocked;
    this.root.classList.toggle('is-blocked', blocked);
    if (blocked) {
      this._releaseAllTouches();
    }
  }

  _releaseAllTouches() {
    this._resetJoystick();
    this.lookTouchId = null;
    this.fireTouchId = null;
    this.fireLeftTouchId = null;
    this.els.fire.classList.remove('is-pressed');
    this.els.fireLeft.classList.remove('is-pressed');
    this._updateFiringState();
  }

  openEditor() {
    this.editing = true;
    this.blocked = false;
    this._releaseAllTouches();
    this.root.classList.remove('is-blocked');
    this.root.classList.add('is-active', 'is-editing');
    this._applyLayout();
  }

  closeEditor(save = false) {
    if (save && this.profile) {
      this.profile.setTouchLayout(this._cloneLayout(this.layout));
    }
    this.editing = false;
    this._dragKey = null;
    this.root.classList.remove('is-editing');
    this.root.classList.toggle('is-active', this.active);
    this._applyLayout();
    this.onEditClose?.();
  }

  _resetJoystick() {
    this.joystickTouchId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.sprint = false;
    this.els.knob.style.transform = 'translate(-50%, -50%)';
    this.els.joystick.classList.remove('is-sprinting');
  }

  _updateOrientation = () => {
    const isPortrait = window.innerHeight > window.innerWidth;
    this.els.rotateOverlay.classList.toggle('is-visible', this.isMobile && isPortrait);
  };

  _isUiControl(target) {
    return !!target?.closest?.('button, .touch-btn, .touch-joystick, .hud-editor-bar, input');
  }

  _bindEvents() {
    window.addEventListener('resize', this._updateOrientation);
    window.addEventListener('orientationchange', this._updateOrientation);

    // Editor sliders & buttons
    this.els.sizeSlider.addEventListener('input', () => {
      this.layout[this.selectedKey].scale = parseFloat(this.els.sizeSlider.value);
      this._applyLayout();
    });
    this.els.opacitySlider.addEventListener('input', () => {
      this.layout[this.selectedKey].opacity = parseFloat(this.els.opacitySlider.value);
      this._applyLayout();
    });
    this.els.resetBtn.addEventListener('click', () => {
      this.layout = this._cloneLayout(DEFAULT_TOUCH_LAYOUT);
      if (this.profile) this.profile.resetTouchLayout();
      this._applyLayout();
    });
    this.els.saveBtn.addEventListener('click', () => {
      this.closeEditor(true);
    });

    // HUD Editor drag support (desktop mouse + touch)
    this._onEditPointerDown = (e) => {
      if (!this.editing) return;
      const key = e.currentTarget.dataset.key;
      if (!key) return;
      e.preventDefault();
      e.stopPropagation();
      this.selectedKey = key;
      this._dragKey = key;
      this._applyLayout();
    };
    this._onEditPointerMove = (e) => {
      if (!this.editing || !this._dragKey) return;
      e.preventDefault();
      const xPct = Math.max(5, Math.min(95, (e.clientX / window.innerWidth) * 100));
      const yPct = Math.max(8, Math.min(92, (e.clientY / window.innerHeight) * 100));
      this.layout[this._dragKey].x = Number(xPct.toFixed(1));
      this.layout[this._dragKey].y = Number(yPct.toFixed(1));
      this._applyLayout();
    };
    this._onEditPointerUp = () => {
      this._dragKey = null;
    };

    for (const key of CONTROL_KEYS) {
      this.els[key].addEventListener('pointerdown', this._onEditPointerDown);
    }
    window.addEventListener('pointermove', this._onEditPointerMove);
    window.addEventListener('pointerup', this._onEditPointerUp);

    // ---- BULLETPROOF BGMI MULTI-TOUCH DISPATCHER (bounding-box hit-testing) ----
    // Uses exact screen-space hit-testing with +8px fat-finger padding so 3-4
    // simultaneous fingers work reliably on Android Chrome & iOS Safari regardless
    // of event target quirks or sibling layering.
    const hitsEl = (el, x, y, pad = 8) => {
      const r = el.getBoundingClientRect();
      return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    };

    const isExternalUI = (target) =>
      !!target?.closest?.('#pause-btn, #fullscreen-btn, .pause-menu, .shop-modal, .game-over, .overlay, .hud-editor-bar');

    this._onTouchStart = (e) => {
      if (this.editing || this.blocked || !this.active) return;

      for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];
        if (isExternalUI(touch.target)) continue;

        const x = touch.clientX;
        const y = touch.clientY;
        this.onFirstGesture?.();

        // Check buttons first (with generous +10px touch forgiveness)
        if (hitsEl(this.els.fire, x, y, 10)) {
          e.preventDefault();
          if (this.fireTouchId === null) {
            this.fireTouchId = touch.identifier;
            this._fireLastX = x;
            this._fireLastY = y;
            this.els.fire.classList.add('is-pressed');
            this._updateFiringState();
          }
          continue;
        }

        if (hitsEl(this.els.fireLeft, x, y, 10)) {
          e.preventDefault();
          if (this.fireLeftTouchId === null) {
            this.fireLeftTouchId = touch.identifier;
            this.els.fireLeft.classList.add('is-pressed');
            this._updateFiringState();
          }
          continue;
        }

        if (hitsEl(this.els.reload, x, y, 8)) {
          e.preventDefault();
          this.els.reload.classList.add('is-pressed');
          this.onReload?.();
          continue;
        }

        if (hitsEl(this.els.light, x, y, 8)) {
          e.preventDefault();
          this.els.light.classList.add('is-pressed');
          this.onFlashlightToggle?.();
          continue;
        }

        if (hitsEl(this.els.swap, x, y, 8)) {
          e.preventDefault();
          this.els.swap.classList.add('is-pressed');
          this.onSwapWeapon?.();
          continue;
        }

        if (hitsEl(this.els.ping, x, y, 8)) {
          e.preventDefault();
          this.els.ping.classList.add('is-pressed');
          this.onPing?.();
          continue;
        }

        if (hitsEl(this.els.grenade, x, y, 8)) {
          e.preventDefault();
          this.els.grenade.classList.add('is-pressed');
          this.onGrenade?.();
          continue;
        }

        if (hitsEl(this.els.aim, x, y, 8)) {
          e.preventDefault();
          this.els.aim.classList.add('is-pressed');
          this.onAimToggle?.();
          continue;
        }

        if (hitsEl(this.els.joystick, x, y, 16)) {
          e.preventDefault();
          if (this.joystickTouchId === null) {
            const rect = this.els.joystick.getBoundingClientRect();
            this.joystickTouchId = touch.identifier;
            this._joyCenterX = rect.left + rect.width * 0.5;
            this._joyCenterY = rect.top + rect.height * 0.5;
            this._updateJoystick(x, y);
          }
          continue;
        }

        // Anywhere else on screen claims free camera look (BGMI style!)
        if (this.lookTouchId === null) {
          e.preventDefault();
          this.lookTouchId = touch.identifier;
          this._lookLastX = x;
          this._lookLastY = y;
        }
      }
    };

    // Global touchmove — moves joystick, free look, AND aim-on-fire simultaneously!
    this._onTouchMove = (e) => {
      if (this.editing || this.blocked || !this.active) return;
      let handled = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];
        if (touch.identifier === this.joystickTouchId) {
          this._updateJoystick(touch.clientX, touch.clientY);
          handled = true;
        } else if (touch.identifier === this.lookTouchId) {
          const dx = touch.clientX - this._lookLastX;
          const dy = touch.clientY - this._lookLastY;
          this._lookLastX = touch.clientX;
          this._lookLastY = touch.clientY;
          this.onLook?.(dx, dy);
          handled = true;
        } else if (touch.identifier === this.fireTouchId) {
          // BGMI pro control: dragging while holding the right FIRE button aims smoothly!
          const dx = touch.clientX - this._fireLastX;
          const dy = touch.clientY - this._fireLastY;
          this._fireLastX = touch.clientX;
          this._fireLastY = touch.clientY;
          this.onLook?.(dx, dy);
          handled = true;
        }
      }
      if (handled) e.preventDefault();
    };

    // Global touchend / touchcancel — lifts ONLY the matching finger
    this._onTouchEnd = (e) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];
        if (touch.identifier === this.joystickTouchId) {
          this._resetJoystick();
        }
        if (touch.identifier === this.lookTouchId) {
          this.lookTouchId = null;
        }
        if (touch.identifier === this.fireTouchId) {
          this.fireTouchId = null;
          this.els.fire.classList.remove('is-pressed');
          this._updateFiringState();
        }
        if (touch.identifier === this.fireLeftTouchId) {
          this.fireLeftTouchId = null;
          this.els.fireLeft.classList.remove('is-pressed');
          this._updateFiringState();
        }
      }
      if (e.touches.length === 0) {
        this.els.reload.classList.remove('is-pressed');
        this.els.light.classList.remove('is-pressed');
        this.els.swap.classList.remove('is-pressed');
        this.els.ping.classList.remove('is-pressed');
        this.els.grenade.classList.remove('is-pressed');
        this.els.aim.classList.remove('is-pressed');
      }
    };

    window.addEventListener('touchstart', this._onTouchStart, { passive: false, capture: true });
    window.addEventListener('touchmove', this._onTouchMove, { passive: false, capture: true });
    window.addEventListener('touchend', this._onTouchEnd, { passive: false, capture: true });
    window.addEventListener('touchcancel', this._onTouchEnd, { passive: false, capture: true });

    // Desktop-only mousedown fallback for HUD-editor / non-touch testing
    const bindMouseFallback = (el, handler) => {
      const onMouseDown = (e) => {
        if (this.editing || this.blocked || this.isMobile) return;
        e.preventDefault();
        e.stopPropagation();
        handler?.();
      };
      el.addEventListener('mousedown', onMouseDown);
      return () => el.removeEventListener('mousedown', onMouseDown);
    };

    this._btnCleanups = [
      bindMouseFallback(this.els.reload, () => this.onReload?.()),
      bindMouseFallback(this.els.light, () => this.onFlashlightToggle?.()),
      bindMouseFallback(this.els.swap, () => this.onSwapWeapon?.()),
      bindMouseFallback(this.els.ping, () => this.onPing?.()),
      bindMouseFallback(this.els.grenade, () => this.onGrenade?.()),
      bindMouseFallback(this.els.aim, () => this.onAimToggle?.()),
    ];
  }

  _updateJoystick(clientX, clientY) {
    let dx = clientX - this._joyCenterX;
    let dy = clientY - this._joyCenterY;
    const dist = Math.hypot(dx, dy);
    const maxR = this._joyMaxRadius;

    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    const normDist = Math.min(1, dist / maxR);
    this.moveX = dx / maxR;
    this.moveY = -dy / maxR;
    this.sprint = normDist > 0.78;

    this.els.knob.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
    this.els.joystick.classList.toggle('is-sprinting', this.sprint);
  }

  update() {
    if (this.active && !this.editing && !this.blocked && this.firing) {
      this.onFireTick?.();
    }
  }

  dispose() {
    window.removeEventListener('resize', this._updateOrientation);
    window.removeEventListener('orientationchange', this._updateOrientation);
    for (const key of CONTROL_KEYS) {
      this.els[key].removeEventListener('pointerdown', this._onEditPointerDown);
    }
    window.removeEventListener('pointermove', this._onEditPointerMove);
    window.removeEventListener('pointerup', this._onEditPointerUp);
    window.removeEventListener('touchstart', this._onTouchStart, { capture: true });
    window.removeEventListener('touchmove', this._onTouchMove, { capture: true });
    window.removeEventListener('touchend', this._onTouchEnd, { capture: true });
    window.removeEventListener('touchcancel', this._onTouchEnd, { capture: true });
    this._btnCleanups.forEach((fn) => fn());
    this.root.remove();
  }
}
