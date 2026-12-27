/**
 * Minimal first-person shooter HUD:
 *  - Dynamic center crosshair (flashes red on hit / bright burst on headshot or kill)
 *  - Health bar & red screen damage flash
 *  - Ammo counter & active weapon name (e.g. PISTOL  12 / 60)
 *  - Current Wave & Zombies Remaining (with intermission countdown)
 *  - Game Over / Restart screen
 */
export class GameHUD {
  constructor(parent = document.body, options = {}) {
    this.onRestart = options.onRestart ?? null;

    this.root = document.createElement('div');
    this.root.className = 'game-hud';
    this.root.innerHTML = `
      <div class="damage-vignette" data-el="damage"></div>

      <div class="compass" data-el="compass" aria-hidden="true">
        <div class="compass__heading" data-el="heading">N</div>
        <div class="compass__markers" data-el="compassMarkers"></div>
      </div>

      <div class="hud-wave" data-el="waveBox">
        <div class="hud-wave__num" data-el="wave">WAVE 1</div>
        <div class="hud-wave__sub" data-el="remaining">5 ZOMBIES</div>
      </div>

      <div class="boss-bar" data-el="bossBar">
        <div class="boss-bar__label" data-el="bossName">BRUTE BOSS</div>
        <div class="boss-bar__track">
          <div class="boss-bar__fill" data-el="bossFill"></div>
        </div>
      </div>

      <div class="buff-bar" data-el="buffBar"></div>
      <div class="kill-feed" data-el="killFeed"></div>
      <div class="dmg-numbers" data-el="dmgNumbers"></div>
      <div class="dmg-arc" data-el="dmgArc"></div>

      <div class="reticle" data-el="reticle" aria-hidden="true">
        <span></span><span></span><span></span><span></span>
        <i class="reticle__dot"></i>
      </div>

      <div class="downed-banner" data-el="downedBanner">
        <div class="downed-banner__title">DOWNED</div>
        <div class="downed-banner__sub" data-el="downedTimer">WAITING FOR REVIVE: 30s</div>
      </div>

      <div class="revive-prompt" data-el="revivePrompt">
        <div class="revive-prompt__label" data-el="reviveLabel">Hold E to Revive Teammate</div>
        <div class="revive-prompt__track">
          <div class="revive-prompt__fill" data-el="reviveFill"></div>
        </div>
        <button type="button" class="revive-btn" data-el="reviveBtn">HOLD TO REVIVE</button>
      </div>

      <div class="blood-moon-banner" data-el="bloodBanner">BLOOD MOON RISING</div>

      <div class="quick-chat" data-el="quickChat">
        <button type="button" class="quick-chat__toggle" data-el="chatToggle" title="Quick Callout (T)">💬</button>
        <div class="quick-chat__menu" data-el="chatMenu">
          <button type="button" data-callout="NEED AMMO">NEED AMMO</button>
          <button type="button" data-callout="COVER ME">COVER ME</button>
          <button type="button" data-callout="FOLLOW ME">FOLLOW ME</button>
          <button type="button" data-callout="BOSS HERE">BOSS HERE</button>
        </div>
      </div>

      <div class="pickup-toast" data-el="toast"></div>

      <div class="hud-bottom">
        <div class="hud-health">
          <div class="hud-health__label">
            <span>HP</span>
            <span data-el="hpText">100</span>
          </div>
          <div class="hud-health__track">
            <div class="hud-health__fill" data-el="hpFill" style="width: 100%"></div>
          </div>
        </div>

        <div class="hud-right-group">
          <div class="hud-grenades" data-el="grenades">💣 2</div>
          <div class="hud-ammo">
            <div class="hud-ammo__weapon" data-el="weapon">PISTOL</div>
            <div class="hud-ammo__count">
              <span data-el="mag">12</span><small> / </small><span data-el="reserve">60</span>
            </div>
          </div>
        </div>
      </div>

      <div class="game-over" data-el="gameOver">
        <div class="game-over__card">
          <h2 data-el="gameOverTitle">YOU DIED</h2>
          <p data-el="summary">Reached Wave 1 · 0 Kills</p>
          <div class="scoreboard" data-el="scoreboard"></div>
          <button type="button" data-el="restart">RESTART</button>
        </div>
      </div>
    `;

    this.els = {
      damage: this.root.querySelector('[data-el="damage"]'),
      wave: this.root.querySelector('[data-el="wave"]'),
      remaining: this.root.querySelector('[data-el="remaining"]'),
      bossBar: this.root.querySelector('[data-el="bossBar"]'),
      bossName: this.root.querySelector('[data-el="bossName"]'),
      bossFill: this.root.querySelector('[data-el="bossFill"]'),
      reticle: this.root.querySelector('[data-el="reticle"]'),
      hpText: this.root.querySelector('[data-el="hpText"]'),
      hpFill: this.root.querySelector('[data-el="hpFill"]'),
      weapon: this.root.querySelector('[data-el="weapon"]'),
      mag: this.root.querySelector('[data-el="mag"]'),
      reserve: this.root.querySelector('[data-el="reserve"]'),
      gameOver: this.root.querySelector('[data-el="gameOver"]'),
      gameOverTitle: this.root.querySelector('[data-el="gameOverTitle"]'),
      summary: this.root.querySelector('[data-el="summary"]'),
      restart: this.root.querySelector('[data-el="restart"]'),
      downedBanner: this.root.querySelector('[data-el="downedBanner"]'),
      downedTimer: this.root.querySelector('[data-el="downedTimer"]'),
      revivePrompt: this.root.querySelector('[data-el="revivePrompt"]'),
      reviveLabel: this.root.querySelector('[data-el="reviveLabel"]'),
      reviveFill: this.root.querySelector('[data-el="reviveFill"]'),
      reviveBtn: this.root.querySelector('[data-el="reviveBtn"]'),
      toast: this.root.querySelector('[data-el="toast"]'),
      grenades: this.root.querySelector('[data-el="grenades"]'),
      heading: this.root.querySelector('[data-el="heading"]'),
      compassMarkers: this.root.querySelector('[data-el="compassMarkers"]'),
      buffBar: this.root.querySelector('[data-el="buffBar"]'),
      killFeed: this.root.querySelector('[data-el="killFeed"]'),
      dmgNumbers: this.root.querySelector('[data-el="dmgNumbers"]'),
      dmgArc: this.root.querySelector('[data-el="dmgArc"]'),
      scoreboard: this.root.querySelector('[data-el="scoreboard"]'),
      bloodBanner: this.root.querySelector('[data-el="bloodBanner"]'),
      quickChat: this.root.querySelector('[data-el="quickChat"]'),
      chatToggle: this.root.querySelector('[data-el="chatToggle"]'),
      chatMenu: this.root.querySelector('[data-el="chatMenu"]'),
    };

    this.onCallout = options.onCallout ?? null;
    this.toastTimer = 0;
    this.arcTimer = 0;
    this.bloodTimer = 0;

    this.els.chatToggle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleQuickChat();
    });
    this.els.chatMenu.querySelectorAll('[data-callout]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onCallout?.(btn.dataset.callout);
        this.els.chatMenu.classList.remove('is-open');
      });
    });

    this.onReviveHoldChange = options.onReviveHoldChange ?? null;
    this.hitTimer = 0;
    this.damageAlpha = 0;

    // Multi-touch safe HOLD TO REVIVE button
    const startReviveHold = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.els.reviveBtn.classList.add('is-pressed');
      this.onReviveHoldChange?.(true);
    };
    const endReviveHold = (e) => {
      e.stopPropagation();
      this.els.reviveBtn.classList.remove('is-pressed');
      this.onReviveHoldChange?.(false);
    };
    this.els.reviveBtn.addEventListener('touchstart', startReviveHold, { passive: false });
    this.els.reviveBtn.addEventListener('touchend', endReviveHold, { passive: false });
    this.els.reviveBtn.addEventListener('touchcancel', endReviveHold, { passive: false });
    this.els.reviveBtn.addEventListener('mousedown', startReviveHold);
    window.addEventListener('mouseup', () => {
      this.els.reviveBtn.classList.remove('is-pressed');
      this.onReviveHoldChange?.(false);
    });

    this.els.restart.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onRestart?.();
    });

    parent.appendChild(this.root);
  }

  setHealth(hp, maxHp = 100) {
    const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    this.els.hpText.textContent = Math.max(0, Math.ceil(hp)).toString();
    this.els.hpFill.style.width = `${pct}%`;
    this.els.hpFill.classList.toggle('is-low', pct <= 35);
  }

  setAmmo({ weaponName, mag, reserve, reloading }) {
    this.els.weapon.textContent = reloading ? `${weaponName} · RELOADING` : weaponName;
    this.els.mag.textContent = mag.toString();
    this.els.reserve.textContent = reserve.toString();
  }

  setBossHealth(boss) {
    this.els.bossBar.classList.toggle('is-visible', !!boss);
    if (boss) {
      this.els.bossName.textContent = boss.name || 'BRUTE BOSS';
      const pct = Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100));
      this.els.bossFill.style.width = `${pct}%`;
    }
  }

  updateCompass(playerPos, playerYaw, markers = []) {
    // Convert Three.js yaw to compass cardinal direction
    const dirs = ['N', 'NW', 'W', 'SW', 'S', 'SE', 'E', 'NE'];
    const norm = (((playerYaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const idx = Math.round((norm / (Math.PI * 2)) * 8) % 8;
    this.els.heading.textContent = dirs[idx];

    const forwardX = -Math.sin(playerYaw);
    const forwardZ = -Math.cos(playerYaw);
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);

    let html = '';
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const dx = m.x - playerPos.x;
      const dz = m.z - playerPos.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len;
      const nz = dz / len;
      const fwdDot = nx * forwardX + nz * forwardZ;
      if (fwdDot < -0.15) continue;
      const rightDot = nx * rightX + nz * rightZ;
      const leftPct = Math.max(6, Math.min(94, 50 + rightDot * 44));
      html += `<i class="compass__dot is-${m.kind}" style="left:${leftPct.toFixed(1)}%">${m.symbol || ''}</i>`;
    }
    this.els.compassMarkers.innerHTML = html;
  }

  setGrenades(count) {
    this.els.grenades.textContent = `💣 ${Math.max(0, count)}`;
  }

  setWave({ wave, remaining, intermission }) {
    this.els.wave.textContent = `WAVE ${wave}`;
    if (intermission > 0) {
      this.els.remaining.textContent = `NEXT WAVE IN ${intermission}s`;
    } else {
      this.els.remaining.textContent = `${remaining} ${remaining === 1 ? 'ZOMBIE' : 'ZOMBIES'}`;
    }
  }

  triggerHitMarker(headshot = false, killed = false) {
    this.hitTimer = killed ? 0.24 : 0.16;
    this.els.reticle.classList.add('is-hit');
    this.els.reticle.classList.toggle('is-kill', headshot || killed);
  }

  triggerDamageFlash(amount = 0.72) {
    this.damageAlpha = Math.min(0.9, Math.max(this.damageAlpha, amount));
    this.els.damage.style.opacity = this.damageAlpha.toFixed(3);
  }

  setDowned(isDowned, secondsLeft = 30) {
    this.els.downedBanner.classList.toggle('is-visible', isDowned);
    if (isDowned) {
      this.els.downedTimer.textContent = `WAITING FOR REVIVE: ${Math.max(0, Math.ceil(secondsLeft))}s`;
    }
  }

  setRevivePrompt(visible, playerName = '', progress = 0, isTouch = false) {
    this.els.revivePrompt.classList.toggle('is-visible', visible);
    if (visible) {
      this.els.reviveLabel.textContent = isTouch
        ? `Revive ${playerName}`
        : `Hold E to Revive ${playerName}`;
      this.els.reviveFill.style.width = `${Math.max(0, Math.min(100, progress * 100))}%`;
      this.els.reviveBtn.style.display = isTouch ? 'inline-block' : 'none';
    } else {
      this.els.reviveFill.style.width = '0%';
      this.els.reviveBtn.classList.remove('is-pressed');
    }
  }

  showToast(text, tone = 'ammo') {
    this.toastTimer = 1.8;
    this.els.toast.textContent = text;
    this.els.toast.className = `pickup-toast is-visible is-${tone}`;
  }

  spawnDamageNumber(screenX, screenY, dmg, isCrit = false) {
    const el = document.createElement('div');
    el.className = `dmg-pop ${isCrit ? 'is-crit' : ''}`;
    el.textContent = isCrit ? `-${Math.round(dmg)} CRIT` : `-${Math.round(dmg)}`;
    el.style.left = `${screenX.toFixed(0)}px`;
    el.style.top = `${screenY.toFixed(0)}px`;
    this.els.dmgNumbers.appendChild(el);
    window.setTimeout(() => el.remove(), 680);
  }

  showDamageDirection(angleRad) {
    this.arcTimer = 0.52;
    this.els.dmgArc.style.transform = `translate(-50%, -50%) rotate(${angleRad.toFixed(3)}rad)`;
    this.els.dmgArc.style.opacity = '1';
  }

  setAdsCrosshair(isAds, hasRedDot = false) {
    this.els.reticle.classList.toggle('is-ads', !!isAds);
    this.els.reticle.classList.toggle('is-red-dot', !!isAds && !!hasRedDot);
  }

  showBloodMoonBanner() {
    this.bloodTimer = 3.8;
    this.els.bloodBanner.classList.add('is-visible');
  }

  toggleQuickChat() {
    this.els.chatMenu.classList.toggle('is-open');
  }

  pushKillFeed(text, tone = 'info') {
    const item = document.createElement('div');
    item.className = `kill-feed__item is-${tone}`;
    item.textContent = text;
    this.els.killFeed.prepend(item);
    while (this.els.killFeed.children.length > 4) {
      this.els.killFeed.lastChild.remove();
    }
    window.setTimeout(() => item.remove(), 4200);
  }

  setBuffs({ instaKill = 0, doubleCoins = 0 }) {
    let html = '';
    if (instaKill > 0) {
      html += `<span class="buff-badge is-insta">☠ INSTA-KILL ${Math.ceil(instaKill)}s</span>`;
    }
    if (doubleCoins > 0) {
      html += `<span class="buff-badge is-coins">● 2× COINS ${Math.ceil(doubleCoins)}s</span>`;
    }
    this.els.buffBar.innerHTML = html;
  }

  showGameOver(wave, kills, title = 'YOU DIED', rows = null) {
    this.els.gameOverTitle.textContent = title;
    this.els.summary.textContent = `Reached Wave ${wave} · ${kills} ${kills === 1 ? 'Kill' : 'Kills'}`;
    if (Array.isArray(rows) && rows.length > 0) {
      this.els.scoreboard.innerHTML = `
        <table>
          <thead><tr><th>PLAYER</th><th>KILLS</th><th>HS</th><th>REV</th></tr></thead>
          <tbody>
            ${rows
              .map(
                (r) =>
                  `<tr><td>${r.name}</td><td>${r.kills}</td><td>${r.headshots}</td><td>${r.revives}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      `;
    } else {
      this.els.scoreboard.innerHTML = '';
    }
    this.els.gameOver.classList.add('is-visible');
  }

  hideGameOver() {
    this.els.gameOver.classList.remove('is-visible');
  }

  update(dt) {
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) {
        this.els.reticle.classList.remove('is-hit', 'is-kill');
      }
    }

    if (this.damageAlpha > 0.002) {
      this.damageAlpha *= Math.exp(-dt * 3.8);
      this.els.damage.style.opacity = this.damageAlpha.toFixed(3);
    } else if (this.damageAlpha !== 0) {
      this.damageAlpha = 0;
      this.els.damage.style.opacity = '0';
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.els.toast.classList.remove('is-visible');
      }
    }

    if (this.arcTimer > 0) {
      this.arcTimer -= dt;
      this.els.dmgArc.style.opacity = Math.max(0, this.arcTimer / 0.52).toFixed(2);
    }

    if (this.bloodTimer > 0) {
      this.bloodTimer -= dt;
      if (this.bloodTimer <= 0) {
        this.els.bloodBanner.classList.remove('is-visible');
      }
    }
  }

  dispose() {
    this.root.remove();
  }
}
