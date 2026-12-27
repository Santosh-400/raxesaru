import * as THREE from 'three';

const GROUND_FOG_VERTEX = /* glsl */ `
  uniform float uTime;
  attribute float aPhase;
  varying vec2 vUv;
  varying float vPhase;

  void main() {
    vUv = uv;
    vPhase = aPhase;

    // Gentle drifting horizontal sway per instance (zero CPU update per frame)
    vec3 pos = position;
    vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float driftX = sin(uTime * 0.16 + aPhase * 6.2831) * 1.8;
    float driftZ = cos(uTime * 0.13 + aPhase * 4.7123) * 1.4;
    float bobY = sin(uTime * 0.28 + aPhase * 9.0) * 0.08;

    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
    mvPosition.xyz += vec3(driftX, bobY, driftZ) * 0.35;

    // Subtle distance fade so horizon stays smooth
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const GROUND_FOG_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vPhase;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float dist = length(centered) * 2.0;
    float radial = smoothstep(1.0, 0.18, dist);

    // Light 2-octave drifting wisp modulation
    vec2 wispUv = vUv * 3.0 + vec2(uTime * 0.045 + vPhase * 5.0, -uTime * 0.02);
    float wisp = noise(wispUv) * 0.65 + noise(wispUv * 2.1 - uTime * 0.03) * 0.35;

    float alpha = radial * smoothstep(0.22, 0.88, wisp) * uOpacity;
    if (alpha < 0.005) discard;

    gl_FragColor = vec4(uColor, alpha);
  }
`;

/**
 * Low-lying rolling ground fog rendered in a single InstancedMesh draw call.
 * Automatically hidden by ZoneManager when the player enters the house.
 */
export class GroundFog {
  constructor(options = {}) {
    this.count = options.count ?? 34;
    this.radius = options.radius ?? 29;
    this.getTerrainHeight = options.getTerrainHeight ?? (() => 0);
    this.isExcluded = options.isExcluded ?? (() => false);

    this.geometry = new THREE.PlaneGeometry(14, 14, 1, 1);
    this.geometry.rotateX(-Math.PI / 2);

    const phases = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) {
      phases[i] = Math.random();
    }
    this.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));

    this.uniforms = {
      uTime: { value: 0 },
      uOpacity: { value: options.opacity ?? 0.24 },
      uColor: { value: new THREE.Color(options.color ?? 0x1a2634) },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: GROUND_FOG_VERTEX,
      fragmentShader: GROUND_FOG_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.count);
    this.mesh.name = 'GroundFog';
    this.mesh.renderOrder = 2;

    this._populate();
  }

  _populate() {
    const dummy = new THREE.Object3D();
    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    let placed = 0;
    let attempts = 0;
    while (placed < this.count && attempts < this.count * 8) {
      attempts++;
      const r = 3.5 + Math.sqrt(rand()) * this.radius;
      const angle = rand() * Math.PI * 2;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r - 6;

      if (this.isExcluded(x, z)) continue;

      const y = this.getTerrainHeight(x, z) + 0.35 + rand() * 0.45;
      const s = 0.75 + rand() * 0.85;

      dummy.position.set(x, y, z);
      dummy.rotation.set(
        (rand() - 0.5) * 0.08,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 0.08
      );
      dummy.scale.set(s, 1, s * (0.8 + rand() * 0.4));
      dummy.updateMatrix();
      this.mesh.setMatrixAt(placed, dummy.matrix);
      placed++;
    }

    this.mesh.count = placed;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  setOpacity(opacity) {
    this.uniforms.uOpacity.value = opacity;
  }

  setVisible(visible) {
    this.mesh.visible = visible;
  }

  update(dt) {
    if (!this.mesh.visible) return;
    this.uniforms.uTime.value += dt;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
