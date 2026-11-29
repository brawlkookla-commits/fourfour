import { StorageService } from '../services/StorageService.js';
import { NetworkSniffer } from '../interceptors/NetworkSniffer.js';

class BackgroundApp {
  constructor() {
    this.storage = new StorageService();
    this.sniffer = new NetworkSniffer(this.storage);
  }

  async init() {
    this._setBrandIcon();
    this.sniffer.start();
    await this.ensureOffscreenDocument();

    // Chrome закрывает offscreen-документ, когда звук давно не играл.
    // Popup просит поднять его заново перед командами плееру.
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.type === 'PLAYER_STATE_UPDATED') {
        this.trackListening(msg.state);
        return false;
      }
      if (msg && msg.type === 'ENSURE_OFFSCREEN') {
        this.ensureOffscreenDocument()
          .then(() => sendResponse({ ok: true }))
          .catch(() => sendResponse({ ok: false }));
        return true;
      }
      return false;
    });
  }

  // Генерирует иконку 1-в-1 как логотип "44" в шапке плеера
  _setBrandIcon() {
    const canvas = new OffscreenCanvas(48, 48);
    const ctx = canvas.getContext('2d');

    // Светлый фарфорово-голубой градиент (как .brand-logo в popup.css)
    const grad = ctx.createLinearGradient(0, 0, 48, 48);
    grad.addColorStop(0, '#f4f7fb');
    grad.addColorStop(1, '#93c5fd');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(0, 0, 48, 48, 11);
    ctx.fill();

    // Тёмные цифры "44" по центру
    ctx.fillStyle = '#0e131d';
    ctx.font = '800 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('44', 24, 26);

    const imageData = ctx.getImageData(0, 0, 48, 48);
    chrome.action.setIcon({ imageData });
  }

  /** Пишем в историю, когда реально пошло воспроизведение. */
  async trackListening(state) {
    if (!state || !state.isPlaying || !state.currentTrack) return;
    const track = state.currentTrack;
    const now = Date.now();
    if (this._lastPlayId === track.id && now - (this._lastPlayAt || 0) < 15000) return;
    this._lastPlayId = track.id;
    this._lastPlayAt = now;

    try {
      // В хранилище у трека есть обложка и адрес страницы — берём полную версию
      const tracks = await this.storage.getAllTracks();
      const full = tracks.find((t) => t.id === track.id) || track;
      await this.storage.recordPlay(full);
    } catch {
      /* история не критична для воспроизведения */
    }
  }

  /** Горячие клавиши chrome.commands — работают и при закрытом окне плеера. */
  async handleCommand(command) {
    if (command === 'open-popup') {
      try {
        await chrome.action.openPopup();
      } catch {
        /* Chrome < 127 либо нет окна в фокусе — открыть можно кликом по иконке */
      }
      return;
    }

    await this.ensureOffscreenDocument().catch(() => {});

    if (command === 'volume-up' || command === 'volume-down') {
      const state = await this._send({ target: 'offscreen', action: 'GET_STATE' });
      const current = typeof state?.volume === 'number' ? state.volume : 1;
      const step = command === 'volume-up' ? 0.1 : -0.1;
      const volume = Math.min(1, Math.max(0, Math.round((current + step) * 100) / 100));
      await this._send({ target: 'offscreen', action: 'SET_VOLUME', volume });
      return;
    }

    const action = {
      'toggle-play': 'TOGGLE',
      'next-track': 'NEXT_TRACK',
      'prev-track': 'PREV_TRACK'
    }[command];

    if (action) await this._send({ target: 'offscreen', action });
  }

  async _send(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch {
      return null;
    }
  }

  async ensureOffscreenDocument() {
    const offscreenUrl = chrome.runtime.getURL('src/offscreen/offscreen.html');
    const existingContexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [offscreenUrl]
    });

    if (existingContexts.length === 0) {
      await chrome.offscreen.createDocument({
        url: 'src/offscreen/offscreen.html',
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'Непрерывное фоновое воспроизведение музыки при закрытом popup-окне'
      });
    }
  }
}

const app = new BackgroundApp();

// Подписку ставим синхронно: Chrome будит service worker самим событием команды,
// и слушатель должен существовать до первого await внутри init().
chrome.commands.onCommand.addListener((command) => {
  app.handleCommand(command);
});

app.init();