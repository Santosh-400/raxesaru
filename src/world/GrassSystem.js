import * as THREE from 'three';

/**
 * Chunked InstancedMesh grass system (24,000 blades across 2 draw calls).
 * Patches MeshStandardMaterial via onBeforeCompile for:
 *  - Custom world-space wind sway vertex shader
 *  - Real shadow reception (receiveShadow = true, castShadow = false)
 *  - Smooth distance fade into fog by 30m
 */
export class GrassSystem {
  constructor(options = {}) {
    this.bladeCount = options.bladeCount ?? 24000;
    this.chunkCount = options.chunkCount ?? 2; // 2 draw calls total
    this.radius = options.radius ?? 34;
    this.fadeStart = options.fadeStart ?? 18;
    this.fadeEnd = options.fadeEnd ?? 30;
    this.getTerrainHeight = options.getTerrainHeight ?? (() => 0);
    this.isExcluded = options.isExcluded ?? (() => false);

    this.group = new THREE.Group();
    this.group.name = 'GrassChunks';

    this.uniforms = {
      uTime: { value: 0 },
      uWindSpeed: { value: options.windSpeed ?? 1.2 },
      uCameraPos: { value: new THREE.Vector3() },
      uFadeStart: { value: this.fadeStart },
      uFadeEnd: { value: this.fadeEnd },
      uFogColor: { value: new THREE.Color(options.fogColor ?? 0x0a1017) },
    };

    this.geometry = this._createBladeGeometry();
    this.material = this._createGrassMaterial();
    this.chunks = [];

    this._populateChunks();
  }

  _createBladeGeometry() {
    // Tapered 3-triangle blade (5 vertices) for crisp silhouette at low poly count
    const positions = new Float32Array([
      -0.042, 0.0, 0.0,
       0.042, 0.0, 0.0,
      -0.026, 0.36, 0.0,
       0.026, 0.36, 0.0,
       0.0,   0.76, 0.0,
    ]);

    const normals = new Float32Array([
      0, 0.35, 0.94,
      0, 0.35, 0.94,
      0, 0.55, 0.83,
      0, 0.55, 0.83,
      0, 0.78, 0.62,
    ]);

    const uvs = new Float32Array([
      0.0, 0.0,
      1.0, 0.0,
      0.1, 0.48,
      0.9, 0.48,
      0.5, 1.0,
    ]);

    const indices = [0, 1, 2, 2, 1, 3, 2, 3, 4];

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  _createGrassMaterial() {
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
      vertexColors: false,
    });

