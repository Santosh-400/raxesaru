import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getClothingById, getSkinById } from '../core/PlayerProfile.js';

const WEAPONS = [
  {
    id: 'pistol',
    name: 'PISTOL',
    magSize: 12,
    reserveMax: 60,
    fireRate: 0.22,
    reloadTime: 1.05,
    damage: 34,
    pellets: 1,
    spread: 0.008,
    recoilPitch: 0.022,
    recoilKickZ: 0.095,
    recoilKickRot: 0.25,
    range: 70,
    flashIntensity: 8.5,
  },
  {
    id: 'shotgun',
    name: 'SHOTGUN',
    magSize: 6,
    reserveMax: 30,
    fireRate: 0.72,
    reloadTime: 1.45,
    damage: 20,
    pellets: 7,
    spread: 0.055,
    recoilPitch: 0.052,
    recoilKickZ: 0.17,
    recoilKickRot: 0.38,
    range: 42,
    flashIntensity: 14.0,
    fullAuto: false,
  },
  {
    id: 'rifle',
    name: 'ASSAULT RIFLE',
    magSize: 30,
    reserveMax: 120,
    fireRate: 0.105, // ~9.5 rounds/sec full-auto
    reloadTime: 1.35,
    damage: 24,
    pellets: 1,
    spread: 0.018,
    recoilPitch: 0.014,
    recoilKickZ: 0.068,
    recoilKickRot: 0.14,
    range: 80,
    flashIntensity: 9.5,
    fullAuto: true,
  },
];

const MAX_PARTICLES = 160;
const MAX_TRACERS = 16;

function normGeo(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  return g;
}

/**
 * First-person weapon viewmodel with gloved forearms/hands, spring-damped sway,
 * sprint tilt, recoil kickback, muzzle flash + smoke puff, reload animation,
 * pooled bullet tracers, and pooled blood/spark impact particles.
 */
