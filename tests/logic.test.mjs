// Проверка исправленной логики без браузера: chrome.storage и fetch подменяются заглушками.
import { StorageService } from '../src/services/StorageService.js';
import { HlsStreamMerger } from '../src/stream/HlsStreamMerger.js';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`);
  if (!cond) failures++;
};

const store = {};
globalThis.chrome = {
  storage: {
    local: {
      get: async (keys) => Object.fromEntries(keys.map((k) => [k, store[k]])),
      set: async (obj) => Object.assign(store, JSON.parse(JSON.stringify(obj)))
    }
  }
};

const mkTrack = (url, title) => ({ id: crypto.randomUUID(), url, title, type: 'direct', createdAt: Date.now() });

// 1. Дедупликация по URL без query-строки
const storage = new StorageService();
await storage.addTrack(mkTrack('https://cdn.example.com/a.mp3?token=1', 'a.mp3'));
await storage.addTrack(mkTrack('https://cdn.example.com/a.mp3?token=2', 'a.mp3'));
await storage.addTrack(mkTrack('https://cdn.example.com/b.mp3', 'b.mp3'));
const tracks = await storage.getAllTracks();
check('дедупликация по URL без query', tracks.length === 2, `получено ${tracks.length}`);

// 2. Переименование только что поймавшегося трека по заголовку страницы
store.captured_tracks = [mkTrack('https://cdn.example.com/stream/12345.mp3', '12345.mp3')];
await storage.updateRecentTrackTitle('Исполнитель — Песня');
const renamed = (await storage.getAllTracks())[0];
check('техническое имя заменяется на заголовок', renamed.title === 'Исполнитель — Песня', renamed.title);

// 3. Пустой список не должен бросать исключение
store.captured_tracks = [];
let threw = null;
try { await storage.updateRecentTrackTitle('Заголовок'); } catch (e) { threw = e; }
check('пустой список не падает', threw === null, String(threw));

// 4. Старый трек не переименовывается
store.captured_tracks = [{ ...mkTrack('https://cdn.example.com/old.mp3', 'old.mp3'), createdAt: Date.now() - 60000 }];
await storage.updateRecentTrackTitle('Другое');
check('старый трек не переименовывается', (await storage.getAllTracks())[0].title === 'old.mp3');

// 5. Плейлист: трек сохраняется даже если скачивание не удалось
store.user_playlists = [{ id: 'favorites', name: 'Избранное', tracks: [] }];
globalThis.fetch = async () => ({ ok: false, status: 403 });
const added = await storage.addTrackToPlaylist('favorites', {
  id: 't1', url: 'https://cdn.example.com/x.mp3', title: 'x', type: 'direct'
});
const pl = await storage.getPlaylists();
check('трек попадает в плейлист при ошибке загрузки', added === true && pl[0].tracks.length === 1, JSON.stringify(pl[0].tracks));

// 6. HLS: мастер-плейлист -> самый качественный поток, init-сегмент + mime mp4
const master = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=64000
low/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1280000
high/index.m3u8
`;
const media = `#EXTM3U
#EXT-X-MAP:URI="init.mp4"
#EXTINF:4,
seg1.m4s
#EXTINF:4,
seg2.m4s
#EXT-X-ENDLIST
`;
const fetched = [];
globalThis.fetch = async (url) => {
  fetched.push(url);
  const body = url.endsWith('master.m3u8') ? master : url.endsWith('high/index.m3u8') ? media : 'BIN';
  return {
    ok: true,
    status: 200,
    text: async () => body,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer
  };
};
const blob = await new HlsStreamMerger().mergeFromM3u8('https://cdn.example.com/master.m3u8');
check('мастер-плейлист: выбран поток 1280000', fetched.some((u) => u.endsWith('/high/index.m3u8')), fetched.join(', '));
check('init-сегмент скачан первым', fetched[2] === 'https://cdn.example.com/high/init.mp4', fetched[2]);
check('mime определён как mp4', blob.type === 'video/mp4', blob.type);
check('в blob попали init + 2 сегмента', blob.size === 'BIN'.length * 3, String(blob.size));

// 7. AES-128 -> понятная ошибка вместо битого файла
globalThis.fetch = async () => ({
  ok: true, status: 200,
  text: async () => `#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXTINF:4,\nseg1.ts\n#EXT-X-ENDLIST\n`
});
let msg = '';
try { await new HlsStreamMerger().mergeFromM3u8('https://cdn.example.com/enc.m3u8'); } catch (e) { msg = e.message; }
check('AES-128 распознаётся', /зашифрован/.test(msg), msg);

console.log(failures === 0 ? '\nВСЕ ПРОВЕРКИ ПРОЙДЕНЫ' : `\nПРОВАЛОВ: ${failures}`);
process.exit(failures ? 1 : 0);
