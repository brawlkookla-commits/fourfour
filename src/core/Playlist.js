export class Playlist {
  constructor({ id, name, tracks = [] }) {
    this.id = id || crypto.randomUUID();
    this.name = name || 'Новый плейлист';
    this.tracks = tracks;
  }

  addTrack(track) {
    const exists = this.tracks.some((t) => t.url === track.url);
    if (!exists) {
      this.tracks.push(track);
      return true;
    }
    return false;
  }

  removeTrack(trackId) {
    this.tracks = this.tracks.filter((t) => t.id !== trackId);
  }
}