import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const MAX_ZOMBIES = 48;
const MODEL_URL = '/models/zombie.glb';

/**
 * Wave-based zombie manager with hybrid GLB rigged character support:
 *  - Checks for /models/zombie.glb; if present, clones with SkeletonUtils.clone()
 *    and drives THREE.AnimationMixer clips (Walk/Run, Attack, Death case-insensitive).
 *  - If absent, uses upgraded pooled InstancedMesh zombies (7 draw calls total)
 *    with smooth lunge, stagger-on-hit, and collapse-on-death animations.
 *  - Maintains a plain serializable `this.zombies` array for Phase 4 multiplayer sync.
 */
export class ZombieManager {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.getTerrainHeight = options.getTerrainHeight ?? (() => 0);
    this.collidesFn = options.collidesFn ?? (() => false);
    this.onPlayerDamage = options.onPlayerDamage ?? null;
    this.onWaveChange = options.onWaveChange ?? null;
    this.onZombieGroan = options.onZombieGroan ?? null;
    this.onKill = options.onKill ?? null; // (isHeadshot) => void
    this.onWaveClear = options.onWaveClear ?? null; // (wave) => void

    this.group = new THREE.Group();
    this.group.name = 'ZombiePool';
    this.scene.add(this.group);

    // Optional rigged GLB template
    this.gltfTemplate = null;
    this.gltfClips = { walk: null, attack: null, death: null };
    this.riggedInstances = new Map(); // zombie.id -> { root, mixer, actions, activeKey }

    // Plain serializable array for future NetworkManager.js sync
    this.zombies = [];
    this.nextId = 1;

    // Wave progression
    this.wave = 1;
    this.waveTotal = 5;
    this.spawnQueue = 5;
    this.spawnTimer = 0.6;
    this.intermissionTimer = 0;
    this.intermissionDuration = 12.0;
    this.totalKills = 0;
    this.paused = false;
    this.bloodMoon = false;

    this._buildInstancedMeshes();
    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();
    this._emitWaveState();

