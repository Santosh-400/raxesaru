import Peer from 'peerjs';

const PEER_PREFIX = 'hollow-field-coop-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 4;
const SYNC_INTERVAL = 1 / 20; // 20 Hz state sync

export function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return `HF-${code}`;
}

export function normalizeRoomCode(input) {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (cleaned.startsWith('HF') && cleaned.length === 6) {
    return `HF-${cleaned.slice(2)}`;
  }
  if (cleaned.length === 4) {
    return `HF-${cleaned}`;
  }
  return String(input || '').trim().toUpperCase();
}

/**
 * Host-Authoritative WebRTC co-op multiplayer wrapper using PeerJS.
 * Supports 2–4 players with short 4-char room codes (e.g. HF-7K2P) at 20 Hz.
 */
export class NetworkManager {
  constructor(options = {}) {
    this.onStatusChange = options.onStatusChange ?? null;
    this.onPlayersChange = options.onPlayersChange ?? null;
    this.onRemotePlayerState = options.onRemotePlayerState ?? null;
    this.onPlayerLeft = options.onPlayerLeft ?? null;
    this.onWorldSnapshot = options.onWorldSnapshot ?? null;
    this.onRemoteHit = options.onRemoteHit ?? null;
    this.onKillReward = options.onKillReward ?? null;
    this.onWaveClearReward = options.onWaveClearReward ?? null;
    this.onRemoteDamage = options.onRemoteDamage ?? null;
    this.onReviveComplete = options.onReviveComplete ?? null;
    this.onSquadWiped = options.onSquadWiped ?? null;
    this.onPickupCollected = options.onPickupCollected ?? null;
    this.onPing = options.onPing ?? null;
    this.onBossKillReward = options.onBossKillReward ?? null;
    this.onGrenadeThrow = options.onGrenadeThrow ?? null;
    this.onPowerUp = options.onPowerUp ?? null;
    this.onKillFeed = options.onKillFeed ?? null;
    this.onError = options.onError ?? null;

    this.peer = null;
    this.hostConn = null; // Used by clients
    this.connections = new Map(); // Used by host: peerId -> DataConnection
    this.players = new Map(); // peerId -> { id, name, outfit, isHost, state }

    this.mode = 'solo'; // 'solo' | 'host' | 'client'
    this.roomCode = '';
    this.localId = 'local';
    this.localName = 'Survivor';
    this.localOutfit = null;
    this._syncAccum = 0;
  }

  get isActive() {
    return this.mode !== 'solo';
  }

  get isHost() {
    return this.mode === 'host';
  }

  get isClient() {
    return this.mode === 'client';
  }

  get playerCount() {
    return Math.max(1, this.players.size);
  }

  getStatusLabel() {
    if (this.mode === 'host') return `HOST • ${this.playerCount}/${MAX_PLAYERS}`;
    if (this.mode === 'client') return `JOINED • ${this.playerCount}/${MAX_PLAYERS}`;
    return '';
  }

  _emitStatus() {
    this.onStatusChange?.(this.getStatusLabel(), this.mode, this.roomCode);
    this.onPlayersChange?.([...this.players.values()]);
  }

  createRoom(name, outfit) {
    this.disconnect();
    this.localName = (name || 'Host').trim().slice(0, 16) || 'Host';
    this.localOutfit = outfit;
    this.roomCode = generateRoomCode();
    this.mode = 'host';

    return new Promise((resolve, reject) => {
      const peerId = `${PEER_PREFIX}${this.roomCode.replace('-', '')}`;
      const peer = new Peer(peerId, { debug: 0 });
      this.peer = peer;

      peer.on('open', (id) => {
        this.localId = id;
        this.players.set(id, {
          id,
          name: this.localName,
          outfit: this.localOutfit,
          isHost: true,
          state: null,
        });
        this._emitStatus();
        resolve(this.roomCode);
      });

      peer.on('connection', (conn) => {
        if (this.players.size >= MAX_PLAYERS) {
          conn.on('open', () => {
            conn.send({ type: 'full' });
            setTimeout(() => conn.close(), 120);
          });
          return;
        }
        this._setupHostConnection(conn);
      });

      peer.on('error', (err) => {
        this.onError?.(err?.message || 'Connection error');
        if (this.mode === 'host' && !peer.open) {
          this.disconnect();
          reject(err);
        }
      });
    });
  }

