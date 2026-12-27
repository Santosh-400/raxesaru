import * as THREE from 'three';
import { CharacterRig } from '../player/CharacterRig.js';

const BEAM_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    // Smooth fade from emitter (top of cone) down to zero at the far end
    float lengthFade = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
    // Soft Fresnel edge fade so cone never looks like a solid white stick
    float edgeFade = pow(abs(dot(vNormalView, vViewDir)), 1.65);
    float alpha = lengthFade * edgeFade * uIntensity;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function createNametagSprite(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
  ctx.beginPath();
  ctx.roundRect(12, 12, 232, 40, 12);
  ctx.fill();

  ctx.strokeStyle = 'rgba(150, 195, 240, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#e8f1fa';
  ctx.font = '600 24px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name || 'Survivor', 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.6, 0.4, 1);
  sprite.position.set(0, 2.15, 0);
  return { sprite, tex, mat };
}

function createReviveSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(180, 24, 24, 0.9)';
  ctx.beginPath();
  ctx.roundRect(18, 10, 220, 44, 14);
  ctx.fill();

  ctx.strokeStyle = '#ff9898';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 26px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('+ REVIVE', 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.75, 0.44, 1);
  sprite.position.set(0, 1.85, 0);
  sprite.renderOrder = 999;
  sprite.visible = false;
  return { sprite, tex, mat };
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Renders connected co-op friends using CharacterRig with:
 *  - Synced outfit colors & gear
 *  - Floating nametag sprite
 *  - Soft volumetric additive flashlight beam + non-shadow SpotLight
 *  - Muzzle flash when firing
 *  - Smooth position/rotation lerp between 20 Hz updates
 */
export class RemotePlayerManager {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.isMobile = options.isMobile ?? false;
    this.group = new THREE.Group();
    this.group.name = 'RemotePlayers';
    this.scene.add(this.group);

    this.remotes = new Map(); // id -> remote entry

    // Soft volumetric beam cone oriented forward along +Z (facing remote look dir)
    this.beamGeo = new THREE.ConeGeometry(0.95, 6.2, 16, 1, true);
    this.beamGeo.rotateX(Math.PI / 2); // Tip points toward +Z? Flip so tip is at emitter (0,0,0)
    this.beamGeo.rotateY(Math.PI);
    this.beamGeo.translate(0, 0, 3.1);

