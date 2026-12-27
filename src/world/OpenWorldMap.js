import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const WORLD_SIZE = 160;
export const HALF_WORLD = WORLD_SIZE * 0.5;

/**
 * 160m x 160m fenced night valley with 3 enterable buildings (Main Cabin, Storage Barn,
 * Guard Shed), scattered instanced pine trees and rocks, and merged static geometry
 * by material for minimal draw calls.
 */
export class OpenWorldMap {
  constructor(options = {}) {
    this.getTerrainHeight = options.getTerrainHeight ?? this._defaultTerrainHeight;
    this.group = new THREE.Group();
    this.group.name = 'OpenWorldMap';

    // Define the 3 enterable buildings
    this.houses = [
      {
        name: 'Main Cabin',
        centerX: 0,
        centerZ: -14,
        width: 9,
        depth: 8,
        height: 3.4,
        doorWidth: 2.1,
        doorHeight: 2.45,
        doorSide: 'south', // +Z
        wallThickness: 0.28,
        hasLight: true,
        lightColor: 0xffad5e,
        lightIntensity: 7.5,
      },
      {
        name: 'Storage Barn',
        centerX: -28,
        centerZ: -32,
        width: 12,
        depth: 9,
        height: 4.1,
        doorWidth: 2.8,
        doorHeight: 2.9,
        doorSide: 'south', // +Z
        wallThickness: 0.32,
        hasLight: true,
        lightColor: 0xff9452,
        lightIntensity: 6.5,
      },
      {
        name: 'Guard Shed',
        centerX: 26,
        centerZ: -24,
        width: 6.2,
        depth: 6.2,
        height: 3.1,
        doorWidth: 1.9,
        doorHeight: 2.3,
        doorSide: 'west', // -X
        wallThickness: 0.24,
        hasLight: true,
        lightColor: 0xffe0a3,
        lightIntensity: 5.5,
      },
    ];

    this.colliders = []; // AABBs: { minX, maxX, minZ, maxZ }
    this.circleColliders = []; // { x, z, r } for trees & boulders
    this.indoorLights = [];

    this._buildTexturesAndMaterials();
    this._buildMergedStructuresAndFence();
    this._buildForestAndRocks();
  }

  _defaultTerrainHeight = (x, z) => {
    // Flatten around each of the 3 houses
    let flatMask = 1.0;
    for (let i = 0; i < this.houses.length; i++) {
      const h = this.houses[i];
      const dist = Math.hypot(x - h.centerX, z - h.centerZ);
      const rInner = Math.max(h.width, h.depth) * 0.68;
      const rOuter = rInner + 8.5;
      flatMask = Math.min(flatMask, THREE.MathUtils.smoothstep(dist, rInner, rOuter));
    }

    const hills =
      Math.sin(x * 0.055) * Math.cos(z * 0.05) * 1.15 +
      Math.sin(x * 0.14 + z * 0.11) * 0.28;

    return hills * flatMask;
  };

  isInsideAnyHouse(x, z, pad = 0.0) {
    for (let i = 0; i < this.houses.length; i++) {
      const h = this.houses[i];
      const hw = h.width * 0.5 + pad;
      const hd = h.depth * 0.5 + pad;
      if (Math.abs(x - h.centerX) < hw && Math.abs(z - h.centerZ) < hd) {
        return true;
      }
    }
    return false;
  }

