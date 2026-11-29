/**
 * Экспорт/импорт библиотеки: M3U-плейлист для любых плееров и JSON-бэкап
 * (его же можно залить обратно через «Импорт»).
 */
export class Exporter {
  static safeName(name) {
    return String(name || 'playlist').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
  }

  static toM3U(name, tracks) {
    const lines = ['#EXTM3U', `#PLAYLIST:${name}`];
    tracks.forEach((t) => {
      const title = (t.title || 'Без названия').replace(/\r?\n/g, ' ');
      lines.push(`#EXTINF:-1,${title}`);
      lines.push(t.url);
    });
    return lines.join('\n');
  }

  static toJSON(playlists, tracks) {
    return JSON.stringify(
      {
        app: 'FourFour',
        version: 2,
        exportedAt: new Date().toISOString(),
        playlists: playlists.map((p) => ({ name: p.name, tracks: p.tracks })),
        tracks: tracks || []
      },
      null,
      2
    );
  }

  static saveText(filename, text, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  static exportM3U(name, tracks) {
    this.saveText(this.safeName(name) + '.m3u', this.toM3U(name, tracks), 'audio/x-mpegurl');
    return tracks.length;
  }

  static exportBackup(playlists, tracks) {
    const stamp = new Date().toISOString().slice(0, 10);
    this.saveText(
      `FourFour_backup_${stamp}.json`,
      this.toJSON(playlists, tracks),
      'application/json'
    );
    return (tracks || []).length;
  }

  /** Возвращает { playlists:[{name,tracks}], tracks:[] } либо бросает ошибку. */
  static async parseFile(file) {
    const text = await file.text();
    if (/^\s*#EXTM3U/im.test(text)) {
      const tracks = [];
      let title = '';
      text.split(/\r?\n/).forEach((line) => {
        const l = line.trim();
        if (!l) return;
        if (l.startsWith('#EXTINF:')) {
          title = l.split(',').slice(1).join(',').trim();
        } else if (!l.startsWith('#')) {
          tracks.push({
            id: crypto.randomUUID(),
            url: l,
            title: title || l.split('/').pop(),
            pageUrl: '',
            type: /\.(m3u8|mpd)(\?|$)/i.test(l) ? 'stream' : 'direct',
            createdAt: Date.now()
          });
          title = '';
        }
      });
      if (!tracks.length) throw new Error('В M3U не нашлось ни одного адреса трека');
      return { playlists: [{ name: file.name.replace(/\.m3u8?$/i, ''), tracks }], tracks: [] };
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Файл не похож ни на M3U, ни на JSON-бэкап FourFour');
    }

    const normalize = (arr) =>
      (Array.isArray(arr) ? arr : [])
        .filter((t) => t && typeof t.url === 'string')
        .map((t) => ({
          id: t.id || crypto.randomUUID(),
          url: t.url,
          title: t.title || t.url.split('/').pop(),
          pageUrl: t.pageUrl || '',
          type: t.type === 'stream' ? 'stream' : 'direct',
          createdAt: t.createdAt || Date.now()
        }));

    const playlists = Array.isArray(data.playlists)
      ? data.playlists.map((p) => ({ name: p.name || 'Импорт', tracks: normalize(p.tracks) }))
      : [];

    if (!playlists.length && Array.isArray(data.tracks)) {
      playlists.push({ name: 'Импорт', tracks: normalize(data.tracks) });
    }

    if (!playlists.length) throw new Error('В JSON нет ни одного плейлиста или трека');
    return { playlists, tracks: normalize(data.tracks) };
  }
}
