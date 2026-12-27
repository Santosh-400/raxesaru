import * as THREE from 'three';
import { getClothingById } from '../core/PlayerProfile.js';

/**
 * Modular low-poly humanoid character rig with clean slot groups:
 *   head / torso / gloves / legs
 * Outfits swap dynamically and can be replaced with a custom Blender .glb later.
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

    // Slot groups
    this.slots = {
      head: new THREE.Group(),
      torso: new THREE.Group(),
      gloves: new THREE.Group(),
      legs: new THREE.Group(),
    };
    this.slots.head.name = 'Slot_Head';
    this.slots.torso.name = 'Slot_Torso';
    this.slots.gloves.name = 'Slot_Gloves';
    this.slots.legs.name = 'Slot_Legs';
    this.root.add(this.slots.head, this.slots.torso, this.slots.gloves, this.slots.legs);

    this._buildBaseBody();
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

    // Tactical vest plates
    this.vestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.51, 0.42, 0.3), this.materials.torsoAccent);
    this.vestPlate.position.set(0, 1.11, 0);
    this.slots.torso.add(this.vestPlate);

    // Ghillie collar shoulders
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

  applyOutfit(equipped) {
    const head = getClothingById(equipped.head);
    const torso = getClothingById(equipped.torso);
    const gloves = getClothingById(equipped.gloves);
    const legs = getClothingById(equipped.legs);

    // Head gear visibility & color
    this.gearBeanie.visible = head.style === 'beanie';
    this.gearHelmet.visible = head.style === 'helmet' || head.style === 'nvg';
    this.gearNvg.visible = head.style === 'nvg';
    this.materials.headGear.color.setHex(head.color);
    this.materials.visor.color.setHex(head.accent);

    // Torso color & silhouette
    this.materials.torso.color.setHex(torso.color);
    this.materials.torsoAccent.color.setHex(torso.accent);
    this.vestPlate.visible = torso.style === 'vest';
    this.ghillieCollar.visible = torso.style === 'ghillie';

    // Gloves & legs
    this.materials.gloves.color.setHex(gloves.color);
    this.materials.legs.color.setHex(legs.color);
  }

  dispose() {
    this.root.traverse((n) => {
      if (n.geometry) n.geometry.dispose();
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

    // Subtle pedestal disc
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
    const tick = () => {
      if (!this.active) return;
      this.rafId = requestAnimationFrame(tick);
      this.rig.root.rotation.y += 0.014;
      this.renderer.render(this.scene, this.camera);
    };
    tick();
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
