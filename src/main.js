import './style.css';
import * as THREE from 'three';
import GUI from 'lil-gui';

import { MemoryManager } from './core/MemoryManager.js';
import { PerfHUD } from './core/PerfHUD.js';
import { getDeviceProfile } from './core/DeviceProfile.js';
import { PlayerProfile, GRAPHICS_PRESETS } from './core/PlayerProfile.js';
import { FirstPersonController } from './player/FirstPersonController.js';
import { TouchControls } from './player/TouchControls.js';
import { ZoneManager } from './world/ZoneManager.js';
import { PickupManager } from './world/PickupManager.js';
import { PingManager } from './world/PingManager.js';
import { HorrorPostFX } from './fx/HorrorPostFX.js';
import { HorrorAudio } from './audio/HorrorAudio.js';
import { WeaponSystem } from './combat/WeaponSystem.js';
import { GrenadeManager } from './combat/GrenadeManager.js';
import { ZombieManager } from './entities/ZombieManager.js';
import { GameHUD } from './ui/GameHUD.js';
import { ShopUI } from './ui/ShopUI.js';
import { LobbyUI } from './ui/LobbyUI.js';
import { NetworkManager } from './net/NetworkManager.js';
import { RemotePlayerManager } from './net/RemotePlayerManager.js';

const profile = getDeviceProfile();
const playerProfile = new PlayerProfile({
  defaultQuality: profile.isMobile ? 'medium' : 'high',
});
let activeQualityKey = playerProfile.graphicsQuality;
let activePreset = GRAPHICS_PRESETS[activeQualityKey] || GRAPHICS_PRESETS.high;
const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;
const MAX_PLAYER_HP = 100;

const params = {
  fogDensity: 0.036,
  flashlightIntensity: 7.5,
  windSpeed: 1.2,
  vignette: 0.68,
  cloudSpeed: 1.0,
  groundFogOpacity: 0.24,
  masterVolume: 0.65,
  triggerLightning: () => {
    audio.unlock();
    zones.triggerLightning();
  },
  triggerScare: () => {
    audio.unlock();
    postFX.triggerScareChromatic(1.4);
    audio.playScareSting(1.0);
  },
  openShop: () => openArmory(),
  customizeHud: () => openHudEditor(),
  spawnBossTest: () => {
    zombies.spawnBoss(player.position, network.playerCount);
    gameHud.showToast('BRUTE SPAWNED', 'med');
  },
};

const app = document.querySelector('#app');
app.innerHTML = `
  <div class="overlay" id="lock-overlay">
    <div class="overlay__card">
      <h1>RAXESARU</h1>
      <div class="best-wave-pill" id="best-wave-pill">BEST WAVE ${playerProfile.bestWave} · ${playerProfile.totalKills} KILLS</div>
      <p>${profile.isTouchDevice ? 'Tap PLAY to enter' : 'Click PLAY to enter'}</p>
      <div class="overlay__actions">
        <button type="button" class="overlay__btn overlay__btn--primary" id="play-btn">PLAY</button>
        <button type="button" class="overlay__btn" id="coop-btn">MULTIPLAYER</button>
        <button type="button" class="overlay__btn" id="armory-btn">ARMORY / SHOP</button>
        ${
          profile.isTouchDevice
            ? '<button type="button" class="overlay__btn" id="hud-edit-btn">CUSTOMIZE HUD</button>'
            : ''
        }
      </div>
      <div class="overlay__controls">
        ${
          profile.isTouchDevice
            ? `<span>Left Stick Move</span><span>Outer Edge Sprint</span><span>Right Drag Look</span><span>Buttons Fire / Reload</span>`
            : `<span><kbd>WASD</kbd> Move</span>
               <span><kbd>Shift</kbd> Sprint</span>
               <span><kbd>LMB</kbd> Fire</span>
               <span><kbd>1/2</kbd> Weapon</span>
               <span><kbd>R</kbd> Reload</span>
               <span><kbd>F</kbd> Light</span>
               <span><kbd>Esc</kbd> Pause</span>`
        }
      </div>
    </div>
  </div>

  <div class="pause-menu" id="pause-menu">
    <div class="pause-menu__card">
      <h2>PAUSED</h2>
      <div class="pause-graphics">
        <div class="pause-graphics__label">GRAPHICS</div>
        <div class="pause-graphics__seg" id="graphics-selector">
          <button type="button" data-q="low">LOW</button>
          <button type="button" data-q="medium">MED</button>
          <button type="button" data-q="high">HIGH</button>
          <button type="button" data-q="ultra">ULTRA</button>
        </div>
      </div>
      <div class="pause-menu__actions">
        <button type="button" class="overlay__btn overlay__btn--primary" id="resume-btn">RESUME</button>
        <button type="button" class="overlay__btn" id="pause-armory-btn">ARMORY / SHOP</button>
        <button type="button" class="overlay__btn" id="pause-hud-btn">CUSTOMIZE HUD</button>
        <button type="button" class="overlay__btn" id="pause-restart-btn">RESTART</button>
      </div>
    </div>
  </div>

  <button type="button" class="pause-btn" id="pause-btn" title="Pause">⏸</button>
  <div class="net-status" id="net-status"></div>
  <div class="coins-badge" id="coins-badge">● ${playerProfile.coins}</div>
  ${
    !profile.isIOS && document.fullscreenEnabled
      ? '<button type="button" class="fullscreen-btn" id="fullscreen-btn" title="Toggle Fullscreen">⛶</button>'
      : ''
  }
`;

