import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const HorrorPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.72 },
    uGrain: { value: 0.055 },
    uChromatic: { value: 0.0 },
    uExposure: { value: 1.08 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uChromatic;
    uniform float uExposure;

    varying vec2 vUv;

    // Fast hash for animated film grain
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // ACES Filmic tone mapping approximation (Narkowicz)
    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 linearToSRGB(vec3 c) {
      return mix(
        c * 12.92,
        1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
        step(vec3(0.0031308), c)
      );
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      // Radial chromatic aberration (triggered on scare events)
      vec2 caOffset = centered * dist * uChromatic * 0.045;
      vec3 color;
      if (uChromatic > 0.001) {
        float r = texture2D(tDiffuse, vUv + caOffset).r;
        float g = texture2D(tDiffuse, vUv).g;
        float b = texture2D(tDiffuse, vUv - caOffset).b;
        color = vec3(r, g, b);
      } else {
        color = texture2D(tDiffuse, vUv).rgb;
      }

      // Subtle cold horror desaturation while keeping warm flashlight pop
      color *= uExposure;
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, 0.88);

      // Tone map + sRGB conversion inside the single post pass
      color = linearToSRGB(acesFilm(color));

      // Dark vignette
      float vig = smoothstep(0.95, 0.22, dist * (1.0 + uVignette * 0.85));
      color *= mix(1.0, vig, clamp(uVignette, 0.0, 1.0));

      // Animated film grain (stronger in shadows)
      float grain = hash12(gl_FragCoord.xy + fract(uTime * 17.31) * 1000.0) - 0.5;
      float shadowMask = mix(1.15, 0.35, clamp(luma, 0.0, 1.0));
      color += grain * uGrain * shadowMask;

      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }
  `,
};

/**
 * Single-pass post-processing pipeline combining ACESFilmic tone mapping,
 * dark vignette, animated film grain, and scare-triggered chromatic aberration.
 */
export class HorrorPostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    this.scareIntensity = 0;
    this.scareTimer = 0;

    const size = new THREE.Vector2();
    renderer.getSize(size);
    const pr = renderer.getPixelRatio();

    this.renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(size.x * pr)),
      Math.max(1, Math.floor(size.y * pr)),
      {
        type: THREE.HalfFloatType,
        samples: 0,
      }
    );

    this.composer = new EffectComposer(renderer, this.renderTarget);
    this.renderPass = new RenderPass(scene, camera);
    this.shaderPass = new ShaderPass(HorrorPostShader);

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.shaderPass);
  }

  triggerScareChromatic(intensity = 1.0) {
    this.scareIntensity = Math.max(this.scareIntensity, Math.min(2.5, intensity));
    this.scareTimer = 0.001;
  }

  setVignette(value) {
    this.shaderPass.uniforms.uVignette.value = value;
  }

  setGrain(value) {
    this.shaderPass.uniforms.uGrain.value = value;
  }

  setExposure(value) {
    this.shaderPass.uniforms.uExposure.value = value;
  }

  update(dt) {
    this.shaderPass.uniforms.uTime.value += dt;

    if (this.scareIntensity > 0.001) {
      this.scareTimer += dt;
      // Exponential decay with subtle high-frequency tremor
      this.scareIntensity *= Math.exp(-dt * 4.2);
      const tremor = 0.85 + 0.15 * Math.sin(this.scareTimer * 52.0);
      this.shaderPass.uniforms.uChromatic.value = this.scareIntensity * tremor;
    } else {
      this.scareIntensity = 0;
      this.shaderPass.uniforms.uChromatic.value = 0;
    }
  }

  render() {
    this.composer.render();
  }

  resize(width, height, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  dispose() {
    this.renderTarget.dispose();
    this.shaderPass.material.dispose();
    this.shaderPass.fsQuad?.dispose?.();
    this.composer.dispose();
  }
}
