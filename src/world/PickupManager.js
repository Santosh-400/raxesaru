import * as THREE from 'three';

/**
 * Glowing, slowly rotating in-house Ammo Crates (+24 Pistol / +8 Shotgun)
 * and Medkits (+40 HP), spawned inside the 3 buildings every new wave.
 * Synced authoritatively from Host to Clients in Multiplayer.
 */
export class PickupManager {
  constructor(scene, houses, getTerrainHeight = () => 0) {
    this.scene = scene;
    this.houses = houses || [];
    this.getTerrainHeight = getTerrainHeight;
    this.group = new THREE.Group();
    this.group.name = 'Pickups';
    this.scene.add(this.group);

    this.items = []; // { id, type: 'ammo' | 'medkit', x, y, z, collected }
    this.meshes = new Map(); // id -> Group
    this.nextId = 1;
    this.elapsed = 0;

    // Shared geometries & materials for minimal draw calls
    this.ammoGeo = new THREE.BoxGeometry(0.46, 0.3, 0.34);
    this.ammoMat = new THREE.MeshStandardMaterial({
      color: 0x3b6e42,
      emissive: 0x1a4220,
      emissiveIntensity: 0.9,
      roughness: 0.45,
      metalness: 0.3,
    });
    this.ammoStripeGeo = new THREE.BoxGeometry(0.48, 0.06, 0.36);
    this.ammoStripeMat = new THREE.MeshBasicMaterial({ color: 0xe6c864 });

    this.medGeo = new THREE.BoxGeometry(0.42, 0.28, 0.34);
    this.medMat = new THREE.MeshStandardMaterial({
      color: 0xe8edf2,
      emissive: 0x5c1818,
      emissiveIntensity: 0.65,
      roughness: 0.4,
    });
    this.crossHGeo = new THREE.BoxGeometry(0.22, 0.06, 0.36);
    this.crossVGeo = new THREE.BoxGeometry(0.06, 0.2, 0.36);
    this.crossMat = new THREE.MeshBasicMaterial({ color: 0xe83838 });

    // Glowing floating power-up orbs (INSTA-KILL / DOUBLE COINS / MAX AMMO)
    this.orbGeo = new THREE.OctahedronGeometry(0.28, 1);
    this.orbMats = {
      instakill: new THREE.MeshBasicMaterial({ color: 0xff3b3b }),
      double_coins: new THREE.MeshBasicMaterial({ color: 0xf5c842 }),
      max_ammo: new THREE.MeshBasicMaterial({ color: 0x3ee2ff }),
    };
    this.orbRingGeo = new THREE.RingGeometry(0.38, 0.48, 18);
    this.orbRingGeo.rotateX(-Math.PI / 2);
  }

  _buildMesh(type) {
    const g = new THREE.Group();
    if (type === 'ammo') {
      g.add(
        new THREE.Mesh(this.ammoGeo, this.ammoMat),
        new THREE.Mesh(this.ammoStripeGeo, this.ammoStripeMat)
      );
    } else if (type === 'medkit') {
      g.add(
        new THREE.Mesh(this.medGeo, this.medMat),
        new THREE.Mesh(this.crossHGeo, this.crossMat),
        new THREE.Mesh(this.crossVGeo, this.crossMat)
      );
    } else if (this.orbMats[type]) {
      g.add(
        new THREE.Mesh(this.orbGeo, this.orbMats[type]),
        new THREE.Mesh(this.orbRingGeo, this.orbMats[type])
      );
    }
    return g;
  }

  spawnPowerUp(type, x, y, z) {
    this._addPickup(this.nextId++, type, x, y + 0.72, z, 20.0);
  }

  spawnForWave(wave = 1) {
    this.clear();
    // Spawn 1 Ammo Crate + 1 Medkit inside each of the 3 houses
    for (let i = 0; i < this.houses.length; i++) {
      const h = this.houses[i];
      const baseY = this.getTerrainHeight(h.centerX, h.centerZ);

      const ammoPos = {
        x: h.centerX - h.width * 0.24,
        y: baseY + 0.55,
        z: h.centerZ + h.depth * 0.12,
      };
      const medPos = {
        x: h.centerX + h.width * 0.24,
        y: baseY + 0.55,
        z: h.centerZ + h.depth * 0.12,
      };

      this._addPickup(this.nextId++, 'ammo', ammoPos.x, ammoPos.y, ammoPos.z);
      this._addPickup(this.nextId++, 'medkit', medPos.x, medPos.y, medPos.z);
    }
    return wave;
  }

  _addPickup(id, type, x, y, z, ttl = 0) {
    const item = { id, type, x, y, z, ttl };
    this.items.push(item);
    const mesh = this._buildMesh(type);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    this.meshes.set(id, mesh);
  }

  getSerializableState() {
    return this.items.map((p) => ({
      id: p.id,
      type: p.type,
      x: p.x,
      y: p.y,
      z: p.z,
    }));
  }

  applyNetworkState(snapshot) {
    if (!Array.isArray(snapshot)) return;
    const ids = new Set(snapshot.map((p) => p.id));

    // Remove pickups that were collected on Host
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (!ids.has(item.id)) {
        this._removeMesh(item.id);
        this.items.splice(i, 1);
      }
    }

    // Add newly spawned wave pickups
    for (const s of snapshot) {
      if (!this.meshes.has(s.id)) {
        this._addPickup(s.id, s.type, s.x, s.y, s.z);
      }
    }
  }

  collectById(id) {
    const idx = this.items.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const [item] = this.items.splice(idx, 1);
    this._removeMesh(id);
    return item;
  }

  _removeMesh(id) {
    const m = this.meshes.get(id);
    if (m) {
      this.group.remove(m);
      this.meshes.delete(id);
    }
  }

  clear() {
    for (const m of this.meshes.values()) {
      this.group.remove(m);
    }
    this.meshes.clear();
    this.items = [];
  }

  /**
   * Animates rotation/bobbing and returns any pickup collected by playerPos.
   */
  update(dt, playerPos, onCollect) {
    this.elapsed += dt;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (item.ttl > 0) {
        item.ttl -= dt;
        if (item.ttl <= 0) {
          this.items.splice(i, 1);
          this._removeMesh(item.id);
          continue;
        }
      }
      const mesh = this.meshes.get(item.id);
      if (mesh) {
        mesh.rotation.y += dt * (item.ttl > 0 ? 2.4 : 1.45);
        mesh.position.y = item.y + Math.sin(this.elapsed * 2.8 + item.id) * 0.08;
      }

      if (playerPos) {
        const dist = Math.hypot(playerPos.x - item.x, playerPos.z - item.z);
        if (dist <= 1.55) {
          this.items.splice(i, 1);
          this._removeMesh(item.id);
          onCollect?.(item);
        }
      }
    }
  }

  dispose() {
    this.clear();
    this.ammoGeo.dispose();
    this.ammoMat.dispose();
    this.ammoStripeGeo.dispose();
    this.ammoStripeMat.dispose();
    this.medGeo.dispose();
    this.medMat.dispose();
    this.crossHGeo.dispose();
    this.crossVGeo.dispose();
    this.crossMat.dispose();
    this.orbGeo.dispose();
    this.orbRingGeo.dispose();
    Object.values(this.orbMats).forEach((m) => m.dispose());
    this.scene.remove(this.group);
  }
}