    this.beamMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffecc8) },
        uIntensity: { value: 0.14 },
      },
      vertexShader: BEAM_VERTEX,
      fragmentShader: BEAM_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    this.flashGeo = new THREE.SphereGeometry(0.16, 6, 6);
    this.flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd680,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
  }

  upsertPlayer(id, data) {
    let entry = this.remotes.get(id);
    if (!entry) {
      const rig = new CharacterRig();
      if (data.outfit) rig.applyOutfit(data.outfit);

      const { sprite, tex, mat } = createNametagSprite(data.name);
      rig.root.add(sprite);

      const revive = createReviveSprite();
      rig.root.add(revive.sprite);

      // Pivot at hand/chest so pitch rotates cleanly along the remote player's aim
      const torchPivot = new THREE.Object3D();
      torchPivot.position.set(-0.28, 1.32, 0.24);
      rig.root.add(torchPivot);

      const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
      torchPivot.add(beam);

      // Small non-shadow SpotLight so the friend's torch illuminates ground & walls
      const spot = new THREE.SpotLight(0xfff0d4, this.isMobile ? 2.4 : 3.8, 22, Math.PI * 0.21, 0.65, 1.6);
      spot.castShadow = false;
      const spotTarget = new THREE.Object3D();
      spotTarget.position.set(0, 0, 8);
      torchPivot.add(spotTarget);
      spot.target = spotTarget;
      torchPivot.add(spot);

      const flash = new THREE.Mesh(this.flashGeo, this.flashMat);
      flash.position.set(-0.28, 1.28, 0.65);
      flash.visible = false;
      rig.root.add(flash);

      this.group.add(rig.root);

      const st = data.state || { x: 0, y: 1.68, z: 4, rotY: 0, pitch: 0 };
      rig.root.position.set(st.x, (st.y ?? 1.68) - 1.68, st.z);
      rig.root.rotation.y = (st.rotY ?? 0) + Math.PI;

      entry = {
        id,
        name: data.name || 'Survivor',
        rig,
        nametag: sprite,
        nametagTex: tex,
        nametagMat: mat,
        reviveSprite: revive.sprite,
        reviveTex: revive.tex,
        reviveMat: revive.mat,
        torchPivot,
        beam,
        spot,
        flash,
        flashTimer: 0,
        isDowned: false,
        bleedTimer: 30,
        pulseTime: 0,
        targetPos: new THREE.Vector3(st.x, (st.y ?? 1.68) - 1.68, st.z),
        targetRotY: st.rotY || 0,
        targetPitch: st.pitch || 0,
        outfitKey: JSON.stringify(data.outfit || {}),
      };
      this.remotes.set(id, entry);
    } else if (data.outfit) {
      const nextKey = JSON.stringify(data.outfit);
      if (nextKey !== entry.outfitKey) {
        entry.rig.applyOutfit(data.outfit);
        entry.outfitKey = nextKey;
      }
    }

    if (data.state) {
      const st = data.state;
      entry.targetPos.set(st.x, (st.y ?? 1.68) - 1.68, st.z);
      entry.targetRotY = st.rotY ?? 0;
      entry.targetPitch = st.pitch ?? 0;
      entry.isDowned = !!st.isDowned;
      entry.bleedTimer = st.bleedTimer ?? 30;

      const lit = !entry.isDowned && st.flashlightOn !== false;
      entry.torchPivot.visible = lit;
      entry.nametag.visible = !entry.isDowned;
      entry.reviveSprite.visible = entry.isDowned;

      if (st.isFiring && !entry.isDowned) {
        entry.flashTimer = 0.08;
        entry.flash.visible = true;
      }
    }
  }

  getNearestDowned(pos, maxDist = 3.0) {
    let best = null;
    let bestDist = maxDist;
    for (const entry of this.remotes.values()) {
      if (!entry.isDowned) continue;
      const dx = entry.targetPos.x - pos.x;
      const dz = entry.targetPos.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= bestDist) {
        bestDist = dist;
        best = { id: entry.id, name: entry.name, dist };
      }
    }
    return best;
  }

  removePlayer(id) {
    const entry = this.remotes.get(id);
    if (!entry) return;
    entry.rig.dispose();
    entry.nametagTex.dispose();
    entry.nametagMat.dispose();
    entry.reviveTex.dispose();
    entry.reviveMat.dispose();
    this.group.remove(entry.rig.root);
    this.remotes.delete(id);
  }

  clear() {
    for (const id of [...this.remotes.keys()]) {
      this.removePlayer(id);
    }
  }

  update(dt) {
    const blend = 1 - Math.exp(-12 * dt);
    for (const entry of this.remotes.values()) {
      entry.rig.root.position.lerp(entry.targetPos, blend);
      entry.rig.root.rotation.y = lerpAngle(
        entry.rig.root.rotation.y,
        entry.targetRotY + Math.PI,
        blend
      );

      // Lower & tilt rig onto the ground when downed + pulse REVIVE beacon
      const prevX = entry.rig.root.position.x;
      const prevZ = entry.rig.root.position.z;
      const moveDist = Math.hypot(entry.targetPos.x - prevX, entry.targetPos.z - prevZ);
      const estSpeed = dt > 0 ? moveDist / Math.max(dt, 0.016) : 0;
      entry.rig.update(dt, estSpeed, entry.isDowned, entry.flashTimer > 0);

      const targetRotZ = entry.isDowned ? -1.18 : 0;
      entry.rig.root.rotation.z = THREE.MathUtils.lerp(entry.rig.root.rotation.z, targetRotZ, blend);
      if (entry.isDowned) {
        entry.pulseTime += dt;
        const pulse = 1.0 + Math.sin(entry.pulseTime * 6.5) * 0.14;
        entry.reviveSprite.scale.set(1.75 * pulse, 0.44 * pulse, 1);
      }
      entry.torchPivot.rotation.x = THREE.MathUtils.lerp(
        entry.torchPivot.rotation.x,
        -entry.targetPitch,
        blend
      );

      if (entry.flashTimer > 0) {
        entry.flashTimer -= dt;
        if (entry.flashTimer <= 0) {
          entry.flash.visible = false;
        }
      }
    }
  }

  dispose() {
    this.clear();
    this.beamGeo.dispose();
    this.beamMat.dispose();
    this.flashGeo.dispose();
    this.flashMat.dispose();
    this.scene.remove(this.group);
  }
}
