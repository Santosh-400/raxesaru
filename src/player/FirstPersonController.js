import * as THREE from 'three';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * First-person controller with Pointer Lock, WASD movement, Shift sprint,
 * subtle head-bobbing, AABB wall collision, and a smooth-lag SpotLight flashlight.
 */
export class FirstPersonController {
  constructor(camera, scene, domElement, options = {}) {
    this.camera = camera;
    this.scene = scene;
    this.domElement = domElement;

    this.eyeHeight = options.eyeHeight ?? 1.68;
    this.baseEyeHeight = this.eyeHeight;
    this.targetEyeHeight = this.eyeHeight;
    this.walkSpeed = options.walkSpeed ?? 4.2;
    this.baseWalkSpeed = this.walkSpeed;
    this.sprintSpeed = options.sprintSpeed ?? 7.4;
    this.isDowned = false;
    this.isAiming = false;
    this.mouseSensitivity = options.mouseSensitivity ?? 0.0021;
    this.bounds = options.bounds ?? 77;
    this.playerRadius = options.playerRadius ?? 0.38;
    this.colliders = options.colliders ?? [];
    this.collisionFn = options.collisionFn ?? null;
    this.shadowSize = options.shadowSize ?? 1024;
    this.isTouchDevice = options.isTouchDevice ?? false;
    this.touchLookSensitivity = options.touchLookSensitivity ?? 0.0046;

    this.virtualMoveX = 0;
    this.virtualMoveY = 0;
    this.virtualSprint = false;
    this.touchActive = false;

    this.isLocked = false;
    this.enabled = true;

    this.position = new THREE.Vector3().copy(camera.position);
    this.position.y = this.eyeHeight;
    this.velocity = new THREE.Vector3();

    this.euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.euler.setFromQuaternion(camera.quaternion, 'YXZ');
    this.yaw = this.euler.y;
    this.pitch = this.euler.x;

    this.keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      sprint: false,
    };

    // Head-bob state
    this.bobTimer = 0;
    this.bobWeight = 0;
    this.bobOffset = new THREE.Vector2();
    this._prevBobPhase = 0;
    this.onFootstep = options.onFootstep ?? null;

    // Flashlight rig (smooth lag / sway independent from instantaneous camera angle)
    this.flashlightEnabled = true;
    this.flashlightBaseIntensity = options.flashlightIntensity ?? 6.5;
    this.flashlightRig = new THREE.Object3D();
    this.flashlightRig.position.copy(this.position);
    this.flashlightRig.quaternion.copy(camera.quaternion);
    this.scene.add(this.flashlightRig);

