import * as THREE from 'three';

const GRAVITY = 18.0;
const FUSE_TIME = 2.2;
const BLAST_RADIUS = 7.0;
const MAX_SHRAPNEL = 120;

/**
 * Frag Grenade physics, glowing pin, 2.2s fuse, shockwave ring, flash PointLight,
 * pooled shrapnel/smoke burst, AoE damage callback, and multiplayer throw sync.
 */
export class GrenadeManager {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.getTerrainHeight = options.getTerrainHeight ?? (() => 0);
    this.collidesFn = options.collidesFn ?? (() => false);
    this.onDetonate = options.onDetonate ?? null; // (pos, radius, throwerId, isLocal)
    this.onExplodeFX = options.onExplodeFX ?? null; // () => sound + shake

    this.group = new THREE.Group();
    this.group.name = 'GrenadePool';
    this.scene.add(this.group);

    this.grenades = [];
    this.shockwaves = [];

    // Shared geometries & materials
    this.bodyGeo = new THREE.SphereGeometry(0.13, 8, 6);
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0x344230,
      roughness: 0.72,
      metalness: 0.25,
    });
    this.pinGeo = new THREE.SphereGeometry(0.055, 6, 5);
    this.pinMat = new THREE.MeshBasicMaterial({ color: 0xff5a36 });

    this.waveGeo = new THREE.RingGeometry(0.25, 0.55, 24);
    this.waveGeo.rotateX(-Math.PI / 2);

    // Single pooled explosion flash PointLight (zero shadow cost)
    this.flashLight = new THREE.PointLight(0xffb86c, 0, 26, 1.4);
    this.flashLight.castShadow = false;
    this.scene.add(this.flashLight);
    this.flashTimer = 0;

    // Pooled shrapnel & smoke particles (1 draw call)
    this.particles = [];
    this.partPos = new Float32Array(MAX_SHRAPNEL * 3);
    this.partCol = new Float32Array(MAX_SHRAPNEL * 3);
    this.partGeo = new THREE.BufferGeometry();
    this.partGeo.setAttribute('position', new THREE.BufferAttribute(this.partPos, 3));
    this.partGeo.setAttribute('color', new THREE.BufferAttribute(this.partCol, 3));
    this.partMat = new THREE.PointsMaterial({
      size: 0.24,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.partPoints = new THREE.Points(this.partGeo, this.partMat);
    this.partPoints.frustumCulled = false;
    this.group.add(this.partPoints);
  }

  throwGrenade(x, y, z, vx, vy, vz, throwerId = 'local', isLocal = true) {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
    const pin = new THREE.Mesh(this.pinGeo, this.pinMat);
    pin.position.set(0, 0.14, 0);
    mesh.add(body, pin);
    mesh.position.set(x, y, z);
    this.group.add(mesh);

    this.grenades.push({
      mesh,
      pin,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      fuse: FUSE_TIME,
      throwerId,
      isLocal,
    });
  }

  _detonate(g) {
    this.group.remove(g.mesh);

    // Flash light burst
    this.flashLight.position.set(g.x, g.y + 0.5, g.z);
    this.flashLight.intensity = 28.0;
    this.flashTimer = 0.22;

    // Expanding shockwave ring
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0xffd28a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const wave = new THREE.Mesh(this.waveGeo, waveMat);
    wave.position.set(g.x, this.getTerrainHeight(g.x, g.z) + 0.15, g.z);
    this.group.add(wave);
    this.shockwaves.push({ mesh: wave, mat: waveMat, age: 0, maxAge: 0.48 });

    // Pooled shrapnel + fire + dark smoke burst
    for (let i = 0; i < 42; i++) {
      if (this.particles.length >= MAX_SHRAPNEL) this.particles.shift();
      const angle = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 11.5;
      const isSmoke = i > 26;
      const col = isSmoke
        ? { r: 0.25, g: 0.25, b: 0.27 }
        : i % 2 === 0
          ? { r: 1.0, g: 0.65, b: 0.2 }
          : { r: 1.0, g: 0.9, b: 0.65 };

      this.particles.push({
        x: g.x,
        y: g.y + 0.2,
        z: g.z,
        vx: Math.cos(angle) * spd * (isSmoke ? 0.45 : 1),
        vy: (isSmoke ? 2.8 : 4.5) + Math.random() * (isSmoke ? 3.5 : 7.5),
        vz: Math.sin(angle) * spd * (isSmoke ? 0.45 : 1),
        r: col.r,
        g: col.g,
        b: col.b,
        gravity: isSmoke ? -1.8 : 15.0,
        life: isSmoke ? 0.75 + Math.random() * 0.4 : 0.42 + Math.random() * 0.25,
      });
    }

    this.onExplodeFX?.({ x: g.x, y: g.y, z: g.z });
    this.onDetonate?.({ x: g.x, y: g.y, z: g.z }, BLAST_RADIUS, g.throwerId, g.isLocal);
  }

  update(dt) {
    // Update thrown grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;

      g.vy -= GRAVITY * dt;
      const nx = g.x + g.vx * dt;
      const nz = g.z + g.vz * dt;
      const ny = g.y + g.vy * dt;

      if (this.collidesFn(nx, g.z, 0.16)) {
        g.vx *= -0.45;
      } else {
        g.x = nx;
      }
      if (this.collidesFn(g.x, nz, 0.16)) {
        g.vz *= -0.45;
      } else {
        g.z = nz;
      }

      const groundY = this.getTerrainHeight(g.x, g.z) + 0.14;
      if (ny <= groundY) {
        g.y = groundY;
        if (Math.abs(g.vy) > 1.2) {
          g.vy = -g.vy * 0.42;
          g.vx *= 0.72;
          g.vz *= 0.72;
        } else {
          g.vy = 0;
          g.vx *= 0.85;
          g.vz *= 0.85;
        }
      } else {
        g.y = ny;
      }

      g.mesh.position.set(g.x, g.y, g.z);
      g.mesh.rotation.x += g.vz * dt * 2.5;
      g.mesh.rotation.z -= g.vx * dt * 2.5;

      // Blink pin faster as fuse nears zero
      const blinkRate = g.fuse < 0.7 ? 24 : 9;
      g.pin.visible = Math.sin(g.fuse * blinkRate) > 0;

      if (g.fuse <= 0) {
        this.grenades.splice(i, 1);
        this._detonate(g);
      }
    }

    // Flash light decay
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.flashLight.intensity *= Math.exp(-dt * 12);
      if (this.flashTimer <= 0) this.flashLight.intensity = 0;
    }

    // Expanding shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      w.age += dt;
      const t = w.age / w.maxAge;
      if (t >= 1) {
        w.mat.dispose();
        this.group.remove(w.mesh);
        this.shockwaves.splice(i, 1);
        continue;
      }
      w.mesh.scale.setScalar(1 + t * 14);
      w.mat.opacity = 0.82 * (1 - t);
    }

    // Pooled particles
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
    this.bodyGeo.dispose();
    this.bodyMat.dispose();
    this.pinGeo.dispose();
    this.pinMat.dispose();
    this.waveGeo.dispose();
    this.partGeo.dispose();
    this.partMat.dispose();
    for (const w of this.shockwaves) w.mat.dispose();
    this.scene.remove(this.flashLight);
    this.scene.remove(this.group);
  }
}