const lockOverlay = document.querySelector('#lock-overlay');
const pauseMenu = document.querySelector('#pause-menu');
const pauseBtn = document.querySelector('#pause-btn');
const playBtn = document.querySelector('#play-btn');
const coopBtn = document.querySelector('#coop-btn');
const armoryBtn = document.querySelector('#armory-btn');
const hudEditBtn = document.querySelector('#hud-edit-btn');
const resumeBtn = document.querySelector('#resume-btn');
const pauseArmoryBtn = document.querySelector('#pause-armory-btn');
const pauseHudBtn = document.querySelector('#pause-hud-btn');
const pauseRestartBtn = document.querySelector('#pause-restart-btn');
const coinsBadge = document.querySelector('#coins-badge');
const netStatus = document.querySelector('#net-status');
const graphicsBtns = [...document.querySelectorAll('#graphics-selector [data-q]')];

playerProfile.subscribe((data) => {
  coinsBadge.textContent = `● ${data.coins}`;
});
const fullscreenBtn = document.querySelector('#fullscreen-btn');
if (fullscreenBtn) {
  fullscreenBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });
}

// Memory tracking for clean disposal
const memory = new MemoryManager();

// Renderer setup
const renderer = new THREE.WebGLRenderer({
  antialias: false, // Post-FX composer handles final output
  powerPreference: 'high-performance',
});
const getEffectiveDpr = (preset) =>
  Math.min(window.devicePixelRatio || 1, preset.dpr);

const pixelRatio = getEffectiveDpr(activePreset);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = activePreset.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = false; // Keep accurate totals across EffectComposer passes
app.appendChild(renderer.domElement);

// Scene & Camera (camera added to scene so attached WeaponSystem viewmodel renders!)
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  140
);
camera.position.set(1.6, 1.68, 2.2);
camera.lookAt(0, 1.65, -14);
scene.add(camera);

// Player state
let playerHp = MAX_PLAYER_HP;
let isGameOver = false;
let hasStarted = false;
let isPaused = false;
let isDowned = false;
let bleedTimer = 30;
let reviveProgress = 0;
let reviveTarget = null;
let isHoldingReviveKey = false;
let isHoldingReviveBtn = false;
let grenadeCount = 2;
let instaKillTimer = 0;
let doubleCoinsTimer = 0;
let isBloodMoon = false;
let matchKills = 0;
let matchHeadshots = 0;
let matchRevives = 0;
const MAX_GRENADES = 3;
const REVIVE_DURATION = 3.5;

const _projVec = new THREE.Vector3();
function spawnWorldDamageNumber(worldPos, dmg, isCrit) {
  _projVec.copy(worldPos).project(camera);
  if (_projVec.z > 1) return;
  const sx = (_projVec.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-_projVec.y * 0.5 + 0.5) * window.innerHeight;
  gameHud.spawnDamageNumber(sx, sy, dmg, isCrit);
}

function activatePowerUp(kind, broadcast = false) {
  if (kind === 'instakill') {
    instaKillTimer = 15.0;
    gameHud.pushKillFeed('INSTA-KILL ACTIVATED (15s)', 'buff');
    gameHud.showToast('INSTA-KILL!', 'med');
  } else if (kind === 'double_coins') {
    doubleCoinsTimer = 20.0;
    gameHud.pushKillFeed('DOUBLE COINS ACTIVATED (20s)', 'buff');
    gameHud.showToast('2× COINS!', 'ammo');
  } else if (kind === 'max_ammo') {
    weapons.refillAllWeapons();
    grenadeCount = Math.min(MAX_GRENADES, grenadeCount + 1);
    gameHud.setGrenades(grenadeCount);
    gameHud.pushKillFeed('MAX AMMO REFILL', 'buff');
    gameHud.showToast('MAX AMMO +1 💣', 'ammo');
  }
  audio.playPickup('medkit');
  if (broadcast && network.isActive) {
    network.sendPowerUp(kind);
  }
}

function maybeDropPowerUp(type, pos) {
  if (!pos || network.isClient) return;
  const isBoss = type === 'brute';
  if (!isBoss && Math.random() > 0.12) return;
  const kinds = ['instakill', 'double_coins', 'max_ammo'];
  const pick = kinds[Math.floor(Math.random() * kinds.length)];
  pickups.spawnPowerUp(pick, pos.x, pos.y ?? 0, pos.z);
}

function addRewardCoins(base) {
  const bloodBonus = isBloodMoon ? 1.25 : 1.0;
  const amount = Math.round(base * bloodBonus * (doubleCoinsTimer > 0 ? 2 : 1));
  playerProfile.addCoins(amount);
  return amount;
}

function sendQuickCallout(text) {
  const msg = `${network.localName || 'Survivor'}: ${text}`;
  gameHud.pushKillFeed(msg, 'info');
  audio.playRadioBeep();
  if (network.isActive) {
    network.sendKillFeed(msg, 'info');
  }
}

// Procedural Web Audio API engine (unlocked on first Pointer Lock click)
const audio = new HorrorAudio({ masterVolume: params.masterVolume });

// World & Zone Manager (160x160m open world, 3 houses, grass, sky, fog)
const zones = new ZoneManager(scene, {
  outdoorFogDensity: params.fogDensity,
  indoorFogDensity: 0.085,
  shadowSize: activePreset.shadowSize,
  grassScale: activePreset.grassScale,
  groundFogEnabled: activePreset.groundFog,
  onLightning: () => {
    audio.scheduleThunder(1.0, 2.0);
  },
  onZoneChange: (zone) => {
    audio.setZone(zone);
    if (zone === 'indoor') {
      postFX.triggerScareChromatic(0.5);
    }
  },
});

// Shooter GameHUD
const gameHud = new GameHUD(document.body, {
  onRestart: () => restartGame(),
  onReviveHoldChange: (holding) => {
    isHoldingReviveBtn = holding;
  },
  onCallout: (text) => {
    sendQuickCallout(text);
  },
});