  _buildTexturesAndMaterials() {
    const woodCanvas = document.createElement('canvas');
    woodCanvas.width = 256;
    woodCanvas.height = 256;
    const ctx = woodCanvas.getContext('2d');
    ctx.fillStyle = '#332821';
    ctx.fillRect(0, 0, 256, 256);

    const plankH = 32;
    for (let y = 0; y < 256; y += plankH) {
      const v = Math.floor((Math.random() - 0.5) * 16);
      ctx.fillStyle = `rgb(${56 + v}, ${43 + v}, ${34 + v})`;
      ctx.fillRect(0, y, 256, plankH - 2);
      ctx.fillStyle = '#15100c';
      ctx.fillRect(0, y + plankH - 2, 256, 2);
      for (let g = 0; g < 16; g++) {
        ctx.fillStyle = `rgba(18, 12, 8, ${0.12 + Math.random() * 0.14})`;
        ctx.fillRect(0, y + Math.random() * (plankH - 3), 256, 1);
      }
    }

    const woodTex = new THREE.CanvasTexture(woodCanvas);
    woodTex.wrapS = THREE.RepeatWrapping;
    woodTex.wrapT = THREE.RepeatWrapping;
    woodTex.repeat.set(2, 2);
    woodTex.colorSpace = THREE.SRGBColorSpace;

    this.materials = {
      wall: new THREE.MeshStandardMaterial({
        map: woodTex,
        roughness: 0.9,
        metalness: 0.02,
      }),
      floor: new THREE.MeshStandardMaterial({
        color: 0x2b221c,
        roughness: 0.86,
        metalness: 0.03,
      }),
      trim: new THREE.MeshStandardMaterial({
        color: 0x1a1410,
        roughness: 0.82,
      }),
      fence: new THREE.MeshStandardMaterial({
        color: 0x2d241c,
        roughness: 0.94,
      }),
      bulb: new THREE.MeshBasicMaterial({
        color: 0xffd092,
      }),
    };
  }

  _normalizeForMerge(geo) {
    // Ensure non-indexed with position, normal, uv for clean mergeGeometries
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return g;
  }

  _buildMergedStructuresAndFence() {
    const buckets = {
      wall: [],
      floor: [],
      trim: [],
      fence: [],
      bulb: [],
    };

    const pushBox = (bucket, x, y, z, sx, sy, sz, collide = false) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      g.translate(x, y, z);
      buckets[bucket].push(this._normalizeForMerge(g));
      g.dispose();

      if (collide) {
        this.colliders.push({
          minX: x - sx * 0.5,
          maxX: x + sx * 0.5,
          minZ: z - sz * 0.5,
          maxZ: z + sz * 0.5,
        });
      }
    };

    // Build all 3 enterable houses
    for (const h of this.houses) {
      const { centerX: cx, centerZ: cz, width: w, depth: d, height: ht, wallThickness: t, doorWidth, doorHeight, doorSide } = h;
      const baseY = this.getTerrainHeight(cx, cz);

      // Floor & ceiling
      pushBox('floor', cx, baseY + 0.04, cz, w, 0.08, d, false);
      pushBox('trim', cx, baseY + ht, cz, w + 0.4, 0.18, d + 0.4, false);

      // Pitched roof pyramid
      const roof = new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.35, 4);
      roof.rotateY(Math.PI / 4);
      roof.translate(cx, baseY + ht + 1.24, cz);
      buckets.trim.push(this._normalizeForMerge(roof));
      roof.dispose();

      // North wall (-Z)
      pushBox('wall', cx, baseY + ht * 0.5, cz - d * 0.5, w, ht, t, true);

      // East wall (+X)
      pushBox('wall', cx + w * 0.5, baseY + ht * 0.5, cz, t, ht, d, true);

      // South wall (+Z) — doorway if doorSide === 'south'
      const southZ = cz + d * 0.5;
      if (doorSide === 'south') {
        const sideW = (w - doorWidth) * 0.5;
        pushBox('wall', cx - doorWidth * 0.5 - sideW * 0.5, baseY + ht * 0.5, southZ, sideW, ht, t, true);
        pushBox('wall', cx + doorWidth * 0.5 + sideW * 0.5, baseY + ht * 0.5, southZ, sideW, ht, t, true);
        const lintelH = ht - doorHeight;
        pushBox('wall', cx, baseY + doorHeight + lintelH * 0.5, southZ, doorWidth, lintelH, t, false);
        pushBox('trim', cx - doorWidth * 0.5, baseY + doorHeight * 0.5, southZ + 0.04, 0.14, doorHeight, 0.36, false);
        pushBox('trim', cx + doorWidth * 0.5, baseY + doorHeight * 0.5, southZ + 0.04, 0.14, doorHeight, 0.36, false);
      } else {
        pushBox('wall', cx, baseY + ht * 0.5, southZ, w, ht, t, true);
      }

