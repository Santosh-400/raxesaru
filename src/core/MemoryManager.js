/**
 * Tracks Three.js GPU resources (geometries, materials, textures, and custom disposables)
 * so they can be cleanly disposed on unload to prevent memory leaks.
 */
const TEXTURE_KEYS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'emissiveMap',
  'envMap',
  'lightMap',
  'metalnessMap',
  'normalMap',
  'roughnessMap',
  'specularMap',
];

export class MemoryManager {
  constructor() {
    this.geometries = new Set();
    this.materials = new Set();
    this.textures = new Set();
    this.disposables = new Set();
  }

  trackGeometry(geometry) {
    if (geometry && typeof geometry.dispose === 'function') {
      this.geometries.add(geometry);
    }
    return geometry;
  }

  trackTexture(texture) {
    if (texture && typeof texture.dispose === 'function') {
      this.textures.add(texture);
    }
    return texture;
  }

  trackMaterial(material) {
    if (!material) return material;

    if (Array.isArray(material)) {
      material.forEach((mat) => this.trackMaterial(mat));
      return material;
    }

    if (typeof material.dispose === 'function') {
      this.materials.add(material);
    }

    for (const key of TEXTURE_KEYS) {
      if (material[key] && typeof material[key].dispose === 'function') {
        this.textures.add(material[key]);
      }
    }

    // Track textures passed via ShaderMaterial uniforms
    if (material.uniforms) {
      for (const uniform of Object.values(material.uniforms)) {
        const val = uniform?.value;
        if (val && val.isTexture && typeof val.dispose === 'function') {
          this.textures.add(val);
        }
      }
    }

    return material;
  }

  trackObject3D(object) {
    if (!object) return object;
    object.traverse((node) => {
      if (node.geometry) this.trackGeometry(node.geometry);
      if (node.material) this.trackMaterial(node.material);
    });
    return object;
  }

  trackDisposable(resource) {
    if (resource && typeof resource.dispose === 'function') {
      this.disposables.add(resource);
    }
    return resource;
  }

  dispose() {
    for (const geometry of this.geometries) {
      geometry.dispose();
    }
    this.geometries.clear();

    for (const material of this.materials) {
      material.dispose();
    }
    this.materials.clear();

    for (const texture of this.textures) {
      texture.dispose();
    }
    this.textures.clear();

    for (const resource of this.disposables) {
      resource.dispose();
    }
    this.disposables.clear();
  }
}
