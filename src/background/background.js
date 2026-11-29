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
app.init();