      // West wall (-X) — doorway if doorSide === 'west'
      const westX = cx - w * 0.5;
      if (doorSide === 'west') {
        const sideD = (d - doorWidth) * 0.5;
        pushBox('wall', westX, baseY + ht * 0.5, cz - doorWidth * 0.5 - sideD * 0.5, t, ht, sideD, true);
        pushBox('wall', westX, baseY + ht * 0.5, cz + doorWidth * 0.5 + sideD * 0.5, t, ht, sideD, true);
        const lintelH = ht - doorHeight;
        pushBox('wall', westX, baseY + doorHeight + lintelH * 0.5, cz, t, lintelH, doorWidth, false);
        pushBox('trim', westX - 0.04, baseY + doorHeight * 0.5, cz - doorWidth * 0.5, 0.36, doorHeight, 0.14, false);
        pushBox('trim', westX - 0.04, baseY + doorHeight * 0.5, cz + doorWidth * 0.5, 0.36, doorHeight, 0.14, false);
      } else {
        pushBox('wall', westX, baseY + ht * 0.5, cz, t, ht, d, true);
      }

      // Simple interior table / crate prop
      const tableZ = cz - d * 0.24;
      pushBox('trim', cx, baseY + 0.78, tableZ, 2.0, 0.08, 1.0, true);
      pushBox('trim', cx - 0.85, baseY + 0.38, tableZ - 0.35, 0.09, 0.76, 0.09, false);
      pushBox('trim', cx + 0.85, baseY + 0.38, tableZ - 0.35, 0.09, 0.76, 0.09, false);
      pushBox('trim', cx - 0.85, baseY + 0.38, tableZ + 0.35, 0.09, 0.76, 0.09, false);
      pushBox('trim', cx + 0.85, baseY + 0.38, tableZ + 0.35, 0.09, 0.76, 0.09, false);