export class WeaponSystem {
  constructor(camera, scene, options = {}) {
    this.camera = camera;
    this.scene = scene;
    this.onShootRay = options.onShootRay ?? null;
    this.onAmmoChange = options.onAmmoChange ?? null;
    this.onHitFeedback = options.onHitFeedback ?? null;
    this.onHitPoint = options.onHitPoint ?? null;
    this.onAudioEvent = options.onAudioEvent ?? null;
    this.onRecoil = options.onRecoil ?? null;
    this.onAdsChange = options.onAdsChange ?? null;
    this.isLockedFn = options.isLockedFn ?? (() => true);
    this.profile = options.profile ?? null;
    this.isAiming = false;
    this.adsBlend = 0;
    this.hipFov = 75;
    this.adsFov = 56;

    this.basePos = new THREE.Vector3(0.22, -0.15, -0.37);
    this.root = new THREE.Group();
    this.root.name = 'WeaponRig';
    this.root.position.copy(this.basePos);
    this.camera.add(this.root);

    this.metalMat = new THREE.MeshStandardMaterial({
      color: 0x3b4148,
      roughness: 0.36,
      metalness: 0.84,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0x4b301f,
      roughness: 0.78,
      metalness: 0.05,
    });
    this.sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x1e2420,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.gloveMat = new THREE.MeshStandardMaterial({
      color: 0x161618,
      roughness: 0.8,
      metalness: 0.08,
    });

    this.models = [this._buildPistolModel(), this._buildShotgunModel(), this._buildRifleModel()];
    this.models[1].visible = false;
    this.models[2].visible = false;
    this.root.add(this.models[0], this.models[1], this.models[2]);

    // Shared weapon attachment materials & meshes (toggled by upgrade level)
    this.attachMat = new THREE.MeshStandardMaterial({ color: 0x1e2226, roughness: 0.45, metalness: 0.78 });
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
    this.attachments = [
      this._buildPistolAttachments(),
      this._buildShotgunAttachments(),
      this._buildRifleAttachments(),
    ];
    this.models[0].add(this.attachments[0].group);
    this.models[1].add(this.attachments[1].group);
    this.models[2].add(this.attachments[2].group);

    this.mouseDown = false;

    // Single pooled muzzle-flash PointLight + cone
    this.muzzleLight = new THREE.PointLight(0xffcb78, 0, 12, 1.8);
    this.muzzleLight.position.set(0.0, 0.05, -0.44);
    this.muzzleLight.castShadow = false;
    this.root.add(this.muzzleLight);

    const flashGeo = new THREE.ConeGeometry(0.058, 0.2, 6);
    flashGeo.rotateX(-Math.PI / 2);
    this.flashMat = new THREE.MeshBasicMaterial({
      color: 0xffe29c,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.muzzleMesh = new THREE.Mesh(flashGeo, this.flashMat);
    this.muzzleMesh.position.set(0, 0.04, -0.34);
    this.muzzleMesh.visible = false;
    this.root.add(this.muzzleMesh);

    // Pooled world-space FX: bullet tracers + impact sparks/blood particles + smoke puff
    this._initTracerPool();
    this._initParticlePool();

    // State
    this.activeIndex = 0;
    this.ammo = WEAPONS.map((w) => ({
      mag: w.magSize,
      reserve: w.reserveMax,
    }));

    this.cooldown = 0;
    this.reloadTimer = 0;
    this.reloadDuration = 1.0;
    this.flashTimer = 0;
    this.recoilZ = 0;
    this.recoilRot = 0;
    this.sprintBlend = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.swayVelX = 0;
    this.swayVelY = 0;
    this.bobTime = 0;
    this.enabled = true;

    this._rayOrigin = new THREE.Vector3();
    this._rayDir = new THREE.Vector3();
    this._muzzleWorld = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._impactPt = new THREE.Vector3();

    this._bindEvents();
    this.applyProfile();
    this._emitAmmo();
  }

  _buildPistolAttachments() {
    const group = new THREE.Group();
    const extMag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.085, 0.048), this.attachMat);
    extMag.position.set(0, -0.115, 0.09);

    const sight = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, 0.055), this.attachMat);
    frame.position.set(0, 0.08, 0.02);
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), this.dotMat);
    dot.position.set(0, 0.082, 0.048);
    sight.add(frame, dot);

    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.16, 8), this.attachMat);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.038, -0.26);

    group.add(extMag, sight, suppressor);
    return { group, extMag, sight, suppressor };
  }

  _buildShotgunAttachments() {
    const group = new THREE.Group();
    const extMag = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.22, 6), this.attachMat);
    extMag.rotation.x = Math.PI / 2;
    extMag.position.set(0, 0.008, -0.49);

    const sight = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.04, 0.065), this.attachMat);
    frame.position.set(0, 0.088, 0.01);
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.01), this.dotMat);
    dot.position.set(0, 0.09, 0.045);
    sight.add(frame, dot);

    const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.056, 0.09), this.attachMat);
    muzzleBrake.position.set(0, 0.048, -0.57);

    group.add(extMag, sight, muzzleBrake);
    return { group, extMag, sight, suppressor: muzzleBrake };
  }

  _buildRifleAttachments() {
    const group = new THREE.Group();
    const extMag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.14, 0.068), this.attachMat);
    extMag.rotation.x = 0.22;
    extMag.position.set(0, -0.1, -0.09);

    const sight = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.038, 0.075), this.attachMat);
    frame.position.set(0, 0.095, -0.02);
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.011, 0.011), this.dotMat);
    dot.position.set(0, 0.098, 0.02);
    sight.add(frame, dot);

    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 8), this.attachMat);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.048, -0.6);

    group.add(extMag, sight, suppressor);
    return { group, extMag, sight, suppressor };
  }

  _buildRifleModel() {
    const b = { metal: [], wood: [], sleeve: [], glove: [] };
    const receiver = new THREE.BoxGeometry(0.062, 0.076, 0.34);
    receiver.translate(0, 0.038, -0.02);
    const barrel = new THREE.CylinderGeometry(0.015, 0.016, 0.42, 7);
    barrel.rotateX(Math.PI / 2);
    barrel.translate(0, 0.048, -0.34);
    const handguard = new THREE.BoxGeometry(0.056, 0.062, 0.24);
    handguard.translate(0, 0.034, -0.26);
    const mag = new THREE.BoxGeometry(0.034, 0.12, 0.062);
    mag.rotateX(0.22);
    mag.translate(0, -0.055, -0.09);
    b.metal.push(normGeo(receiver), normGeo(barrel), normGeo(handguard), normGeo(mag));
    receiver.dispose();
    barrel.dispose();
    handguard.dispose();
    mag.dispose();

    const stock = new THREE.BoxGeometry(0.054, 0.095, 0.22);
    stock.translate(0, 0.018, 0.24);
    const grip = new THREE.BoxGeometry(0.046, 0.11, 0.058);
    grip.rotateX(0.22);
    grip.translate(0, -0.052, 0.085);
    b.wood.push(normGeo(stock), normGeo(grip));
    stock.dispose();
    grip.dispose();

    this._buildGlove(b, 0.005, -0.055, 0.09, 0.072, 0.068, 0.088);
    this._buildGlove(b, -0.014, -0.016, -0.22, 0.078, 0.062, 0.096);
    this._buildArmSegment(b, 0.052, -0.11, 0.26, 0.18, -0.2, 0, 0.30);
    this._buildArmSegment(b, -0.11, -0.09, -0.06, 0.18, 0.44, 0, 0.34);

    return this._mergeBuckets(b);
  }

  getWeaponStats(index = this.activeIndex) {
    const base = WEAPONS[index];
    if (!this.profile) return base;
    const up = this.profile.data.weaponUpgrades[base.id] || { damageLvl: 1, magLvl: 1, reloadLvl: 1, skin: 'matte' };
    return {
      ...base,
      damage: Math.round(base.damage * (1 + (up.damageLvl - 1) * 0.22)),
      magSize: base.magSize + (up.magLvl - 1) * (base.id === 'shotgun' ? 2 : 4),
      reloadTime: Math.max(0.48, base.reloadTime * (1 - (up.reloadLvl - 1) * 0.16)),
      skin: up.skin,
      maxLvl: Math.max(up.damageLvl, up.magLvl, up.reloadLvl),
      magLvl: up.magLvl,
      damageLvl: up.damageLvl,
      reloadLvl: up.reloadLvl,
    };
  }

  applyProfile() {
    if (!this.profile) return;

    // Sync equipped gloves & jacket sleeve colors to first-person arms
    const torso = getClothingById(this.profile.data.equippedOutfit.torso);
    const gloves = getClothingById(this.profile.data.equippedOutfit.gloves);
    this.sleeveMat.color.setHex(torso.color);
    this.gloveMat.color.setHex(gloves.color);

    // Sync skin & attachments for active weapon
    const stats = this.getWeaponStats(this.activeIndex);
    const skin = getSkinById(stats.skin);
    this.metalMat.color.setHex(skin.metal);
    this.woodMat.color.setHex(skin.wood);

    // Toggle visible 3D attachments on both weapons based on max upgrade level
    for (let i = 0; i < WEAPONS.length; i++) {
      const s = this.getWeaponStats(i);
      const att = this.attachments[i];
      att.extMag.visible = s.maxLvl >= 2;
      att.sight.visible = s.maxLvl >= 3;
      att.suppressor.visible = s.maxLvl >= 4;
      // Top up magazine if upgraded
      if (this.ammo[i].mag > s.magSize) this.ammo[i].mag = s.magSize;
    }

    this._emitAmmo();
  }

  _buildArmSegment(buckets, x, y, z, rx, ry, rz, len = 0.28) {
    const sleeve = new THREE.BoxGeometry(0.088, 0.078, len);
    sleeve.rotateX(rx);
    sleeve.rotateY(ry);
    sleeve.rotateZ(rz);
    sleeve.translate(x, y, z);
    buckets.sleeve.push(normGeo(sleeve));
    sleeve.dispose();
  }

  _buildGlove(buckets, x, y, z, sx = 0.074, sy = 0.068, sz = 0.085) {
    const hand = new THREE.BoxGeometry(sx, sy, sz);
    hand.translate(x, y, z);
    buckets.glove.push(normGeo(hand));
    hand.dispose();
  }

  _mergeBuckets(buckets) {
    const group = new THREE.Group();
    const matMap = {
      metal: this.metalMat,
      wood: this.woodMat,
      sleeve: this.sleeveMat,
      glove: this.gloveMat,
    };
    for (const [k, geos] of Object.entries(buckets)) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, matMap[k]);
      group.add(mesh);
    }
    return group;
  }

  _buildPistolModel() {
    const b = { metal: [], wood: [], sleeve: [], glove: [] };
    const slide = new THREE.BoxGeometry(0.056, 0.06, 0.24);
    slide.translate(0, 0.036, 0.0);
    const barrel = new THREE.CylinderGeometry(0.015, 0.015, 0.14, 6);
    barrel.rotateX(Math.PI / 2);
    barrel.translate(0, 0.038, -0.11);
    b.metal.push(normGeo(slide), normGeo(barrel));
    slide.dispose();
    barrel.dispose();

    const grip = new THREE.BoxGeometry(0.048, 0.13, 0.065);
    grip.rotateX(0.24);
    grip.translate(0, -0.05, 0.075);
    b.wood.push(normGeo(grip));
    grip.dispose();

    // Two-handed gloved grip + stylized forearms
    this._buildGlove(b, 0.005, -0.05, 0.08, 0.074, 0.07, 0.09);
    this._buildGlove(b, -0.04, -0.058, 0.055, 0.062, 0.062, 0.085);
    this._buildArmSegment(b, 0.04, -0.1, 0.24, 0.18, -0.18, 0, 0.30);
    this._buildArmSegment(b, -0.13, -0.12, 0.22, 0.22, 0.42, 0, 0.30);

    return this._mergeBuckets(b);
  }

  _buildShotgunModel() {
    const b = { metal: [], wood: [], sleeve: [], glove: [] };
    const receiver = new THREE.BoxGeometry(0.068, 0.075, 0.28);
    receiver.translate(0, 0.03, 0.0);
    const barrel = new THREE.CylinderGeometry(0.02, 0.02, 0.56, 7);
    barrel.rotateX(Math.PI / 2);
    barrel.translate(0, 0.048, -0.26);
    const tube = new THREE.CylinderGeometry(0.016, 0.016, 0.44, 6);
    tube.rotateX(Math.PI / 2);
    tube.translate(0, 0.008, -0.21);
    b.metal.push(normGeo(receiver), normGeo(barrel), normGeo(tube));
    receiver.dispose();
    barrel.dispose();
    tube.dispose();

    const stock = new THREE.BoxGeometry(0.06, 0.11, 0.24);
    stock.rotateX(0.18);
    stock.translate(0, -0.035, 0.21);
    const pump = new THREE.BoxGeometry(0.064, 0.048, 0.15);
    pump.translate(0, 0.002, -0.22);
    b.wood.push(normGeo(stock), normGeo(pump));
    stock.dispose();
    pump.dispose();

    // Right trigger hand + left forend pump hand + forearms
    this._buildGlove(b, 0.005, -0.055, 0.12, 0.078, 0.07, 0.09);
    this._buildGlove(b, -0.012, -0.02, -0.21, 0.08, 0.065, 0.10);
    this._buildArmSegment(b, 0.055, -0.11, 0.29, 0.18, -0.2, 0, 0.30);
    this._buildArmSegment(b, -0.11, -0.09, -0.05, 0.18, 0.44, 0, 0.34);

    return this._mergeBuckets(b);
  }

  _initTracerPool() {
    this.tracers = [];
    this.tracerPositions = new Float32Array(MAX_TRACERS * 6);
    this.tracerGeo = new THREE.BufferGeometry();
    this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(this.tracerPositions, 3));
    this.tracerMat = new THREE.LineBasicMaterial({
      color: 0xffe4a8,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.tracerLines = new THREE.LineSegments(this.tracerGeo, this.tracerMat);
    this.tracerLines.frustumCulled = false;
    this.tracerLines.name = 'BulletTracers';
    this.scene.add(this.tracerLines);
  }

  _initParticlePool() {
    this.particles = [];
    this.partPos = new Float32Array(MAX_PARTICLES * 3);
    this.partCol = new Float32Array(MAX_PARTICLES * 3);
    this.partGeo = new THREE.BufferGeometry();
    this.partGeo.setAttribute('position', new THREE.BufferAttribute(this.partPos, 3));
    this.partGeo.setAttribute('color', new THREE.BufferAttribute(this.partCol, 3));
    this.partMat = new THREE.PointsMaterial({
      size: 0.12,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.partPoints = new THREE.Points(this.partGeo, this.partMat);
    this.partPoints.frustumCulled = false;
    this.partPoints.name = 'ImpactParticles';
    this.scene.add(this.partPoints);
  }

  _spawnTracer(start, end) {
    if (this.tracers.length >= MAX_TRACERS) this.tracers.shift();
    this.tracers.push({
      ax: start.x,
      ay: start.y,
      az: start.z,
      bx: end.x,
      by: end.y,
      bz: end.z,
      life: 0.055,
    });
  }

  _spawnBurst(pos, colorHex, count = 8, speed = 4.2, gravity = 9.8, life = 0.35) {
    const col = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
      this.particles.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: (Math.random() - 0.5) * speed,
        vy: Math.random() * speed * 0.75 + 0.3,
        vz: (Math.random() - 0.5) * speed,
        r: col.r,
        g: col.g,
        b: col.b,
        gravity,
        life: life * (0.7 + Math.random() * 0.5),
      });
    }
  }

  _bindEvents() {
    this._onMouseDown = (e) => {
      if (!this.enabled || !this.isLockedFn()) return;
      if (e.button === 0) {
        this.mouseDown = true;
        this.shoot();
      } else if (e.button === 2) {
        this.setAds(true);
      }
    };

    this._onMouseUp = (e) => {
      if (e.button === 0) {
        this.mouseDown = false;
      } else if (e.button === 2) {
        this.setAds(false);
      }
    };

    this._onContextMenu = (e) => {
      e.preventDefault();
    };

    this._onMouseMove = (e) => {
      if (!this.enabled || !this.isLockedFn()) return;
      // Inject mouse-look inertia into spring-damped weapon sway
      this.swayVelX += THREE.MathUtils.clamp(-e.movementX * 0.00055, -0.025, 0.025);
      this.swayVelY += THREE.MathUtils.clamp(e.movementY * 0.00045, -0.02, 0.02);
    };

    this._onKeyDown = (e) => {
      if (!this.enabled || e.repeat) return;
      if (e.code === 'Digit1') this.switchWeapon(0);
      if (e.code === 'Digit2') this.switchWeapon(1);
      if (e.code === 'Digit3') this.switchWeapon(2);
      if (e.code === 'KeyR') this.reload();
    };

    this._onWheel = (e) => {
      if (!this.enabled || !this.isLockedFn()) return;
      this.swapNextWeapon(e.deltaY > 0 ? 1 : -1);
    };

    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('wheel', this._onWheel, { passive: true });
  }

  getActiveWeapon() {
    return this.getWeaponStats(this.activeIndex);
  }

  getAmmoState() {
    const w = this.getActiveWeapon();
    const a = this.ammo[this.activeIndex];
    return {
      weaponName: w.name,
      mag: a.mag,
      magSize: w.magSize,
      reserve: a.reserve,
      reloading: this.reloadTimer > 0,
    };
  }

  _emitAmmo() {
    this.onAmmoChange?.(this.getAmmoState());
  }

  reset() {
    this.activeIndex = 0;
    this.ammo = WEAPONS.map((_, i) => {
      const w = this.getWeaponStats(i);
      return {
        mag: w.magSize,
        reserve: w.reserveMax,
      };
    });
    this.cooldown = 0;
    this.reloadTimer = 0;
    this.flashTimer = 0;
    this.recoilZ = 0;
    this.recoilRot = 0;
    this.sprintBlend = 0;
    this.tracers.length = 0;
    this.particles.length = 0;
    this.models[0].visible = true;
    this.models[1].visible = false;
    this.models[2].visible = false;
    this.mouseDown = false;
    this.muzzleLight.intensity = 0;
    this.muzzleMesh.visible = false;
    this.applyProfile();
  }

  injectLookSway(dx, dy) {
    this.swayVelX += THREE.MathUtils.clamp(-dx * 0.00055, -0.025, 0.025);
    this.swayVelY += THREE.MathUtils.clamp(dy * 0.00045, -0.02, 0.02);
  }

  swapNextWeapon(step = 1) {
    for (let i = 1; i <= WEAPONS.length; i++) {
      const next = (this.activeIndex + step * i + WEAPONS.length * 2) % WEAPONS.length;
      const wId = WEAPONS[next].id;
      if (!this.profile || this.profile.hasWeapon(wId)) {
        this.switchWeapon(next);
        return;
      }
    }
  }

  switchWeapon(index) {
    if (index === this.activeIndex || index < 0 || index >= WEAPONS.length) return;
    if (this.profile && !this.profile.hasWeapon(WEAPONS[index].id)) return;
    this.activeIndex = index;
    this.reloadTimer = 0;
    this.cooldown = 0.18;
    this.models[0].visible = index === 0;
    this.models[1].visible = index === 1;
    this.models[2].visible = index === 2;
    this.applyProfile();
  }

  addAmmo(pistolReserve = 24, shotgunReserve = 8, rifleReserve = 30) {
    this.ammo[0].reserve = Math.min(this.ammo[0].reserve + pistolReserve, WEAPONS[0].reserveMax + 60);
    this.ammo[1].reserve = Math.min(this.ammo[1].reserve + shotgunReserve, WEAPONS[1].reserveMax + 32);
    if (!this.profile || this.profile.hasWeapon('rifle')) {
      this.ammo[2].reserve = Math.min(this.ammo[2].reserve + rifleReserve, WEAPONS[2].reserveMax + 120);
    }
    this._emitAmmo();
  }

  refillAllWeapons() {
    for (let i = 0; i < WEAPONS.length; i++) {
      const s = this.getWeaponStats(i);
      this.ammo[i].mag = s.magSize;
      this.ammo[i].reserve = s.reserveMax;
    }
    this.reloadTimer = 0;
    this._emitAmmo();
  }

  reload() {
    const w = this.getActiveWeapon();
    const a = this.ammo[this.activeIndex];
    if (this.reloadTimer > 0) return;
    if (a.mag >= w.magSize || a.reserve <= 0) return;

    this.reloadDuration = w.reloadTime;
    this.reloadTimer = w.reloadTime;
    this.onAudioEvent?.('reload', w.id === 'shotgun');
    this._emitAmmo();
  }

  setAds(active) {
    const next = !!active && this.enabled;
    if (next === this.isAiming) return;
    this.isAiming = next;
    const stats = this.getWeaponStats(this.activeIndex);
    this.onAdsChange?.(this.isAiming, stats.maxLvl >= 3);
  }

  toggleAds() {
    this.setAds(!this.isAiming);
  }

  shoot() {
    if (this.cooldown > 0 || this.reloadTimer > 0) return;

    const w = this.getActiveWeapon();
    const a = this.ammo[this.activeIndex];

    if (a.mag <= 0) {
      this.cooldown = 0.25;
      this.onAudioEvent?.('empty', false);
      this.reload();
      return;
    }

    a.mag -= 1;
    this.cooldown = w.fireRate;
    const recoilScale = this.isAiming ? 0.5 : 1.0;
    this.recoilZ = w.recoilKickZ * recoilScale;
    this.recoilRot = w.recoilKickRot * recoilScale;

    // Pooled muzzle flash
    this.flashTimer = 0.055;
    this.muzzleLight.intensity = w.flashIntensity;
    this.muzzleMesh.visible = true;
    this.muzzleMesh.position.z = w.id === 'shotgun' ? -0.62 : -0.32;
    this.muzzleMesh.rotation.z = Math.random() * Math.PI * 2;
    this.muzzleMesh.getWorldPosition(this._muzzleWorld);

    // Subtle rising muzzle smoke puff
    this._spawnBurst(this._muzzleWorld, 0x8e969f, w.id === 'shotgun' ? 6 : 3, 1.0, -1.6, 0.36);

    this.onAudioEvent?.(w.id, w.id === 'shotgun');
    this.onRecoil?.(w.recoilPitch * recoilScale, (w.id === 'shotgun' ? 0.018 : 0.008) * recoilScale);

    this.camera.getWorldPosition(this._rayOrigin);
    this.camera.getWorldDirection(this._rayDir);
    this._right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this._up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);

    let anyHit = false;
    let anyHeadshot = false;
    let anyKill = false;

    const effSpread = w.spread * (this.isAiming ? 0.5 : 1.0);
    for (let p = 0; p < w.pellets; p++) {
      const dir = this._rayDir.clone();
      if (effSpread > 0) {
        dir.addScaledVector(this._right, (Math.random() - 0.5) * effSpread * 2);
        dir.addScaledVector(this._up, (Math.random() - 0.5) * effSpread * 2);
        dir.normalize();
      }
      const res = this.onShootRay?.(this._rayOrigin, dir, w.damage, w.range);

      const hitDist = res?.dist ?? Math.min(w.range, 36);
      this._impactPt.copy(this._rayOrigin).addScaledVector(dir, hitDist);
      this._spawnTracer(this._muzzleWorld, this._impactPt);

      if (res?.hit) {
        anyHit = true;
        if (res.headshot) anyHeadshot = true;
        if (res.killed) anyKill = true;
        this.onHitPoint?.(this._impactPt, res.damage ?? (res.headshot ? w.damage * 2 : w.damage), res.headshot);
        // Blood burst on zombie hit
        this._spawnBurst(
          this._impactPt,
          res.headshot ? 0xd92626 : 0x8a1818,
          res.headshot ? 12 : 7,
          res.headshot ? 5.2 : 3.6,
          10.5,
          0.38
        );
      } else {
        // Subtle spark/dust puff at end of shot
        this._spawnBurst(this._impactPt, 0xffd185, 2, 2.2, 8.0, 0.22);
      }
    }

    if (anyHit) {
      this.onHitFeedback?.(anyHeadshot, anyKill);
    }

    this._emitAmmo();
  }

  update(dt, moveSpeedRatio = 0, isSprinting = false) {
    this.bobTime += dt;
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);

    // Full-auto firing while holding Left-Click on desktop
    if (this.mouseDown && this.enabled && this.isLockedFn() && this.getActiveWeapon().fullAuto) {
      this.shoot();
    }

    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        const w = this.getActiveWeapon();
        const a = this.ammo[this.activeIndex];
        const needed = w.magSize - a.mag;
        const loaded = Math.min(needed, a.reserve);
        a.mag += loaded;
        a.reserve -= loaded;
        this._emitAmmo();
      }
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.muzzleLight.intensity = 0;
        this.muzzleMesh.visible = false;
      } else {
        this.muzzleLight.intensity *= 0.72;
      }
    }

    // Spring-damped mouse sway
    const springK = 140;
    const damping = 14;
    this.swayVelX += (-this.swayX * springK - this.swayVelX * damping) * dt;
    this.swayVelY += (-this.swayY * springK - this.swayVelY * damping) * dt;
    this.swayX = THREE.MathUtils.clamp(this.swayX + this.swayVelX * dt, -0.055, 0.055);
    this.swayY = THREE.MathUtils.clamp(this.swayY + this.swayVelY * dt, -0.045, 0.045);

    // Sprint tilt blend (lowers & tilts weapon diagonally)
    const sprintTarget = isSprinting && moveSpeedRatio > 0.45 && this.reloadTimer <= 0 ? 1 : 0;
    this.sprintBlend += (sprintTarget - this.sprintBlend) * (1 - Math.exp(-10 * dt));

    // Recoil recovery
    const decay = 1 - Math.exp(-16 * dt);
    this.recoilZ += (0 - this.recoilZ) * decay;
    this.recoilRot += (0 - this.recoilRot) * decay;

    // Smooth ADS blend + FOV zoom (75 -> 56)
    const adsTarget = this.isAiming && this.reloadTimer <= 0 ? 1 : 0;
    this.adsBlend += (adsTarget - this.adsBlend) * (1 - Math.exp(-14 * dt));
    const targetFov = THREE.MathUtils.lerp(this.hipFov, this.adsFov, this.adsBlend);
    if (Math.abs(this.camera.fov - targetFov) > 0.04) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // Walking bob (subtler when aiming down sights)
    const bobScale = THREE.MathUtils.lerp(1.0, 0.28, this.adsBlend);
    const bobAmp = (0.005 + 0.015 * moveSpeedRatio) * bobScale;
    const bobFreq = isSprinting ? 10.5 : 6.4;
    const bobX = Math.cos(this.bobTime * bobFreq * 0.5) * bobAmp;
    const bobY = Math.sin(this.bobTime * bobFreq) * bobAmp * 0.65;

    // Reload dip curve
    const reloadProgress = this.reloadTimer > 0 ? 1 - this.reloadTimer / this.reloadDuration : 0;
    const reloadDip = this.reloadTimer > 0 ? Math.sin(reloadProgress * Math.PI) : 0;

    // Lerp viewmodel to center when ADS
    const restX = THREE.MathUtils.lerp(this.basePos.x, 0.0, this.adsBlend);
    const restY = THREE.MathUtils.lerp(this.basePos.y, -0.095, this.adsBlend);
    const restZ = THREE.MathUtils.lerp(this.basePos.z, -0.31, this.adsBlend);

    this.root.position.set(
      restX + this.swayX * bobScale + bobX - this.sprintBlend * 0.06 * (1 - this.adsBlend),
      restY + this.swayY * bobScale + bobY - this.sprintBlend * 0.065 * (1 - this.adsBlend) - reloadDip * 0.16,
      restZ + this.recoilZ + this.sprintBlend * 0.04 * (1 - this.adsBlend)
    );

    this.root.rotation.set(
      this.recoilRot - this.sprintBlend * 0.24 * (1 - this.adsBlend) - reloadDip * 0.62,
      this.sprintBlend * 0.42 * (1 - this.adsBlend) + reloadDip * 0.18,
      -bobX * 1.4 - this.sprintBlend * 0.35 * (1 - this.adsBlend) + reloadDip * 0.28
    );

    this._updateTracers(dt);
    this._updateParticles(dt);
  }

  _updateTracers(dt) {
    let write = 0;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.tracers.splice(i, 1);
        continue;
      }
      this.tracerPositions[write++] = tr.ax;
      this.tracerPositions[write++] = tr.ay;
      this.tracerPositions[write++] = tr.az;
      this.tracerPositions[write++] = tr.bx;
      this.tracerPositions[write++] = tr.by;
      this.tracerPositions[write++] = tr.bz;
    }
    this.tracerGeo.setDrawRange(0, write / 3);
    this.tracerGeo.attributes.position.needsUpdate = true;
  }

  _updateParticles(dt) {
    let write = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const idx = write * 3;
      this.partPos[idx] = p.x;
      this.partPos[idx + 1] = p.y;
      this.partPos[idx + 2] = p.z;
      this.partCol[idx] = p.r;
      this.partCol[idx + 1] = p.g;
      this.partCol[idx + 2] = p.b;
      write++;
    }
    this.partGeo.setDrawRange(0, write);
    this.partGeo.attributes.position.needsUpdate = true;
    this.partGeo.attributes.color.needsUpdate = true;
  }

  dispose() {
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('wheel', this._onWheel);

    this.metalMat.dispose();
    this.woodMat.dispose();
    this.sleeveMat.dispose();
    this.gloveMat.dispose();
    this.attachMat.dispose();
    this.dotMat.dispose();
    this.flashMat.dispose();
    this.muzzleMesh.geometry.dispose();

    this.tracerGeo.dispose();
    this.tracerMat.dispose();
    this.scene.remove(this.tracerLines);

    this.partGeo.dispose();
    this.partMat.dispose();
    this.scene.remove(this.partPoints);

    this.camera.remove(this.root);
  }
}