// First-person controller with collision against merged walls, fence, trees & rocks
const player = new FirstPersonController(camera, scene, renderer.domElement, {
  eyeHeight: 1.68,
  bounds: 77,
  shadowSize: activePreset.shadowSize,
  isTouchDevice: profile.isTouchDevice,
  flashlightIntensity: params.flashlightIntensity,
  collisionFn: (x, z, r) => zones.collides(x, z, r),
  onFootstep: (isSprinting) => {
    if (!isGameOver) {
      audio.playFootstep(zones.currentZone, isSprinting);
    }
  },
  onLockChange: (locked) => {
    if (isGameOver) return;
    if (locked) {
      hasStarted = true;
      isPaused = false;
      lockOverlay.classList.add('is-hidden');
      touchControls?.setActive(true);
      syncPausedAndTouchState();
    } else if (hasStarted && !isPaused && !shop.isOpen && !touchControls?.editing) {
      // Desktop Esc exits pointer lock externally -> transition cleanly to paused
      isPaused = true;
      syncPausedAndTouchState();
    }
  },
  onFlashlightToggle: (enabled) => {
    touchControls?.setFlashlightState(enabled);
  },
});

// Wave-based zombie manager (plain serializable `zombies` array for Phase 4 multiplayer)
// In-house Ammo & Medkit pickups spawned every new wave
const pickups = new PickupManager(scene, zones.map.houses, zones.getTerrainHeight);
let lastPickupWave = 0;
pickups.spawnForWave(1);
lastPickupWave = 1;
memory.trackDisposable(pickups);

// Frag Grenade physics & AoE manager
const grenades = new GrenadeManager(scene, {
  getTerrainHeight: zones.getTerrainHeight,
  collidesFn: (x, z, r) => zones.collides(x, z, r),
  onExplodeFX: () => {
    audio.playExplosion();
    player.applyRecoil(0.032, 0.028);
    postFX.triggerScareChromatic(0.85);
  },
  onDetonate: (pos, radius, throwerId) => {
    if (network.isClient) return;
    const kills = zombies.applyExplosion(pos, radius);
    for (const k of kills) {
      if (k.type === 'brute') {
        if (!isDowned && playerHp > 0) playerProfile.addCoins(250);
        gameHud.showToast('+250 BOSS KILL', 'ammo');
        if (network.isHost) network.broadcastBossKill(250);
      } else {
        const reward = k.type === 'runner' ? 25 : 15;
        if (throwerId === 'local' || throwerId === network.localId) {
          playerProfile.addCoins(reward);
        } else if (network.isHost) {
          network.broadcastKill(throwerId, false, reward);
        }
      }
    }
  },
});
memory.trackDisposable(grenades);

function throwLocalGrenade() {
  if (!hasStarted || isGameOver || isDowned || isPaused || shop.isOpen || lobby.isOpen) return;
  if (grenadeCount <= 0) return;

  grenadeCount -= 1;
  gameHud.setGrenades(grenadeCount);

  const origin = new THREE.Vector3();
  const dir = new THREE.Vector3();
  camera.getWorldPosition(origin);
  camera.getWorldDirection(dir);

  const sx = origin.x + dir.x * 0.65;
  const sy = origin.y + dir.y * 0.35 - 0.1;
  const sz = origin.z + dir.z * 0.65;
  const vx = dir.x * 16.5;
  const vy = dir.y * 16.5 + 4.8;
  const vz = dir.z * 16.5;

  audio.unlock();
  audio.playGrenadeThrow();
  grenades.throwGrenade(sx, sy, sz, vx, vy, vz, network.localId, true);

  if (network.isActive) {
    network.sendGrenadeThrow({ x: sx, y: sy, z: sz, vx, vy, vz });
  }
}

// Co-op Tactical Ping Manager (3D glowing beacons)
const pings = new PingManager(scene);
memory.trackDisposable(pings);

function triggerLocalPing() {
  if (!hasStarted || isGameOver || isPaused || shop.isOpen || lobby.isOpen) return;
  const origin = new THREE.Vector3();
  const dir = new THREE.Vector3();
  camera.getWorldPosition(origin);
  camera.getWorldDirection(dir);

  // Determine ping point (check nearest zombie/boss, pickup, or ground/18m ahead)
  let kind = 'regroup';
  let bestDist = 28;
  let pt = origin.clone().addScaledVector(dir, 14);
  pt.y = zones.getTerrainHeight(pt.x, pt.z);

  // Check if aiming near a zombie/boss
  for (const z of zombies.zombies) {
    if (z.state === 'dead') continue;
    const toZ = new THREE.Vector3(z.x - origin.x, z.y + 1.2 - origin.y, z.z - origin.z);
    const d = toZ.length();
    if (d < bestDist && toZ.normalize().dot(dir) > 0.94) {
      bestDist = d;
      kind = 'danger';
      pt.set(z.x, z.y, z.z);
    }
  }

  // Check if aiming near a pickup crate
  if (kind === 'regroup') {
    for (const item of pickups.items) {
      const toI = new THREE.Vector3(item.x - origin.x, item.y - origin.y, item.z - origin.z);
      const d = toI.length();
      if (d < bestDist && toI.normalize().dot(dir) > 0.95) {
        bestDist = d;
        kind = 'supplies';
        pt.set(item.x, zones.getTerrainHeight(item.x, item.z), item.z);
      }
    }
  }

  const payload = {
    x: pt.x,
    y: pt.y,
    z: pt.z,
    kind,
    senderName: network.localName || 'Survivor',
  };
  pings.addPing(payload);
  audio.playPing(kind);
  if (network.isActive) {
    network.sendPing(payload);
  }
}