  _setupHostConnection(conn) {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn);
      // Send host roster immediately so client sees host right away
      conn.send({
        type: 'roster',
        players: [...this.players.values()].map((p) => ({
          id: p.id,
          name: p.name,
          outfit: p.outfit,
          isHost: p.isHost,
        })),
      });
    });

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'hello') {
        this.players.set(conn.peer, {
          id: conn.peer,
          name: String(msg.name || 'Survivor').slice(0, 16),
          outfit: msg.outfit || {},
          isHost: false,
          state: null,
        });
        this._broadcastRoster();
        this._emitStatus();
      } else if (msg.type === 'player') {
        const p = this.players.get(conn.peer);
        if (p) {
          p.state = msg.state;
          this.onRemotePlayerState?.(conn.peer, p);
        }
      } else if (msg.type === 'hit') {
        this.onRemoteHit?.(conn.peer, msg);
      } else if (msg.type === 'revive_complete') {
        // Host relays revive to the downed player (or applies it if host was revived)
        if (msg.targetId === this.localId) {
          this.onReviveComplete?.(msg.reviverId ?? conn.peer);
        } else {
          const targetConn = this.connections.get(msg.targetId);
          if (targetConn?.open) {
            targetConn.send({ type: 'revive_complete', targetId: msg.targetId, reviverId: conn.peer });
          }
        }
      } else if (msg.type === 'pickup_collected') {
        this.onPickupCollected?.(msg.id);
        this._broadcast({ type: 'pickup_collected', id: msg.id });
      } else if (msg.type === 'ping') {
        this.onPing?.(msg);
        this._broadcast(msg);
      } else if (msg.type === 'grenade_throw') {
        this.onGrenadeThrow?.(msg);
        this._broadcast(msg);
      } else if (msg.type === 'powerup') {
        this.onPowerUp?.(msg.kind);
        this._broadcast(msg);
      } else if (msg.type === 'killfeed') {
        this.onKillFeed?.(msg.text, msg.tone);
        this._broadcast(msg);
      }
    });

    const cleanup = () => {
      this.connections.delete(conn.peer);
      if (this.players.delete(conn.peer)) {
        this.onPlayerLeft?.(conn.peer);
        this._broadcastRoster();
        this._emitStatus();
      }
    };

    conn.on('close', cleanup);
    conn.on('error', cleanup);
  }

  _broadcastRoster() {
    const roster = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      outfit: p.outfit,
      isHost: p.isHost,
    }));
    this._broadcast({ type: 'roster', players: roster });
  }

  joinRoom(rawCode, name, outfit) {
    this.disconnect();
    const code = normalizeRoomCode(rawCode);
    if (!code || code.length < 4) {
      return Promise.reject(new Error('Invalid room code'));
    }

    this.localName = (name || 'Survivor').trim().slice(0, 16) || 'Survivor';
    this.localOutfit = outfit;
    this.roomCode = code;
    this.mode = 'client';

    return new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      this.peer = peer;

      peer.on('open', (id) => {
        this.localId = id;
        const hostId = `${PEER_PREFIX}${code.replace('-', '')}`;
        const conn = peer.connect(hostId, { reliable: true });
        this.hostConn = conn;

        const timeout = setTimeout(() => {
          if (!conn.open) {
            this.disconnect();
            reject(new Error('Room not found or timed out'));
          }
        }, 8000);

        conn.on('open', () => {
          clearTimeout(timeout);
          this.players.set(id, {
            id,
            name: this.localName,
            outfit: this.localOutfit,
            isHost: false,
            state: null,
          });
          conn.send({
            type: 'hello',
            name: this.localName,
            outfit: this.localOutfit,
          });
          this._emitStatus();
          resolve(code);
        });

        conn.on('data', (msg) => this._handleClientMessage(msg));

        conn.on('close', () => {
          clearTimeout(timeout);
          this.disconnect();
          this.onError?.('Disconnected from host');
        });

        conn.on('error', (err) => {
          clearTimeout(timeout);
          this.onError?.(err?.message || 'Connection failed');
        });
      });

      peer.on('error', (err) => {
        this.onError?.(err?.message || 'Unable to connect');
        this.disconnect();
        reject(err);
      });
    });
  }

  _handleClientMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'full') {
      this.disconnect();
      this.onError?.('Room is full (4/4)');
      return;
    }

    if (msg.type === 'roster' && Array.isArray(msg.players)) {
      const seen = new Set();
      for (const p of msg.players) {
        seen.add(p.id);
        const existing = this.players.get(p.id);
        this.players.set(p.id, {
          ...p,
          state: existing?.state ?? null,
        });
      }
      for (const id of [...this.players.keys()]) {
        if (!seen.has(id) && id !== this.localId) {
          this.players.delete(id);
          this.onPlayerLeft?.(id);
        }
      }
      this._emitStatus();
      return;
    }

    if (msg.type === 'world') {
      if (Array.isArray(msg.players)) {
        for (const p of msg.players) {
          if (p.id === this.localId) continue;
          const entry = this.players.get(p.id) || {
            id: p.id,
            name: p.name || 'Survivor',
            outfit: p.outfit || {},
            isHost: !!p.isHost,
          };
          entry.state = p.state;
          this.players.set(p.id, entry);
          this.onRemotePlayerState?.(p.id, entry);
        }
      }
      this.onWorldSnapshot?.(msg);
      return;
    }

    if (msg.type === 'kill') {
      this.onKillReward?.(msg.killerId, msg.isHeadshot, msg.coins);
      return;
    }

    if (msg.type === 'wave_clear') {
      this.onWaveClearReward?.(msg.wave, msg.coins);
      return;
    }

    if (msg.type === 'player_damage' && msg.targetId === this.localId) {
      this.onRemoteDamage?.(msg.amount ?? 18);
      return;
    }

    if (msg.type === 'revive_complete' && msg.targetId === this.localId) {
      this.onReviveComplete?.(msg.reviverId);
      return;
    }

    if (msg.type === 'squad_wiped') {
      this.onSquadWiped?.();
      return;
    }

    if (msg.type === 'pickup_collected') {
      this.onPickupCollected?.(msg.id);
      return;
    }

    if (msg.type === 'ping') {
      this.onPing?.(msg);
      return;
    }

    if (msg.type === 'boss_kill') {
      this.onBossKillReward?.(msg.coins ?? 250);
      return;
    }

    if (msg.type === 'grenade_throw' && msg.senderId !== this.localId) {
      this.onGrenadeThrow?.(msg);
      return;
    }

    if (msg.type === 'powerup') {
      this.onPowerUp?.(msg.kind);
      return;
    }

    if (msg.type === 'killfeed') {
      this.onKillFeed?.(msg.text, msg.tone);
    }
  }

  _broadcast(payload) {
    for (const conn of this.connections.values()) {
      if (conn.open) conn.send(payload);
    }
  }

  sendHit(zombieId, damage, isHeadshot) {
    if (this.mode !== 'client' || !this.hostConn?.open) return;
    this.hostConn.send({ type: 'hit', zombieId, damage, isHeadshot });
  }

  broadcastKill(killerId, isHeadshot, coins) {
    if (this.mode !== 'host') return;
    this._broadcast({ type: 'kill', killerId, isHeadshot, coins });
  }

  broadcastWaveClear(wave, coins) {
    if (this.mode !== 'host') return;
    this._broadcast({ type: 'wave_clear', wave, coins });
  }

  sendPlayerDamage(targetId, amount) {
    if (this.mode !== 'host') return;
    const conn = this.connections.get(targetId);
    if (conn?.open) {
      conn.send({ type: 'player_damage', targetId, amount });
    }
  }

  sendReviveComplete(targetId) {
    if (this.mode === 'host') {
      const conn = this.connections.get(targetId);
      if (conn?.open) {
        conn.send({ type: 'revive_complete', targetId, reviverId: this.localId });
      }
    } else if (this.mode === 'client' && this.hostConn?.open) {
      this.hostConn.send({ type: 'revive_complete', targetId, reviverId: this.localId });
    }
  }

  broadcastSquadWiped() {
    if (this.mode === 'host') {
      this._broadcast({ type: 'squad_wiped' });
    }
  }

  sendPickupCollected(id) {
    if (this.mode === 'host') {
      this._broadcast({ type: 'pickup_collected', id });
    } else if (this.mode === 'client' && this.hostConn?.open) {
      this.hostConn.send({ type: 'pickup_collected', id });
    }
  }

  sendPing(ping) {
    const payload = { type: 'ping', ...ping };
    if (this.mode === 'host') {
      this._broadcast(payload);
    } else if (this.mode === 'client' && this.hostConn?.open) {
      this.hostConn.send(payload);
    }
  }

  broadcastBossKill(coins = 250) {
    if (this.mode === 'host') {
      this._broadcast({ type: 'boss_kill', coins });
    }
  }

  sendGrenadeThrow(data) {
    const payload = { type: 'grenade_throw', ...data, senderId: this.localId };
    if (this.mode === 'host') {
      this._broadcast(payload);
    } else if (this.mode === 'client' && this.hostConn?.open) {
      this.hostConn.send(payload);
    }
  }

  sendPowerUp(kind) {
    const payload = { type: 'powerup', kind };
    if (this.mode === 'host') {
      this._broadcast(payload);
    } else if (this.mode === 'client' && this.hostConn?.open) {
      this.hostConn.send(payload);
    }
  }

  sendKillFeed(text, tone = 'info') {
    const payload = { type: 'killfeed', text, tone };
    if (this.mode === 'host') {
      this._broadcast(payload);
    } else if (this.mode === 'client' && this.hostConn?.open) {
      this.hostConn.send(payload);
    }
  }

  getAllPlayerStates(localId, localState) {
    const list = [
      {
        id: localId,
        x: localState.x,
        z: localState.z,
        hp: localState.hp,
        isDowned: !!localState.isDowned,
      },
    ];
    for (const [id, p] of this.players.entries()) {
      if (id === localId || !p.state) continue;
      list.push({
        id,
        x: p.state.x,
        z: p.state.z,
        hp: p.state.hp ?? 100,
        isDowned: !!p.state.isDowned,
      });
    }
    return list;
  }

  /**
   * Called each frame; throttles network broadcasts to 20 Hz.
   */
  update(dt, localState, hostWorldProvider = null) {
    if (this.mode === 'solo') return;
    this._syncAccum += dt;
    if (this._syncAccum < SYNC_INTERVAL) return;
    this._syncAccum = 0;

    if (this.mode === 'client') {
      if (this.hostConn?.open) {
        this.hostConn.send({ type: 'player', state: localState });
      }
    } else if (this.mode === 'host') {
      const me = this.players.get(this.localId);
      if (me) me.state = localState;

      const world = hostWorldProvider ? hostWorldProvider() : {};
      const playersArr = [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        outfit: p.outfit,
        isHost: p.isHost,
        state: p.state,
      }));

      this._broadcast({
        type: 'world',
        players: playersArr,
        zombies: world.zombies ?? [],
        pickups: world.pickups ?? [],
        wave: world.wave ?? 1,
        remaining: world.remaining ?? 0,
        intermission: world.intermission ?? 0,
      });
    }
  }

  disconnect() {
    for (const conn of this.connections.values()) {
      try { conn.close(); } catch { /* ignore */ }
    }
    this.connections.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch { /* ignore */ }
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
      this.peer = null;
    }
    for (const id of [...this.players.keys()]) {
      if (id !== this.localId) this.onPlayerLeft?.(id);
    }
    this.players.clear();
    this.mode = 'solo';
    this.roomCode = '';
    this._emitStatus();
  }

  dispose() {
    this.disconnect();
  }
}