    const uniforms = this.uniforms;

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uWindSpeed = uniforms.uWindSpeed;
      shader.uniforms.uCameraPos = uniforms.uCameraPos;
      shader.uniforms.uFadeStart = uniforms.uFadeStart;
      shader.uniforms.uFadeEnd = uniforms.uFadeEnd;
      shader.uniforms.uFogColor = uniforms.uFogColor;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uTime;
          uniform float uWindSpeed;
          uniform vec3 uCameraPos;
          uniform float uFadeStart;
          uniform float uFadeEnd;
          varying float vBladeHeight;
          varying float vDistFade;
          varying float vShade;
          `
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          vBladeHeight = uv.y;

          // Instance base position in world space
          #ifdef USE_INSTANCING
            vec4 instWorldOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #else
            vec4 instWorldOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          #endif

          // Distance fade into fog by 30m (shrinks blade smoothly to terrain)
          float distToCam = length(instWorldOrigin.xz - uCameraPos.xz);
          vDistFade = 1.0 - smoothstep(uFadeStart, uFadeEnd, distToCam);

          // Wind gust waves across world space
          float phase = instWorldOrigin.x * 0.22 + instWorldOrigin.z * 0.18;
          float gust = sin(uTime * uWindSpeed * 1.45 + phase) * 0.65
                     + sin(uTime * uWindSpeed * 2.9 + phase * 2.1) * 0.35;
          float crossGust = cos(uTime * uWindSpeed * 1.05 + instWorldOrigin.z * 0.31) * 0.35;

          float bend = uv.y * uv.y;
          transformed.x += gust * bend * 0.24;
          transformed.z += crossGust * bend * 0.16;
          transformed.y *= mix(0.0, 1.0, vDistFade);
          transformed.y -= abs(gust) * bend * 0.05;

          // Slight per-blade brightness variation
          vShade = 0.72 + 0.28 * fract(sin(dot(instWorldOrigin.xz, vec2(12.9898, 78.233))) * 43758.5453);
          `
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform vec3 uFogColor;
          varying float vBladeHeight;
          varying float vDistFade;
          varying float vShade;
          `
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          #include <color_fragment>
          vec3 rootCol = vec3(0.045, 0.075, 0.042);
          vec3 tipCol  = vec3(0.16, 0.24, 0.12);
          diffuseColor.rgb *= mix(rootCol, tipCol, smoothstep(0.0, 1.0, vBladeHeight)) * vShade;
          `
        )
        .replace(
          '#include <dithering_fragment>',
          /* glsl */ `
          gl_FragColor.rgb = mix(uFogColor, gl_FragColor.rgb, vDistFade);
          #include <dithering_fragment>
          `
        );
    };

    material.customProgramCacheKey = () => 'horror-grass-v1';
    return material;
  }

  _populateChunks() {
    const dummy = new THREE.Object3D();
    const bladesPerChunk = Math.ceil(this.bladeCount / this.chunkCount);
    const color = new THREE.Color();

    // Deterministic seeded PRNG so the world looks consistent on reload
    let seed = 133742;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let c = 0; c < this.chunkCount; c++) {
      const mesh = new THREE.InstancedMesh(this.geometry, this.material, bladesPerChunk);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.frustumCulled = false; // Handled smoothly by distance fade & zone toggle
      mesh.name = `GrassChunk_${c}`;

      let placed = 0;
      let attempts = 0;
      const maxAttempts = bladesPerChunk * 6;

      while (placed < bladesPerChunk && attempts < maxAttempts) {
        attempts++;
        // Divide world into North (c=0) and South (c=1) chunks around Z = -4
        const r = Math.sqrt(rand()) * this.radius;
        const theta = rand() * Math.PI * 2;
        const x = Math.cos(theta) * r;
        let z = Math.sin(theta) * r;

        if (this.chunkCount === 2) {
          if (c === 0 && z > -2) z = -2 - Math.abs(z + 2) * 0.65;
          if (c === 1 && z < -2) z = -2 + Math.abs(z + 2) * 0.65;
        }

        if (this.isExcluded(x, z)) continue;

        const y = this.getTerrainHeight(x, z);
        const scaleY = 0.72 + rand() * 0.92;
        const scaleXZ = 0.8 + rand() * 0.65;

        dummy.position.set(x, y - 0.02, z);
        dummy.rotation.set(
          (rand() - 0.5) * 0.22,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.22
        );
        dummy.scale.set(scaleXZ, scaleY, scaleXZ);
        dummy.updateMatrix();

        mesh.setMatrixAt(placed, dummy.matrix);

        // Subtle dry/damp patch tinting
        const tint = 0.78 + rand() * 0.42;
        color.setRGB(tint * (0.95 + rand() * 0.1), tint, tint * 0.9);
        mesh.setColorAt(placed, color);

        placed++;
      }

      mesh.count = placed;
      mesh.userData.maxCount = placed;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

      this.chunks.push(mesh);
      this.group.add(mesh);
    }
  }

  setDensityScale(scale) {
    const clamped = Math.max(0, Math.min(1, scale));
    for (const mesh of this.chunks) {
      const maxCount = mesh.userData.maxCount ?? mesh.count;
      mesh.count = Math.floor(maxCount * clamped);
    }
  }

  setWindSpeed(speed) {
    this.uniforms.uWindSpeed.value = speed;
  }

  setFogColor(hexOrColor) {
    this.uniforms.uFogColor.value.set(hexOrColor);
  }

  setVisible(visible) {
    this.group.visible = visible;
  }

  update(dt, cameraPosition) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uCameraPos.value.copy(cameraPosition);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.chunks.length = 0;
  }
}