const zombies = new ZombieManager(scene, {
  getTerrainHeight: zones.getTerrainHeight,
  collidesFn: (x, z, r) => zones.collides(x, z, r),
  onWaveChange: (state) => {
    gameHud.setWave(state);
    if (state.wave > lastPickupWave && !isGameOver) {
      lastPickupWave = state.wave;
      pickups.spawnForWave(state.wave);

      // Blood Moon on every 3rd wave and every Boss wave (5, 10, 15...)
      const blood = state.wave >= 3 && (state.wave % 3 === 0 || state.wave % 5 === 0);
      isBloodMoon = blood;
      zones.setBloodMoon(blood);
      zombies.setBloodMoon(blood);
      if (blood) {
        audio.playBloodMoon();
        gameHud.showBloodMoonBanner();
        gameHud.pushKillFeed(`WAVE ${state.wave}: BLOOD MOON`, 'boss');
      }
    }
  },
  onZombieGroan: () => audio.playZombieGroan(),
  onKill: (isHeadshot, type, pos) => {
    matchKills += 1;
    if (isHeadshot) matchHeadshots += 1;
    playerProfile.recordKill();
    maybeDropPowerUp(type, pos);

    if (type === 'brute') {
      const gained = addRewardCoins(250);
      gameHud.showToast(`+${gained} BOSS KILL`, 'ammo');
      const feedMsg = `${network.localName || 'Survivor'} killed BRUTE BOSS`;
      gameHud.pushKillFeed(feedMsg, 'boss');
      if (network.isHost) {
        network.broadcastBossKill(doubleCoinsTimer > 0 ? 500 : 250);
        network.sendKillFeed(feedMsg, 'boss');
      }
      return;
    }
    const base = type === 'runner' ? 25 : isHeadshot ? 25 : 15;
    const coins = doubleCoinsTimer > 0 ? base * 2 : base;
    playerProfile.addCoins(coins);
    if (network.isHost) {
      network.broadcastKill(network.localId, isHeadshot, coins);
    }
  },
  onWaveClear: (wave) => {
    playerProfile.recordWave(wave);
    addRewardCoins(100);
    if (grenadeCount < MAX_GRENADES) {
      grenadeCount = Math.min(MAX_GRENADES, grenadeCount + 1);
      gameHud.setGrenades(grenadeCount);
    }
    if (network.isHost) {
      network.broadcastWaveClear(wave, doubleCoinsTimer > 0 ? 200 : 100);
    }
  },
  onPlayerDamage: (dmg, targetId, _isBrute, attackerPos) => {
    // If host and zombie hit a remote client, send damage event over WebRTC
    if (network.isHost && targetId && targetId !== network.localId) {
      network.sendPlayerDamage(targetId, dmg);
      return;
    }
    applyLocalDamage(dmg, attackerPos);
  },
});

function enterDownedState() {
  if (isDowned || isGameOver) return;
  isDowned = true;
  bleedTimer = 30.0;
  playerHp = 0;
  player.setDowned(true);
  weapons.enabled = false;
  gameHud.setHealth(0, MAX_PLAYER_HP);
  gameHud.setDowned(true, bleedTimer);
}

function reviveLocalPlayer() {
  if (!isDowned) return;
  isDowned = false;
  bleedTimer = 30.0;
  playerHp = 50;
  player.setDowned(false);
  weapons.enabled = true;
  gameHud.setHealth(playerHp, MAX_PLAYER_HP);
  gameHud.setDowned(false);
}

function applyLocalDamage(dmg, attackerPos = null) {
  if (isGameOver || isDowned) return;
  playerHp = Math.max(0, playerHp - dmg);
  gameHud.setHealth(playerHp, MAX_PLAYER_HP);
  gameHud.triggerDamageFlash(0.75);
  postFX.triggerScareChromatic(1.1);
  audio.playPlayerHurt();

  if (attackerPos) {
    const dx = attackerPos.x - player.position.x;
    const dz = attackerPos.z - player.position.z;
    const worldAngle = Math.atan2(dx, dz);
    const relAngle = player.yaw - worldAngle;
    gameHud.showDamageDirection(relAngle);
  }

  if (playerHp <= 0) {
    if (network.isActive) {
      enterDownedState();
    } else {
      triggerGameOver('YOU DIED');
    }
  }
}

// Remote players & Host-Authoritative WebRTC co-op network
let localFiredThisTick = false;
const remotePlayers = new RemotePlayerManager(scene, { isMobile: profile.isMobile });
const network = new NetworkManager({
  onStatusChange: (label) => {
    netStatus.textContent = label;
    netStatus.classList.toggle('is-visible', !!label);
  },
  onPlayersChange: (players) => {
    lobby.updateRoster(players);
  },
  onRemotePlayerState: (id, playerData) => {
    remotePlayers.upsertPlayer(id, playerData);
  },
  onPlayerLeft: (id) => {
    remotePlayers.removePlayer(id);
  },
  onWorldSnapshot: (msg) => {
    if (network.isClient) {
      if (Array.isArray(msg.zombies)) {
        zombies.applyNetworkState(msg.zombies);
      }
      if (Array.isArray(msg.pickups)) {
        pickups.applyNetworkState(msg.pickups);
      }
      gameHud.setWave({
        wave: msg.wave ?? 1,
        remaining: msg.remaining ?? 0,
        intermission: msg.intermission ?? 0,
      });
    }
  },
  onPickupCollected: (id) => {
    pickups.collectById(id);
  },
  onPing: (msg) => {
    pings.addPing(msg);
    audio.playPing(msg.kind);
  },
  onBossKillReward: (coins) => {
    if (!isDowned && playerHp > 0) {
      playerProfile.addCoins(coins);
      gameHud.showToast(`+${coins} BOSS KILL`, 'ammo');
    }
  },
  onGrenadeThrow: (msg) => {
    audio.playGrenadeThrow();
    grenades.throwGrenade(msg.x, msg.y, msg.z, msg.vx, msg.vy, msg.vz, msg.senderId, false);
  },
  onPowerUp: (kind) => {
    activatePowerUp(kind, false);
  },
  onKillFeed: (text, tone) => {
    gameHud.pushKillFeed(text, tone);
  },
  onRemoteHit: (fromId, msg) => {
    if (!network.isHost) return;
    const res = zombies.applyRemoteHit(msg.zombieId, msg.damage, !!msg.isHeadshot);
    if (res.killed) {
      if (res.type === 'brute') {
        if (!isDowned && playerHp > 0) playerProfile.addCoins(250);
        network.broadcastBossKill(250);
      } else {
        const reward = res.type === 'runner' ? 25 : res.isHeadshot ? 25 : 15;
        network.broadcastKill(fromId, res.isHeadshot, reward);
      }
      if (res.waveCleared) {
        network.broadcastWaveClear(res.wave, 100);
      }
    }
  },
  onKillReward: (killerId, _isHeadshot, coins) => {
    if (killerId === network.localId) {
      playerProfile.addCoins(coins);
    }
  },
  onWaveClearReward: (_wave, coins) => {
    playerProfile.addCoins(coins);
  },
  onRemoteDamage: (amount) => {
    applyLocalDamage(amount);
  },
  onReviveComplete: () => {
    reviveLocalPlayer();
  },
  onSquadWiped: () => {
    triggerGameOver('SQUAD WIPED');
  },
  onError: (msg) => {
    lobby.setStatus(msg, true);
  },
});

