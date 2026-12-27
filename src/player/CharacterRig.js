import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { getClothingById } from '../core/PlayerProfile.js';

const PLAYER_MODEL_URL = '/models/player.glb';
const TARGET_HEIGHT = 1.75;

let _cachedTemplate = null;
let _cachedClips = null;
let _loadPromise = null;

function loadPlayerTemplate() {
  if (_loadPromise) return _loadPromise;
  _loadPromise = (async () => {
    try {
      const check = await fetch(PLAYER_MODEL_URL, { method: 'HEAD' });
      if (!check.ok) return null;
      const contentType = check.headers.get('content-type') || '';
      if (contentType.includes('text/html')) return null;

      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(PLAYER_MODEL_URL);
      if (!gltf?.scene) return null;

      const scene = gltf.scene;
      scene.traverse((node) => {
        if (node.isMesh) {
          node.castShadow = false;
          node.receiveShadow = true;
        }
      });

      const clips = { idle: null, walk: null, run: null, shoot: null, death: null };
      for (const clip of gltf.animations || []) {
        const lower = clip.name.toLowerCase();
        if (!clips.death && /(death|die|fall|down)/.test(lower)) clips.death = clip;
        else if (!clips.shoot && /(shoot|fire|aim|attack)/.test(lower)) clips.shoot = clip;
        else if (!clips.run && /(run|sprint)/.test(lower)) clips.run = clip;
        else if (!clips.walk && /(walk|move|jog)/.test(lower)) clips.walk = clip;
        else if (!clips.idle && /(idle|stand|breath)/.test(lower)) clips.idle = clip;
      }

      _cachedTemplate = scene;
      _cachedClips = clips;
      return { template: scene, clips };
    } catch {
      return null;
    }
  })();
  return _loadPromise;
}

/**
 * Modular humanoid character rig with optional rigged /models/player.glb support:
 *  - Auto-scales and ground-aligns the GLB to 1.75m height.
 *  - Uses SkeletonUtils.clone() + THREE.AnimationMixer (Idle/Walk/Run/Shoot/Death).
 *  - Tints clothing materials & attaches unlocked headgear to the Head bone.
 *  - Silently falls back to procedural slot-based character if player.glb is missing.
 */
export class CharacterRig {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'PlayerCharacterRig';

