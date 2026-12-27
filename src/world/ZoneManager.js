import * as THREE from 'three';
import { GrassSystem } from './GrassSystem.js';
import { StormSky } from './StormSky.js';
import { GroundFog } from './GroundFog.js';
import { OpenWorldMap, WORLD_SIZE } from './OpenWorldMap.js';

/**
 * Coordinates outdoorGroup (160x160m terrain, chunked grass, storm sky, ground fog,
 * moonlight DirectionalLight) and OpenWorldMap (3 enterable houses, fence, forest, rocks).
 * Smoothly shifts FogExp2 density and toggles outdoor grass/fog/moonlight shadows
 * when the player enters or exits any building.
 */
export class ZoneManager {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.fogColor = options.fogColor ?? 0x101924;
    this.outdoorFogDensity = options.outdoorFogDensity ?? 0.036;
    this.indoorFogDensity = options.indoorFogDensity ?? 0.085;
    this.onZoneChange = options.onZoneChange ?? null;
    this.onLightning = options.onLightning ?? null;
    this.shadowSize = options.shadowSize ?? 1024;
    this.grassScale = options.grassScale ?? 1.0;
    this.groundFogEnabled = options.groundFogEnabled ?? true;

    this.currentZone = 'outdoor'; // 'outdoor' | 'indoor'
    this.isInsideHouse = false;
    this.elapsed = 0;
    this.bloodMoonActive = false;
    this.bloodLightningTimer = 7.0;
    this._normalFogColor = new THREE.Color(this.fogColor);
    this._bloodFogColor = new THREE.Color(0x2a0c10);

    this.outdoorGroup = new THREE.Group();
    this.outdoorGroup.name = 'OutdoorGroup';
    this.indoorGroup = new THREE.Group();
    this.indoorGroup.name = 'StructuresGroup';

    this.scene.add(this.outdoorGroup);
    this.scene.add(this.indoorGroup);

    this.scene.fog = new THREE.FogExp2(this.fogColor, this.outdoorFogDensity);
    this.scene.background = new THREE.Color(this.fogColor);

    // 160x160m open-world map (3 enterable buildings, fence, pine forest, rocks)
    this.map = new OpenWorldMap();
    this.indoorGroup.add(this.map.group);

