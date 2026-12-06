// CrazyGames SDK v3 wrapper.
// Every call is guarded so the game runs identically outside CrazyGames (local dev, other hosts, adblock).

const listeners = { mute: [], pause: [] };

export const CG = {
  sdk: null,
  ready: false,
  environment: 'none',
  inGameplay: false,
  adPlaying: false,
  device: 'desktop',
  muteAudio: false,
  // Basic Launch on CrazyGames does not allow ads: keep this false until the game moves to a full launch.
  adsEnabled: false,

  async init() {
    try {
      const sdk = window.CrazyGames && window.CrazyGames.SDK;
      if (!sdk) return false;
      await sdk.init();
      this.sdk = sdk;
      this.environment = sdk.environment || 'unknown';
      this.ready = this.environment !== 'disabled';
      try {
        const info = sdk.user && sdk.user.systemInfo;
        if (info && info.device && info.device.type) this.device = info.device.type;
      } catch (_) { /* ignore */ }
      try {
        const s = sdk.game && sdk.game.settings;
        if (s) this.muteAudio = !!s.muteAudio;
        sdk.game.addSettingsChangeListener((ns) => {
          this.muteAudio = !!(ns && ns.muteAudio);
          listeners.mute.forEach((f) => f(this.muteAudio));
        });
      } catch (_) { /* ignore */ }
      return this.ready;
    } catch (e) {
      console.warn('[CG] SDK init failed, continuing without it', e);
      this.ready = false;
      return false;
    }
  },

  _call(fn) {
    if (!this.ready || !this.sdk) return;
    try { fn(this.sdk); } catch (e) { console.warn('[CG]', e); }
  },

  loadingStart() { this._call((s) => s.game.loadingStart()); },
  loadingStop() { this._call((s) => s.game.loadingStop()); },

  gameplayStart() {
    if (this.inGameplay) return;
    this.inGameplay = true;
    this._call((s) => s.game.gameplayStart());
  },
  gameplayStop() {
    if (!this.inGameplay) return;
    this.inGameplay = false;
    this._call((s) => s.game.gameplayStop());
  },
  happytime() { this._call((s) => s.game.happytime()); },

  onMuteChange(fn) { listeners.mute.push(fn); },
  onAdPause(fn) { listeners.pause.push(fn); },

  // Shows an ad. Resolves true when it finished (or rewarded granted), false on error / unavailable.
  requestAd(type = 'midgame') {
    return new Promise((resolve) => {
      if (!this.adsEnabled || !this.ready || !this.sdk) { resolve(false); return; }
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        if (this.adPlaying) {
          this.adPlaying = false;
          listeners.pause.forEach((f) => f(false));
        }
        resolve(ok);
      };
      try {
        this.sdk.ad.requestAd(type, {
          adStarted: () => {
            this.adPlaying = true;
            listeners.pause.forEach((f) => f(true));
          },
          adFinished: () => done(true),
          adError: (err) => { console.info('[CG] ad error', err); done(false); },
        });
      } catch (e) {
        done(false);
      }
      // Safety net: never leave the game stuck behind a missing callback.
      setTimeout(() => { if (!this.adPlaying) done(false); }, 12000);
    });
  },

  async hasAdblock() {
    if (!this.ready) return false;
    try { return await this.sdk.ad.hasAdblock(); } catch (_) { return false; }
  },

  // Responsive banner in the post-match screen (never during gameplay).
  showBanner(containerId) {
    if (!this.adsEnabled) return;
    this._call((s) => {
      const p = s.banner.requestResponsiveBanner(containerId);
      if (p && p.catch) p.catch(() => {});
    });
  },
  clearBanners() { if (this.adsEnabled) this._call((s) => s.banner.clearAllBanners()); },

  // Cloud-synced storage via SDK data module, with localStorage fallback.
  getItem(key) {
    if (this.ready && this.sdk && this.sdk.data) {
      try { return this.sdk.data.getItem(key); } catch (_) { /* fall through */ }
    }
    try { return window.localStorage.getItem(key); } catch (_) { return null; }
  },
  setItem(key, value) {
    if (this.ready && this.sdk && this.sdk.data) {
      try { this.sdk.data.setItem(key, value); return; } catch (_) { /* fall through */ }
    }
    try { window.localStorage.setItem(key, value); } catch (_) { /* storage unavailable */ }
  },

  async getUsername() {
    if (!this.ready || !this.sdk.user) return null;
    try {
      if (!this.sdk.user.isUserAccountAvailable) return null;
      const u = await this.sdk.user.getUser();
      return u && u.username ? u.username : null;
    } catch (_) { return null; }
  },
};