const lobby = new LobbyUI(document.body, {
  onCreateRoom: (name) => network.createRoom(name, playerProfile.data.equippedOutfit),
  onJoinRoom: (code, name) => network.joinRoom(code, name, playerProfile.data.equippedOutfit),
  onStartCoop: () => {
    hasStarted = true;
    isPaused = false;
    audio.unlock();
    player.lock();
    syncPausedAndTouchState();
  },
  onLeaveRoom: () => {
    network.disconnect();
    remotePlayers.clear();
  },
  onClose: () => {
    syncPausedAndTouchState();
  },
});

memory.trackDisposable(remotePlayers);
memory.trackDisposable(network);
memory.trackDisposable(lobby);

// First-person weapons (Pistol / Shotgun) with gloved hands, upgrades, skins & attachments
const weapons = new WeaponSystem(camera, scene, {
  profile: playerProfile,
  isLockedFn: () =>
    player.isLocked &&
    !isGameOver &&
    !isDowned &&
    !isPaused &&
    !shop.isOpen &&
    !lobby.isOpen &&
    !touchControls?.editing,
  onShootRay: (origin, dir, damage, range) => {
    localFiredThisTick = true;
    const res = zombies.raycastShot(origin, dir, damage, range, instaKillTimer > 0);
    if (network.isClient && res.hit && res.zombieId !== null) {
      network.sendHit(res.zombieId, res.damage ?? damage, res.headshot);
    }
    return res;
  },
  onHitPoint: (worldPos, dmg, isHeadshot) => {
    spawnWorldDamageNumber(worldPos, dmg, isHeadshot);
  },
  onAmmoChange: (ammo) => gameHud.setAmmo(ammo),
  onHitFeedback: (headshot, killed) => {
    gameHud.triggerHitMarker(headshot, killed);
    audio.playHitMarker(headshot || killed);
  },
  onAudioEvent: (type, isShotgun) => {
    if (type === 'pistol') audio.playGunshot();
    else if (type === 'shotgun') audio.playShotgun();
    else if (type === 'rifle') audio.playRifleShot();
    else if (type === 'empty') audio.playEmptyClick();
    else if (type === 'reload') audio.playReload(isShotgun);
  },
  onRecoil: (pitchKick, yawKick) => player.applyRecoil(pitchKick, yawKick),
  onAdsChange: (ads, hasRedDot) => {
    player.setAiming(ads);
    gameHud.setAdsCrosshair(ads, hasRedDot);
    touchControls?.setAimState(ads);
  },
});

// Single-pass post-processing (vignette, film grain, scare chromatic aberration)
const postFX = new HorrorPostFX(renderer, scene, camera);
postFX.setVignette(params.vignette);
postFX.setGrain(activePreset.grain);

function applyGraphicsQuality(qualityKey) {
  const preset = GRAPHICS_PRESETS[qualityKey];
  if (!preset) return;
  activeQualityKey = qualityKey;
  activePreset = preset;
  playerProfile.setGraphicsQuality(qualityKey);

  const dpr = getEffectiveDpr(preset);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  postFX.resize(window.innerWidth, window.innerHeight, dpr);
  postFX.setGrain(preset.grain);

  renderer.shadowMap.enabled = preset.shadows;
  zones.applyQualityPreset(preset);
  player.applyQualityPreset(preset);

  graphicsBtns.forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.q === qualityKey);
  });
}

// Highlight active preset button immediately
graphicsBtns.forEach((btn) => {
  btn.classList.toggle('is-active', btn.dataset.q === activeQualityKey);
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    applyGraphicsQuality(btn.dataset.q);
  });
});

// Armory / Shop modal (Outfits + 3D Preview + Weapon Upgrades + Skins)
const shop = new ShopUI(playerProfile, document.body, {
  onChange: () => {
    weapons.applyProfile();
  },
  onClose: () => {
    syncPausedAndTouchState();
  },
});
memory.trackDisposable(shop);

function syncPausedAndTouchState() {
  const modalOpen = isPaused || shop.isOpen || lobby.isOpen || isGameOver || !!touchControls?.editing;
  zombies.paused = !hasStarted || modalOpen || network.isClient;
  touchControls?.setBlocked(modalOpen && !touchControls?.editing);
  const showDebug = isPaused && !shop.isOpen && !lobby.isOpen && !isGameOver && !touchControls?.editing;
  hud.setVisible(showDebug);
  gui.domElement.style.display = showDebug ? 'block' : 'none';
  pauseMenu.classList.toggle('is-open', isPaused && !shop.isOpen && !lobby.isOpen && !touchControls?.editing && !isGameOver);
  pauseBtn.classList.toggle('is-visible', hasStarted && !isPaused && !shop.isOpen && !lobby.isOpen && !touchControls?.editing && !isGameOver);
}

function setPaused(paused) {
  if (isGameOver || isPaused === paused) {
    syncPausedAndTouchState();
    return;
  }
  isPaused = paused;
  syncPausedAndTouchState();
  if (paused) {
    player.unlock();
  } else {
    player.lock();
  }
}