    this._buildOutdoor();
  }

  getTerrainHeight = (x, z) => {
    return this.map.getWalkableHeight(x, z);
  };

  collides(x, z, radius = 0.38) {
    return this.map.collides(x, z, radius);
  }

  _buildGroundTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#1b2419';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 4200; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 1 + Math.random() * 2.5;
      const shade = 20 + Math.floor(Math.random() * 24);
      ctx.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade - 4})`;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(x, y, r, r);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(24, 24);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildOutdoor() {
    // 160m x 160m undulating valley terrain (1 draw call)
    const terrainGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 64, 64);
    terrainGeo.rotateX(-Math.PI / 2);
    const pos = terrainGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.getTerrainHeight(x, z));
    }
    terrainGeo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      map: this._buildGroundTexture(),
      roughness: 0.96,
      metalness: 0.0,
    });

    const terrain = new THREE.Mesh(terrainGeo, groundMat);
    terrain.receiveShadow = true;
    terrain.name = 'Terrain';
    this.outdoorGroup.add(terrain);

    // Subtle dirt path leading from spawn toward the Main Cabin doorway
    const pathGeo = new THREE.PlaneGeometry(2.3, 14, 1, 1);
    pathGeo.rotateX(-Math.PI / 2);
    const pathMat = new THREE.MeshStandardMaterial({
      color: 0x262018,
      roughness: 0.98,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const path = new THREE.Mesh(pathGeo, pathMat);
    path.position.set(0, this.getTerrainHeight(0, -3) + 0.02, -3);
    path.receiveShadow = true;
    this.outdoorGroup.add(path);

    // Moonlight DirectionalLight (soft shadows, toggled off indoors)
    this.moonLight = new THREE.DirectionalLight(0xa8c8f5, 1.65);
    this.moonLight.position.set(-20, 30, 14);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(this.shadowSize, this.shadowSize);
    this.moonLight.shadow.camera.near = 5;
    this.moonLight.shadow.camera.far = 95;
    const d = 36;
    this.moonLight.shadow.camera.left = -d;
    this.moonLight.shadow.camera.right = d;
    this.moonLight.shadow.camera.top = d;
    this.moonLight.shadow.camera.bottom = -d;
    this.moonLight.shadow.bias = -0.0005;
    this.moonLight.shadow.normalBias = 0.04;
    this.outdoorGroup.add(this.moonLight);

    // Subtle ambient hemisphere fill so silhouettes & grass read clearly
    this.hemiLight = new THREE.HemisphereLight(0x5c7ca8, 0x1a241b, 0.85);
    this.scene.add(this.hemiLight);

    // Procedural storm sky dome (1 draw call) with drifting FBM clouds & lightning
    this.stormSky = new StormSky({
      horizonColor: this.fogColor,
      zenithColor: 0x050910,
      cloudSpeed: 1.0,
      onLightning: () => this.onLightning?.(),
    });
    this.outdoorGroup.add(this.stormSky.mesh);
    this.outdoorGroup.add(this.stormSky.lightningLight);

    // Chunked InstancedMesh grass (always build full pool, dynamically scale count at runtime)
    this.grass = new GrassSystem({
      bladeCount: 24000,
      chunkCount: 2,
      radius: 36,
      fadeStart: 18,
      fadeEnd: 30,
      fogColor: this.fogColor,
      getTerrainHeight: this.getTerrainHeight,
      isExcluded: (x, z) => {
        if (this.map.isInsideAnyHouse(x, z, 0.55)) return true;
        if (Math.abs(x) < 1.15 && z > -10 && z < 4.5) return Math.random() < 0.72;
        return false;
      },
    });
    this.outdoorGroup.add(this.grass.group);

    // Low-lying rolling ground fog (1 InstancedMesh draw call, hidden indoors)
    this.groundFog = new GroundFog({
      count: 34,
      radius: 32,
      opacity: 0.24,
      color: 0x1b2836,
      getTerrainHeight: this.getTerrainHeight,
      isExcluded: (x, z) => this.map.isInsideAnyHouse(x, z, 1.4),
    });
    this.groundFog.setVisible(this.groundFogEnabled);
    this.grass.setDensityScale(this.grassScale);
    this.outdoorGroup.add(this.groundFog.mesh);
  }

  applyQualityPreset(preset) {
    this.shadowSize = preset.shadowSize;
    this.grassScale = preset.grassScale;
    this.groundFogEnabled = preset.groundFog;

    this.grass.setDensityScale(preset.grassScale);
    this.groundFog.setVisible(preset.groundFog && !this.isInsideHouse);

    this.moonLight.castShadow = preset.shadows && !this.isInsideHouse;
    if (this.moonLight.shadow.mapSize.x !== preset.shadowSize) {
      this.moonLight.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
      this.moonLight.shadow.map?.dispose();
      this.moonLight.shadow.map = null;
    }
    this.map.setQualityShadows(preset.shadows);
  }

  getColliders() {
    return this.map.colliders;
  }

  setOutdoorFogDensity(density) {
    this.outdoorFogDensity = density;
  }

  setWindSpeed(speed) {
    this.grass.setWindSpeed(speed);
  }

  setCloudSpeed(speed) {
    this.stormSky.setCloudSpeed(speed);
  }

  setGroundFogOpacity(opacity) {
    this.groundFog.setOpacity(opacity);
  }

  triggerLightning() {
    this.stormSky.triggerLightning();
  }

  setBloodMoon(enabled) {
    this.bloodMoonActive = !!enabled;
    this.stormSky.setBloodMoon(this.bloodMoonActive);
  }

  update(dt, playerPosition, horrorBoost = false) {
    this.elapsed += dt;

    // Hysteresis around any house doorway prevents rapid toggling
    const margin = this.isInsideHouse ? 0.35 : -0.15;
    const insideNow = this.map.isInsideAnyHouse(
      playerPosition.x,
      playerPosition.z,
      margin
    );

    if (insideNow !== this.isInsideHouse) {
      this.isInsideHouse = insideNow;
      this.currentZone = insideNow ? 'indoor' : 'outdoor';

      this.grass.setVisible(!insideNow);
      this.groundFog.setVisible(!insideNow && this.groundFogEnabled);
      this.moonLight.castShadow = !insideNow;

      this.onZoneChange?.(this.currentZone);
    }

    // Smoothly shift FogExp2 density
    const targetDensity = this.isInsideHouse
      ? this.indoorFogDensity
      : this.outdoorFogDensity;
    const blend = 1 - Math.exp(-3.2 * dt);
    this.scene.fog.density += (targetDensity - this.scene.fog.density) * blend;

    this.stormSky.update(dt, playerPosition);
    this.map.update(this.elapsed, playerPosition, horrorBoost || this.stormSky.lightningTimer >= 0);

    // Smoothly tint fog & sky horizon crimson during Blood Moon waves
    const targetCol = this.bloodMoonActive ? this._bloodFogColor : this._normalFogColor;
    const colBlend = 1 - Math.exp(-1.4 * dt);
    this.scene.fog.color.lerp(targetCol, colBlend);
    this.scene.background.lerp(targetCol, colBlend);
    this.stormSky.uniforms.uHorizonColor.value.copy(this.scene.fog.color);
    this.grass.setFogColor(this.scene.fog.color);

    // More frequent distant lightning flashes during Blood Moon
    if (this.bloodMoonActive) {
      this.bloodLightningTimer -= dt;
      if (this.bloodLightningTimer <= 0) {
        this.bloodLightningTimer = 5.5 + Math.random() * 6.5;
        this.triggerLightning();
      }
    }

    if (this.grass.group.visible) {
      this.grass.update(dt, playerPosition);
    }
    if (this.groundFog.mesh.visible) {
      this.groundFog.update(dt);
    }
  }

  dispose() {
    this.grass.dispose();
    this.stormSky.dispose();
    this.groundFog.dispose();
  }
}