    this._tryLoadGLBModel();
  }

  async _tryLoadGLBModel() {
    try {
      const check = await fetch(MODEL_URL, { method: 'HEAD' });
      if (!check.ok) return;
      const contentType = check.headers.get('content-type') || '';
      if (contentType.includes('text/html')) return;

      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(MODEL_URL);
      if (!gltf?.scene) return;

      this.gltfTemplate = gltf.scene;
      this.gltfTemplate.traverse((node) => {
        if (node.isMesh) {
          node.castShadow = false;
          node.receiveShadow = true;
        }
      });

      // Match Walk/Run, Attack, and Death clips case-insensitively
      for (const clip of gltf.animations || []) {
        const lower = clip.name.toLowerCase();
        if (!this.gltfClips.death && /(death|die|fall)/.test(lower)) {
          this.gltfClips.death = clip;
        } else if (!this.gltfClips.attack && /(attack|bite|slash|hit)/.test(lower)) {
          this.gltfClips.attack = clip;
        } else if (!this.gltfClips.walk && /(walk|run|move|chase)/.test(lower)) {
          this.gltfClips.walk = clip;
        }
      }

      // Hide fallback instanced parts once real GLB model is ready
      for (const mesh of Object.values(this.meshes)) {
        mesh.visible = false;
      }

      // Upgrade any already-spawned zombies to rigged instances
      for (const z of this.zombies) {
        if (!this.riggedInstances.has(z.id)) {
          this._createRiggedInstance(z);
        }
      }
    } catch {
      // Silently stay on procedural fallback zombies
    }
  }

  _createRiggedInstance(zombie) {
    if (!this.gltfTemplate) return;

    const root = SkeletonUtils.clone(this.gltfTemplate);
    root.position.set(zombie.x, zombie.y, zombie.z);
    root.rotation.y = zombie.rotY;
    this.group.add(root);

    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    if (this.gltfClips.walk) {
      actions.walk = mixer.clipAction(this.gltfClips.walk);
      actions.walk.play();
    }
    if (this.gltfClips.attack) {
      actions.attack = mixer.clipAction(this.gltfClips.attack);
    }
    if (this.gltfClips.death) {
      actions.death = mixer.clipAction(this.gltfClips.death);
      actions.death.setLoop(THREE.LoopOnce, 1);
      actions.death.clampWhenFinished = true;
    }

    this.riggedInstances.set(zombie.id, {
      root,
      mixer,
      actions,
      activeKey: actions.walk ? 'walk' : null,
    });
  }

  _removeRiggedInstance(id) {
    const inst = this.riggedInstances.get(id);
    if (!inst) return;
    inst.mixer.stopAllAction();
    this.group.remove(inst.root);
    this.riggedInstances.delete(id);
  }

  _setRiggedAction(inst, key) {
    if (!inst || !inst.actions[key] || inst.activeKey === key) return;
    const prev = inst.activeKey ? inst.actions[inst.activeKey] : null;
    const next = inst.actions[key];
    next.reset().fadeIn(0.18).play();
    if (prev) prev.fadeOut(0.18);
    inst.activeKey = key;
  }

  _buildInstancedMeshes() {
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0x3f4c3d,
      roughness: 0.9,
      metalness: 0.05,
    });
    this.headMat = new THREE.MeshStandardMaterial({
      color: 0x5c6e55,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.eyeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, // Tinted per instance: red (walker), orange (runner), purple (brute)
      fog: false,
    });
    this.limbMat = new THREE.MeshStandardMaterial({
      color: 0x2e362c,
      roughness: 0.92,
    });

    const torsoGeo = new THREE.BoxGeometry(0.56, 0.78, 0.32);
    const headGeo = new THREE.BoxGeometry(0.36, 0.36, 0.34);
    const eyeGeo = new THREE.BoxGeometry(0.22, 0.065, 0.06);
    const armGeo = new THREE.BoxGeometry(0.16, 0.64, 0.16);
    armGeo.translate(0, -0.26, 0);
    const legGeo = new THREE.BoxGeometry(0.19, 0.74, 0.19);
    legGeo.translate(0, -0.37, 0);

    const makeMesh = (geo, mat, name) => {
      const m = new THREE.InstancedMesh(geo, mat, MAX_ZOMBIES);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = true;
      m.name = name;
      this.group.add(m);
      return m;
    };

    this.meshes = {
      torso: makeMesh(torsoGeo, this.bodyMat, 'ZombieTorso'),
      head: makeMesh(headGeo, this.headMat, 'ZombieHead'),
      eyes: makeMesh(eyeGeo, this.eyeMat, 'ZombieEyes'),
      armL: makeMesh(armGeo, this.limbMat, 'ZombieArmL'),
      armR: makeMesh(armGeo, this.limbMat, 'ZombieArmR'),
      legL: makeMesh(legGeo, this.limbMat, 'ZombieLegL'),
      legR: makeMesh(legGeo, this.limbMat, 'ZombieLegR'),
    };
  }

  getSerializableState() {
    return this.zombies
      .filter((z) => z.state !== 'dead')
      .map((z) => ({
        id: z.id,
        type: z.type || 'walker',
        x: z.x,
        y: z.y,
        z: z.z,
        rotY: z.rotY,
        hp: z.hp,
        maxHp: z.maxHp,
        state: z.state,
      }));
  }

  getBossState() {
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (z.type === 'brute' && z.state !== 'dead' && z.hp > 0) {
        return { name: 'BRUTE BOSS', hp: z.hp, maxHp: z.maxHp };
      }
    }
    return null;
  }

  applyNetworkState(snapshot) {
    const existing = new Map(this.zombies.map((z) => [z.id, z]));
    this.zombies = snapshot.map((s) => {
      const prev = existing.get(s.id);
      const type = s.type || 'walker';
      return {
        id: s.id,
        type,
        x: prev ? THREE.MathUtils.lerp(prev.x, s.x, 0.45) : s.x,
        y: this.getTerrainHeight(s.x, s.z),
        z: prev ? THREE.MathUtils.lerp(prev.z, s.z, 0.45) : s.z,
        rotY: s.rotY ?? 0,
        hp: s.hp ?? 100,
        maxHp: s.maxHp ?? prev?.maxHp ?? (type === 'brute' ? 650 : 100),
        state: s.state ?? 'chase',
        speed: prev?.speed ?? 2.4,
        animPhase: (prev?.animPhase ?? 0) + (s.state === 'chase' ? 0.25 : 0.4),
        attackCooldown: 0,
        hitFlash: prev?.hitFlash ?? 0,
        staggerTimer: s.state === 'stagger' ? 0.16 : 0,
        lungeProgress: s.state === 'attack' ? 0.7 : 0,
        deathTimer: s.state === 'dead' ? (prev?.deathTimer ?? 0.8) : 0,
      };
    });
    if (!this.gltfTemplate) {
      this._syncInstancedMeshes();
    }
  }

  applyRemoteHit(zombieId, damage, isHeadshot) {
    const idx = this.zombies.findIndex((z) => z.id === zombieId && z.state !== 'dead');
    if (idx === -1) return { killed: false };
    const target = this.zombies[idx];
    target.hp -= damage;
    target.hitFlash = 0.16;
    target.staggerTimer = 0.22;

    if (target.hp <= 0) {
      target.state = 'dead';
      target.deathTimer = 1.05;
      this.totalKills += 1;
      const inst = this.riggedInstances.get(target.id);
      if (inst) this._setRiggedAction(inst, 'death');

      let waveCleared = false;
      if (this.getRemainingCount() === 0) {
        this.intermissionTimer = this.intermissionDuration;
        waveCleared = true;
        this.onWaveClear?.(this.wave);
      }
      this._emitWaveState();
      return { killed: true, isHeadshot, type: target.type || 'walker', waveCleared, wave: this.wave };
    }
    target.state = 'stagger';
    return { killed: false, isHeadshot, type: target.type || 'walker', waveCleared: false };
  }

  /**
   * Frag grenade AoE splash damage (180 dmg center tapering to 50 dmg at 7m radius).
   * Returns array of killed zombies so Host can award coins to the thrower.
   */
  applyExplosion(pos, radius = 7.0) {
    const kills = [];
    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (z.state === 'dead') continue;
      const dx = z.x - pos.x;
      const dz = z.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;

      const falloff = 1 - dist / radius;
      const dmg = Math.round(50 + falloff * 130); // 180 center -> 50 edge
      z.hp -= dmg;
      z.hitFlash = 0.24;
      z.staggerTimer = 0.4;

      // Blast knockback outward
      const len = dist || 0.01;
      const push = (1.6 + falloff * 2.4) * (z.type === 'brute' ? 0.35 : 1.0);
      const nx = z.x + (dx / len) * push;
      const nz = z.z + (dz / len) * push;
      if (!this.collidesFn(nx, z.z, 0.42)) z.x = nx;
      if (!this.collidesFn(z.x, nz, 0.42)) z.z = nz;

      if (z.hp <= 0) {
        z.state = 'dead';
        z.deathTimer = 1.15;
        this.totalKills += 1;
        const inst = this.riggedInstances.get(z.id);
        if (inst) this._setRiggedAction(inst, 'death');
        kills.push({ id: z.id, type: z.type || 'walker' });
      }
    }

    if (kills.length > 0) {
      const waveCleared = this.getRemainingCount() === 0;
      if (waveCleared) {
        this.intermissionTimer = this.intermissionDuration;
        this.onWaveClear?.(this.wave);
      }
      this._emitWaveState();
    }
    return kills;
  }

  getRemainingCount() {
    let alive = 0;
    for (let i = 0; i < this.zombies.length; i++) {
      if (this.zombies[i].state !== 'dead') alive++;
    }
    return alive + this.spawnQueue;
  }

  _emitWaveState() {
    this.onWaveChange?.({
      wave: this.wave,
      remaining: this.getRemainingCount(),
      intermission: Math.ceil(this.intermissionTimer),
      kills: this.totalKills,
    });
  }

  reset() {
    for (const id of this.riggedInstances.keys()) {
      this._removeRiggedInstance(id);
    }
    this.zombies = [];
    this.nextId = 1;
    this.wave = 1;
    this.waveTotal = 5;
    this.spawnQueue = 5;
    this.spawnTimer = 0.8;
    this.intermissionTimer = 0;
    this.totalKills = 0;
    this.paused = false;
    this.bloodMoon = false;
    this._syncInstancedMeshes();
    this._emitWaveState();
  }

  setBloodMoon(enabled) {
    this.bloodMoon = !!enabled;
  }

  spawnBoss(playerPos, playerCount = 1) {
    return this._spawnZombie(playerPos, 'brute', playerCount);
  }

  _spawnZombie(playerPos, forcedType = null, playerCount = 1) {
    if (this.zombies.length >= MAX_ZOMBIES) return;

    let type = forcedType;
    if (!type) {
      if (this.wave % 5 === 0 && !this.getBossState() && this.spawnQueue === this.waveTotal) {
        type = 'brute';
      } else if (this.wave >= 2 && Math.random() < Math.min(0.45, 0.2 + this.wave * 0.04)) {
        type = 'runner';
      } else {
        type = 'walker';
      }
    }

    let x = 0;
    let z = -30;
    for (let attempt = 0; attempt < 20; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = type === 'brute' ? 22 + Math.random() * 8 : 26 + Math.random() * 14;
      const tx = Math.max(-72, Math.min(72, playerPos.x + Math.cos(angle) * dist));
      const tz = Math.max(-72, Math.min(72, playerPos.z + Math.sin(angle) * dist));
      if (!this.collidesFn(tx, tz, 0.5)) {
        x = tx;
        z = tz;
        break;
      }
    }

    const baseSpeed = 2.25 + (this.wave - 1) * 0.35;
    let speed = baseSpeed * (0.9 + Math.random() * 0.25);
    let maxHp = 100 + (this.wave - 1) * 18;

    if (type === 'runner') {
      speed *= 1.6;
      maxHp = Math.round(maxHp * 0.68);
    } else if (type === 'brute') {
      speed = 1.95 + Math.min(1.0, this.wave * 0.05);
      maxHp = 650 + Math.max(0, playerCount - 1) * 300 + (this.wave - 1) * 25;
    }

    const zombie = {
      id: this.nextId++,
      type,
      x,
      y: this.getTerrainHeight(x, z),
      z,
      rotY: 0,
      hp: maxHp,
      maxHp,
      state: 'chase',
      speed,
      animPhase: Math.random() * Math.PI * 2,
      attackCooldown: 0.4,
      hitFlash: 0,
      staggerTimer: 0,
      lungeProgress: 0,
      deathTimer: 0,
    };

    this.zombies.push(zombie);
    if (this.gltfTemplate) {
      this._createRiggedInstance(zombie);
    }

    if (Math.random() < 0.45 || type === 'brute') {
      this.onZombieGroan?.();
    }
    return zombie;
  }

  raycastShot(origin, dir, baseDamage, maxRange = 70, instaKill = false) {
    let bestIndex = -1;
    let bestDist = maxRange;
    let isHeadshot = false;

    const checkSphere = (cx, cy, cz, r) => {
      const ocX = origin.x - cx;
      const ocY = origin.y - cy;
      const ocZ = origin.z - cz;
      const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
      const c = ocX * ocX + ocY * ocY + ocZ * ocZ - r * r;
      const disc = b * b - c;
      if (disc < 0) return -1;
      const t = -b - Math.sqrt(disc);
      return t >= 0 ? t : -1;
    };

    for (let i = 0; i < this.zombies.length; i++) {
      const z = this.zombies[i];
      if (z.state === 'dead') continue;
      const s = z.type === 'brute' ? 1.7 : z.type === 'runner' ? 0.92 : 1.0;

      const headT = checkSphere(z.x, z.y + 1.72 * s, z.z, 0.29 * s);
      if (headT >= 0 && headT < bestDist) {
        bestDist = headT;
        bestIndex = i;
        isHeadshot = true;
      }

      const torsoT = checkSphere(z.x, z.y + 1.15 * s, z.z, 0.44 * s);
      if (torsoT >= 0 && torsoT < bestDist) {
        bestDist = torsoT;
        bestIndex = i;
        isHeadshot = false;
      }

      const hipT = checkSphere(z.x, z.y + 0.65 * s, z.z, 0.38 * s);
      if (hipT >= 0 && hipT < bestDist) {
        bestDist = hipT;
        bestIndex = i;
        isHeadshot = false;
      }
    }

    if (bestIndex === -1) {
      return { hit: false, headshot: false, killed: false, dist: maxRange, zombieId: null };
    }

    const target = this.zombies[bestIndex];
    const isBrute = target.type === 'brute';
    const dmg = instaKill
      ? (isBrute ? baseDamage * 3 : Math.max(target.hp, baseDamage * 4))
      : (isHeadshot ? baseDamage * 2 : baseDamage);
    target.hp -= dmg;
    target.hitFlash = 0.16;
    target.staggerTimer = 0.26;

    // Slight knockback impulse away from bullet direction
    const pushX = dir.x * 0.28;
    const pushZ = dir.z * 0.28;
    if (!this.collidesFn(target.x + pushX, target.z + pushZ, 0.42)) {
      target.x += pushX;
      target.z += pushZ;
    }

    let killed = false;
    if (target.hp <= 0) {
      target.state = 'dead';
      target.deathTimer = 1.15;
      this.totalKills += 1;
      killed = true;

      const inst = this.riggedInstances.get(target.id);
      if (inst) this._setRiggedAction(inst, 'death');

      this.onKill?.(isHeadshot, target.type || 'walker', { x: target.x, y: target.y, z: target.z });

      if (this.getRemainingCount() === 0) {
        this.intermissionTimer = this.intermissionDuration;
        this.onWaveClear?.(this.wave);
      }
      this._emitWaveState();
    } else {
      target.state = 'stagger';
    }

    return {
      hit: true,
      headshot: isHeadshot,
      killed,
      dist: bestDist,
      zombieId: target.id,
      type: target.type || 'walker',
      damage: dmg,
    };
  }

  update(dt, playerPosOrList) {
    if (this.paused) return;

    // Normalize single playerPos (solo) or array of players (co-op)
    const allPlayers = Array.isArray(playerPosOrList)
      ? playerPosOrList
      : [{ id: 'local', x: playerPosOrList.x, z: playerPosOrList.z, hp: 100, isDowned: false }];
    const alivePlayers = allPlayers.filter((p) => (p.hp ?? 100) > 0 && !p.isDowned);
    const spawnAnchor = alivePlayers[0] || allPlayers[0] || { x: 0, z: 0 };

    // Wave intermission & spawning
    if (this.intermissionTimer > 0) {
      const prevSec = Math.ceil(this.intermissionTimer);
      this.intermissionTimer = Math.max(0, this.intermissionTimer - dt);
      const nextSec = Math.ceil(this.intermissionTimer);

      if (this.intermissionTimer === 0) {
        this.wave += 1;
        this.waveTotal = Math.min(MAX_ZOMBIES, this.wave * 5);
        this.spawnQueue = this.waveTotal;
        this.spawnTimer = 0.4;
        this._emitWaveState();
      } else if (nextSec !== prevSec) {
        this._emitWaveState();
      }
    } else if (this.spawnQueue > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.zombies.length < MAX_ZOMBIES) {
        this._spawnZombie(spawnAnchor);
        this.spawnQueue -= 1;
        this.spawnTimer = Math.max(0.45, 1.35 - this.wave * 0.1);
        this._emitWaveState();
      }
    }

    // Update each zombie AI, targeting nearest alive player
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];

      if (z.hitFlash > 0) z.hitFlash = Math.max(0, z.hitFlash - dt);
      if (z.staggerTimer > 0) z.staggerTimer = Math.max(0, z.staggerTimer - dt);
      if (z.attackCooldown > 0) z.attackCooldown -= dt;

      if (z.state === 'dead') {
        z.deathTimer -= dt;
        const inst = this.riggedInstances.get(z.id);
        if (inst) inst.mixer.update(dt);
        if (z.deathTimer <= 0) {
          this._removeRiggedInstance(z.id);
          this.zombies.splice(i, 1);
        }
        continue;
      }

      if (alivePlayers.length === 0) {
        z.state = 'idle';
        continue;
      }

      // Find nearest alive player
      let target = alivePlayers[0];
      let bestDistSq = Infinity;
      for (let p = 0; p < alivePlayers.length; p++) {
        const pl = alivePlayers[p];
        const pdx = pl.x - z.x;
        const pdz = pl.z - z.z;
        const dSq = pdx * pdx + pdz * pdz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          target = pl;
        }
      }

      const dx = target.x - z.x;
      const dz = target.z - z.z;
      const dist = Math.sqrt(bestDistSq) || 0.001;
      z.rotY = Math.atan2(dx, dz);

      if (dist > 1.38) {
        z.state = z.staggerTimer > 0 ? 'stagger' : 'chase';
        z.lungeProgress = Math.max(0, z.lungeProgress - dt * 4.0);
        const speedMult = (z.state === 'stagger' ? 0.25 : 1.0) * (this.bloodMoon ? 1.15 : 1.0);
        const step = z.speed * speedMult * dt;

        let nx = z.x + (dx / dist) * step;
        let nz = z.z + (dz / dist) * step;

        for (let j = 0; j < this.zombies.length; j++) {
          if (i === j || this.zombies[j].state === 'dead') continue;
          const o = this.zombies[j];
          const sx = z.x - o.x;
          const sz = z.z - o.z;
          const sd = sx * sx + sz * sz;
          if (sd > 0.0001 && sd < 0.85) {
            const dLen = Math.sqrt(sd);
            const push = (0.92 - dLen) * dt * 2.2;
            nx += (sx / dLen) * push;
            nz += (sz / dLen) * push;
          }
        }

        if (!this.collidesFn(nx, z.z, 0.42)) z.x = nx;
        if (!this.collidesFn(z.x, nz, 0.42)) z.z = nz;
        z.y = this.getTerrainHeight(z.x, z.z);
        z.animPhase += dt * (z.speed * 2.8);
      } else {
        z.state = 'attack';
        z.lungeProgress = Math.min(1, z.lungeProgress + dt * 5.2);
        z.animPhase += dt * 7.8;
        if (z.attackCooldown <= 0) {
          z.attackCooldown = z.type === 'brute' ? 1.35 : 1.05;
          const dmg = z.type === 'brute' ? 32 : z.type === 'runner' ? 14 : 18;
          this.onPlayerDamage?.(dmg, target.id, z.type === 'brute', { x: z.x, z: z.z });
        }
      }

      // Sync rigged GLB AnimationMixer if active
      const inst = this.riggedInstances.get(z.id);
      if (inst) {
        inst.root.position.set(z.x, z.y, z.z);
        inst.root.rotation.y = z.rotY;
        this._setRiggedAction(inst, z.state === 'attack' ? 'attack' : 'walk');
        inst.mixer.update(dt);
      }
    }

    if (!this.gltfTemplate) {
      this._syncInstancedMeshes();
    }
  }

  _syncInstancedMeshes() {
    const count = this.zombies.length;
    const d = this._dummy;

    for (const mesh of Object.values(this.meshes)) {
      mesh.count = count;
    }

    for (let i = 0; i < count; i++) {
      const z = this.zombies[i];
      const isBrute = z.type === 'brute';
      const isRunner = z.type === 'runner';
      const s = isBrute ? 1.7 : isRunner ? 0.92 : 1.0;
      const wScale = isBrute ? 1.85 : isRunner ? 0.82 : 1.0;
      const swing = Math.sin(z.animPhase);
      const staggerTilt = z.staggerTimer > 0 ? -Math.sin((z.staggerTimer / 0.26) * Math.PI) * 0.45 : 0;
      const deathFall = z.state === 'dead' ? Math.min(1, (1.15 - z.deathTimer) / 0.45) : 0;
      const fallEase = deathFall * deathFall;
      const fallAngle = -fallEase * (Math.PI * 0.48);
      const dropY = fallEase * 0.92 * s;
      const lunge = z.lungeProgress;
      const forwardX = Math.sin(z.rotY);
      const forwardZ = Math.cos(z.rotY);
      const rightX = Math.cos(z.rotY);
      const rightZ = -Math.sin(z.rotY);
      const bob = z.state === 'dead' ? 0 : Math.abs(swing) * 0.05 * s;

      const crouchLean = isRunner ? 0.34 : 0.14;
      const bodyTilt = crouchLean + lunge * 0.34 + staggerTilt + fallAngle;

      // Torso
      d.position.set(z.x, Math.max(z.y + 0.16 * s, z.y + (1.12 + bob / s - dropY / s) * s), z.z);
      d.rotation.set(bodyTilt, z.rotY, 0);
      d.scale.set(wScale, s, wScale);
      d.updateMatrix();
      this.meshes.torso.setMatrixAt(i, d.matrix);

      // Head
      const headDrop = fallEase * 1.48 * s;
      d.position.set(
        z.x + forwardX * (0.07 * s - fallEase * 0.65 * s + (isRunner ? 0.14 : 0)),
        Math.max(z.y + 0.18 * s, z.y + 1.7 * s + bob - headDrop),
        z.z + forwardZ * (0.07 * s - fallEase * 0.65 * s + (isRunner ? 0.14 : 0))
      );
      d.rotation.set(bodyTilt, z.rotY, Math.sin(z.animPhase * 0.5) * 0.08 * (1 - fallEase));
      d.scale.set(s, s, s);
      d.updateMatrix();
      this.meshes.head.setMatrixAt(i, d.matrix);

      // Glowing eyes (red = walker, yellow-orange = runner, purple-crimson = brute)
      d.position.set(
        z.x + forwardX * (0.24 * s - fallEase * 0.65 * s + (isRunner ? 0.14 : 0)),
        Math.max(z.y + 0.2 * s, z.y + 1.72 * s + bob - headDrop),
        z.z + forwardZ * (0.24 * s - fallEase * 0.65 * s + (isRunner ? 0.14 : 0))
      );
      d.rotation.set(bodyTilt, z.rotY, 0);
      d.scale.setScalar(z.state === 'dead' ? 0.001 : s);
      d.updateMatrix();
      this.meshes.eyes.setMatrixAt(i, d.matrix);
      this._tmpColor.setHex(isBrute ? 0xd938ff : isRunner ? 0xffa524 : 0xff3b2f);
      this.meshes.eyes.setColorAt(i, this._tmpColor);

      // Arms reaching / lunging
      d.scale.set(wScale * 0.85, s, wScale * 0.85);
      d.position.set(z.x - rightX * 0.35 * wScale, Math.max(z.y + 0.14, z.y + 1.42 * s + bob - dropY), z.z - rightZ * 0.35 * wScale);
      d.rotation.set(-1.35 + swing * 0.24 - lunge * 0.48 + fallAngle * 0.5, z.rotY, 0);
      d.updateMatrix();
      this.meshes.armL.setMatrixAt(i, d.matrix);

      d.position.set(z.x + rightX * 0.35 * wScale, Math.max(z.y + 0.14, z.y + 1.42 * s + bob - dropY), z.z + rightZ * 0.35 * wScale);
      d.rotation.set(-1.35 - swing * 0.24 - lunge * 0.48 + fallAngle * 0.5, z.rotY, 0);
      d.updateMatrix();
      this.meshes.armR.setMatrixAt(i, d.matrix);

      // Legs walking / collapsing
      d.scale.set(wScale * 0.85, s, wScale * 0.85);
      d.position.set(z.x - rightX * 0.16 * wScale, Math.max(z.y + 0.1, z.y + 0.74 * s - dropY * 0.65), z.z - rightZ * 0.16 * wScale);
      d.rotation.set(swing * 0.55 * (1 - fallEase) + fallAngle * 0.9, z.rotY, 0);
      d.updateMatrix();
      this.meshes.legL.setMatrixAt(i, d.matrix);

      d.position.set(z.x + rightX * 0.16 * wScale, Math.max(z.y + 0.1, z.y + 0.74 * s - dropY * 0.65), z.z + rightZ * 0.16 * wScale);
      d.rotation.set(-swing * 0.55 * (1 - fallEase) + fallAngle * 0.9, z.rotY, 0);
      d.updateMatrix();
      this.meshes.legR.setMatrixAt(i, d.matrix);

      // Variant tint + hit flash
      if (z.hitFlash > 0) {
        this._tmpColor.setHex(0xff9988);
      } else if (z.state === 'dead') {
        this._tmpColor.setHex(0x666666);
      } else if (isBrute) {
        this._tmpColor.setHex(0x705875);
      } else if (isRunner) {
        this._tmpColor.setHex(0xb8a078);
      } else {
        this._tmpColor.setHex(0xffffff);
      }
      this.meshes.torso.setColorAt(i, this._tmpColor);
      this.meshes.head.setColorAt(i, this._tmpColor);
    }

    for (const mesh of Object.values(this.meshes)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const id of this.riggedInstances.keys()) {
      this._removeRiggedInstance(id);
    }
    for (const mesh of Object.values(this.meshes)) {
      mesh.geometry.dispose();
    }
    this.bodyMat.dispose();
    this.headMat.dispose();
    this.eyeMat.dispose();
    this.limbMat.dispose();
    this.scene.remove(this.group);
  }
}
