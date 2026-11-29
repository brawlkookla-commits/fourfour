import { Track } from '../core/Track.js';
import { BaseInterceptor } from '../core/BaseInterceptor.js';

export class NetworkSniffer extends BaseInterceptor {
  constructor(storageService) {
    super('NetworkSniffer');
    this.storage = storageService;
    this.audioExtensions = ['.mp3', '.m4a', '.ogg', '.wav', '.aac', '.flac', '.m3u8', '.mpd'];
    this.segmentExtensions = ['.m4s', '.ts', '.cmfv', '.cmfa'];
    // Фильтр рекламных доменов и видеороликов
    this.adKeywords = ['doubleclick', 'googleads', 'yandex_rtb', 'adfox', '/ads/', '/adv/', 'banner', 'promo', 'preroll', 'vast'];
    this.audioMimeTypes = [
      'audio/mpeg',
      'audio/mp3',
      'audio/aac',
      'audio/ogg',
      'audio/wav',
      'audio/flac',
      'audio/mp4',
      'application/vnd.apple.mpegurl',
      'application/x-mpegurl',
      'application/dash+xml'
    ];
    this.tabTitles = new Map();
    this.recentCaptures = new Map();
  }

  start() {
    super.start();

    // Слушатель намеренно синхронный: async-функция возвращает Promise,
    // из-за чего Chrome держит порт сообщения открытым и ругается в консоли.
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (message.type === 'PAGE_TITLE_UPDATED' && sender.tab) {
        this.tabTitles.set(sender.tab.id, message.title);
        this.storage.updateRecentTrackTitle(message.title).catch(() => {});
      }
    });

    chrome.webRequest.onBeforeRequest.addListener(
      (details) => {
        if (details.tabId < 0 || this._isIgnoredUrl(details.url)) return;
        if (this._isAudioUrl(details.url)) {
          this._saveDetectedTrack(details);
        }
      },
      { urls: ['<all_urls>'] }
    );

    chrome.webRequest.onHeadersReceived.addListener(
      (details) => {
        if (details.tabId < 0 || this._isIgnoredUrl(details.url)) return;
        const contentType = this._getContentType(details.responseHeaders);
        if (contentType && this._isAudioMime(contentType)) {
          const isStream = contentType.includes('mpegurl') || contentType.includes('dash');
          this._saveDetectedTrack(details, isStream ? 'stream' : 'direct');
        }
      },
      { urls: ['<all_urls>'] },
      ['responseHeaders']
    );
  }

  async _saveDetectedTrack(details, forcedType = null) {
    const cleanUrl = details.url.split('?')[0];
    const lockKey = `${details.tabId}_${cleanUrl}`;
    const now = Date.now();

    const lastTime = this.recentCaptures.get(lockKey) || 0;
    const lastTabTime = this.recentCaptures.get(`tab_${details.tabId}`) || 0;

    if (now - lastTime < 3000 || now - lastTabTime < 1500) {
      return;
    }

    this.recentCaptures.set(lockKey, now);
    this.recentCaptures.set(`tab_${details.tabId}`, now);

    const pageTitle = this.tabTitles.get(details.tabId);
    const track = new Track({
      url: details.url,
      title: pageTitle || null,
      pageUrl: details.initiator || '',
      type: forcedType
    });

    const saved = await this.storage.addTrack(track);
    if (saved) {
      this._updateBadge();
      this._grabArtwork(track, details.tabId);
    }
  }

  /** Тянет обложку страницы (og:image) в фоне — не тормозит захват. */
  async _grabArtwork(track, tabId) {
    if (!track || !track.id || tabId == null || tabId < 0) return;
    if (!chrome.scripting || !chrome.scripting.executeScript) return;

    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          const meta = (sel) => document.querySelector(sel)?.getAttribute('content') || '';
          let src =
            meta('meta[property="og:image"]') ||
            meta('meta[name="twitter:image"]') ||
            meta('meta[itemprop="image"]') ||
            document.querySelector('link[rel="image_src"]')?.href ||
            '';

          if (!src) {
            const big = [...document.images].filter((i) => i.naturalWidth >= 180);
            big.sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight);
            src = big[0]?.currentSrc || big[0]?.src || '';
          }

          if (!src) return '';
          try {
            return new URL(src, location.href).href;
          } catch {
            return '';
          }
        }
      });

      const artUrl = res?.result;
      if (artUrl && /^https?:/i.test(artUrl)) {
        await this.storage.updateTrack(track.id, { artUrl });
      }
    } catch {
      /* нет доступа к странице (chrome://, магазин) — просто без обложки */
    }
  }

  _isIgnoredUrl(url) {
    const lowerUrl = url.toLowerCase();
    const cleanUrl = lowerUrl.split('?')[0];
    const isSegment = this.segmentExtensions.some((ext) => cleanUrl.endsWith(ext));
    const isAd = this.adKeywords.some((word) => lowerUrl.includes(word));
    return isSegment || isAd;
  }

  _getContentType(headers = []) {
    const header = headers.find((h) => h.name.toLowerCase() === 'content-type');
    return header ? header.value.toLowerCase() : '';
  }

  _isAudioMime(mime) {
    return this.audioMimeTypes.some((type) => mime.includes(type));
  }

  _isAudioUrl(url) {
    const cleanUrl = url.split('?')[0].toLowerCase();
    return this.audioExtensions.some((ext) => cleanUrl.endsWith(ext));
  }

  async _updateBadge() {
    const tracks = await this.storage.getAllTracks();
    chrome.action.setBadgeText({ text: String(tracks.length) });
    chrome.action.setBadgeBackgroundColor({ color: '#3b82f6' });
  }
}