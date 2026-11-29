import Hls from 'hls.js';
import { OfflineAudioCache } from '../services/OfflineAudioCache.js';

class BackgroundAudioEngine {
  constructor() {
    this.audio = document.getElementById('bg-audio');
    this.audio.volume = 0.5;
    this.audioCache = new OfflineAudioCache();
    this.hls = null;
    this.currentObjectUrl = null;
    this.currentTrack = null;
    this.queue = [];
    this.currentIndex = -1;
    this.isPlaying = false;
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
          if (this.audio.src) this.audio.play();
          sendResponse({ ok: true });
          break;
        case 'PAUSE':
          this.audio.pause();
          sendResponse({ ok: true });
          break;
        case 'NEXT_TRACK':
          if (this.currentIndex >= 0 && this.currentIndex + 1 < this.queue.length) {
            this.playFromQueue(this.queue, this.currentIndex + 1);
          }
          sendResponse({ ok: true });
          break;
        case 'PREV_TRACK':
          if (this.currentIndex > 0) {
            this.playFromQueue(this.queue, this.currentIndex - 1);
          }
          sendResponse({ ok: true });
          break;
        case 'SEEK':
          if (this.audio.duration && !isNaN(this.audio.duration)) {
            this.audio.currentTime = (msg.percent / 100) * this.audio.duration;
          }
          sendResponse({ ok: true });
          break;
        case 'SET_VOLUME':
          this.audio.volume = Math.max(0, Math.min(1, msg.volume));
          this._broadcastState();
          sendResponse({ ok: true });
          break;
        case 'GET_STATE':
          sendResponse(this.getState());
          break;
      }
    });

    this.audio.addEventListener('playing', () => {
      this.isPlaying = true;
      this._broadcastState();
    });

    this.audio.addEventListener('pause', () => {
      this.isPlaying = false;
      this._broadcastState();
    });

    this.audio.addEventListener('ended', () => {
      this.isPlaying = false;
      if (this.currentIndex >= 0 && this.currentIndex + 1 < this.queue.length) {
        this.playFromQueue(this.queue, this.currentIndex + 1);
      } else {
        this._broadcastState();
      }
    });

    this.audio.addEventListener('timeupdate', () => this._broadcastState());
  }

  getState() {
    return {
      isPlaying: this.isPlaying,
      currentTrack: this.currentTrack,
      currentTime: this.audio.currentTime || 0,
      duration: this.audio.duration || 0,
      volume: this.audio.volume
    };
  }

  _broadcastState() {
    chrome.runtime.sendMessage({
      type: 'PLAYER_STATE_UPDATED',
      state: this.getState()
    }).catch(() => {});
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

    this._cleanup();
    this._broadcastState();

    try {
      // 1. Проверяем, сохранён ли физический аудиофайл на жёстком диске (IndexedDB)
      const offlineBlob = await this.audioCache.getAudioBlob(this.currentTrack.id).catch(() => null);

      if (offlineBlob) {
        this.currentObjectUrl = URL.createObjectURL(offlineBlob);
        this.audio.src = this.currentObjectUrl;
        await this.audio.play();
        return;
      }

      // 2. Если в офлайн-кэше нет — играем напрямую из сети
      if (this.currentTrack.type === 'stream' && Hls.isSupported()) {
        this.hls = new Hls();
        this.hls.loadSource(this.currentTrack.url);
        this.hls.attachMedia(this.audio);
        this.hls.on(Hls.Events.MANIFEST_PARSED, () => {
          this.audio.play();
        });
      } else {
        this.audio.src = this.currentTrack.url;
        await this.audio.play();
      }
    } catch (err) {
      this.isPlaying = false;
      this._broadcastState();
    }
  }
}

const engine = new BackgroundAudioEngine();
engine.init();