function openArmory() {
  audio.unlock();
  if (hasStarted) isPaused = true;
  player.unlock();
  shop.open();
  syncPausedAndTouchState();
}

// Multi-touch controls (auto on touch; lazily created on desktop for HUD Editor testing)
let touchControls = null;
function ensureTouchControls() {
  if (touchControls) return touchControls;
  touchControls = new TouchControls(document.body, {
    isMobile: profile.isMobile,
    profile: playerProfile,
    onFirstGesture: () => audio.unlock(),
    onLook: (dx, dy) => {
      if (!isPaused && !shop.isOpen && !isGameOver) {
        player.applyLookDelta(dx, dy);
        weapons.injectLookSway(dx, dy);
      }
    },
    onFireStart: () => {
      if (!isGameOver && !isPaused && !shop.isOpen) weapons.shoot();
    },
    onFireEnd: () => {
      // Hook for future continuous audio / multiplayer fire state
    },
    onFireTick: () => {
      if (!isGameOver && !isPaused && !shop.isOpen) weapons.shoot();
    },
    onReload: () => {
      if (!isGameOver && !isPaused && !shop.isOpen) weapons.reload();
    },
    onFlashlightToggle: () => {
      if (!isGameOver && !isPaused && !shop.isOpen) {
        player.toggleFlashlight();
        touchControls?.setFlashlightState(player.flashlightEnabled);
      }
    },
    onSwapWeapon: () => {
      if (!isGameOver && !isPaused && !shop.isOpen) weapons.swapNextWeapon();
    },
    onPing: () => {
      triggerLocalPing();
    },
    onGrenade: () => {
      throwLocalGrenade();
    },
    onAimToggle: () => {
      if (!isGameOver && !isPaused && !shop.isOpen) weapons.toggleAds();
    },
    onEditClose: () => {
      syncPausedAndTouchState();
    },
  });
  memory.trackDisposable(touchControls);
  return touchControls;
}

if (profile.isTouchDevice) {
  ensureTouchControls();
}

function openHudEditor() {
  if (hasStarted) isPaused = true;
  player.unlock();
  ensureTouchControls().openEditor();
  syncPausedAndTouchState();
}

// Performance HUD (updates every 500ms)
const hud = new PerfHUD(document.body);

// Register resources with MemoryManager for clean unload disposal
memory.trackObject3D(scene);
memory.trackDisposable(zones);
memory.trackDisposable(player);
memory.trackDisposable(zombies);
memory.trackDisposable(weapons);
memory.trackDisposable(postFX);
memory.trackDisposable(hud);
memory.trackDisposable(gameHud);
memory.trackDisposable(audio);

function buildScoreboardRows() {
  const rows = [
    {
      name: network.localName || 'You',
      kills: matchKills,
      headshots: matchHeadshots,
      revives: matchRevives,
    },
  ];
  for (const [id, p] of network.players.entries()) {
    if (id === network.localId) continue;
    rows.push({
      name: p.name || 'Survivor',
      kills: p.state?.kills ?? 0,
      headshots: p.state?.headshots ?? 0,
      revives: p.state?.revives ?? 0,
    });
  }
  return rows.sort((a, b) => b.kills - a.kills);
}

function triggerGameOver(title = 'YOU DIED') {
  isGameOver = true;
  isPaused = false;
  isDowned = false;
  playerProfile.recordWave(zombies.wave);
  player.setDowned(false);
  player.enabled = false;
  weapons.enabled = false;
  player.unlock();
  lockOverlay.classList.add('is-hidden');
  pauseMenu.classList.remove('is-open');
  pauseBtn.classList.remove('is-visible');
  gameHud.setDowned(false);
  gameHud.setRevivePrompt(false);
  hud.setVisible(false);
  gui.domElement.style.display = 'none';
  touchControls?.setBlocked(true);
  touchControls?.setActive(false);
  zombies.paused = true;
  gameHud.showGameOver(zombies.wave, matchKills || zombies.totalKills, title, buildScoreboardRows());
}

function restartGame() {
  isGameOver = false;
  isPaused = false;
  isDowned = false;
  bleedTimer = 30.0;
  instaKillTimer = 0;
  doubleCoinsTimer = 0;
  matchKills = 0;
  matchHeadshots = 0;
  matchRevives = 0;
  reviveProgress = 0;
  reviveTarget = null;
  hasStarted = true;
  playerHp = MAX_PLAYER_HP;
  grenadeCount = 2;
  gameHud.setGrenades(grenadeCount);
  gameHud.setBuffs({ instaKill: 0, doubleCoins: 0 });
  player.setDowned(false);
  player.enabled = true;
  weapons.enabled = true;
  player.position.set(1.6, 1.68, 2.2);
  player.velocity.set(0, 0, 0);
  player.yaw = Math.atan2(1.6, 16.2);
  player.pitch = 0;
  gameHud.setHealth(playerHp, MAX_PLAYER_HP);
  gameHud.setDowned(false);
  gameHud.setRevivePrompt(false);
  gameHud.hideGameOver();
  lockOverlay.classList.add('is-hidden');
  pauseMenu.classList.remove('is-open');
  weapons.reset();
  zombies.reset();
  pickups.spawnForWave(1);
  lastPickupWave = 1;
  audio.unlock();
  player.lock();
  syncPausedAndTouchState();
}

// Minimal lil-gui panel (hidden during active gameplay; shown only when paused!)
const gui = new GUI({ title: 'Atmosphere' });
gui.close();
gui.domElement.style.display = 'none';
gui
  .add(params, 'fogDensity', 0.01, 0.16, 0.002)
  .name('Fog Density')
  .onChange((v) => zones.setOutdoorFogDensity(v));
gui
  .add(params, 'flashlightIntensity', 0, 15, 0.1)
  .name('Flashlight')
  .onChange((v) => player.setFlashlightIntensity(v));