    this.flashlight = new THREE.SpotLight(
      0xfff0d4,
      this.flashlightBaseIntensity,
      36,
      Math.PI * 0.19,
      0.55,
      1.6
    );
    this.flashlight.position.set(0.18, -0.14, 0.08);
    this.flashlight.castShadow = true;
    this.flashlight.shadow.mapSize.set(this.shadowSize, this.shadowSize);
    this.flashlight.shadow.camera.near = 0.25;
    this.flashlight.shadow.camera.far = 36;
    this.flashlight.shadow.bias = -0.00035;
    this.flashlight.shadow.normalBias = 0.03;
    this.flashlight.shadow.focus = 0.9;

    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0.02, -0.04, -10);
    this.flashlightRig.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;
    this.flashlightRig.add(this.flashlight);

    // Subtle close-range bounce fill so held flashlight feels natural
    this.flashlightTime = 0;
    this.onLockChange = options.onLockChange ?? null;
    this.onFlashlightToggle = options.onFlashlightToggle ?? null;

    // Reusable scratch vectors
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._moveDir = new THREE.Vector3();
    this._targetPos = new THREE.Vector3();
    this._nextPos = new THREE.Vector3();
    this._swayQuat = new THREE.Quaternion();
    this._swayEuler = new THREE.Euler(0, 0, 0, 'YXZ');

    this._bindEvents();
  }

  _bindEvents() {
    this._onPointerLockChange = () => {
      this.isLocked = document.pointerLockElement === this.domElement;
      if (!this.isLocked) {
        this.keys.forward = false;
        this.keys.backward = false;
        this.keys.left = false;
        this.keys.right = false;
        this.keys.sprint = false;
      }
      this.onLockChange?.(this.isLocked);
    };

    this._onMouseMove = (event) => {
      if (!this.isLocked || !this.enabled) return;
      this.yaw -= event.movementX * this.mouseSensitivity;
      this.pitch -= event.movementY * this.mouseSensitivity;
      const maxPitch = Math.PI * 0.46;
      this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));
    };

    this._onKeyDown = (event) => {
      if (event.repeat) {
        if (event.code === 'KeyF') return;
      }
      switch (event.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.keys.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.keys.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.keys.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.keys.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.keys.sprint = true;
          break;
        case 'KeyF':
          if (!event.repeat) this.toggleFlashlight();
          break;
        default:
          break;
      }
    };

    this._onKeyUp = (event) => {
      switch (event.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.keys.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.keys.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.keys.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.keys.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.keys.sprint = false;
          break;
        default:
          break;
      }
    };

    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    document.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  lock() {
    if (this.isTouchDevice) {
      this.touchActive = true;
      this.isLocked = true;
      this.onLockChange?.(true);
      return;
    }
    if (this.domElement.requestPointerLock) {
      this.domElement.requestPointerLock();
    }
  }

  unlock() {
    if (this.isTouchDevice) {
      this.touchActive = false;
      this.isLocked = false;
      this.virtualMoveX = 0;
      this.virtualMoveY = 0;
      this.virtualSprint = false;
      this.onLockChange?.(false);
      return;
    }
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  applyLookDelta(dx, dy, sensitivity = this.touchLookSensitivity) {
    if (!this.enabled) return;
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const maxPitch = Math.PI * 0.46;
    this.pitch = Math.max(-maxPitch, Math.min(maxPitch, this.pitch));
  }

  setVirtualMove(x, y, sprint = false) {
    this.virtualMoveX = x;
    this.virtualMoveY = y;
    this.virtualSprint = sprint;
  }

  toggleFlashlight() {
    this.flashlightEnabled = !this.flashlightEnabled;
    this.flashlight.visible = this.flashlightEnabled;
    this.onFlashlightToggle?.(this.flashlightEnabled);
  }

  setFlashlightIntensity(value) {
    this.flashlightBaseIntensity = value;
    this.flashlight.intensity = value;
  }

  setAiming(aiming) {
    this.isAiming = !!aiming;
    if (!this.isDowned) {
      this.walkSpeed = this.isAiming ? this.baseWalkSpeed * 0.72 : this.baseWalkSpeed;
    }
  }

  setDowned(downed) {
    this.isDowned = !!downed;
    this.targetEyeHeight = downed ? 0.65 : this.baseEyeHeight;
    this.walkSpeed = downed ? this.baseWalkSpeed * 0.35 : this.baseWalkSpeed;
    if (downed) {
      this.keys.sprint = false;
      this.virtualSprint = false;
    }
  }

  applyQualityPreset(preset) {
    this.flashlight.castShadow = preset.shadows;
    if (this.flashlight.shadow.mapSize.x !== preset.shadowSize) {
      this.flashlight.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
      this.flashlight.shadow.map?.dispose();
      this.flashlight.shadow.map = null;
    }
  }

  setColliders(colliders) {
    this.colliders = colliders;
  }

  applyRecoil(pitchKick = 0.025, yawKick = 0.008) {
    this.pitch = Math.min(Math.PI * 0.46, this.pitch + pitchKick);
    this.yaw += (Math.random() - 0.5) * yawKick;
  }

  update(dt, getTerrainHeight = null) {
    this.flashlightTime += dt;

    // Movement direction in XZ plane
    this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.crossVectors(this._forward, WORLD_UP).normalize();

    this._moveDir.set(0, 0, 0);
    if ((this.isLocked || this.touchActive) && this.enabled) {
      if (this.keys.forward) this._moveDir.add(this._forward);
      if (this.keys.backward) this._moveDir.sub(this._forward);
      if (this.keys.right) this._moveDir.add(this._right);
      if (this.keys.left) this._moveDir.sub(this._right);

      if (Math.abs(this.virtualMoveY) > 0.04) {
        this._moveDir.addScaledVector(this._forward, this.virtualMoveY);
      }
      if (Math.abs(this.virtualMoveX) > 0.04) {
        this._moveDir.addScaledVector(this._right, this.virtualMoveX);
      }
    }

    const moving = this._moveDir.lengthSq() > 0.0001;
    if (moving) this._moveDir.normalize();

    const sprintActive = !this.isDowned && !this.isAiming && (this.keys.sprint || this.virtualSprint);
    const targetSpeed = sprintActive ? this.sprintSpeed : this.walkSpeed;
    const targetVx = this._moveDir.x * targetSpeed;
    const targetVz = this._moveDir.z * targetSpeed;

    const accel = moving ? 12.0 : 10.0;
    const blend = 1 - Math.exp(-accel * dt);
    this.velocity.x += (targetVx - this.velocity.x) * blend;
    this.velocity.z += (targetVz - this.velocity.z) * blend;

    // Slide-friendly X then Z collision resolution
    this._nextPos.copy(this.position);
    this._nextPos.x += this.velocity.x * dt;
    if (this._collides(this._nextPos.x, this._nextPos.z)) {
      this._nextPos.x = this.position.x;
      this.velocity.x = 0;
    }
    this._nextPos.z += this.velocity.z * dt;
    if (this._collides(this._nextPos.x, this._nextPos.z)) {
      this._nextPos.z = this.position.z;
      this.velocity.z = 0;
    }

    // Clamp to playable world bounds
    this._nextPos.x = Math.max(-this.bounds, Math.min(this.bounds, this._nextPos.x));
    this._nextPos.z = Math.max(-this.bounds, Math.min(this.bounds, this._nextPos.z));

    this.position.x = this._nextPos.x;
    this.position.z = this._nextPos.z;

    // Smoothly transition eye height (e.g. dropping to 0.65 when downed, rising on revive)
    this.eyeHeight += (this.targetEyeHeight - this.eyeHeight) * (1 - Math.exp(-8 * dt));
    const groundY = getTerrainHeight ? getTerrainHeight(this.position.x, this.position.z) : 0;
    this.position.y = groundY + this.eyeHeight;

    // Subtle head-bobbing scaled by horizontal speed
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const speedRatio = Math.min(1, horizSpeed / this.walkSpeed);
    const isSprinting = sprintActive && speedRatio > 0.7;

    this.bobWeight += (speedRatio - this.bobWeight) * (1 - Math.exp(-9 * dt));
    if (this.bobWeight > 0.01) {
      this.bobTimer += dt * (isSprinting ? 12.2 : 8.4);
    }

    const bobAmpY = (isSprinting ? 0.052 : 0.032) * this.bobWeight;
    const bobAmpX = (isSprinting ? 0.026 : 0.015) * this.bobWeight;
    const bobSin = Math.sin(this.bobTimer * 2.0);
    this.bobOffset.y = bobSin * bobAmpY;
    this.bobOffset.x = Math.cos(this.bobTimer) * bobAmpX;

    // Trigger rhythmic footstep at each bottom trough of the head-bob cycle
    if (this.bobWeight > 0.25 && this._prevBobPhase >= -0.82 && bobSin < -0.82) {
      this.onFootstep?.(isSprinting);
    }
    this._prevBobPhase = bobSin;

    // Apply camera transform
    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);

    this.camera.position.copy(this.position);
    this.camera.position.y += this.bobOffset.y;
    this.camera.position.addScaledVector(this._right, this.bobOffset.x);

    // Smooth lag/sway for flashlight rig
    const posFollow = 1 - Math.exp(-16 * dt);
    const rotFollow = 1 - Math.exp(-9.5 * dt);

    this._targetPos.copy(this.camera.position);
    this.flashlightRig.position.lerp(this._targetPos, posFollow);

    // Tiny breathing sway so the flashlight feels handheld
    const breatheX = Math.sin(this.flashlightTime * 1.45) * 0.008;
    const breatheY = Math.cos(this.flashlightTime * 1.1) * 0.012;
    this._swayEuler.set(this.pitch + breatheX, this.yaw + breatheY, 0, 'YXZ');
    this._swayQuat.setFromEuler(this._swayEuler);
    this.flashlightRig.quaternion.slerp(this._swayQuat, rotFollow);

    // Subtle organic beam flicker when on
    if (this.flashlightEnabled) {
      const microFlicker =
        0.97 +
        0.02 * Math.sin(this.flashlightTime * 11.7) +
        0.01 * Math.sin(this.flashlightTime * 27.3);
      this.flashlight.intensity = this.flashlightBaseIntensity * microFlicker;
    }
  }

  _collides(x, z) {
    if (this.collisionFn) {
      return this.collisionFn(x, z, this.playerRadius);
    }
    const r = this.playerRadius;
    for (let i = 0; i < this.colliders.length; i++) {
      const b = this.colliders[i];
      if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ) {
        return true;
      }
    }
    return false;
  }

  dispose() {
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    document.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);

    this.flashlight.shadow?.map?.dispose?.();
    this.flashlight.dispose?.();
    this.scene.remove(this.flashlightRig);
  }
}
