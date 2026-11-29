export class HlsStreamMerger {
  constructor(onProgress = null) {
    this.onProgress = onProgress;
  }

  // Принимает ссылку на .m3u8 и возвращает единый склеенный Blob-файл
  async mergeFromM3u8(m3u8Url) {
    this._report('Читаю карту пакетов (.m3u8)...');
    const manifestText = await this._fetchText(m3u8Url);

    // Если это мастер-плейлист (содержит вложенные потоки разного качества)
    if (manifestText.includes('#EXT-X-STREAM-INF')) {
      const subPlaylistUrl = this._extractSubPlaylistUrl(manifestText, m3u8Url);
      if (subPlaylistUrl) {
        return this.mergeFromM3u8(subPlaylistUrl);
      }
    }

    // Зашифрованный поток склеить «как есть» нельзя — предупреждаем честно
    if (/#EXT-X-KEY:[^\n]*METHOD=(AES-128|SAMPLE-AES)/.test(manifestText)) {
      throw new Error('Поток зашифрован (AES-128/DRM) — склеить пакеты без ключа нельзя.');
    }

    // Карта инициализации fMP4 (EXT-X-MAP) — без неё mp4 не проигрывается
    const initUrl = this._extractInitSegmentUrl(manifestText, m3u8Url);

    // Извлекаем ссылки на все аудио-пакеты
    let chunkUrls = this._extractChunkUrls(manifestText, m3u8Url);
    if (chunkUrls.length === 0) {
      throw new Error('Пакеты не найдены (возможно, поток защищен шифрованием DRM).');
    }

    // Защита от бесконечного прямого эфира (онлайн-радио): берем максимум 30 пакетов за раз
    const isLiveStream = !manifestText.includes('#EXT-X-ENDLIST');
    if (isLiveStream && chunkUrls.length > 30) {
      chunkUrls = chunkUrls.slice(0, 30);
    }

    // Скачиваем все пакеты в бинарные буферы
    const buffers = [];
    if (initUrl) {
      this._report('Скачиваю заголовок потока (init)...');
      buffers.push(await this._fetchArrayBuffer(initUrl));
    }

    for (let i = 0; i < chunkUrls.length; i++) {
      this._report(`Сборка пакетов: ${i + 1} из ${chunkUrls.length}`);
      const buffer = await this._fetchArrayBuffer(chunkUrls[i]);
      buffers.push(buffer);
    }

    this._report('Склеиваю пакеты в единый трек...');
    return new Blob(buffers, { type: this._detectMimeType(chunkUrls, initUrl) });
  }

  // В мастер-плейлисте несколько потоков — берём самый качественный (max BANDWIDTH)
  _extractSubPlaylistUrl(text, baseUrl) {
    const lines = text.split('\n').map((l) => l.trim());
    let best = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.startsWith('#EXT-X-STREAM-INF')) continue;

      const bandwidth = Number((line.match(/BANDWIDTH=(\d+)/) || [])[1] || 0);
      const next = lines.slice(i + 1).find((l) => l && !l.startsWith('#'));
      if (!next) continue;

      if (!best || bandwidth > best.bandwidth) {
        best = { bandwidth, url: new URL(next, baseUrl).href };
      }
    }

    if (best) return best.url;

    // Фолбэк: первый некомментированный URI
    const plain = lines.find((l) => l && !l.startsWith('#'));
    return plain ? new URL(plain, baseUrl).href : null;
  }

  _extractInitSegmentUrl(text, baseUrl) {
    const match = text.match(/#EXT-X-MAP:[^\n]*URI="([^"]+)"/);
    return match ? new URL(match[1], baseUrl).href : null;
  }

  _extractChunkUrls(text, baseUrl) {
    const lines = text.split('\n').map((l) => l.trim());
    const urls = [];
    for (const line of lines) {
      if (line && !line.startsWith('#')) {
        urls.push(new URL(line, baseUrl).href);
      }
    }
    return urls;
  }

  _detectMimeType(chunkUrls, initUrl) {
    if (initUrl) return 'video/mp4';
    const cleanUrls = chunkUrls.map((u) => u.split('?')[0].toLowerCase());
    if (cleanUrls.some((u) => u.endsWith('.aac'))) return 'audio/aac';
    if (cleanUrls.some((u) => u.endsWith('.m4s') || u.endsWith('.mp4'))) return 'video/mp4';
    return 'video/mp2t';
  }

  async _fetchText(url) {
    const response = await fetch(url, { credentials: 'include' });
    if (!response.ok) throw new Error(`Ошибка загрузки карты: ${response.status}`);
    return response.text();
  }

  async _fetchArrayBuffer(url) {
    const response = await fetch(url, { credentials: 'include' });
    if (!response.ok) throw new Error(`Ошибка загрузки пакета: ${response.status}`);
    return response.arrayBuffer();
  }

  _report(message) {
    if (typeof this.onProgress === 'function') {
      this.onProgress(message);
    }
  }
}
