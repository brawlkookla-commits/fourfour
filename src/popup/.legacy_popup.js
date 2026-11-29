import { StorageService } from '../services/StorageService.js';
import { HlsStreamMerger } from '../stream/HlsStreamMerger.js';
import { AudioVisualizer } from '../ui/AudioVisualizer.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

class PopupController {
  constructor() {
    this.storage = new StorageService();
    this.activeTab = 'captured';
    this.selectedPlaylistId = 'favorites';
    this.currentTrack = null;

    this.trackListEl = document.getElementById('track-list');
    this.clearBtn = document.getElementById('clear-btn');
    this.nowPlayingEl = document.getElementById('now-playing');
    this.vinylDiscEl = document.getElementById('vinyl-disc');
    this.visualizerCanvas = document.getElementById('visualizer');

    this.wheelPlayBtn = document.getElementById('btn-wheel-play');
    this.wheelPauseBtn = document.getElementById('btn-wheel-pause');
    this.wheelPrevBtn = document.getElementById('btn-wheel-prev');
    this.wheelNextBtn = document.getElementById('btn-wheel-next');
    this.favCenterBtn = document.getElementById('btn-fav-center');
    this.seekBar = document.getElementById('seek-bar');
    this.timeCurrentEl = document.getElementById('time-current');
    this.timeTotalEl = document.getElementById('time-total');
    this.bgVolumeEl = document.getElementById('bg-volume');

    this.tabCapturedBtn = document.getElementById('tab-captured');
    this.tabPlaylistsBtn = document.getElementById('tab-playlists');
    this.playlistControlsEl = document.getElementById('playlist-controls');
    this.playlistSelectEl = document.getElementById('playlist-select');
    this.newPlaylistBtn = document.getElementById('new-playlist-btn');
    this.deletePlaylistBtn = document.getElementById('delete-playlist-btn');

    this.visualizer = new AudioVisualizer(this.visualizerCanvas);
  }

  async init() {
    this.visualizer._drawIdle();
    this._bindEvents();
    await this._loadPlaylistOptions();
    await this.render();
    await this._syncWithBackground();
  }

