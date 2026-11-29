import { BaseInterceptor } from '../core/BaseInterceptor.js';

class DomScanner extends BaseInterceptor {
  constructor() {
    super('DomScanner');
    this.lastTitle = '';
  }

  start() {
    if (window !== window.top) return;
    super.start();

    document.addEventListener('click', (e) => {
      const clickedTrackTitle = this._findTitleNearClick(e.target);
      if (clickedTrackTitle) {
        this._sendTitle(clickedTrackTitle);
      }
    }, true);

    setInterval(() => this._scanPage(), 1000);
  }

  _scanPage() {
    // 1. Системный плеер браузера (Media Session API)
    if (navigator.mediaSession && navigator.mediaSession.metadata) {
      const { artist, title } = navigator.mediaSession.metadata;
      if (title) {
        const full = artist ? `${artist} — ${title}` : title;
        this._sendTitle(full);
        return;
      }
    }

    // 2. Активный (играющий прямо сейчас) блок на странице (Muzofond, Hitmo и др.)
    const activeEl = document.querySelector(
      '.playing .title, .playing .track-title, .active .title, .jp-title, .player-title, .track-info-title'
    );
    if (activeEl && activeEl.textContent) {
      const text = activeEl.textContent.trim().replace(/\s+/g, ' ');
      if (text.length > 2 && text.length < 100) {
        this._sendTitle(text);
        return;
      }
    }

    // 3. Заголовок вкладки
    const rawTitle = document.title || '';
    const cleanTitle = rawTitle.split('|')[0].split('— скачать')[0].split('- скачать')[0].trim();
    if (cleanTitle && cleanTitle !== 'Warmup Page') {
      this._sendTitle(cleanTitle);
    }
  }

  _findTitleNearClick(target) {
    const row = target.closest('[data-title], [data-track], .track, .song, .audio, .item, li');
    if (!row) return null;

    const dataArtist = row.getAttribute('data-artist');
    const dataTitle = row.getAttribute('data-title') || row.getAttribute('data-track');
    if (dataTitle && dataTitle.length > 1) {
      return dataArtist ? `${dataArtist} — ${dataTitle}`.trim() : dataTitle.trim();
    }

    const titleEl = row.querySelector('.title, .name, .track-title, .song-name, .desc, a');
    if (titleEl && titleEl.textContent) {
      const text = titleEl.textContent.trim().replace(/\s+/g, ' ');
      if (text.length > 3 && text.length < 100) return text;
    }
    return null;
  }

  _sendTitle(title) {
    if (title && title !== this.lastTitle) {
      this.lastTitle = title;
      chrome.runtime.sendMessage({
        type: 'PAGE_TITLE_UPDATED',
        title: title
      }).catch(() => {});
    }
  }
}

const scanner = new DomScanner();
scanner.start();