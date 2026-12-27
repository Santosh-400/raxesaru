import * as THREE from 'three';

const STORM_SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STORM_SKY_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uCloudSpeed;
  uniform float uLightning;
  uniform float uBloodMoon;
  uniform vec3 uMoonDir;
  uniform vec3 uHorizonColor;
  uniform vec3 uZenithColor;

  varying vec3 vWorldDir;

  // Fast 2D hash & value noise
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // 4-octave FBM for drifting storm clouds
  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += amp * noise(p);
      p = rot * p * 2.03 + vec2(17.1, 31.7);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, 0.0, 1.0);

    // Base cold night gradient
    vec3 sky = mix(uHorizonColor, uZenithColor, pow(elev, 0.55));

    // Project onto virtual cloud ceiling
    vec2 cloudUv = dir.xz / (max(dir.y, 0.05) + 0.22);
    float t = uTime * uCloudSpeed * 0.06;

    float c1 = fbm(cloudUv * 1.15 + vec2(t, t * 0.35));
    float c2 = fbm(cloudUv * 2.35 - vec2(t * 0.55, -t * 0.28) + c1 * 0.65);
    float clouds = smoothstep(0.30, 0.82, c1 * 0.65 + c2 * 0.45);

    // Moon disc & halo peeking through breaks in the clouds
    float moonCos = max(dot(dir, normalize(uMoonDir)), 0.0);
    float moonDisc = smoothstep(0.9982, 0.9991, moonCos);
    float moonHalo = pow(moonCos, 22.0) * 0.42 + pow(moonCos, 160.0) * 0.65;

    float cloudBreak = 1.0 - clouds * 0.78;
    vec3 moonHaloCol = mix(vec3(0.45, 0.60, 0.82), vec3(0.85, 0.14, 0.16), uBloodMoon);
    vec3 moonDiscCol = mix(vec3(0.92, 0.95, 1.0), vec3(1.0, 0.28, 0.24), uBloodMoon);
    sky += moonHaloCol * moonHalo * (0.35 + 0.65 * cloudBreak);
    sky += moonDiscCol * moonDisc * (0.28 + 0.72 * cloudBreak);

    // Dark storm cloud shading with subtle silver/crimson lining near moon
    vec3 darkCloud = mix(vec3(0.025, 0.036, 0.052), vec3(0.08, 0.018, 0.024), uBloodMoon);
    vec3 litCloud = mix(vec3(0.16, 0.22, 0.32), vec3(0.36, 0.07, 0.08), uBloodMoon);
    float moonRim = pow(moonCos, 6.0) * (1.0 - clouds * 0.45);
    vec3 cloudColor = mix(darkCloud, litCloud, moonRim * 0.85 + (1.0 - c2) * 0.12);

    // Lightning illumination inside storm cloud layer
    float stormPocket = smoothstep(0.45, 0.9, c1);
    cloudColor += vec3(0.55, 0.74, 1.0) * uLightning * (0.35 + 0.95 * stormPocket);
    sky += vec3(0.28, 0.42, 0.68) * uLightning * 0.45 * (1.0 - elev * 0.3);

    float horizonFade = smoothstep(0.0, 0.26, dir.y);
    sky = mix(sky, cloudColor, clouds * horizonFade * 0.92);

    // Smooth blend into scene fog color at horizon
    sky = mix(uHorizonColor, sky, smoothstep(-0.04, 0.22, dir.y));

    gl_FragColor = vec4(sky, 1.0);
  }
`;

/**
 * Lightweight procedural storm sky dome (1 draw call) with drifting FBM clouds,
 * moon halo peeking through cloud breaks, and lightning flashes.
 */
export class StormSky {
  constructor(options = {}) {
    this.cloudSpeed = options.cloudSpeed ?? 1.0;
    this.onLightning = options.onLightning ?? null;

    this.geometry = new THREE.SphereGeometry(85, 24, 16);
    this.uniforms = {
      uTime: { value: 0 },
      uCloudSpeed: { value: this.cloudSpeed },
      uLightning: { value: 0 },
      uBloodMoon: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.34, 0.36, -0.86).normalize() },
      uHorizonColor: { value: new THREE.Color(options.horizonColor ?? 0x101924) },
      uZenithColor: { value: new THREE.Color(options.zenithColor ?? 0x050910) },
    };
    this.bloodMoonTarget = 0;

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: STORM_SKY_VERTEX,
      fragmentShader: STORM_SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'StormSkyDome';
    this.mesh.frustumCulled = false;

    // Non-shadow-casting cold blue lightning flash light (0 extra shadow draw calls)
    this.lightningLight = new THREE.DirectionalLight(0x9ec6ff, 0);
    this.lightningLight.position.set(-18, 32, -26);
    this.lightningLight.castShadow = false;

    this.lightningTimer = -1;
    this.lightningDuration = 0.65;
  }

  triggerLightning() {
    this.lightningTimer = 0;
    this.onLightning?.();
  }

  setCloudSpeed(speed) {
    this.cloudSpeed = speed;
    this.uniforms.uCloudSpeed.value = speed;
  }

  setBloodMoon(enabled) {
    this.bloodMoonTarget = enabled ? 1.0 : 0.0;
  }

  update(dt, cameraPosition) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uBloodMoon.value += (this.bloodMoonTarget - this.uniforms.uBloodMoon.value) * (1 - Math.exp(-1.5 * dt));

    // Keep dome centered around camera so player never approaches the edge
    if (cameraPosition) {
      this.mesh.position.copy(cameraPosition);
    }

    if (this.lightningTimer >= 0) {
      this.lightningTimer += dt;
      const t = this.lightningTimer / this.lightningDuration;
      if (t >= 1.0) {
        this.lightningTimer = -1;
        this.uniforms.uLightning.value = 0;
        this.lightningLight.intensity = 0;
      } else {
        // Double-peak realistic lightning bolt envelope
        const strike1 = Math.exp(-Math.pow((t - 0.12) / 0.08, 2.0));
        const strike2 = 0.72 * Math.exp(-Math.pow((t - 0.36) / 0.13, 2.0));
        const flash = Math.max(strike1, strike2);
        this.uniforms.uLightning.value = flash;
        this.lightningLight.intensity = flash * 3.8;
      }
    }
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