gui
  .add(params, 'windSpeed', 0, 4, 0.05)
  .name('Wind Speed')
  .onChange((v) => zones.setWindSpeed(v));
gui
  .add(params, 'cloudSpeed', 0, 4, 0.05)
  .name('Cloud Speed')
  .onChange((v) => zones.setCloudSpeed(v));
gui
  .add(params, 'groundFogOpacity', 0, 0.7, 0.01)
  .name('Ground Fog')
  .onChange((v) => zones.setGroundFogOpacity(v));
gui
  .add(params, 'vignette', 0, 1, 0.02)
  .name('Vignette')
  .onChange((v) => postFX.setVignette(v));
gui
  .add(params, 'masterVolume', 0, 1, 0.02)
  .name('Master Volume')
  .onChange((v) => audio.setMasterVolume(v));
gui.add(params, 'triggerLightning').name('Trigger Lightning');
gui.add(params, 'triggerScare').name('Scare Chromatic');
gui.add(params, 'openShop').name('Open Armory / Shop');
gui.add(params, 'customizeHud').name('Customize HUD');
gui.add(params, 'spawnBossTest').name('Spawn Boss (Test)');

// Unified pointerdown button bindings (zero double-fire on mobile/desktop)
const bindFastButton = (el, handler) => {
  if (!el) return;
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    handler();
  });
};

bindFastButton(playBtn, () => {
  if (isGameOver) return;
  hasStarted = true;
  isPaused = false;
  audio.unlock();
  shop.close();
  player.lock();
  syncPausedAndTouchState();
});

bindFastButton(coopBtn, () => {
  audio.unlock();
  player.unlock();
  lobby.open();
  syncPausedAndTouchState();
});
bindFastButton(armoryBtn, () => openArmory());
bindFastButton(hudEditBtn, () => openHudEditor());
bindFastButton(pauseBtn, () => setPaused(!isPaused));
bindFastButton(resumeBtn, () => setPaused(false));
bindFastButton(pauseArmoryBtn, () => openArmory());
bindFastButton(pauseHudBtn, () => openHudEditor());
bindFastButton(pauseRestartBtn, () => restartGame());

// Pause zombies until the player starts
zombies.paused = true;

// 1-Tap Invite Link: auto-open Multiplayer modal when ?room=CODE is present
const urlRoom = new URLSearchParams(window.location.search).get('room');
if (urlRoom) {
  lobby.prefillRoomCode(urlRoom);
  lobby.open();
  syncPausedAndTouchState();
}

// Hold E to revive teammate (or quick scare FX when no downed teammate nearby)
const onScareKey = (event) => {
  if (event.code === 'KeyE') {
    isHoldingReviveKey = true;
    if (!event.repeat && !isGameOver && !isPaused && !reviveTarget && !isDowned) {
      audio.unlock();
      postFX.triggerScareChromatic(1.3);
      audio.playScareSting(1.0);
    }
  }
  if (event.code === 'KeyQ' && !event.repeat) {
    triggerLocalPing();
  }
  if (event.code === 'KeyG' && !event.repeat) {
    throwLocalGrenade();
  }
  if (event.code === 'KeyT' && !event.repeat && hasStarted && !isGameOver && !isPaused) {
    gameHud.toggleQuickChat();
  }
  if (event.code === 'Escape' && hasStarted && !isGameOver && !shop.isOpen && !touchControls?.editing) {
    setPaused(!isPaused);
  }
};
const onKeyUpRevive = (event) => {
  if (event.code === 'KeyE') isHoldingReviveKey = false;
};
const onMiddleClickPing = (event) => {
  if (event.button === 1 && player.isLocked) {
    event.preventDefault();
    triggerLocalPing();
  }
};
window.addEventListener('keydown', onScareKey);
window.addEventListener('keyup', onKeyUpRevive);
window.addEventListener('mousedown', onMiddleClickPing);

// Responsive resize
const onResize = () => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const pr = getEffectiveDpr(activePreset);

  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  renderer.setPixelRatio(pr);
  renderer.setSize(width, height);
  postFX.resize(width, height, pr);
};
window.addEventListener('resize', onResize);

// Fixed-timestep game loop (clamped dt <= 0.05)
let lastTime = performance.now();
let accumulator = 0;
let rafId = 0;

