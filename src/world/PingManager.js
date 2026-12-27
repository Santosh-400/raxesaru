import * as THREE from 'three';

const PING_COLORS = {
  danger: { hex: 0xff4040, css: '#ff5252', label: 'DANGER' },
  supplies: { hex: 0x3ee67c, css: '#4ff08c', label: 'SUPPLIES' },
  regroup: { hex: 0x3fd8ff, css: '#5ce1ff', label: 'REGROUP' },
};

function createPingLabel(kind, senderName) {
  const cfg = PING_COLORS[kind] || PING_COLORS.regroup;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(8, 12, 18, 0.8)';
  ctx.beginPath();
  ctx.roundRect(10, 8, 236, 56, 12);
  ctx.fill();

  ctx.strokeStyle = cfg.css;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = cfg.css;
  ctx.font = '700 22px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(cfg.label, 128, 30);

  ctx.fillStyle = '#dce6f0';
  ctx.font = '500 16px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(senderName || 'Team', 128, 52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.0, 0.56, 1);
  sprite.renderOrder = 998;
  return { sprite, tex, mat };
}

/**
 * Co-op Tactical Ping Manager: renders glowing 3D vertical beacons labeled
 * DANGER (red), SUPPLIES (green), or REGROUP (cyan) for 6 seconds.
 */
export class PingManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'TacticalPings';
    this.scene.add(this.group);

    this.pings = [];
    this.pillarGeo = new THREE.CylinderGeometry(0.06, 0.14, 9.5, 8, 1, true);
    this.pillarGeo.translate(0, 4.75, 0);
    this.ringGeo = new THREE.RingGeometry(0.45, 0.65, 20);
    this.ringGeo.rotateX(-Math.PI / 2);
  }

  addPing({ x, y = 0, z, kind = 'regroup', senderName = 'Team' }) {
    // Keep max 4 active pings for clarity & low overhead
    if (this.pings.length >= 4) {
      this._removePing(0);
    }

    const cfg = PING_COLORS[kind] || PING_COLORS.regroup;
    const container = new THREE.Group();
    container.position.set(x, y, z);

    const pillarMat = new THREE.MeshBasicMaterial({
      color: cfg.hex,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pillar = new THREE.Mesh(this.pillarGeo, pillarMat);

    const ringMat = new THREE.MeshBasicMaterial({
      color: cfg.hex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.08;

    const { sprite, tex, mat: labelMat } = createPingLabel(kind, senderName);
    sprite.position.y = 2.6;

    container.add(pillar, ring, sprite);
    this.group.add(container);

    this.pings.push({
      container,
      pillarMat,
      ring,
      ringMat,
      labelMat,
      labelTex: tex,
      life: 6.0,
      maxLife: 6.0,
    });
  }

  _removePing(index) {
    const p = this.pings[index];
    if (!p) return;
    p.pillarMat.dispose();
    p.ringMat.dispose();
    p.labelMat.dispose();
    p.labelTex.dispose();
    this.group.remove(p.container);
    this.pings.splice(index, 1);
  }

  update(dt) {
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i];
      p.life -= dt;
      if (p.life <= 0) {
        this._removePing(i);
        continue;
      }

      const age = p.maxLife - p.life;
      const fade = Math.min(1, p.life / 1.2);
      const pulse = 1.0 + Math.sin(age * 6.0) * 0.16;

      p.ring.scale.setScalar(pulse);
      p.pillarMat.opacity = 0.38 * fade;
      p.ringMat.opacity = 0.82 * fade;
      p.labelMat.opacity = fade;
    }
  }

  clear() {
    while (this.pings.length > 0) this._removePing(0);
  }

  dispose() {
    this.clear();
    this.pillarGeo.dispose();
    this.ringGeo.dispose();
    this.scene.remove(this.group);
  }
}