    this.materials = {
      skin: new THREE.MeshStandardMaterial({ color: 0x8f7460, roughness: 0.8 }),
      torso: new THREE.MeshStandardMaterial({ color: 0x232b26, roughness: 0.9 }),
      torsoAccent: new THREE.MeshStandardMaterial({ color: 0x1a201c, roughness: 0.85 }),
      gloves: new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.78 }),
      legs: new THREE.MeshStandardMaterial({ color: 0x252c36, roughness: 0.92 }),
      headGear: new THREE.MeshStandardMaterial({ color: 0x2c362c, roughness: 0.72, metalness: 0.2 }),
      visor: new THREE.MeshBasicMaterial({ color: 0x39ff88 }),
      boots: new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.85 }),
    };

    // Procedural slot groups (always built immediately as instant fallback)
    this.proceduralGroup = new THREE.Group();
    this.slots = {
      head: new THREE.Group(),
      torso: new THREE.Group(),
      gloves: new THREE.Group(),
      legs: new THREE.Group(),
    };
    this.proceduralGroup.add(this.slots.head, this.slots.torso, this.slots.gloves, this.slots.legs);
    this.root.add(this.proceduralGroup);

    // Optional rigged GLB state
    this.glbRoot = null;
    this.mixer = null;
    this.actions = {};
    this.activeActionKey = null;
    this.headBone = null;
    this.tintableMeshes = [];
    this.lastOutfit = null;
    this._disposed = false;

    this._buildBaseBody();
    this._initGLB();
  }

  _buildBaseBody() {
    // HEAD
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.32), this.materials.skin);
    headMesh.position.set(0, 1.56, 0);
    this.slots.head.add(headMesh);

    this.gearBeanie = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.34), this.materials.headGear);
    this.gearBeanie.position.set(0, 1.71, 0);
    this.slots.head.add(this.gearBeanie);

    this.gearHelmet = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.2, 8), this.materials.headGear);
    this.gearHelmet.position.set(0, 1.7, 0);
    this.slots.head.add(this.gearHelmet);

    this.gearNvg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.08), this.materials.visor);
    this.gearNvg.position.set(0, 1.62, 0.19);
    this.slots.head.add(this.gearNvg);

    // TORSO
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.26), this.materials.torso);
    chest.position.set(0, 1.08, 0);
    this.slots.torso.add(chest);

    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.48, 0.16), this.materials.torso);
    armL.position.set(-0.33, 1.12, 0);
    const armR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.48, 0.16), this.materials.torso);
    armR.position.set(0.33, 1.12, 0);
    this.slots.torso.add(armL, armR);

    this.vestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.51, 0.42, 0.3), this.materials.torsoAccent);
    this.vestPlate.position.set(0, 1.11, 0);
    this.slots.torso.add(this.vestPlate);

    this.ghillieCollar = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.18, 0.36), this.materials.torsoAccent);
    this.ghillieCollar.position.set(0, 1.32, 0);
    this.slots.torso.add(this.ghillieCollar);

    // GLOVES
    const gloveL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.15, 0.15), this.materials.gloves);
    gloveL.position.set(-0.33, 0.81, 0);
    const gloveR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.15, 0.15), this.materials.gloves);
    gloveR.position.set(0.33, 0.81, 0);
    this.slots.gloves.add(gloveL, gloveR);

    // LEGS & BOOTS
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.64, 0.2), this.materials.legs);
    legL.position.set(-0.13, 0.46, 0);
    const legR = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.64, 0.2), this.materials.legs);
    legR.position.set(0.13, 0.46, 0);
    const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.28), this.materials.boots);
    bootL.position.set(-0.13, 0.08, 0.04);
    const bootR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.28), this.materials.boots);
    bootR.position.set(0.13, 0.08, 0.04);
    this.slots.legs.add(legL, legR, bootL, bootR);
  }

  async _initGLB() {
    const loaded = _cachedTemplate
      ? { template: _cachedTemplate, clips: _cachedClips }
      : await loadPlayerTemplate();
    if (!loaded || this._disposed) return;

    const clone = SkeletonUtils.clone(loaded.template);

    // Auto-scale to 1.75m height & align feet flush at y = 0
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.y > 0.01) {
      const scale = TARGET_HEIGHT / size.y;
      clone.scale.setScalar(scale);
      box.setFromObject(clone);
      clone.position.y -= box.min.y;
    }

    // Collect cloneable materials for outfit tinting + locate Head bone
    this.tintableMeshes = [];
    clone.traverse((node) => {
      if (node.isBone && !this.headBone && /head/i.test(node.name)) {
        this.headBone = node;
      }
      if (node.isMesh && node.material) {
        node.material = Array.isArray(node.material)
          ? node.material.map((m) => m.clone())
          : node.material.clone();
        this.tintableMeshes.push(node);
      }
    });

    // Attach optional headgear to Head bone when available
    if (this.headBone) {
      this.glbHelmet = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.14, 8), this.materials.headGear);
      this.glbHelmet.position.set(0, 0.14, 0);
      this.glbHelmet.visible = false;
      this.headBone.add(this.glbHelmet);
    }

    this.glbRoot = clone;
    this.root.add(clone);
    this.proceduralGroup.visible = false;

    this.mixer = new THREE.AnimationMixer(clone);
    this.actions = {};
    for (const [key, clip] of Object.entries(loaded.clips)) {
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      if (key === 'death') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions[key] = action;
    }

    this.setAnimState(this.actions.idle ? 'idle' : this.actions.walk ? 'walk' : null);

    if (this.lastOutfit) {
      this.applyOutfit(this.lastOutfit);
    }
  }

  setAnimState(key) {
    if (!this.mixer || !key || !this.actions[key] || this.activeActionKey === key) return;
    const prev = this.activeActionKey ? this.actions[this.activeActionKey] : null;
    const next = this.actions[key];
    next.reset().fadeIn(0.18).play();
    if (prev) prev.fadeOut(0.18);
    this.activeActionKey = key;
  }

  update(dt, speed = 0, isDowned = false, isShooting = false) {
    if (!this.mixer) return;
    if (isDowned && this.actions.death) {
      this.setAnimState('death');
    } else if (isShooting && this.actions.shoot) {
      this.setAnimState('shoot');
    } else if (speed > 4.2 && this.actions.run) {
      this.setAnimState('run');
    } else if (speed > 0.35 && this.actions.walk) {
      this.setAnimState('walk');
    } else if (this.actions.idle) {
      this.setAnimState('idle');
    }
    this.mixer.update(dt);
  }

  applyOutfit(equipped) {
    this.lastOutfit = equipped;
    const head = getClothingById(equipped.head);
    const torso = getClothingById(equipped.torso);
    const gloves = getClothingById(equipped.gloves);
    const legs = getClothingById(equipped.legs);

    // Procedural fallback outfit
    this.gearBeanie.visible = head.style === 'beanie';
    this.gearHelmet.visible = head.style === 'helmet' || head.style === 'nvg';
    this.gearNvg.visible = head.style === 'nvg';
    this.materials.headGear.color.setHex(head.color);
    this.materials.visor.color.setHex(head.accent);

    this.materials.torso.color.setHex(torso.color);
    this.materials.torsoAccent.color.setHex(torso.accent);
    this.vestPlate.visible = torso.style === 'vest';
    this.ghillieCollar.visible = torso.style === 'ghillie';

    this.materials.gloves.color.setHex(gloves.color);
    this.materials.legs.color.setHex(legs.color);

    // GLB outfit tinting + Head bone headgear
    if (this.glbRoot) {
      if (this.glbHelmet) {
        this.glbHelmet.visible = head.style !== 'none';
      }
      const torsoColor = new THREE.Color(torso.color);
      for (const mesh of this.tintableMeshes) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m.color && /shirt|torso|body|coat|jacket|suit|vest|cloth/i.test(m.name || mesh.name)) {
            m.color.copy(torsoColor).lerp(new THREE.Color(0xffffff), 0.25);
          }
        }
      }
    }
  }

  dispose() {
    this._disposed = true;
    this.mixer?.stopAllAction();
    this.root.traverse((n) => {
      if (n.geometry && !this.glbRoot) n.geometry.dispose();
    });
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}