function stepSimulation(dt) {
  if (touchControls) {
    player.setVirtualMove(touchControls.moveX, touchControls.moveY, touchControls.sprint);
    touchControls.update();
  }
  player.update(dt, zones.getTerrainHeight);
  zones.update(dt, player.position, !!zombies.getBossState());
  // Downed bleed-out countdown & pulsing red vignette
  if (isDowned && !isGameOver) {
    bleedTimer = Math.max(0, bleedTimer - dt);
    gameHud.setDowned(true, bleedTimer);
    gameHud.triggerDamageFlash(0.45 + 0.18 * Math.sin(performance.now() * 0.008));
    if (bleedTimer <= 0) {
      if (network.isHost) {
        network.broadcastSquadWiped();
      }
      triggerGameOver('SQUAD WIPED');
    }
  }

  // Update active power-up timers & HUD badges
  const hadBuff = instaKillTimer > 0 || doubleCoinsTimer > 0;
  if (instaKillTimer > 0) instaKillTimer = Math.max(0, instaKillTimer - dt);
  if (doubleCoinsTimer > 0) doubleCoinsTimer = Math.max(0, doubleCoinsTimer - dt);
  if (hadBuff) {
    gameHud.setBuffs({ instaKill: instaKillTimer, doubleCoins: doubleCoinsTimer });
  }

  // Co-op revive proximity check (3.0m) & 3.5s hold progress
  if (network.isActive && !isDowned && !isGameOver && !isPaused) {
    const nearest = remotePlayers.getNearestDowned(player.position, 3.0);
    reviveTarget = nearest;
    if (nearest) {
      const holding = isHoldingReviveKey || isHoldingReviveBtn;
      if (holding) {
        reviveProgress = Math.min(REVIVE_DURATION, reviveProgress + dt);
        if (reviveProgress >= REVIVE_DURATION) {
          network.sendReviveComplete(nearest.id);
          matchRevives += 1;
          addRewardCoins(50);
          const msg = `${network.localName || 'Survivor'} revived ${nearest.name}`;
          gameHud.pushKillFeed(msg, 'revive');
          network.sendKillFeed(msg, 'revive');
          reviveProgress = 0;
          isHoldingReviveBtn = false;
        }
      } else {
        reviveProgress = Math.max(0, reviveProgress - dt * 2.0);
      }
      gameHud.setRevivePrompt(
        true,
        nearest.name,
        reviveProgress / REVIVE_DURATION,
        profile.isTouchDevice
      );
    } else {
      reviveProgress = 0;
      gameHud.setRevivePrompt(false);
    }
  } else {
    reviveTarget = null;
    reviveProgress = 0;
    gameHud.setRevivePrompt(false);
  }

  const localState = {
    x: player.position.x,
    y: player.position.y,
    z: player.position.z,
    rotY: player.yaw,
    pitch: player.pitch,
    flashlightOn: !isDowned && player.flashlightEnabled,
    weaponId: weapons.getActiveWeapon().id,
    isFiring: !isDowned && localFiredThisTick,
    hp: playerHp,
    isDowned,
    bleedTimer: Math.ceil(bleedTimer),
    kills: matchKills,
    headshots: matchHeadshots,
    revives: matchRevives,
  };
  localFiredThisTick = false;

  if (!network.isClient) {
    const targetList = network.isHost
      ? network.getAllPlayerStates(network.localId, localState)
      : [{ id: 'local', x: localState.x, z: localState.z, hp: playerHp, isDowned }];

    // Host checks for Squad Wiped (all connected players downed/dead)
    if (network.isHost && hasStarted && !isGameOver && targetList.length > 0) {
      const anyoneStanding = targetList.some((p) => (p.hp ?? 0) > 0 && !p.isDowned);
      if (!anyoneStanding) {
        network.broadcastSquadWiped();
        triggerGameOver('SQUAD WIPED');
      }
    }

    zombies.update(dt, targetList);
  }
  remotePlayers.update(dt);
  grenades.update(dt);
  pings.update(dt);
  gameHud.setBossHealth(zombies.getBossState());

  // Update sleek top-center tactical compass markers (teammates, pings, Brute Boss)
  const compassMarkers = [];
  for (const r of remotePlayers.remotes.values()) {
    compassMarkers.push({
      x: r.targetPos.x,
      z: r.targetPos.z,
      kind: r.isDowned ? 'downed' : 'mate',
      symbol: r.isDowned ? '+' : '',
    });
  }
  for (const p of pings.pings) {
    compassMarkers.push({
      x: p.container.position.x,
      z: p.container.position.z,
      kind: 'ping',
      symbol: '◆',
    });
  }
  for (const z of zombies.zombies) {
    if (z.type === 'brute' && z.state !== 'dead') {
      compassMarkers.push({ x: z.x, z: z.z, kind: 'boss', symbol: '☠' });
    }
  }
  gameHud.updateCompass(player.position, player.yaw, compassMarkers);

  // Auto-collect glowing in-house Ammo & Medkit pickups
  if (hasStarted && !isGameOver && !isDowned && !isPaused) {
    pickups.update(dt, player.position, (item) => {
      if (item.type === 'medkit') {
        playerHp = Math.min(MAX_PLAYER_HP, playerHp + 40);
        gameHud.setHealth(playerHp, MAX_PLAYER_HP);
        gameHud.showToast('+40 HP', 'med');
        audio.playPickup('medkit');
      } else if (item.type === 'ammo') {
        weapons.addAmmo(24, 8, 30);
        if (grenadeCount < MAX_GRENADES) {
          grenadeCount = Math.min(MAX_GRENADES, grenadeCount + 1);
          gameHud.setGrenades(grenadeCount);
        }
        gameHud.showToast('+AMMO / +1 GRENADE', 'ammo');
        audio.playPickup('ammo');
      } else {
        activatePowerUp(item.type, true);
      }
      if (network.isActive) {
        network.sendPickupCollected(item.id);
      }
    });
  } else {
    pickups.update(dt, null);
  }

  network.update(dt, localState, () => ({
    zombies: zombies.getSerializableState(),
    pickups: pickups.getSerializableState(),
    wave: zombies.wave,
    remaining: zombies.getRemainingCount(),
    intermission: Math.ceil(zombies.intermissionTimer),
  }));

  const speedRatio = Math.min(
    1,
    Math.hypot(player.velocity.x, player.velocity.z) / player.walkSpeed
  );
  const sprinting = player.keys.sprint || player.virtualSprint;
  weapons.update(dt, speedRatio, sprinting);
  audio.update(dt);
  gameHud.update(dt);
  postFX.update(dt);
}

function animate(now) {
  rafId = requestAnimationFrame(animate);

  const rawDt = (now - lastTime) * 0.001;
  lastTime = now;
  const frameDt = Math.min(Math.max(rawDt, 0), MAX_FRAME_DT);

  accumulator += frameDt;
  while (accumulator >= FIXED_DT) {
    stepSimulation(FIXED_DT);
    accumulator -= FIXED_DT;
  }

  renderer.info.reset();
  postFX.render();
  hud.update(frameDt, renderer, zones.currentZone);
}

// Initial render
stepSimulation(FIXED_DT);
renderer.info.reset();
postFX.render();
rafId = requestAnimationFrame(animate);

// Cleanup on page unload
const cleanup = () => {
  cancelAnimationFrame(rafId);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('keydown', onScareKey);
  gui.destroy();
  memory.dispose();
  renderer.dispose();
};
window.addEventListener('beforeunload', cleanup);
