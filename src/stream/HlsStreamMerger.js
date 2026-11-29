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
    for (let i = 0; i < chunkUrls.length; i++) {
      this._report(`Сборка пакетов: ${i + 1} из ${chunkUrls.length}`);
      const buffer = await this._fetchArrayBuffer(chunkUrls[i]);
      buffers.push(buffer);
    }

    this._report('Склеиваю пакеты в единый трек...');
    const mimeType = chunkUrls.some((u) => u.includes('.aac')) ? 'audio/aac' : 'video/mp2t';
    return new Blob(buffers, { type: mimeType });
  }

  _extractSubPlaylistUrl(text, baseUrl) {
    const lines = text.split('\n').map((l) => l.trim());
    for (const line of lines) {
      if (line && !line.startsWith('#')) {
        return new URL(line, baseUrl).href;
      }
    }
    return null;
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

  async _fetchText(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Ошибка загрузки карты: ${response.status}`);
    return response.text();
  }

  async _fetchArrayBuffer(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Ошибка загрузки пакета: ${response.status}`);
    return response.arrayBuffer();
  }

  _report(message) {
    if (typeof this.onProgress === 'function') {
      this.onProgress(message);
    }
  }
}