      // Hanging glowing bulb geometry merged + lightweight PointLight
      if (h.hasLight) {
        const bulbGeo = new THREE.SphereGeometry(0.11, 8, 6);
        const by = baseY + ht - 0.65;
        bulbGeo.translate(cx, by, cz - d * 0.14);
        buckets.bulb.push(this._normalizeForMerge(bulbGeo));
        bulbGeo.dispose();

        const light = new THREE.PointLight(h.lightColor, h.lightIntensity, 16, 1.7);
        light.position.set(cx, by, cz - d * 0.14);
        light.castShadow = false;
        light.userData.baseIntensity = h.lightIntensity;
        light.userData.phase = Math.random() * 10;
        this.indoorLights.push(light);
        this.group.add(light);
      }
    }

    // Perimeter 160m x 160m wooden valley fence (merged into 1 draw call!)
    const fenceR = HALF_WORLD - 2;
    const postSpacing = 8;
    for (let p = -fenceR; p <= fenceR; p += postSpacing) {
      // North & South posts
      pushBox('fence', p, this.getTerrainHeight(p, -fenceR) + 1.0, -fenceR, 0.24, 2.2, 0.24, false);
      pushBox('fence', p, this.getTerrainHeight(p, fenceR) + 1.0, fenceR, 0.24, 2.2, 0.24, false);
      // West & East posts
      if (p > -fenceR && p < fenceR) {
        pushBox('fence', -fenceR, this.getTerrainHeight(-fenceR, p) + 1.0, p, 0.24, 2.2, 0.24, false);
        pushBox('fence', fenceR, this.getTerrainHeight(fenceR, p) + 1.0, p, 0.24, 2.2, 0.24, false);
      }
    }

    // Continuous rails on all 4 sides
    const railLen = fenceR * 2;
    const railHeights = [0.65, 1.45];
    for (const ry of railHeights) {
      pushBox('fence', 0, ry, -fenceR, railLen, 0.14, 0.1, false);
      pushBox('fence', 0, ry, fenceR, railLen, 0.14, 0.1, false);
      pushBox('fence', -fenceR, ry, 0, 0.1, 0.14, railLen, false);
      pushBox('fence', fenceR, ry, 0, 0.1, 0.14, railLen, false);
    }

    // Create 1 merged Mesh per material bucket (only 5 draw calls total!)
    for (const [key, geos] of Object.entries(buckets)) {
      if (geos.length === 0) continue;
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;

      const mesh = new THREE.Mesh(merged, this.materials[key]);
      mesh.name = `Merged_${key}`;
      const isEmissive = key === 'bulb';
      mesh.castShadow = !isEmissive && key !== 'floor';
      mesh.receiveShadow = !isEmissive;
      this.group.add(mesh);
    }
  }

  _buildForestAndRocks() {
    let seed = 90210;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Pine trees: 85 instances across 2 draw calls (trunks + canopies)
    const treeCount = 85;
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.36, 8.0, 6);
    trunkGeo.translate(0, 4.0, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x1e1a18, roughness: 0.96 });

    const canopyGeo = new THREE.ConeGeometry(1.9, 5.8, 6);
    canopyGeo.translate(0, 7.6, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x101915, roughness: 0.95 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
    trunks.castShadow = true;
    trunks.receiveShadow = true;
    canopies.castShadow = true;
    canopies.receiveShadow = true;
    trunks.name = 'PineTrunks';
    canopies.name = 'PineCanopies';

    const dummy = new THREE.Object3D();
    let placedTrees = 0;
    let attempts = 0;
    while (placedTrees < treeCount && attempts < treeCount * 12) {
      attempts++;
      const r = 13 + Math.sqrt(rand()) * 61;
      const a = rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r - 10;

      if (Math.abs(x) > HALF_WORLD - 5 || Math.abs(z) > HALF_WORLD - 5) continue;
      if (this.isInsideAnyHouse(x, z, 4.2)) continue;
      // Keep spawn sightline toward Main Cabin clear
      if (Math.abs(x) < 4.5 && z > -14 && z < 8) continue;

      const y = this.getTerrainHeight(x, z);
      const scale = 0.78 + rand() * 0.85;
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set(
        (rand() - 0.5) * 0.06,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 0.06
      );
      dummy.scale.set(scale * 0.9, scale, scale * 0.9);
      dummy.updateMatrix();

      trunks.setMatrixAt(placedTrees, dummy.matrix);
      canopies.setMatrixAt(placedTrees, dummy.matrix);
      this.circleColliders.push({ x, z, r: 0.42 * scale });
      placedTrees++;
    }
    trunks.count = placedTrees;
    canopies.count = placedTrees;
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    this.group.add(trunks, canopies);

    // Scattered boulders: 40 instances in 1 draw call
    const rockCount = 40;
    const rockGeo = new THREE.DodecahedronGeometry(0.9, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.94 });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    rocks.name = 'ValleyRocks';

    let placedRocks = 0;
    attempts = 0;
    while (placedRocks < rockCount && attempts < rockCount * 10) {
      attempts++;
      const r = 10 + Math.sqrt(rand()) * 62;
      const a = rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r - 10;

      if (Math.abs(x) > HALF_WORLD - 5 || Math.abs(z) > HALF_WORLD - 5) continue;
      if (this.isInsideAnyHouse(x, z, 3.0)) continue;
      if (Math.abs(x) < 3.0 && z > -10 && z < 6) continue;

      const y = this.getTerrainHeight(x, z);
      const sx = 0.7 + rand() * 1.1;
      const sy = 0.45 + rand() * 0.65;
      const sz = 0.7 + rand() * 1.1;
      dummy.position.set(x, y + sy * 0.25, z);
      dummy.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(placedRocks, dummy.matrix);

      this.circleColliders.push({ x, z, r: Math.max(sx, sz) * 0.68 });
      placedRocks++;
    }
    rocks.count = placedRocks;
    rocks.instanceMatrix.needsUpdate = true;
    this.group.add(rocks);
  }

  collides(x, z, radius = 0.38) {
    // Fence bounds
    const maxBound = HALF_WORLD - 2.6 - radius;
    if (Math.abs(x) > maxBound || Math.abs(z) > maxBound) return true;

    // Wall / table AABBs
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (
        x + radius > b.minX &&
        x - radius < b.maxX &&
        z + radius > b.minZ &&
        z - radius < b.maxZ
      ) {
        return true;
      }
    }

    // Tree trunk & rock circles
    for (let i = 0; i < this.circleColliders.length; i++) {
      const c = this.circleColliders[i];
      const dx = x - c.x;
      const dz = z - c.z;
      const minD = radius + c.r;
      if (dx * dx + dz * dz < minD * minD) return true;
    }

    return false;
  }

  update(elapsed) {
    // Subtle horror bulb flicker inside all 3 buildings
    for (let i = 0; i < this.indoorLights.length; i++) {
      const light = this.indoorLights[i];
      const p = light.userData.phase;
      const base = light.userData.baseIntensity;
      light.intensity =
        base * (0.88 + 0.08 * Math.sin(elapsed * 9.3 + p) + 0.04 * Math.sin(elapsed * 23.7 + p));
    }
  }
}
