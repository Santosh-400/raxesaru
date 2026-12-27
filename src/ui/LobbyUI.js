/**
 * Co-op Multiplayer Lobby Modal ("Play with Friends").
 * Create Room (4-char code + 1-tap Copy) or Join Room with friend's code.
 */
export class LobbyUI {
  constructor(parent = document.body, options = {}) {
    this.onCreateRoom = options.onCreateRoom ?? null;
    this.onJoinRoom = options.onJoinRoom ?? null;
    this.onStartCoop = options.onStartCoop ?? null;
    this.onLeaveRoom = options.onLeaveRoom ?? null;
    this.onClose = options.onClose ?? null;
    this.isOpen = false;

    this.root = document.createElement('div');
    this.root.className = 'lobby-modal';
    this.root.innerHTML = `
      <div class="lobby-card">
        <div class="lobby-header">
          <h2>PLAY WITH FRIENDS</h2>
          <button type="button" class="shop-close" data-el="close">✕</button>
        </div>

        <label class="lobby-field">
          <span>PLAYER NAME</span>
          <input type="text" maxlength="16" placeholder="Survivor" value="Survivor" data-el="nameInput" />
        </label>

        <div class="lobby-grid" data-el="setupView">
          <div class="lobby-panel">
            <div class="lobby-panel__title">HOST CO-OP</div>
            <p class="lobby-panel__desc">Create a room and share the 4-letter code with 1–3 friends.</p>
            <button type="button" class="overlay__btn overlay__btn--primary" data-el="createBtn">CREATE ROOM</button>
          </div>

          <div class="lobby-panel">
            <div class="lobby-panel__title">JOIN FRIEND</div>
            <input type="text" maxlength="7" placeholder="HF-7K2P" class="lobby-code-input" data-el="codeInput" />
            <button type="button" class="overlay__btn" data-el="joinBtn">JOIN ROOM</button>
          </div>
        </div>

        <div class="lobby-room" data-el="roomView" style="display:none">
          <div class="lobby-code-row">
            <div>
              <div class="lobby-panel__title">ROOM CODE</div>
              <div class="lobby-code-big" data-el="roomCode">HF-0000</div>
            </div>
            <div class="lobby-copy-group">
              <button type="button" class="overlay__btn" data-el="copyBtn">COPY CODE</button>
              <button type="button" class="overlay__btn overlay__btn--primary" data-el="copyLinkBtn">COPY INVITE LINK</button>
            </div>
          </div>
          <div class="lobby-roster" data-el="roster"></div>
          <div class="lobby-room-actions">
            <button type="button" class="overlay__btn" data-el="leaveBtn">LEAVE</button>
            <button type="button" class="overlay__btn overlay__btn--primary" data-el="enterBtn">ENTER MATCH</button>
          </div>
        </div>

        <div class="lobby-status" data-el="status"></div>
      </div>
    `;

    this.els = {
      close: this.root.querySelector('[data-el="close"]'),
      nameInput: this.root.querySelector('[data-el="nameInput"]'),
      setupView: this.root.querySelector('[data-el="setupView"]'),
      roomView: this.root.querySelector('[data-el="roomView"]'),
      createBtn: this.root.querySelector('[data-el="createBtn"]'),
      codeInput: this.root.querySelector('[data-el="codeInput"]'),
      joinBtn: this.root.querySelector('[data-el="joinBtn"]'),
      roomCode: this.root.querySelector('[data-el="roomCode"]'),
      copyBtn: this.root.querySelector('[data-el="copyBtn"]'),
      copyLinkBtn: this.root.querySelector('[data-el="copyLinkBtn"]'),
      roster: this.root.querySelector('[data-el="roster"]'),
      leaveBtn: this.root.querySelector('[data-el="leaveBtn"]'),
      enterBtn: this.root.querySelector('[data-el="enterBtn"]'),
      status: this.root.querySelector('[data-el="status"]'),
    };

    this._bindEvents();
    parent.appendChild(this.root);
  }

  _bindEvents() {
    this.els.close.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });

    this.els.createBtn.addEventListener('click', async () => {
      const name = this.els.nameInput.value.trim() || 'Host';
      this.setStatus('Creating room...');
      try {
        const code = await this.onCreateRoom?.(name);
        if (code) this.showRoom(code);
        this.setStatus('Room ready! Share code with friends.');
      } catch (err) {
        this.setStatus(err?.message || 'Failed to create room', true);
      }
    });

    this.els.joinBtn.addEventListener('click', async () => {
      const name = this.els.nameInput.value.trim() || 'Survivor';
      const code = this.els.codeInput.value.trim();
      if (!code) {
        this.setStatus('Enter a room code first.', true);
        return;
      }
      this.setStatus('Connecting to host...');
      try {
        const joinedCode = await this.onJoinRoom?.(code, name);
        if (joinedCode) this.showRoom(joinedCode);
        this.setStatus('Connected! Tap ENTER MATCH to play.');
      } catch (err) {
        this.setStatus(err?.message || 'Could not join room', true);
      }
    });

    this.els.copyBtn.addEventListener('click', async () => {
      const code = this.els.roomCode.textContent;
      try {
        await navigator.clipboard.writeText(code);
        this.els.copyBtn.textContent = 'COPIED!';
        setTimeout(() => (this.els.copyBtn.textContent = 'COPY CODE'), 1200);
      } catch {
        this.setStatus(`Code: ${code}`);
      }
    });

    this.els.copyLinkBtn.addEventListener('click', async () => {
      const code = this.els.roomCode.textContent;
      const link = `${window.location.origin}/?room=${encodeURIComponent(code)}`;
      try {
        await navigator.clipboard.writeText(link);
        this.els.copyLinkBtn.textContent = 'LINK COPIED!';
        setTimeout(() => (this.els.copyLinkBtn.textContent = 'COPY INVITE LINK'), 1400);
      } catch {
        this.setStatus(link);
      }
    });

    this.els.leaveBtn.addEventListener('click', () => {
      this.onLeaveRoom?.();
      this.showSetup();
      this.setStatus('Left room.');
    });

    this.els.enterBtn.addEventListener('click', () => {
      this.close();
      this.onStartCoop?.();
    });
  }

  showSetup() {
    this.els.setupView.style.display = 'grid';
    this.els.roomView.style.display = 'none';
  }

  showRoom(code) {
    this.els.roomCode.textContent = code;
    this.els.setupView.style.display = 'none';
    this.els.roomView.style.display = 'flex';
  }

  updateRoster(players) {
    this.els.roster.innerHTML = players
      .map(
        (p) =>
          `<div class="lobby-player"><span>${p.name}</span><small>${p.isHost ? 'HOST' : 'READY'}</small></div>`
      )
      .join('');
  }

  setStatus(msg, isError = false) {
    this.els.status.textContent = msg;
    this.els.status.classList.toggle('is-error', isError);
  }

  prefillRoomCode(code) {
    this.els.codeInput.value = String(code || '').toUpperCase();
    this.showSetup();
    this.setStatus(`Ready to join ${this.els.codeInput.value} — tap JOIN ROOM.`);
  }

  open() {
    this.isOpen = true;
    this.root.classList.add('is-open');
  }

  close() {
    this.isOpen = false;
    this.root.classList.remove('is-open');
    this.onClose?.();
  }

  dispose() {
    this.root.remove();
  }
}
