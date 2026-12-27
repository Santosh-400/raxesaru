/**
 * Lightweight top-left performance HUD updated every 500ms.
 * Displays FPS, frame time (ms), draw calls, triangles, and geometries/textures count.
 */
export class PerfHUD {
  constructor(parent = document.body) {
    this.updateInterval = 0.5; // 500ms
    this.elapsed = 0;
    this.frames = 0;
    this.accumulatedMs = 0;

    this.root = document.createElement('div');
    this.root.className = 'perf-hud';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.style.display = 'none'; // Hidden during active gameplay; shown on pause

    this.root.innerHTML = `
      <div class="perf-hud__row perf-hud__title">
        <span>PERF</span>
        <span class="perf-hud__zone" data-field="zone">OUTDOOR</span>
      </div>
      <div class="perf-hud__row"><span>FPS</span><span data-field="fps">--</span></div>
      <div class="perf-hud__row"><span>FRAME</span><span data-field="ms">-- ms</span></div>
      <div class="perf-hud__row"><span>CALLS</span><span data-field="calls">--</span></div>
      <div class="perf-hud__row"><span>TRIS</span><span data-field="tris">--</span></div>
      <div class="perf-hud__row"><span>GEO / TEX</span><span data-field="mem">-- / --</span></div>
    `;

    this.fields = {
      zone: this.root.querySelector('[data-field="zone"]'),
      fps: this.root.querySelector('[data-field="fps"]'),
      ms: this.root.querySelector('[data-field="ms"]'),
      calls: this.root.querySelector('[data-field="calls"]'),
      tris: this.root.querySelector('[data-field="tris"]'),
      mem: this.root.querySelector('[data-field="mem"]'),
    };

    parent.appendChild(this.root);
  }

  update(dt, renderer, zoneLabel = 'OUTDOOR') {
    this.elapsed += dt;
    this.frames += 1;
    this.accumulatedMs += dt * 1000;

    if (this.elapsed < this.updateInterval) return;

    const fps = this.frames / this.elapsed;
    const avgMs = this.accumulatedMs / this.frames;
    const { render, memory } = renderer.info;

    this.fields.fps.textContent = Math.round(fps).toString();
    this.fields.fps.classList.toggle('is-warn', fps < 50 && fps >= 30);
    this.fields.fps.classList.toggle('is-bad', fps < 30);

    this.fields.ms.textContent = `${avgMs.toFixed(1)} ms`;
    this.fields.calls.textContent = render.calls.toString();
    this.fields.calls.classList.toggle('is-warn', render.calls >= 65 && render.calls <= 80);
    this.fields.calls.classList.toggle('is-bad', render.calls > 80);

    this.fields.tris.textContent = this._formatCount(render.triangles);
    this.fields.mem.textContent = `${memory.geometries} / ${memory.textures}`;
    this.fields.zone.textContent = zoneLabel.toUpperCase();

    this.elapsed = 0;
    this.frames = 0;
    this.accumulatedMs = 0;
  }

  _formatCount(n) {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return n.toString();
  }

  setVisible(visible) {
    this.root.style.display = visible ? 'block' : 'none';
  }

  dispose() {
    this.root.remove();
  }
}