/**
 * Lightweight 3D rotating character preview rendered inside the Shop modal.
 */
export class CharacterPreview {
  constructor(container) {
    this.container = container;
    this.width = 240;
    this.height = 300;
    this.active = false;
    this.rafId = 0;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c131c);

    this.camera = new THREE.PerspectiveCamera(40, this.width / this.height, 0.1, 20);
    this.camera.position.set(0, 1.15, 3.35);
    this.camera.lookAt(0, 0.92, 0);

    const hemi = new THREE.HemisphereLight(0xaad0ff, 0x222820, 1.3);
    const key = new THREE.DirectionalLight(0xffe6c4, 2.0);
    key.position.set(2.5, 4.0, 3.0);
    const rim = new THREE.DirectionalLight(0x6496e6, 1.1);
    rim.position.set(-2.5, 2.0, -2.5);
    this.scene.add(hemi, key, rim);

    this.pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.78, 0.08, 20),
      new THREE.MeshStandardMaterial({ color: 0x16202b, roughness: 0.7, metalness: 0.3 })
    );
    this.pedestal.position.y = -0.04;
    this.scene.add(this.pedestal);

    this.rig = new CharacterRig();
    this.scene.add(this.rig.root);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(this.width, this.height);
    this.renderer.domElement.className = 'shop-preview-canvas';
    container.appendChild(this.renderer.domElement);
  }

  applyOutfit(outfit) {
    this.rig.applyOutfit(outfit);
  }

  start() {
    if (this.active) return;
    this.active = true;
    let last = performance.now();
    const tick = (now) => {
      if (!this.active) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) * 0.001);
      last = now;
      this.rig.root.rotation.y += 0.014;
      this.rig.update(dt, 0, false, false);
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.active = false;
    cancelAnimationFrame(this.rafId);
  }

  dispose() {
    this.stop();
    this.rig.dispose();
    this.pedestal.geometry.dispose();
    this.pedestal.material.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
