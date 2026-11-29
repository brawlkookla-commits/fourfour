import { Playlist } from '../core/Playlist.js';
import { OfflineAudioCache } from './OfflineAudioCache.js';
import { HlsStreamMerger } from '../stream/HlsStreamMerger.js';

export class StorageService {
  constructor() {
    this.tracksKey = 'captured_tracks';
    this.playlistsKey = 'user_playlists';
    this.historyKey = 'listen_history';
    this.audioCache = new OfflineAudioCache();
  }

  async getAllTracks() {
    const data = await chrome.storage.local.get([this.tracksKey]);
    return data[this.tracksKey] || [];
  }

  async addTrack(track) {
    const tracks = await this.getAllTracks();
    const newCleanUrl = track.url.split('?')[0];

    const isDuplicate = tracks.some((item) => item.url.split('?')[0] === newCleanUrl);

    if (!isDuplicate) {
      tracks.unshift(track);
      await chrome.storage.local.set({ [this.tracksKey]: tracks });
      return true;
    }
    return false;
  }

  async removeTrack(trackId) {
    const tracks = await this.getAllTracks();
    const filtered = tracks.filter((item) => item.id !== trackId);
    await chrome.storage.local.set({ [this.tracksKey]: filtered });
    return filtered;
  }

  async renameTrack(trackId, newTitle) {
    const tracks = await this.getAllTracks();
    const target = tracks.find((item) => item.id === trackId);
    if (target && newTitle.trim()) {
      target.title = newTitle.trim();
      await chrome.storage.local.set({ [this.tracksKey]: tracks });
    }
  }

  async updateRecentTrackTitle(newTitle) {
    const tracks = await this.getAllTracks();
    if (tracks.length === 0) return;

    const latest = tracks[0];
    if (!latest || !latest.title) return;
    const isRecent = Date.now() - latest.createdAt < 2500;
    const isTechnicalName =
      latest.title.startsWith('aHR0') ||
      /^\d+\.(mp3|m4a|aac)/.test(latest.title) ||
      latest.title === 'preview' ||
      latest.title === 'Аудиопоток';

    if (isRecent && isTechnicalName && newTitle) {
      latest.title = newTitle;
      await chrome.storage.local.set({ [this.tracksKey]: tracks });
    }
  }

  async updateTrack(trackId, patch = {}) {
    const tracks = await this.getAllTracks();
    const target = tracks.find((item) => item.id === trackId);
    if (target) {
      Object.assign(target, patch);
      await chrome.storage.local.set({ [this.tracksKey]: tracks });
    }
    return target || null;
  }

  async clearTracks() {
    await chrome.storage.local.set({ [this.tracksKey]: [] });
  }

  async setTracks(tracks) {
    await chrome.storage.local.set({ [this.tracksKey]: tracks });
  }

  async getOfflineAudio(trackId) {
    try {
      return await this.audioCache.getAudioBlob(trackId);
    } catch {
      return null;
    }
  }

  async getPlaylists() {
    const data = await chrome.storage.local.get([this.playlistsKey]);
    const raw = data[this.playlistsKey];

    if (!raw || raw.length === 0) {
      const defaultPlaylist = new Playlist({ id: 'favorites', name: 'Избранное' });
      await this.savePlaylists([defaultPlaylist]);
      return [defaultPlaylist];
    }

    return raw.map((p) => new Playlist(p));
  }

  async savePlaylists(playlists) {
    await chrome.storage.local.set({ [this.playlistsKey]: playlists });
  }

  async createPlaylist(name) {
    const playlists = await this.getPlaylists();
    const newPlaylist = new Playlist({ name });
    playlists.push(newPlaylist);
    await this.savePlaylists(playlists);
    return newPlaylist;
  }

  async deletePlaylist(playlistId) {
    if (playlistId === 'favorites') return false;
    const playlists = await this.getPlaylists();
    const target = playlists.find((p) => p.id === playlistId);

    // Очищаем офлайн-файлы удаляемого плейлиста
    if (target) {
      for (const track of target.tracks) {
        await this.audioCache.deleteAudioBlob(track.id).catch(() => {});
      }
    }

    const filtered = playlists.filter((p) => p.id !== playlistId);
    await this.savePlaylists(filtered);
    return true;
  }

  // Сохраняет трек в плейлист И кэширует сам аудиофайл на диск ПК (IndexedDB)
  async addTrackToPlaylist(playlistId, track, onProgress = null, cache = true) {
    const playlists = await this.getPlaylists();
    const target = playlists.find((p) => p.id === playlistId);
    if (!target || !target.addTrack(track)) {
      return false;
    }

    // Сначала фиксируем трек в плейлисте: если popup закроется во время
    // скачивания, трек не потеряется (файл просто не будет закэширован).
    await this.savePlaylists(playlists);

    // Быстрое добавление (пачкой) — без скачивания файла и без кэша.
    if (!cache) return true;

    try {
      let audioBlob = null;
      if (track.type === 'stream') {
        const merger = new HlsStreamMerger(onProgress);
        audioBlob = await merger.mergeFromM3u8(track.url);
      } else {
        if (onProgress) onProgress('Сохраняю файл на диск...');
        const response = await fetch(track.url);
        if (response.ok) {
          audioBlob = await response.blob();
        }
      }

      if (audioBlob) {
        await this.audioCache.saveAudioBlob(track.id, audioBlob);
        track.isOfflineSaved = true;
      }
    } catch {
      track.isOfflineSaved = false;
    }

    await this.savePlaylists(playlists);
    return true;
  }

  /* ─── история прослушивания ─────────────────────────────── */

  async getHistory() {
    const data = await chrome.storage.local.get([this.historyKey]);
    return Array.isArray(data[this.historyKey]) ? data[this.historyKey] : [];
  }

  // Записывает факт прослушивания. Возвращает запись или null.
  async recordPlay(track) {
    if (!track || !track.id) return null;
    const history = await this.getHistory();
    const now = Date.now();
    const last = history[0];

    // Пауза/продолжить одного и того же трека не должна плодить записи
    if (last && last.trackId === track.id && now - last.playedAt < 20000) return last;

    const same = history.find((h) => h.trackId === track.id);
    const entry = {
      trackId: track.id,
      title: track.title || '',
      url: track.url || '',
      pageUrl: track.pageUrl || '',
      type: track.type || 'direct',
      duration: track.duration || 0,
      artData: track.artData || '',
      artUrl: track.artUrl || '',
      plays: (same ? same.plays || 1 : 0) + 1,
      playedAt: now
    };

    history.unshift(entry);
    await chrome.storage.local.set({ [this.historyKey]: history.slice(0, 300) });
    await this.updateTrack(track.id, { plays: entry.plays, lastPlayedAt: now });
    return entry;
  }

  async clearHistory() {
    await chrome.storage.local.set({ [this.historyKey]: [] });
  }

  async removeTrackFromPlaylist(playlistId, trackId) {
    const playlists = await this.getPlaylists();
    const target = playlists.find((p) => p.id === playlistId);
    if (target) {
      target.removeTrack(trackId);
      await this.savePlaylists(playlists);
      await this.audioCache.deleteAudioBlob(trackId).catch(() => {});
    }
  }
}