  async _syncWithBackground() {
    chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' }, (state) => {
      if (chrome.runtime.lastError || !state) return;
      this._applyPlayerState(state);
    });
  }

  _applyPlayerState(state) {
    if (!state) return;

    if (typeof state.volume === 'number') {
      this.bgVolumeEl.value = Math.round(state.volume * 100);
    }

    this.visualizer.setPlaying(Boolean(state.isPlaying));
    this.vinylDiscEl.classList.toggle('spinning', Boolean(state.isPlaying));

    if (!state.currentTrack) return;

    const changedTrack = !this.currentTrack || this.currentTrack.id !== state.currentTrack.id;
    this.currentTrack = state.currentTrack;

    this.nowPlayingEl.textContent = state.isPlaying
      ? 'Играет: ' + state.currentTrack.title
      : 'Пауза: ' + state.currentTrack.title;

    if (state.duration > 0) {
      this.seekBar.value = (state.currentTime / state.duration) * 100;
      this.timeCurrentEl.textContent = this._formatTime(state.currentTime);
      this.timeTotalEl.textContent = this._formatTime(state.duration);
    }

    if (changedTrack) {
      this.render();
    }
  }

  _formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  _bindEvents() {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.type === 'PLAYER_STATE_UPDATED') {
        this._applyPlayerState(msg.state);
      }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.captured_tracks && this.activeTab === 'captured') {
        this.render();
      }
    });

    this.wheelPlayBtn.addEventListener('click', async () => {
      if (this.currentTrack) {
        chrome.runtime.sendMessage({ target: 'offscreen', action: 'PLAY' }).catch(() => {});
      } else {
        const tracks = await this.storage.getAllTracks();
        if (tracks.length > 0) this.playFromQueue(tracks, 0);
      }
    });

    this.wheelPauseBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ target: 'offscreen', action: 'PAUSE' }).catch(() => {});
    });

    this.wheelPrevBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ target: 'offscreen', action: 'PREV_TRACK' }).catch(() => {});
    });

    this.wheelNextBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ target: 'offscreen', action: 'NEXT_TRACK' }).catch(() => {});
    });

    this.favCenterBtn.addEventListener('click', async () => {
      if (!this.currentTrack) {
        this.nowPlayingEl.textContent = 'Сначала включите трек';
        return;
      }
      const added = await this.storage.addTrackToPlaylist('favorites', this.currentTrack, (status) => {
        this.nowPlayingEl.textContent = status;
      });
      this.favCenterBtn.classList.add('liked');
      this.nowPlayingEl.textContent = added
        ? '♥ В Избранном: ' + this.currentTrack.title
        : '♥ Уже в Избранном';
      if (this.activeTab === 'playlists') await this.render();
    });

    this.seekBar.addEventListener('input', () => {
      chrome.runtime.sendMessage({
        target: 'offscreen',
        action: 'SEEK',
        percent: Number(this.seekBar.value)
      }).catch(() => {});
    });

    this.bgVolumeEl.addEventListener('input', () => {
      chrome.runtime.sendMessage({
        target: 'offscreen',
        action: 'SET_VOLUME',
        volume: Number(this.bgVolumeEl.value) / 100
      }).catch(() => {});
    });

    this.clearBtn.addEventListener('click', async () => {
      await this.storage.clearTracks();
      chrome.action.setBadgeText({ text: '' });
      if (this.activeTab === 'captured') await this.render();
    });

    this.tabCapturedBtn.addEventListener('click', () => this._switchTab('captured'));
    this.tabPlaylistsBtn.addEventListener('click', () => this._switchTab('playlists'));

    this.playlistSelectEl.addEventListener('change', async (e) => {
      this.selectedPlaylistId = e.target.value;
      await this.render();
    });

    this.newPlaylistBtn.addEventListener('click', async () => {
      const name = prompt('Название нового плейлиста:');
      if (name && name.trim()) {
        const created = await this.storage.createPlaylist(name.trim());
        this.selectedPlaylistId = created.id;
        await this._loadPlaylistOptions();
        await this.render();
      }
    });

    this.deletePlaylistBtn.addEventListener('click', async () => {
      if (this.selectedPlaylistId === 'favorites') return;
      if (confirm('Удалить этот плейлист целиком?')) {
        await this.storage.deletePlaylist(this.selectedPlaylistId);
        this.selectedPlaylistId = 'favorites';
        await this._loadPlaylistOptions();
        await this.render();
      }
    });
  }

  async _switchTab(tab) {
    this.activeTab = tab;
    this.tabCapturedBtn.classList.toggle('active', tab === 'captured');
    this.tabPlaylistsBtn.classList.toggle('active', tab === 'playlists');
    this.playlistControlsEl.classList.toggle('hidden', tab !== 'playlists');
    await this.render();
  }

  async _loadPlaylistOptions() {
    const playlists = await this.storage.getPlaylists();
    this.playlistSelectEl.innerHTML = '';
    playlists.forEach((pl) => {
      const opt = document.createElement('option');
      opt.value = pl.id;
      opt.textContent = pl.name + ' (' + pl.tracks.length + ')';
      if (pl.id === this.selectedPlaylistId) opt.selected = true;
      this.playlistSelectEl.appendChild(opt);
    });
    this.deletePlaylistBtn.style.display =
      this.selectedPlaylistId === 'favorites' ? 'none' : 'inline-block';
  }

  async render() {
    if (this.activeTab === 'captured') {
      const tracks = await this.storage.getAllTracks();
      this._renderTrackList(tracks, 'captured');
    } else {
      await this._loadPlaylistOptions();
      const playlists = await this.storage.getPlaylists();
      const current = playlists.find((p) => p.id === this.selectedPlaylistId) || { tracks: [] };
      this._renderTrackList(current ? current.tracks : [], 'playlists');
    }
  }

  _renderTrackList(tracks, mode) {
    if (tracks.length === 0) {
      const msg =
        mode === 'captured'
          ? 'Включите музыку на любом сайте, чтобы перехватить трек...'
          : 'В этом плейлисте пока пусто. Нажмите «♥» на пластинке или «+»!';
      this.trackListEl.innerHTML = '<p class="empty-state">' + msg + '</p>';
      return;
    }

    this.trackListEl.innerHTML = '';

    tracks.forEach((track, index) => {
      const item = document.createElement('div');
      item.className = 'track-item';
      if (this.currentTrack && this.currentTrack.id === track.id) {
        item.classList.add('active-track');
      }

      const badgeLabel = track.type === 'stream' ? 'Поток (пакеты)' : 'Аудиофайл';
      const buttonsHtml =
        mode === 'captured'
          ? '<button class="btn-icon" data-action="rename" title="Переименовать">✎</button>' +
            '<button class="btn-icon" data-action="add" title="В плейлист">+</button>' +
            '<button class="btn-icon btn-delete" data-action="delete-captured" title="Удалить трек">✕</button>'
          : '<button class="btn-icon btn-delete" data-action="remove" title="Убрать из плейлиста">✕</button>';

      item.innerHTML =
        '<div class="track-info">' +
          '<div class="track-title" title="' + escapeHtml(track.title) + '">' + escapeHtml(track.title) + '</div>' +
          '<span class="track-badge">' + badgeLabel + '</span>' +
        '</div>' +
        buttonsHtml +
        '<button class="btn-icon" data-action="download" title="Скачать файл">⬇</button>' +
        '<button class="btn-icon btn-play" data-action="play" title="Слушать">▶</button>';

      item.querySelector('[data-action="play"]').addEventListener('click', () => {
        this.playFromQueue(tracks, index);
      });

      item.querySelector('[data-action="download"]').addEventListener('click', () => {
        this.downloadTrack(track);
      });

      if (mode === 'captured') {
        item.querySelector('[data-action="rename"]').addEventListener('click', async () => {
          const newName = prompt('Введите новое название трека:', track.title);
          if (newName && newName.trim()) {
            await this.storage.renameTrack(track.id, newName);
            await this.render();
          }
        });

        item.querySelector('[data-action="add"]').addEventListener('click', async () => {
          const added = await this.storage.addTrackToPlaylist(this.selectedPlaylistId, track, (status) => {
            this.nowPlayingEl.textContent = status;
          });
          this.nowPlayingEl.textContent = added
            ? 'Добавлено в плейлист: ' + track.title
            : 'Трек уже есть в этом плейлисте';
        });

        item.querySelector('[data-action="delete-captured"]').addEventListener('click', async () => {
          const remaining = await this.storage.removeTrack(track.id);
          chrome.action.setBadgeText({ text: remaining.length ? String(remaining.length) : '' });
          await this.render();
        });
      } else {
        item.querySelector('[data-action="remove"]').addEventListener('click', async () => {
          await this.storage.removeTrackFromPlaylist(this.selectedPlaylistId, track.id);
          await this.render();
        });
      }

      this.trackListEl.appendChild(item);
    });
  }

  async _ensureOffscreenReady() {
    const offscreenUrl = chrome.runtime.getURL('src/offscreen/offscreen.html');
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [offscreenUrl]
    });

    if (contexts.length === 0) {
      await chrome.offscreen.createDocument({
        url: 'src/offscreen/offscreen.html',
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'Фоновое воспроизведение музыки'
      });
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  async playFromQueue(queue, index) {
    this.nowPlayingEl.textContent = 'Запуск: ' + queue[index].title + '...';
    await this._ensureOffscreenReady();
    chrome.runtime.sendMessage({
      target: 'offscreen',
      action: 'PLAY_QUEUE',
      queue: queue,
      index: index
    }).catch(() => {});
  }

  async downloadTrack(track) {
    try {
      let downloadUrl = track.url;
      let extension = 'mp3';

      if (track.type === 'stream') {
        const merger = new HlsStreamMerger((status) => {
          this.nowPlayingEl.textContent = status;
        });
        const mergedBlob = await merger.mergeFromM3u8(track.url);
        downloadUrl = URL.createObjectURL(mergedBlob);
        extension = mergedBlob.type === 'video/mp4' ? 'mp4' : mergedBlob.type === 'audio/aac' ? 'aac' : 'ts';
      } else {
        this.nowPlayingEl.textContent = 'Скачивание: ' + track.title + '...';
      }

      const a = document.createElement('a');
      a.href = downloadUrl;
      const safeName = track.title.replace(/[\\/:*?"<>|]/g, '_');
      a.download = safeName + '.' + extension;
      a.click();
      if (track.type === 'stream') {
        setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000);
      }
      this.nowPlayingEl.textContent = 'Скачано: ' + track.title;
    } catch (error) {
      this.nowPlayingEl.textContent = 'Ошибка скачивания: ' + error.message;
    }
  }
}

const controller = new PopupController();
controller.init();