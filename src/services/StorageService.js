import { Playlist } from '../core/Playlist.js';
import { OfflineAudioCache } from './OfflineAudioCache.js';
import { HlsStreamMerger } from '../stream/HlsStreamMerger.js';

export class StorageService {
  constructor() {
    this.tracksKey = 'captured_tracks';
    this.playlistsKey = 'user_playlists';
    this.audioCache = new OfflineAudioCache();
  }

  async getAllTracks() {
    const data = await chrome.storage.local.get([this.tracksKey]);
    return data[this.tracksKey] || [];
  }

  async addTrack(track) {
    const tracks = await this.getAllTracks();
    const newCleanUrl = track.url.split('?');

    const isDuplicate = tracks.some((item) => item.url.split('?') === newCleanUrl);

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

    const latest = tracks;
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

  async clearTracks() {
    await chrome.storage.local.set({ [this.tracksKey]: [] });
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
  async addTrackToPlaylist(playlistId, track, onProgress = null) {
    const playlists = await this.getPlaylists();
    const target = playlists.find((p) => p.id === playlistId);
    if (!target || !target.addTrack(track)) {
      return false;
    }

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