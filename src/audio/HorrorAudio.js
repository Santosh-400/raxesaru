const AUDIO_FILES = {
  pistol: '/audio/pistol.mp3',
  shotgun: '/audio/shotgun.mp3',
  rifle: '/audio/rifle.mp3',
  explosion: '/audio/explosion.mp3',
  reload: '/audio/reload.mp3',
  zombie_groan: '/audio/zombie_groan.mp3',
  zombie_hit: '/audio/zombie_hit.mp3',
  player_hurt: '/audio/player_hurt.mp3',
  wind_loop: '/audio/wind_loop.mp3',
  thunder: '/audio/thunder.mp3',
};

function randomPitch(min = 0.92, max = 1.08) {
  return min + Math.random() * (max - min);
}

/**
 * Hybrid Web Audio API engine:
 *  - Attempts to load real audio files from /audio/*.mp3 via fetch + decodeAudioData.
 *  - Silently falls back to built-in procedural synths when any file is missing.
 *  - Applies randomized pitch (0.92 - 1.08) on gunshots and zombie hits.
 */
export class HorrorAudio {
  constructor(options = {}) {
    this.masterVolume = options.masterVolume ?? 0.65;
    this.ctx = null;
    this.masterGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.windSource = null;
    this.noiseBuffer = null;
    this.brownNoiseBuffer = null;

    this.buffers = new Map();
    this.loadStarted = false;

    this.currentZone = 'outdoor';
    this.windTime = 0;
    this.unlocked = false;
    this.pendingTimers = new Set();

    // iOS Safari requires AudioContext unlock/resume on the very first user gesture
    this._onFirstGesture = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        window.removeEventListener('pointerdown', this._onFirstGesture);
        window.removeEventListener('touchend', this._onFirstGesture);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this._onFirstGesture, { passive: true });
      window.addEventListener('touchend', this._onFirstGesture, { passive: true });
    }
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(2.5, 'white');
      this.brownNoiseBuffer = this._createNoiseBuffer(4.0, 'brown');

      this._startWindAmbience(this.brownNoiseBuffer);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.loadStarted && this.ctx) {
      this.loadStarted = true;
      this._loadRealAudioFiles();
    }

    this.unlocked = true;
  }

  async _loadRealAudioFiles() {
    const entries = Object.entries(AUDIO_FILES);
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;

          // Guard against Vite SPA index.html fallback on missing files
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('text/html')) return;

          const arrayBuf = await res.arrayBuffer();
          if (!this.ctx || arrayBuf.byteLength < 64) return;

          const decoded = await this.ctx.decodeAudioData(arrayBuf.slice(0));
          this.buffers.set(key, decoded);

          // Hot-swap wind loop if a real wind_loop.mp3 was provided
          if (key === 'wind_loop' && this.ctx && this.windGain) {
            this._swapWindBuffer(decoded);
          }
        } catch {
          // Silently fall back to procedural synth
        }
      })
    );
  }

  _playBuffer(key, { volume = 1.0, pitchMin = 1.0, pitchMax = 1.0, filterFreq = 0 } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return false;
    const buffer = this.buffers.get(key);
    if (!buffer) return false;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = pitchMin === pitchMax ? pitchMin : randomPitch(pitchMin, pitchMax);

    const gain = this.ctx.createGain();
    gain.gain.value = volume;

    if (filterFreq > 0) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = filterFreq;
      src.connect(lp);
      lp.connect(gain);
    } else {
      src.connect(gain);
    }

    gain.connect(this.masterGain);
    src.start();
    return true;
  }

  _createNoiseBuffer(durationSec, type = 'white') {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (type === 'brown') {
        lastOut = (lastOut + 0.028 * white) / 1.028;
        data[i] = lastOut * 2.8;
      } else {
        data[i] = white;
      }
    }
    return buffer;
  }

  _startWindAmbience(buffer) {
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = this.currentZone === 'indoor' ? 160 : 520;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.value = this.currentZone === 'indoor' ? 0.09 : 0.24;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    source.start();

    this.windSource = source;
    this.windFilter = filter;
    this.windGain = gain;
  }

  _swapWindBuffer(buffer) {
    try {
      this.windSource?.stop();
    } catch {
      // Ignore already stopped
    }
    this.windSource?.disconnect();

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.windFilter);
    source.start();
    this.windSource = source;
  }

  setMasterVolume(value) {
    this.masterVolume = Math.max(0, Math.min(1, value));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  setZone(zone) {
    this.currentZone = zone;
    if (!this.ctx || !this.windFilter || !this.windGain) return;

    const now = this.ctx.currentTime;
    if (zone === 'indoor') {
      this.windFilter.frequency.setTargetAtTime(155, now, 0.35);
      this.windGain.gain.setTargetAtTime(0.08, now, 0.35);
    } else {
      this.windFilter.frequency.setTargetAtTime(520, now, 0.35);
      this.windGain.gain.setTargetAtTime(0.24, now, 0.35);
    }
  }

  update(dt) {
    if (!this.ctx || !this.windFilter || this.ctx.state !== 'running') return;
    this.windTime += dt;

    const baseFreq = this.currentZone === 'indoor' ? 155 : 520;
    const gustMod =
      this.currentZone === 'indoor'
        ? Math.sin(this.windTime * 0.42) * 30
        : Math.sin(this.windTime * 0.35) * 140 + Math.sin(this.windTime * 0.87) * 65;

    this.windFilter.frequency.setTargetAtTime(
      Math.max(80, baseFreq + gustMod),
      this.ctx.currentTime,
      0.18
    );
  }

  playFootstep(zone = this.currentZone, isSprinting = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const volScale = isSprinting ? 1.25 : 0.85;

    if (zone === 'indoor') {
      const osc = this.ctx.createOscillator();
      const oscGain = this.ctx.createGain();
      osc.type = 'triangle';
      const startFreq = 108 + (Math.random() - 0.5) * 18;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.085);

      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.linearRampToValueAtTime(0.26 * volScale, now + 0.008);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

      osc.connect(oscGain);
      oscGain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.13);

      const knock = this.ctx.createBufferSource();
      knock.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 360 + Math.random() * 90;
      bp.Q.value = 3.2;
      const kGain = this.ctx.createGain();
      kGain.gain.setValueAtTime(0.11 * volScale, now);
      kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

      knock.connect(bp);
      bp.connect(kGain);
      kGain.connect(this.masterGain);
      knock.start(now, Math.random() * 0.8, 0.06);
    } else {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1150 + Math.random() * 550;
      filter.Q.value = 1.1;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085 * volScale, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(now, Math.random() * 1.2, 0.12);
    }
  }

  scheduleThunder(minDelay = 1.0, maxDelay = 2.0) {
    if (!this.ctx) return;
    const delayMs = (minDelay + Math.random() * (maxDelay - minDelay)) * 1000;
    const timer = window.setTimeout(() => {
      this.pendingTimers.delete(timer);
      this.playThunder();
    }, delayMs);
    this.pendingTimers.add(timer);
  }

  playThunder() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const muffle = this.currentZone === 'indoor' ? 0.55 : 1.0;

    if (
      this._playBuffer('thunder', {
        volume: 0.9 * muffle,
        pitchMin: 0.94,
        pitchMax: 1.05,
        filterFreq: this.currentZone === 'indoor' ? 320 : 0,
      })
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownNoiseBuffer;
    src.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220 * muffle + 40, now);
    lp.frequency.exponentialRampToValueAtTime(52, now + 3.8);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.75 * muffle, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.28 * muffle, now + 0.9);
    gain.gain.linearRampToValueAtTime(0.45 * muffle, now + 1.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 4.4);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);

    src.start(now);
    src.stop(now + 4.5);
  }

  playScareSting(intensity = 1.0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const amp = Math.min(1.3, Math.max(0.3, intensity));

    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.55);

    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.55 * amp, now + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.68);

    const freqs = [1180, 1247, 1790];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 2 ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * (idx === 0 ? 0.68 : 0.82), now + 0.38);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f * 1.1, now);
      bp.Q.value = 4.5;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime((idx === 2 ? 0.08 : 0.065) * amp, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

      osc.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.45);
    });
  }

  playPlayerHurt() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuffer('player_hurt', { volume: 0.85, pitchMin: 0.94, pitchMax: 1.06 })) {
      return;
    }
    this.playScareSting(0.75);
  }

  playZombieGroan() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuffer('zombie_groan', { volume: 0.55, pitchMin: 0.92, pitchMax: 1.08 })) {
      return;
    }

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = 78 + Math.random() * 26;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base * 0.72, now + 0.65);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    lp.Q.value = 3.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  playGunshot() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuffer('pistol', { volume: 0.88, pitchMin: 0.92, pitchMax: 1.08 })) {
      return;
    }

    const now = this.ctx.currentTime;
    const pitch = randomPitch(0.92, 1.08);

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600 * pitch, now);
    bp.frequency.exponentialRampToValueAtTime(320 * pitch, now + 0.14);
    bp.Q.value = 0.85;
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.65, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    crack.connect(bp);
    bp.connect(cGain);
    cGain.connect(this.masterGain);
    crack.start(now, Math.random() * 0.6, 0.18);

    const body = this.ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(165 * pitch, now);
    body.frequency.exponentialRampToValueAtTime(42 * pitch, now + 0.09);
    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.42, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    body.connect(bGain);
    bGain.connect(this.masterGain);
    body.start(now);
    body.stop(now + 0.12);
  }

  playShotgun() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuffer('shotgun', { volume: 0.96, pitchMin: 0.92, pitchMax: 1.08 })) {
      return;
    }

    const now = this.ctx.currentTime;
    const pitch = randomPitch(0.92, 1.08);

    const blast = this.ctx.createBufferSource();
    blast.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2800 * pitch, now);
    lp.frequency.exponentialRampToValueAtTime(140 * pitch, now + 0.36);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.88, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    blast.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    blast.start(now, Math.random() * 0.4, 0.4);

    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(125 * pitch, now);
    thump.frequency.exponentialRampToValueAtTime(28 * pitch, now + 0.22);
    const tGain = this.ctx.createGain();
    tGain.gain.setValueAtTime(0.75, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thump.connect(tGain);
    tGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.26);
  }

  playRifleShot() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuffer('rifle', { volume: 0.78, pitchMin: 0.92, pitchMax: 1.08 })) {
      return;
    }

    const now = this.ctx.currentTime;
    const pitch = randomPitch(0.92, 1.08);

    // Snappy high-velocity crack
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1950 * pitch, now);
    bp.frequency.exponentialRampToValueAtTime(380 * pitch, now + 0.09);
    bp.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.58, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    crack.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    crack.start(now, Math.random() * 0.5, 0.12);

    // Tight punchy chamber thump
    const body = this.ctx.createOscillator();
    body.type = 'sawtooth';
    body.frequency.setValueAtTime(185 * pitch, now);
    body.frequency.exponentialRampToValueAtTime(48 * pitch, now + 0.07);
    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.28, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    body.connect(bGain);
    bGain.connect(this.masterGain);
    body.start(now);
    body.stop(now + 0.09);
  }

  playExplosion() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuffer('explosion', { volume: 1.0, pitchMin: 0.92, pitchMax: 1.06 })) {
      return;
    }

    const now = this.ctx.currentTime;

    // Massive sub-bass boom
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.65);
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.95, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    sub.connect(sGain);
    sGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.88);

    // Roaring debris blast
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownNoiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, now);
    lp.frequency.exponentialRampToValueAtTime(90, now + 1.1);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.88, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    src.connect(lp);
    lp.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 1.3);
  }

  playGrenadeThrow() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playEmptyClick() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.028);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  playReload(isShotgun = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuffer('reload', { volume: 0.8, pitchMin: 0.96, pitchMax: 1.04 })) {
      return;
    }

    const now = this.ctx.currentTime;
    const clickAt = (offset, freq, amp) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.45, now + offset + 0.055);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(amp, now + offset + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.065);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.07);
    };

    if (isShotgun) {
      clickAt(0.08, 480, 0.22);
      clickAt(0.28, 620, 0.18);
      clickAt(0.55, 340, 0.25);
    } else {
      clickAt(0.05, 680, 0.18);
      clickAt(0.32, 920, 0.22);
      clickAt(0.58, 520, 0.2);
    }
  }

  playHitMarker(isHeadshot = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this._playBuffer('zombie_hit', { volume: isHeadshot ? 0.9 : 0.65, pitchMin: 0.92, pitchMax: 1.08 })) {
      return;
    }

    const now = this.ctx.currentTime;
    const pitch = randomPitch(0.92, 1.08);
    const osc = this.ctx.createOscillator();
    osc.type = isHeadshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime((isHeadshot ? 1950 : 1080) * pitch, now);
    osc.frequency.exponentialRampToValueAtTime((isHeadshot ? 780 : 620) * pitch, now + 0.055);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isHeadshot ? 0.22 : 0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playPickup(type = 'ammo') {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = type === 'medkit' ? [523, 659, 784] : [440, 587];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.075);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + i * 0.075);
      g.gain.linearRampToValueAtTime(0.14, now + i * 0.075 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.075 + 0.18);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.075);
      osc.stop(now + i * 0.075 + 0.2);
    });
  }

  playPing(kind = 'regroup') {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const freq = kind === 'danger' ? 920 : kind === 'supplies' ? 720 : 1080;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + 0.11);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.15, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playBloodMoon() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Deep ominous brass/horn drone + distant bell overtone
    const freqs = [65.4, 98.0, 196.0];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 2 ? 'sine' : 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.94, now + 2.8);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(idx === 2 ? 1200 : 380, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + 2.8);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(idx === 2 ? 0.14 : 0.18, now + 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, now + 3.1);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 3.2);
    });
  }

  playRadioBeep() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1320, now);
    osc.frequency.setValueAtTime(1680, now + 0.045);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this._onFirstGesture);
      window.removeEventListener('touchend', this._onFirstGesture);
    }
    for (const timer of this.pendingTimers) {
      window.clearTimeout(timer);
    }
    this.pendingTimers.clear();

    try {
      this.windSource?.stop();
    } catch {
      // Ignore already-stopped source
    }
    this.windSource?.disconnect();
    this.windFilter?.disconnect();
    this.windGain?.disconnect();
    this.masterGain?.disconnect();
    this.buffers.clear();

    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}
