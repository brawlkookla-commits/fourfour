import Hls from 'hls.js';
import { OfflineAudioCache } from '../services/OfflineAudioCache.js';

/**
 * Фоновый аудиодвижок (offscreen document).
 * Живёт независимо от popup: музыка продолжает играть при закрытом окне.
 */
class BackgroundAudioEngine {
  constructor() {
    this.audio = document.getElementById('bg-audio');
    this.audio.volume = 0.5;
    this.audio.preservesPitch = true;
    this.audioCache = new OfflineAudioCache();
    this.hls = null;
    this.currentObjectUrl = null;
    this.currentTrack = null;
    this.queue = [];
    this.currentIndex = -1;
    this.isPlaying = false;
    this.repeat = 'off';      // off | all | one
    this.shuffle = false;
    this.shuffleOrder = [];
    this.speed = 1;
    this.sleepTimer = null;
    this.sleepUntil = 0;

    // Аудио-граф: реальный спектр для эквалайзера
    this.ctx = null;
    this.analyser = null;
    this.mediaSrc = null;
    this.freq = null;
    this.analyserTried = false;
    this.corsOk = false;
    this.spectrumTimer = null;
    this.spectrumClients = 0;
    this.noCorsHosts = new Set();
  }

  init() {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg.target !== 'offscreen') return;

