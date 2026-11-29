export class Track {
  constructor({ id, url, title, pageUrl, type }) {
    this.id = id || crypto.randomUUID();
    this.url = url;
    this.title = title || this._extractNameFromUrl(url);
    this.pageUrl = pageUrl || '';
    this.type = type || this._detectType(url);
    this.createdAt = Date.now();
  }

  _detectType(url) {
    const cleanUrl = url.split('?')[0].toLowerCase();
    if (cleanUrl.endsWith('.m3u8') || cleanUrl.endsWith('.mpd')) {
      return 'stream';
    }
    return 'direct';
  }

  _extractNameFromUrl(url) {
    try {
      const pathname = new URL(url).pathname;
      const fileName = pathname.split('/').pop();
      return decodeURIComponent(fileName || 'Неизвестный трек');
    } catch {
      return 'Аудиопоток';
    }
  }
}