      switch (msg.action) {
        case 'PLAY_QUEUE':
          this.playFromQueue(msg.queue, msg.index);
          sendResponse({ ok: true });
          break;
        case 'PLAY':
          if (this.audio.src) this.audio.play().catch(() => {});
          sendResponse({ ok: true });
          break;
        case 'TOGGLE':
          if (this.audio.paused) this.audio.play().catch(() => {});
          else this.audio.pause();
          sendResponse({ ok: true });
          break;
        case 'PAUSE':
          this.audio.pause();
          sendResponse({ ok: true });
          break;
        case 'NEXT_TRACK':
          this.playNext(true);
          sendResponse({ ok: true });
          break;
        case 'PREV_TRACK':
          this.playPrev();
          sendResponse({ ok: true });
          break;
        case 'SEEK':
          if (this.audio.duration && !isNaN(this.audio.duration)) {
            this.audio.currentTime = (msg.percent / 100) * this.audio.duration;
          }
          sendResponse({ ok: true });
          break;
        case 'SEEK_TIME':
          if (isFinite(msg.time)) this.audio.currentTime = Math.max(0, msg.time);
          sendResponse({ ok: true });
          break;
        case 'SET_VOLUME':
          this.audio.volume = Math.max(0, Math.min(1, msg.volume));
          this._broadcastState();
          sendResponse({ ok: true });
          break;
        case 'SET_SPEED':
          this.speed = Math.max(0.5, Math.min(2.5, Number(msg.speed) || 1));
          this.audio.playbackRate = this.speed;
          this._broadcastState();
          sendResponse({ ok: true });
          break;
        case 'SET_REPEAT':
          this.repeat = ['off', 'all', 'one'].includes(msg.repeat) ? msg.repeat : 'off';
          this._broadcastState();
          sendResponse({ ok: true });
          break;
        case 'SET_SHUFFLE':
          this.shuffle = Boolean(msg.shuffle);
          this._rebuildShuffleOrder();
          this._broadcastState();
          sendResponse({ ok: true });
          break;
        case 'SET_SLEEP':
          this._setSleep(Number(msg.minutes) || 0);
          sendResponse({ ok: true });
          break;
        case 'GET_STATE':
          sendResponse(this.getState());
          break;
        case 'SUBSCRIBE_SPECTRUM':
          this.spectrumClients += 1;
          this._ensureAnalyser();
          this._startSpectrum();
          sendResponse({ ok: Boolean(this.analyser) });
          break;
        case 'UNSUBSCRIBE_SPECTRUM':
          this.spectrumClients = Math.max(0, this.spectrumClients - 1);
          if (this.spectrumClients === 0) this._stopSpectrum();
          sendResponse({ ok: true });
          break;
      }
    });

    this.audio.addEventListener('playing', () => {
      this.isPlaying = true;
      if (this.corsOk) this._ensureAnalyser();
      this._broadcastState();
    });

    this.audio.addEventListener('pause', () => {
      this.isPlaying = false;
      this._broadcastState();
    });

    this.audio.addEventListener('ended', () => {
      this.isPlaying = false;
      if (this.repeat === 'one') {
        this.audio.currentTime = 0;
        this.audio.play().catch(() => {});
        return;
      }
      this.playNext(false);
      this._broadcastState();
    });

    this.audio.addEventListener('timeupdate', () => this._broadcastState());
    this.audio.addEventListener('loadedmetadata', () => this._broadcastState());
    this.audio.addEventListener('error', () => {
      this.isPlaying = false;
      this._broadcastState();
    });
  }

  getState() {
    return {
      isPlaying: this.isPlaying,
      currentTrack: this.currentTrack,
      currentTime: this.audio.currentTime || 0,
      duration: isFinite(this.audio.duration) ? this.audio.duration : 0,
      volume: this.audio.volume,
      speed: this.speed,
      repeat: this.repeat,
      shuffle: this.shuffle,
      queueLength: this.queue.length,
      sleepUntil: this.sleepUntil
    };
  }

  _broadcastState() {
    chrome.runtime.sendMessage({
      type: 'PLAYER_STATE_UPDATED',
      state: this.getState()
    }).catch(() => {});
  }

  _rebuildShuffleOrder() {
    const order = this.queue.map((_, i) => i).filter((i) => i !== this.currentIndex);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    this.shuffleOrder = order;
  }

  playNext(userInitiated) {
    if (!this.queue.length) return;

    if (this.shuffle) {
      if (!this.shuffleOrder.length) this._rebuildShuffleOrder();
      const next = this.shuffleOrder.shift();
      if (next !== undefined) {
        this.playFromQueue(this.queue, next);
        return;
      }
    }

    const last = this.currentIndex + 1 >= this.queue.length;
    if (last && this.repeat !== 'all') {
      if (this.repeat === 'one' && !userInitiated) {
        this.audio.currentTime = 0;
        this.audio.play().catch(() => {});
      }
      return;
    }
    this.playFromQueue(this.queue, last ? 0 : this.currentIndex + 1);
  }

  playPrev() {
    if (!this.queue.length) return;
    if (this.audio.currentTime > 3) {
      this.audio.currentTime = 0;
      return;
    }
    const prev = this.currentIndex - 1;
    this.playFromQueue(this.queue, prev < 0 ? this.queue.length - 1 : prev);
  }

  _setSleep(minutes) {
    if (this.sleepTimer) {
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
    if (!minutes || minutes <= 0) {
      this.sleepUntil = 0;
    } else {
      this.sleepUntil = Date.now() + minutes * 60000;
      this.sleepTimer = setTimeout(() => {
        this.audio.pause();
        this.sleepTimer = null;
        this.sleepUntil = 0;
        this._broadcastState();
      }, minutes * 60000);
    }
    this._broadcastState();
  }


  /* ─── Аудио-граф: настоящий спектр ───────────────────────── */

  _ensureAnalyser() {
    if (this.analyser) return true;
    if (this.analyserTried) return false;
    this.analyserTried = true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.mediaSrc = this.ctx.createMediaElementSource(this.audio);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.72;
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      this.mediaSrc.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    } catch {
      this.analyser = null;
      return false;
    }
  }

  _startSpectrum() {
    if (this.spectrumTimer) return;
    this.spectrumTimer = setInterval(() => this._emitSpectrum(), 45);
  }

  _stopSpectrum() {
    if (!this.spectrumTimer) return;
    clearInterval(this.spectrumTimer);
    this.spectrumTimer = null;
  }

  _emitSpectrum() {
    if (!this.analyser) return;
    this.analyser.getByteFrequencyData(this.freq);
    let sum = 0;
    for (let i = 0; i < this.freq.length; i++) sum += this.freq[i];
    // верхняя граница полезного диапазона ~10 кГц
    const nyquist = this.ctx ? this.ctx.sampleRate / 2 : 22050;
    const top = Math.max(16, Math.round((10000 / nyquist) * this.freq.length));
    chrome.runtime
      .sendMessage({ type: 'SPECTRUM', data: Array.from(this.freq), top, silent: sum < 30 })
      .catch(() => {});
  }

  /**
   * Загружает прямой файл. Сначала пытаемся с CORS — тогда работает анализатор
   * спектра. Если сервер CORS не отдаёт, грузим без него: звук важнее графики.
   */
  async _loadDirect(url) {
    let host = '';
    try {
      host = new URL(url).host;
    } catch {
      host = '';
    }

    const start = async (withCors) => {
      if (withCors) this.audio.crossOrigin = 'anonymous';
      else this.audio.removeAttribute('crossorigin');
      this.audio.src = url;
      this.audio.playbackRate = this.speed;
      await this.audio.play();
    };

    if (host && this.noCorsHosts.has(host)) {
      this.corsOk = false;
      await start(false);
      return;
    }

    try {
      await start(true);
      this.corsOk = true;
    } catch {
      if (host) this.noCorsHosts.add(host);
      this.corsOk = false;
      this.audio.pause();
      this.audio.removeAttribute('crossorigin');
      this.audio.removeAttribute('src');
      this.audio.load();
      await start(false);
    }
  }

  _cleanup() {
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }
  }

  async playFromQueue(queue, index) {
    this.queue = queue;
    this.currentIndex = index;
    this.currentTrack = queue[index];
    this.isPlaying = true;

    if (this.shuffle) this._rebuildShuffleOrder();
    this._cleanup();
    this._broadcastState();

    try {
      // 1. Офлайн-копия на диске (IndexedDB) — играем без сети
      const offlineBlob = await this.audioCache.getAudioBlob(this.currentTrack.id).catch(() => null);

      if (offlineBlob) {
        this.corsOk = true;
        this.currentObjectUrl = URL.createObjectURL(offlineBlob);
        this.audio.src = this.currentObjectUrl;
        this.audio.playbackRate = this.speed;
        await this.audio.play();
        return;
      }

      // 2. Иначе — прямой поток
      if (this.currentTrack.type === 'stream' && Hls.isSupported()) {
        this.corsOk = true;
        this.hls = new Hls();
        this.hls.loadSource(this.currentTrack.url);
        this.hls.attachMedia(this.audio);
        this.hls.on(Hls.Events.MANIFEST_PARSED, () => {
          this.audio.playbackRate = this.speed;
          this.audio.play().catch(() => {});
        });
      } else {
        await this._loadDirect(this.currentTrack.url);
      }
    } catch (err) {
      this.isPlaying = false;
      this._broadcastState();
    }
  }
}

const engine = new BackgroundAudioEngine();
engine.init();
