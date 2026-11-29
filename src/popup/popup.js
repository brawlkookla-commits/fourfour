import { StorageService } from '../services/StorageService.js';
import { HlsStreamMerger } from '../stream/HlsStreamMerger.js';
import { Exporter } from '../services/Exporter.js';
import { coverFromAudioBlob } from '../services/CoverArt.js';
import { icon } from '../ui/icons.js';
import {
  escapeHtml,
  fmtTime,
  fmtBytes,
  cleanTitle,
  hostOf,
  hashHue,
  dayLabel,
  timeAgo,
  debounce
} from '../ui/dom.js';
import { Toast } from '../ui/Toast.js';
import { Modal } from '../ui/Modal.js';
import { AudioVisualizer } from '../ui/AudioVisualizer.js';

const storage = new StorageService();
const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const typeOf = (t) => (t.type === 'stream' ? 'stream' : 'direct');

function queueItem(t) {
  return {
    id: t.id,
    url: t.url,
    title: t.title,
    type: t.type,
    pageUrl: t.pageUrl,
    isOfflineSaved: Boolean(t.isOfflineSaved)
  };
}

function artHtml(t, cls) {
  const hue = hashHue(`${t.title || ''}${t.url || ''}`);
  const a = `hsl(${hue} 72% 56%)`;
  const b = `hsl(${(hue + 46) % 360} 68% 42%)`;
  const glyph = typeOf(t) === 'stream' ? '≋' : '♪';
  const src = t.artData || t.artUrl || '';
  const img = src
    ? `<img class="art-img" src="${escapeHtml(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : '';
  const hasArt = src ? ' has-art' : '';
  return `<div class="${cls}${hasArt}" style="--a:${a};--b:${b}">${img}<span>${glyph}</span></div>`;
}

function safeName(name) {
  return String(name || 'track')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function extFromMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('mpeg')) return 'mp3';
  if (m.includes('mp4') || m.includes('m4a')) return 'm4a';
  if (m.includes('aac')) return 'aac';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('webm')) return 'webm';
  if (m.includes('wave') || m.includes('wav')) return 'wav';
  if (m.includes('mp2t')) return 'ts';
  return 'mp3';
}

function saveBlob(blob, name, ext) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName(name)}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function toEngine(action, payload = {}, retry = true) {
  const res = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ target: 'offscreen', action, ...payload }, (r) => {
      void chrome.runtime.lastError;
      resolve(r === undefined ? null : r);
    });
  });
  if (res !== null || !retry) return res;

  // Chrome мог выгрузить offscreen-документ (нет звука ~30 с) — поднимаем заново
  await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'ENSURE_OFFSCREEN' }, () => {
      void chrome.runtime.lastError;
      resolve();
    });
  });
  await new Promise((r) => setTimeout(r, 300));
  return toEngine(action, payload, false);
}

/** Маленькое контекстное меню, привязанное к точке или к кнопке. */
class Menu {
  constructor(host) {
    this.host = host;
    this.node = null;
    this._onKey = (e) => {
      if (e.key === 'Escape') this.close();
    };
  }

  close() {
    if (this.node) {
      this.node.remove();
      this.node = null;
    }
    document.removeEventListener('keydown', this._onKey);
  }

  openAt(x, y, items) {
    this.close();
    const host = this.host;
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="menu-backdrop"></div><div class="menu"></div>`;
    const backdrop = wrap.firstElementChild;
    const menu = wrap.lastElementChild;

    items.forEach((item) => {
      if (item.sep) {
        const sep = document.createElement('div');
        sep.className = 'menu-sep';
        menu.appendChild(sep);
        return;
      }
      const btn = document.createElement('button');
      btn.className = 'menu-item' + (item.danger ? ' danger' : '');
      btn.innerHTML =
        icon(item.icon || 'sparkles', 'ic') +
        `<span>${escapeHtml(item.label)}</span>` +
        (item.hint ? `<span class="hint">${escapeHtml(item.hint)}</span>` : '');
      btn.addEventListener('click', () => {
        this.close();
        item.onClick && item.onClick();
      });
      menu.appendChild(btn);
    });

    host.appendChild(wrap);
    this.node = wrap;

    const rect = menu.getBoundingClientRect();
    const w = host.clientWidth;
    const h = host.clientHeight;
    let left = Math.min(x, w - rect.width - 8);
    let top = y;
    if (top + rect.height > h - 8) top = Math.max(8, y - rect.height);
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${top}px`;
    requestAnimationFrame(() => menu.classList.add('open'));

    backdrop.addEventListener('mousedown', () => this.close());
    document.addEventListener('keydown', this._onKey);
  }

  openFor(el, items) {
    const r = el.getBoundingClientRect();
    this.openAt(r.right - 186, r.bottom + 6, items);
  }
}

function playsWord(n) {
  const tail = n % 100;
  if (tail >= 11 && tail <= 14) return 'раз';
  const d = n % 10;
  if (d === 1) return 'раз';
  if (d >= 2 && d <= 4) return 'раза';
  return 'раз';
}

class PopupController {
  constructor() {
    this.tracks = [];
    this.playlists = [];
    this.history = [];
    this.view = 'library';
    this.filter = 'all';
    this.query = '';
    this.sort = 'recent';
    this.playlistId = 'favorites';
    this.selectMode = false;
    this.selected = new Set();
    this.currentTrack = null;
    this.currentId = null;
    this.isPlaying = false;
    this.position = 0;
    this.duration = 0;
    this.repeat = 'off';
    this.shuffle = false;
    this.speed = 1;
    this.volume = 0.7;
    this.sleepUntil = 0;
    this.seeking = false;
    this.dragId = null;
    this.busy = false;
    this.themeMode = 'dark';
    this.savedDur = new Set();
  }

  async init() {
    this.toast = new Toast($('#toasts'));
    this.modal = new Modal($('#modals'));
    this.menu = new Menu($('#menu-host'));
    this.viz = new AudioVisualizer($('#visualizer'));

    $$('[data-icon]').forEach((el) => {
      el.innerHTML = icon(el.dataset.icon);
    });

    // битая ссылка на обложку — просто убираем картинку, остаётся градиент
    document.addEventListener(
      'error',
      (e) => {
        const el = e.target;
        if (el && el.tagName === 'IMG' && el.classList.contains('art-img')) {
          el.closest('.art, .track-art')?.classList.remove('has-art');
          el.remove();
        }
      },
      true
    );

    // обложка подъехала из фонового захвата — обновляем список
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.captured_tracks) this.load().then(() => this.render());
      // новая запись истории пришла из фона — обновляем счётчик и список
      if (changes.listen_history)
        this.load().then(() => {
          this.renderTabs();
          this.renderList();
        });
    });

    this.themeMode = (await this.pref('ff_theme')) || 'dark';
    this.applyTheme(this.themeMode);
    this.volume = Number(await this.pref('ff_volume'));
    if (!Number.isFinite(this.volume)) this.volume = 0.7;

    this.bind();
    this.bindEngine();
    await this.load();
    this.render();
    await this.sync();
    this.viz.start();
  }

  /* ─── настройки ─────────────────────────────────────── */
  async pref(key) {
    const data = await chrome.storage.local.get([key]);
    return data[key];
  }

  async setPref(key, value) {
    await chrome.storage.local.set({ [key]: value });
  }

  /* ─── тема ──────────────────────────────────────────── */
  applyTheme(mode) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const resolved = mode === 'auto' ? (mq.matches ? 'light' : 'dark') : mode;
    document.documentElement.dataset.theme = resolved;
    this.themeMode = mode;
    if (this.viz) requestAnimationFrame(() => this.viz.resize());

    const btn = $('#btn-theme');
    btn.innerHTML = icon(mode === 'auto' ? 'monitor' : resolved === 'light' ? 'sun' : 'moon');
    btn.title = `Тема: ${mode === 'auto' ? 'как в системе' : resolved === 'light' ? 'светлая' : 'тёмная'} (T)`;

    if (!this._mqBound) {
      this._mqBound = true;
      mq.addEventListener('change', () => {
        if (this.themeMode === 'auto') this.applyTheme('auto');
      });
    }
  }

  cycleTheme() {
    const order = ['dark', 'light', 'auto'];
    const next = order[(order.indexOf(this.themeMode) + 1) % order.length];
    this.applyTheme(next);
    this.setPref('ff_theme', next);
    const label = next === 'auto' ? 'как в системе' : next === 'light' ? 'светлая' : 'тёмная';
    this.toast.show(`Тема: ${label}`, { iconName: next === 'light' ? 'sun' : next === 'auto' ? 'monitor' : 'moon' });
  }

  /* ─── данные ────────────────────────────────────────── */
  async load() {
    this.tracks = await storage.getAllTracks();
    this.playlists = await storage.getPlaylists();
    this.history = await storage.getHistory();
  }

  // Записи истории приводим к виду трека, чтобы рисовать тем же rowHtml()
  historyItems() {
    return this.history.map((h) => ({
      id: h.trackId,
      title: h.title,
      url: h.url,
      pageUrl: h.pageUrl,
      type: h.type,
      duration: h.duration,
      artData: h.artData,
      artUrl: h.artUrl,
      createdAt: h.playedAt,
      playedAt: h.playedAt,
      plays: h.plays || 1,
      isHistory: true
    }));
  }

  get playlist() {
    return this.playlists.find((p) => p.id === this.playlistId) || this.playlists[0] || null;
  }

  sourceList() {
    if (this.view === 'playlists') return this.playlist ? this.playlist.tracks : [];
    if (this.view === 'history') return this.historyItems();
    return this.tracks;
  }

  visible() {
    let list = this.sourceList();
    if (this.filter !== 'all' && this.view === 'library') {
      list = list.filter((t) => typeOf(t) === this.filter);
    }
    const q = this.query.trim().toLowerCase();
    if (q) {
      list = list.filter((t) => `${t.title || ''} ${t.pageUrl || ''} ${t.url || ''}`.toLowerCase().includes(q));
    }
    const copy = list.slice();
    if (this.sort === 'title') {
      copy.sort((a, b) => cleanTitle(a.title).localeCompare(cleanTitle(b.title), 'ru'));
    } else if (this.sort === 'duration') {
      copy.sort((a, b) => (b.duration || 0) - (a.duration || 0));
    } else {
      copy.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return copy;
  }

  findTrack(id) {
    return this.tracks.find((t) => t.id === id) || this.sourceList().find((t) => t.id === id) || null;
  }

  /* ─── отрисовка ─────────────────────────────────────── */
  render() {
    this.renderTabs();
    this.renderChips();
    this.renderPlaylistBar();
    this.renderHead();
    this.renderList();
    this.renderPlayer();
    this.renderSelbar();
  }

  renderTabs() {
    const cap = $('#cap-count');
    const pl = $('#pl-count');
    const his = $('#hist-count');
    if (cap) cap.textContent = String(this.tracks.length);
    if (pl) pl.textContent = String(this.playlists.length);

    if (his) his.textContent = String(this.history.length);

    $('#tab-captured').classList.toggle('active', this.view === 'library');
    $('#tab-playlists').classList.toggle('active', this.view === 'playlists');
    $('#tab-history').classList.toggle('active', this.view === 'history');
    $('#tab-captured').setAttribute('aria-selected', String(this.view === 'library'));
    $('#tab-playlists').setAttribute('aria-selected', String(this.view === 'playlists'));
    $('#tab-history').setAttribute('aria-selected', String(this.view === 'history'));

    const clear = $('#btn-clear-hist');
    if (clear) clear.hidden = this.view !== 'history' || !this.history.length;

    const sub = $('#brand-sub');
    if (sub) {
      const n = this.tracks.length;
      sub.textContent = n ? `${n} ${n === 1 ? 'трек' : n < 5 ? 'трека' : 'треков'}` : 'библиотека звука';
    }

    try {
      chrome.action.setBadgeText({ text: this.tracks.length ? String(this.tracks.length) : '' });
      chrome.action.setBadgeBackgroundColor({ color: '#7DD3FC' });
    } catch {
      /* не критично */
    }
  }

  renderChips() {
    const stream = this.tracks.filter((t) => typeOf(t) === 'stream').length;
    const direct = this.tracks.length - stream;
    $('#c-all').textContent = String(this.tracks.length);
    $('#c-stream').textContent = String(stream);
    $('#c-direct').textContent = String(direct);
    const chips = $('#chips');
    if (chips) chips.hidden = this.view !== 'library';
    $$('.chip[data-filter]').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.filter === this.filter);
    });
  }

  renderPlaylistBar() {
    const bar = $('#pl-bar');
    const isPl = this.view === 'playlists';
    bar.hidden = !isPl;
    if (!isPl) return;

    const wrap = $('#pl-chips');
    wrap.innerHTML = this.playlists
      .map(
        (p) =>
          `<button class="pl-chip${p.id === this.playlistId ? ' active' : ''}" data-pl="${escapeHtml(p.id)}" title="${escapeHtml(p.name)}">` +
          `<span class="pl-dot"></span><span>${escapeHtml(p.name)}</span>` +
          `<span class="pl-n">${p.tracks.length}</span></button>`
      )
      .join('');

    $$('.pl-chip', wrap).forEach((chip) => {
      chip.addEventListener('click', () => {
        this.playlistId = chip.dataset.pl;
        this.selected.clear();
        this.renderPlaylistBar();
        this.renderHead();
        this.renderList();
      });
      chip.addEventListener('dragover', (e) => {
        if (!this.dragId) return;
        e.preventDefault();
        chip.classList.add('drop-hover');
      });
      chip.addEventListener('dragleave', () => chip.classList.remove('drop-hover'));
      chip.addEventListener('drop', async (e) => {
        e.preventDefault();
        chip.classList.remove('drop-hover');
        const id = this.dragId || e.dataTransfer.getData('text/plain');
        this.dragId = null;
        if (id) await this.addToPlaylist([id], chip.dataset.pl);
      });
    });
  }

  renderHead() {
    const head = $('#pl-head');
    const isPl = this.view === 'playlists';
    head.hidden = !isPl;
    if (!isPl) return;

    const p = this.playlist;
    if (!p) return;
    $('#pl-name').textContent = p.name;
    const total = p.tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
    const parts = [`${p.tracks.length} ${p.tracks.length === 1 ? 'трек' : p.tracks.length < 5 ? 'трека' : 'треков'}`];
    if (total) parts.push(fmtTime(total));
    $('#pl-meta').textContent = parts.join(' · ');
    $('#btn-del-pl').classList.toggle('hidden', p.id === 'favorites');
  }

  rowHtml(t) {
    const active = t.id === this.currentId;
    const playing = active && this.isPlaying;
    const selected = this.selected.has(t.id);
    const isStream = typeOf(t) === 'stream';
    const host = hostOf(t.pageUrl) || hostOf(t.url);
    const dur = t.duration ? fmtTime(t.duration) : '';

    return (
      `<div class="track${active ? ' active' : ''}${playing ? '' : ' paused'}${selected ? ' selected' : ''}"` +
      ` data-id="${escapeHtml(t.id)}" draggable="${t.isHistory ? 'false' : 'true'}">` +
        `<div class="check">${icon('check')}</div>` +
        artHtml(t, 'track-art').replace('</div>', `<div class="play-ov">${icon('play')}</div></div>`) +
        `<div class="track-main">` +
          `<div class="track-title">${playing ? '<span class="eq"><i></i><i></i><i></i></span>' : ''}` +
            `<span class="t">${escapeHtml(cleanTitle(t.title))}</span></div>` +
          `<div class="track-meta">` +
            `<span class="type${isStream ? '' : ' file'}">${isStream ? 'поток' : 'файл'}</span>` +
            (host ? `<span class="sep">·</span><span>${escapeHtml(host)}</span>` : '') +
            (dur ? `<span class="sep">·</span><span>${dur}</span>` : '') +
            (t.isHistory ? `<span class="sep">·</span><span class="hist-time">${timeAgo(t.playedAt)}</span>` : '') +
            (t.isHistory && t.plays > 1
              ? `<span class="sep">·</span><span>${t.plays} ${playsWord(t.plays)}</span>`
              : '') +
            (t.isOfflineSaved ? '<span class="badge-offline">офлайн</span>' : '') +
          `</div>` +
        `</div>` +
        `<div class="track-tail">` +
          `<button class="mini" data-act="download" title="Скачать">${icon('download')}</button>` +
          `<button class="mini" data-act="add" title="В плейлист">${icon('folderPlus')}</button>` +
          `<button class="mini" data-act="menu" title="Ещё">${icon('more')}</button>` +
        `</div>` +
      `</div>`
    );
  }

  emptyHtml() {
    if (this.view === 'history') {
      if (this.query) {
        return (
          `<div class="empty">` +
            `<div class="empty-art">${icon('search')}</div>` +
            `<div class="empty-title">Ничего не найдено</div>` +
            `<div class="empty-text">В истории нет трека по запросу «${escapeHtml(this.query)}».</div>` +
            `<div class="empty-hint">Нажмите Esc, чтобы сбросить</div>` +
          `</div>`
        );
      }
      return (
        `<div class="empty">` +
          `<div class="empty-art">${icon('clock')}</div>` +
          `<div class="empty-title">История пуста</div>` +
          `<div class="empty-text">Здесь появятся треки, которые вы слушали, — с пометкой, когда это было.</div>` +
          `<div class="empty-hint">Включите любой трек — запись появится сама</div>` +
        `</div>`
      );
    }

    if (this.view === 'playlists') {
      const p = this.playlist;
      const empty = !p || p.tracks.length === 0;
      return (
        `<div class="empty">` +
          `<div class="empty-art">${icon('folderPlus')}</div>` +
          `<div class="empty-title">${empty ? 'Здесь пока пусто' : 'Ничего не найдено'}</div>` +
          `<div class="empty-text">` +
            (empty
              ? 'Добавьте треки кнопкой «В плейлист» на вкладке «Перехвачено» — или перетащите их сюда.'
              : 'Попробуйте изменить запрос или сбросить фильтр.') +
          `</div>` +
          `<div class="empty-hint">Перетаскивание и папка ${icon('folderPlus')} — вперёд</div>` +
        `</div>`
      );
    }

    if (this.query || this.filter !== 'all') {
      return (
        `<div class="empty">` +
          `<div class="empty-art">${icon('search')}</div>` +
          `<div class="empty-title">Ничего не найдено</div>` +
          `<div class="empty-text">По запросу «${escapeHtml(this.query)}» нет треков.</div>` +
          `<div class="empty-hint">Нажмите Esc, чтобы сбросить</div>` +
        `</div>`
      );
    }

    return (
      `<div class="empty">` +
        `<div class="empty-art">${icon('headphones')}</div>` +
        `<div class="empty-title">Тишина… пока</div>` +
        `<div class="empty-text">Включите любой трек на сайте — и FourFour поймает его. Аудио и HLS-потоки ловятся автоматически.</div>` +
        `<div class="empty-hint">Откройте вкладку с музыкой и нажмите play</div>` +
      `</div>`
    );
  }

  renderList() {
    const list = $('#list');
    const items = this.visible();
    list.classList.toggle('select-mode', this.selectMode);
    $('#list-wrap').classList.toggle('select-mode', this.selectMode);

    if (!items.length) {
      list.innerHTML = this.emptyHtml();
      return;
    }

    const grouped = (this.view === 'library' || this.view === 'history') && this.sort === 'recent' && !this.query;
    let html = '';
    let label = '';
    items.forEach((t) => {
      if (grouped) {
        const l = dayLabel(t.createdAt);
        if (l !== label) {
          label = l;
          html += `<div class="group-label">${escapeHtml(l)}</div>`;
        }
      }
      html += this.rowHtml(t);
    });
    list.innerHTML = html;

    $$('.track', list).forEach((row) => {
      row.addEventListener('dragstart', (e) => {
        this.dragId = row.dataset.id;
        row.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', row.dataset.id);
      });
      row.addEventListener('dragend', () => {
        row.classList.remove('dragging');
        this.dragId = null;
        $$('.track.drop-line').forEach((n) => n.classList.remove('drop-line'));
      });
      row.addEventListener('dragover', (e) => {
        if (!this.dragId || this.dragId === row.dataset.id) return;
        e.preventDefault();
        row.classList.add('drop-line');
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop-line'));
      row.addEventListener('drop', async (e) => {
        e.preventDefault();
        row.classList.remove('drop-line');
        const from = this.dragId || e.dataTransfer.getData('text/plain');
        this.dragId = null;
        if (from && from !== row.dataset.id) await this.reorder(from, row.dataset.id);
      });
    });
  }

  renderPlayer() {
    const t = this.currentTrack;
    const player = $('#player');
    player.classList.toggle('playing', this.isPlaying);
    this.viz.setPlaying(this.isPlaying);

    $('#np-title').textContent = t ? cleanTitle(t.title) : 'Ничего не играет';
    const kicker = $('#np-kicker');
    const dot = $('#np-dot');
    kicker.textContent = t ? (this.isPlaying ? 'играет' : 'пауза') : 'готов к работе';
    dot.style.opacity = t ? '1' : '0.6';

    const sub = $('#np-sub');
    if (t) {
      const host = hostOf(t.pageUrl) || hostOf(t.url);
      sub.textContent = [host, typeOf(t) === 'stream' ? 'HLS-поток' : 'файл', this.sleepUntil ? `сон ${this.sleepLabel()}` : '']
        .filter(Boolean)
        .join(' · ');
      $('#np-art').outerHTML = artHtml(t, 'art').replace('<div class="art"', '<div class="art" id="np-art"');
    } else {
      sub.textContent = 'Включите музыку на любой странице';
      $('#np-art').innerHTML = '<span>♪</span>';
      $('#np-art').removeAttribute('style');
    }

    $('#btn-play').innerHTML = icon(this.isPlaying ? 'pause' : 'play');
    $('#btn-play').title = this.isPlaying ? 'Пауза (Space)' : 'Играть (Space)';
    $('#btn-shuffle').classList.toggle('on', this.shuffle);
    $('#btn-repeat').classList.toggle('on', this.repeat !== 'off');
    $('#btn-repeat').innerHTML = icon(this.repeat === 'one' ? 'repeatOne' : 'repeat');
    $('#btn-repeat').title =
      this.repeat === 'off' ? 'Повтор выключен' : this.repeat === 'all' ? 'Повтор всех' : 'Повтор одного';
    $('#btn-speed').textContent = `${this.speed}×`;
    $('#btn-speed').classList.toggle('alt', this.speed !== 1);

    const fav = this.playlists.find((p) => p.id === 'favorites');
    const liked = Boolean(t && fav && fav.tracks.some((x) => x.id === t.id));
    $('#btn-like').classList.toggle('liked', liked);

    if (!this.seeking) this.paintSeek(this.duration ? this.position / this.duration : 0);
    $('#t-dur').textContent = this.duration ? fmtTime(this.duration) : '0:00';
    $('#t-cur').textContent = fmtTime(this.position);

    if (t && this.duration > 0 && !this.savedDur.has(t.id)) {
      this.savedDur.add(t.id);
      storage.updateTrack(t.id, { duration: this.duration }).catch(() => {});
      const inList = this.tracks.find((x) => x.id === t.id);
      if (inList) inList.duration = this.duration;
    }

    this.renderSleepBtn();
  }

  renderSleepBtn() {
    const btn = $('#btn-sleep');
    btn.classList.toggle('on', Boolean(this.sleepUntil && this.sleepUntil > Date.now()));
    btn.title = this.sleepUntil > Date.now() ? `Сон: ${this.sleepLabel()} (нажмите, чтобы изменить)` : 'Таймер сна';
  }

  sleepLabel() {
    const left = Math.max(0, Math.round((this.sleepUntil - Date.now()) / 60000));
    return `${left} мин`;
  }

  renderSelbar() {
    const bar = $('#selbar');
    bar.hidden = !this.selectMode;
    if (!this.selectMode) return;
    $('#sel-count').textContent = `Выбрано: ${this.selected.size}`;
    $('#sel-download').disabled = this.selected.size === 0;
    $('#sel-add').disabled = this.selected.size === 0;
    $('#sel-delete').disabled = this.selected.size === 0;
  }

  paintSeek(ratio) {
    const pct = Math.max(0, Math.min(100, ratio * 100));
    $('#seek-fill').style.width = `${pct}%`;
    $('#seek-dot').style.left = `${pct}%`;
    $('#seek').value = String(Math.round(pct * 10));
  }

  /* ─── плеер ─────────────────────────────────────────── */
  bindEngine() {
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg) return;
      if (msg.type === 'PLAYER_STATE_UPDATED') {
        this.applyState(msg.state);
      } else if (msg.type === 'SPECTRUM') {
        if (this.viz) this.viz.setSpectrum(msg.data, msg.silent, msg.top);
      }
    });

    // живой спектр из offscreen-документа (анализатор звука)
    toEngine('SUBSCRIBE_SPECTRUM');
    window.addEventListener('unload', () => toEngine('UNSUBSCRIBE_SPECTRUM'));
  }

  async sync() {
    let state = await toEngine('GET_STATE');
    if (!state) {
      await new Promise((r) => setTimeout(r, 350));
      state = await toEngine('GET_STATE');
    }
    if (state) this.applyState(state);
    await toEngine('SET_VOLUME', { volume: this.volume });
    this.updateVolumeUi();
  }

  applyState(state) {
    if (!state) return;
    this.currentTrack = state.currentTrack || this.currentTrack;
    this.currentId = this.currentTrack ? this.currentTrack.id : null;
    this.isPlaying = Boolean(state.isPlaying);
    this.duration = state.duration || 0;
    if (!this.seeking) this.position = state.currentTime || 0;
    this.repeat = state.repeat || 'off';
    this.shuffle = Boolean(state.shuffle);
    this.speed = state.speed || 1;
    this.sleepUntil = state.sleepUntil || 0;

    this.renderPlayer();
    const ids = this.visible().map((t) => t.id);
    if (this.currentId && ids.includes(this.currentId)) {
      $$('.track', $('#list')).forEach((row) => {
        const on = row.dataset.id === this.currentId;
        row.classList.toggle('active', on);
        row.classList.toggle('paused', on && !this.isPlaying);
        const title = row.querySelector('.track-title');
        if (!title) return;
        const hasEq = Boolean(title.querySelector('.eq'));
        if (on && this.isPlaying && !hasEq) {
          title.insertAdjacentHTML('afterbegin', '<span class="eq"><i></i><i></i><i></i></span>');
        } else if ((!on || !this.isPlaying) && hasEq) {
          title.querySelector('.eq').remove();
        }
      });
    }
  }

  async playQueue(list, index) {
    const queue = list.map(queueItem);
    const res = await toEngine('PLAY_QUEUE', { queue, index });
    if (!res) {
      await new Promise((r) => setTimeout(r, 500));
      await toEngine('PLAY_QUEUE', { queue, index });
    }
    if (queue[index]) {
      this.currentTrack = queue[index];
      this.currentId = queue[index].id;
      this.isPlaying = true;
      this.renderPlayer();
    }
  }

  playById(id) {
    const list = this.visible();
    const index = list.findIndex((t) => t.id === id);
    if (index < 0) return;
    if (this.currentId === id) {
      this.togglePlay();
      return;
    }
    this.playQueue(list, index);
  }

  async togglePlay() {
    if (!this.currentTrack) {
      const list = this.visible();
      if (list.length) this.playQueue(list, 0);
      return;
    }
    await toEngine('TOGGLE');
  }

  async setVolume(value) {
    this.volume = Math.max(0, Math.min(1, value));
    this.updateVolumeUi();
    await this.setPref('ff_volume', this.volume);
    await toEngine('SET_VOLUME', { volume: this.volume });
  }

  updateVolumeUi() {
    const slider = $('#volume');
    slider.value = String(Math.round(this.volume * 100));
    slider.style.setProperty('--p', `${Math.round(this.volume * 100)}%`);
    $('#vol-val').textContent = String(Math.round(this.volume * 100));
    $('#btn-vol').innerHTML = icon(this.volume === 0 ? 'volumeOff' : 'volume');
  }

  /* ─── скачивание ────────────────────────────────────── */
  showDock(text, pct = null) {
    $('#dock').hidden = false;
    $('#dock-text').textContent = text;
    $('#dock-pct').textContent = pct == null ? '' : `${Math.round(pct)}%`;
    $('#dock-fill').style.width = pct == null ? '35%' : `${Math.max(2, Math.min(100, pct))}%`;
  }

  hideDock() {
    $('#dock').hidden = true;
    $('#dock-fill').style.width = '0%';
  }

  async fetchBlob(url, onPct) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Сервер ответил ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !total) return await res.blob();

    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onPct(Math.min(99, (received / total) * 100));
    }
    return new Blob(chunks, { type: res.headers.get('content-type') || 'audio/mpeg' });
  }

  async download(id, ctx = {}) {
    const t = this.findTrack(id);
    if (!t) return;
    const prefix = ctx.total ? `${ctx.index}/${ctx.total} · ` : '';

    try {
      this.showDock(`${prefix}${cleanTitle(t.title)}`, 0);
      let blob = null;
      let ext = 'mp3';

      if (t.isOfflineSaved) {
        blob = await storage.getOfflineAudio(t.id);
      }

      if (!blob) {
        if (typeOf(t) === 'stream') {
          const merger = new HlsStreamMerger((status) => {
            const m = /(\d+)\s+из\s+(\d+)/.exec(String(status));
            const pct = m ? (Number(m[1]) / Math.max(1, Number(m[2]))) * 100 : null;
            this.showDock(`${prefix}${status}`, pct);
          });
          blob = await merger.mergeFromM3u8(t.url);
          ext = extFromMime(blob.type);
        } else {
          blob = await this.fetchBlob(t.url, (pct) => this.showDock(`${prefix}Загрузка… ${Math.round(pct)}%`, pct));
          ext = extFromMime(blob.type);
        }
      }

      if (!blob || !blob.size) throw new Error('Пустой файл — нечего сохранять');
      this.captureCover(t, blob);
      saveBlob(blob, cleanTitle(t.title), ext);
      this.toast.show(`Скачано: ${cleanTitle(t.title)} · ${fmtBytes(blob.size)}`, { iconName: 'download' });
      return true;
    } catch (err) {
      this.toast.show(String(err.message || err), { tone: 'danger', iconName: 'download' });
      return false;
    } finally {
      if (!ctx.silent) this.hideDock();
    }
  }

  /** Встроенная обложка из ID3 — сохраняем в библиотеку, чтобы видеть её всегда. */
  async captureCover(t, blob) {
    if (!t || t.artData) return;
    const dataUrl = await coverFromAudioBlob(blob);
    if (!dataUrl) return;
    try {
      await storage.updateTrack(t.id, { artData: dataUrl });
      t.artData = dataUrl;
      this.render();
    } catch {
      /* не критично: останется градиент */
    }
  }

  async downloadMany(ids) {
    if (this.busy || !ids.length) return;
    this.busy = true;
    let ok = 0;
    for (let i = 0; i < ids.length; i++) {
      const done = await this.download(ids[i], { index: i + 1, total: ids.length, silent: true });
      if (done) ok++;
    }
    this.busy = false;
    this.hideDock();
    this.toast.show(ok ? `Скачано: ${ok} из ${ids.length}` : 'Не удалось скачать', {
      tone: ok ? 'default' : 'danger',
      iconName: 'download'
    });
  }

  /* ─── плейлисты ─────────────────────────────────────── */
  async addToPlaylist(ids, presetId = null) {
    const tracks = ids.map((id) => this.findTrack(id)).filter(Boolean);
    if (!tracks.length) return;
    await this.load();

    let targetId = presetId;
    if (!targetId) {
      const picked = await this.modal.pick({
        title: 'В какой плейлист?',
        subtitle: `${tracks.length} ${tracks.length === 1 ? 'трек' : 'трека'}`,
        iconName: 'folderPlus',
        items: this.playlists.map((p) => ({ id: p.id, name: p.name, count: p.tracks.length })),
        emptyText: 'Плейлистов пока нет'
      });
      if (!picked) return;
      targetId = picked;
    }

    const pl = this.playlists.find((p) => p.id === targetId);
    let added = 0;
    for (const t of tracks) {
      const ok = await storage.addTrackToPlaylist(targetId, { ...t }, null, true);
      if (ok) added++;
    }
    await this.load();
    this.render();
    this.toast.show(
      added ? `Добавлено в «${pl ? pl.name : 'плейлист'}»: ${added}` : 'Эти треки уже есть в плейлисте',
      { iconName: added ? 'folderPlus' : 'check', tone: added ? 'default' : 'default' }
    );
  }

  async reorder(fromId, toId) {
    if (this.view !== 'playlists') return;
    const p = this.playlist;
    if (!p) return;
    const from = p.tracks.findIndex((t) => t.id === fromId);
    const to = p.tracks.findIndex((t) => t.id === toId);
    if (from < 0 || to < 0) return;
    const [moved] = p.tracks.splice(from, 1);
    p.tracks.splice(to, 0, moved);
    await storage.savePlaylists(this.playlists);
    this.renderList();
  }

  /* ─── удаление с отменой ────────────────────────────── */
  async removeTracks(ids) {
    if (!ids.length) return;

    if (this.view === 'playlists') {
      const p = this.playlist;
      if (!p) return;
      const backup = p.tracks.map((t) => ({ ...t }));
      p.tracks = p.tracks.filter((t) => !ids.includes(t.id));
      await storage.savePlaylists(this.playlists);
      this.selected.clear();
      this.render();
      this.toast.show(`Убрано из «${p.name}»: ${ids.length}`, {
        action: 'Отменить',
        onAction: async () => {
          p.tracks = backup;
          await storage.savePlaylists(this.playlists);
          await this.load();
          this.render();
        }
      });
      return;
    }

    const backup = this.tracks.map((t) => ({ ...t }));
    const remaining = backup.filter((t) => !ids.includes(t.id));
    await storage.setTracks(remaining);
    this.selected.clear();
    this.tracks = remaining;
    this.render();
    this.toast.show(`Удалено: ${ids.length}`, {
      tone: 'danger',
      action: 'Отменить',
      onAction: async () => {
        await storage.setTracks(backup);
        await this.load();
        this.render();
      }
    });
  }

  /* ─── контекстное меню ──────────────────────────────── */
  rowMenu(id, anchor) {
    const t = this.findTrack(id);
    if (!t) return;
    const inPlaylist = this.view === 'playlists';
    const items = [
      { icon: this.currentId === id && this.isPlaying ? 'pause' : 'play', label: this.currentId === id && this.isPlaying ? 'Пауза' : 'Играть', onClick: () => this.playById(id) },
      { icon: 'download', label: 'Скачать', onClick: () => this.download(id) },
      { icon: 'folderPlus', label: 'В плейлист…', onClick: () => this.addToPlaylist([id]) },
      { sep: true }
    ];
    if (!inPlaylist) {
      items.push({ icon: 'pencil', label: 'Переименовать', onClick: () => this.rename(id) });
    }
    if (t.pageUrl) {
      items.push({
        icon: 'external',
        label: 'Открыть страницу',
        onClick: () => chrome.tabs.create({ url: t.pageUrl })
      });
    }
    items.push({
      icon: 'trash',
      label: inPlaylist ? 'Убрать из плейлиста' : 'Удалить',
      danger: true,
      onClick: () => this.removeTracks([id])
    });
    this.menu.openFor(anchor, items);
  }

  async rename(id) {
    const t = this.findTrack(id);
    if (!t) return;
    const name = await this.modal.prompt({
      title: 'Название трека',
      subtitle: hostOf(t.pageUrl) || 'Без источника',
      label: 'Как подписать?',
      value: cleanTitle(t.title),
      confirmText: 'Сохранить'
    });
    if (!name) return;
    await storage.renameTrack(id, name);
    await this.load();
    this.render();
    this.toast.show('Название обновлено', { iconName: 'pencil' });
  }

  /* ─── экспорт / импорт ──────────────────────────────── */
  exportMenu(anchor) {
    this.menu.openFor(anchor, [
      {
        icon: 'list',
        label: 'M3U — текущий плейлист',
        onClick: () => {
          const p = this.playlist;
          if (!p || !p.tracks.length) {
            this.toast.show('Плейлист пуст', { tone: 'danger' });
            return;
          }
          Exporter.exportM3U(p.name, p.tracks);
          this.toast.show(`M3U: ${p.tracks.length} треков`, { iconName: 'download' });
        }
      },
      {
        icon: 'download',
        label: 'JSON — вся библиотека',
        onClick: () => {
          Exporter.exportBackup(this.playlists, this.tracks);
          this.toast.show('Резервная копия сохранена', { iconName: 'download' });
        }
      },
      { sep: true },
      { icon: 'upload', label: 'Импорт из файла…', onClick: () => $('#file-input').click() }
    ]);
  }

  async importFile(file) {
    try {
      const data = await Exporter.parseFile(file);
      let added = 0;

      for (const group of data.playlists || []) {
        let target = this.playlists.find((p) => p.name.toLowerCase() === String(group.name).toLowerCase());
        if (!target) target = await storage.createPlaylist(group.name);
        for (const raw of group.tracks || []) {
          const track = this.normalize(raw);
          if (await storage.addTrackToPlaylist(target.id, track, null, false)) added++;
        }
      }

      for (const raw of data.tracks || []) {
        if (await storage.addTrack(this.normalize(raw))) added++;
      }

      await this.load();
      this.render();
      this.toast.show(added ? `Импортировано треков: ${added}` : 'Новых треков не нашлось', {
        iconName: 'upload',
        tone: added ? 'default' : 'danger'
      });
    } catch (err) {
      this.toast.show(String(err.message || err), { tone: 'danger', iconName: 'upload' });
    }
  }

  normalize(raw) {
    const url = String(raw.url || '');
    return {
      id: raw.id || crypto.randomUUID(),
      url,
      title: raw.title || url.split('/').pop() || 'Без названия',
      pageUrl: raw.pageUrl || '',
      type: raw.type || (/\.(m3u8|mpd)(\?|$)/i.test(url) ? 'stream' : 'direct'),
      createdAt: raw.createdAt || Date.now(),
      duration: raw.duration || 0
    };
  }

  /* ─── статистика ────────────────────────────────────── */
  async showShortcuts() {
    let global = [];
    try {
      const order = ['toggle-play', 'next-track', 'prev-track', 'open-popup'];
      global = (await chrome.commands.getAll())
        .filter((c) => c.shortcut)
        .sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
        .map((c) => ({
          label: (c.description || c.name)
            .replace('Следующий трек', 'Следующий')
            .replace('Предыдущий трек', 'Предыдущий')
            .replace('Открыть окно FourFour', 'Открыть FourFour'),
          keys: c.shortcut
            .replace(/Right Arrow/g, '→')
            .replace(/Left Arrow/g, '←')
            .replace(/Up Arrow/g, '↑')
            .replace(/Down Arrow/g, '↓')
            .replace(/\+/g, ' + ')
        }));
    } catch {
      global = [];
    }

    const local = [
      { label: 'Играть / пауза', keys: 'Space' },
      { label: 'Поиск по библиотеке', keys: '/' },
      { label: 'Сменить тему', keys: 'T' },
      { label: 'Лайк текущему треку', keys: 'L' },
      { label: 'Эта справка', keys: '?' }
    ];

    const row = (k) =>
      `<div class="kbd-row"><span class="kbd-desc">${escapeHtml(k.label)}</span>` +
      `<span class="kbd-key">${escapeHtml(k.keys)}</span></div>`;

    const body =
      `<div class="kbd-title">Внутри окна плеера</div>` +
      `<div class="kbd-list">${local.map(row).join('')}</div>` +
      (global.length
        ? `<div class="kbd-title">В любом окне Chrome</div>` +
          `<div class="kbd-list">${global.map(row).join('')}</div>` +
          `<div class="kbd-hint">Переназначить можно в chrome://extensions/shortcuts</div>`
        : '');

    await this.modal.info({ title: 'Горячие клавиши', subtitle: 'Управление без мыши', body, iconName: 'keyboard' });
  }

  async showStats() {
    const stream = this.tracks.filter((t) => typeOf(t) === 'stream').length;
    const offline = this.playlists.reduce((n, p) => n + p.tracks.filter((t) => t.isOfflineSaved).length, 0);
    const totalDur = this.tracks.reduce((s, t) => s + (t.duration || 0), 0);
    let usage = 0;
    try {
      const est = await navigator.storage.estimate();
      usage = est.usage || 0;
    } catch {
      usage = 0;
    }

    const body =
      `<div class="stats-grid">` +
        `<div class="stat"><div class="stat-v">${this.tracks.length}</div><div class="stat-k">треков</div></div>` +
        `<div class="stat"><div class="stat-v">${this.playlists.length}</div><div class="stat-k">плейлистов</div></div>` +
        `<div class="stat"><div class="stat-v">${stream}</div><div class="stat-k">потоков</div></div>` +
        `<div class="stat"><div class="stat-v">${this.tracks.length - stream}</div><div class="stat-k">файлов</div></div>` +
        `<div class="stat stat-wide"><span class="stat-k">Общая длительность</span><span class="stat-v">${totalDur ? fmtTime(totalDur) : '—'}</span></div>` +
        `<div class="stat stat-wide"><span class="stat-k">Офлайн-копий</span><span class="stat-v">${offline}</span></div>` +
        `<div class="stat stat-wide"><span class="stat-k">Занято в браузере</span><span class="stat-v">${usage ? fmtBytes(usage) : '—'}</span></div>` +
      `</div>`;

    const { overlay } = this.modal._shell({
      title: 'Библиотека',
      subtitle: 'Что уже собрано',
      iconName: 'chart',
      body,
      actions:
        `<button class="btn btn-ghost" data-clear>Очистить</button>` +
        `<button class="btn btn-primary" data-done>Готово</button>`
    });

    overlay.querySelector('[data-done]').addEventListener('click', () => this.modal.close());
    overlay.querySelector('[data-clear]').addEventListener('click', async () => {
      this.modal.close();
      const ok = await this.modal.confirm({
        title: 'Очистить список?',
        text: `Будут удалены все ${this.tracks.length} перехваченных треков. Плейлисты останутся.`,
        confirmText: 'Удалить всё',
        danger: true,
        iconName: 'trash'
      });
      if (!ok) return;
      const backup = this.tracks.map((t) => ({ ...t }));
      await storage.clearTracks();
      this.tracks = [];
      this.render();
      this.toast.show('Список очищен', {
        tone: 'danger',
        action: 'Отменить',
        onAction: async () => {
          await storage.setTracks(backup);
          await this.load();
          this.render();
        }
      });
    });
  }

  /* ─── события ───────────────────────────────────────── */
  bind() {
    $('#tab-captured').addEventListener('click', () => this.switchView('library'));
    $('#tab-playlists').addEventListener('click', () => this.switchView('playlists'));
    $('#tab-history').addEventListener('click', () => this.switchView('history'));
    $('#btn-clear-hist').addEventListener('click', () => this.clearHistory());

    $('#search').addEventListener(
      'input',
      debounce((e) => {
        this.query = e.target.value;
        this.renderList();
      }, 120)
    );

    $('#sort').addEventListener('change', (e) => {
      this.sort = e.target.value;
      this.renderList();
    });

    $$('.chip[data-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.filter = this.filter === chip.dataset.filter ? 'all' : chip.dataset.filter;
        this.render();
      });
    });

    $('#btn-select').addEventListener('click', () => this.toggleSelectMode());

    $('#list').addEventListener('click', (e) => {
      const row = e.target.closest('.track');
      if (!row) return;
      const id = row.dataset.id;
      if (this.selectMode) {
        this.toggleSelect(id);
        return;
      }
      const act = e.target.closest('[data-act]');
      if (act) {
        const a = act.dataset.act;
        if (a === 'download') this.download(id);
        else if (a === 'add') this.addToPlaylist([id]);
        else if (a === 'menu') this.rowMenu(id, act);
        return;
      }
      this.playById(id);
    });

    $('#btn-theme').addEventListener('click', () => this.cycleTheme());
    $('#btn-stats').addEventListener('click', () => this.showStats());
    $('#btn-keys')?.addEventListener('click', () => this.showShortcuts());
    $('#btn-import').addEventListener('click', () => $('#file-input').click());
    $('#file-input').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) this.importFile(file);
      e.target.value = '';
    });

    $('#btn-export').addEventListener('click', (e) => this.exportMenu(e.currentTarget));
    $('#btn-new-pl').addEventListener('click', () => this.createPlaylist());
    $('#btn-rename-pl').addEventListener('click', () => this.renamePlaylist());
    $('#btn-play-pl').addEventListener('click', () => {
      const p = this.playlist;
      if (!p || !p.tracks.length) return;
      this.playQueue(p.tracks, 0);
    });
    $('#btn-del-pl').addEventListener('click', () => this.deletePlaylist());

    $('#btn-play').addEventListener('click', () => this.togglePlay());
    $('#btn-next').addEventListener('click', () => toEngine('NEXT_TRACK'));
    $('#btn-prev').addEventListener('click', () => toEngine('PREV_TRACK'));
    $('#btn-shuffle').addEventListener('click', async () => {
      this.shuffle = !this.shuffle;
      await toEngine('SET_SHUFFLE', { shuffle: this.shuffle });
      this.renderPlayer();
      this.toast.show(this.shuffle ? 'Перемешивание включено' : 'Перемешивание выключено', {
        iconName: 'shuffle'
      });
    });
    $('#btn-repeat').addEventListener('click', async () => {
      const order = ['off', 'all', 'one'];
      this.repeat = order[(order.indexOf(this.repeat) + 1) % 3];
      await toEngine('SET_REPEAT', { repeat: this.repeat });
      this.renderPlayer();
      this.toast.show(
        this.repeat === 'off' ? 'Повтор выключен' : this.repeat === 'all' ? 'Повтор всех треков' : 'Повтор одного трека',
        { iconName: this.repeat === 'one' ? 'repeatOne' : 'repeat' }
      );
    });
    $('#btn-speed').addEventListener('click', async () => {
      const idx = SPEEDS.indexOf(this.speed);
      this.speed = SPEEDS[(idx + 1) % SPEEDS.length];
      await toEngine('SET_SPEED', { speed: this.speed });
      this.renderPlayer();
      this.toast.show(`Скорость: ${this.speed}×`, { iconName: 'clock' });
    });
    $('#btn-sleep').addEventListener('click', (e) => this.sleepMenu(e.currentTarget));
    $('#btn-like').addEventListener('click', () => this.toggleLike());

    $('#btn-vol').addEventListener('click', (e) => {
      e.stopPropagation();
      $('#vol-pop').classList.toggle('open');
    });
    $('#volume').addEventListener('input', (e) => {
      const v = Number(e.target.value) / 100;
      this.volume = v;
      this.updateVolumeUi();
      toEngine('SET_VOLUME', { volume: v });
    });
    $('#volume').addEventListener('change', () => this.setPref('ff_volume', this.volume));

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.vol-wrap')) $('#vol-pop').classList.remove('open');
    });

    const seek = $('#seek');
    seek.addEventListener('input', (e) => {
      this.seeking = true;
      this.paintSeek(Number(e.target.value) / 1000);
      const preview = this.duration ? (Number(e.target.value) / 1000) * this.duration : 0;
      $('#t-cur').textContent = fmtTime(preview);
    });
    seek.addEventListener('change', async (e) => {
      const pct = Number(e.target.value) / 10;
      await toEngine('SEEK', { percent: pct });
      this.seeking = false;
    });

    $('#sel-cancel').addEventListener('click', () => this.toggleSelectMode(false));
    $('#sel-delete').addEventListener('click', () => this.removeTracks([...this.selected]));
    $('#sel-download').addEventListener('click', () => this.downloadMany([...this.selected]));
    $('#sel-add').addEventListener('click', () => this.addToPlaylist([...this.selected]));

    $('#dock-cancel').addEventListener('click', () => this.hideDock());

    document.addEventListener('keydown', (e) => this.onKey(e));

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.captured_tracks || changes.user_playlists) {
        this.load().then(() => this.render());
      }
    });
  }

  onKey(e) {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);

    if (e.key === 'Escape') {
      if (this.menu.node) return this.menu.close();
      if (this.modal.current) return this.modal.close();
      if (this.selectMode) return this.toggleSelectMode(false);
      if (this.query) {
        this.query = '';
        $('#search').value = '';
        return this.renderList();
      }
      return;
    }

    if (typing) return;

    if (e.key === ' ') {
      e.preventDefault();
      this.togglePlay();
    } else if (e.key === '/') {
      e.preventDefault();
      $('#search').focus();
    } else if (e.key === 't' || e.key === 'T') {
      this.cycleTheme();
    } else if (e.key === '?') {
      e.preventDefault();
      this.showShortcuts();
    } else if (e.key === 'l' || e.key === 'L') {
      this.toggleLike();
    } else if (e.key === 'ArrowRight' && e.altKey) {
      toEngine('NEXT_TRACK');
    } else if (e.key === 'ArrowLeft' && e.altKey) {
      toEngine('PREV_TRACK');
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.selectMode && this.selected.size) {
      this.removeTracks([...this.selected]);
    }
  }

  switchView(view) {
    this.view = view;
    this.selected.clear();
    this.render();
  }

  toggleSelectMode(force) {
    this.selectMode = force == null ? !this.selectMode : Boolean(force);
    if (!this.selectMode) this.selected.clear();
    this.renderList();
    this.renderSelbar();
  }

  toggleSelect(id) {
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
    const row = $(`.track[data-id="${CSS.escape(id)}"]`, $('#list'));
    if (row) row.classList.toggle('selected', this.selected.has(id));
    this.renderSelbar();
  }

  async createPlaylist() {
    const name = await this.modal.prompt({
      title: 'Новый плейлист',
      subtitle: 'Например: «В машину» или «Учёба»',
      label: 'Название',
      placeholder: 'Мой плейлист',
      confirmText: 'Создать',
      iconName: 'folderPlus'
    });
    if (!name) return;
    const p = await storage.createPlaylist(name);
    await this.load();
    this.playlistId = p.id;
    this.render();
    this.toast.show(`Плейлист «${name}» создан`, { iconName: 'folderPlus' });
  }

  async renamePlaylist() {
    const p = this.playlist;
    if (!p) return;
    const name = await this.modal.prompt({
      title: 'Переименовать',
      label: 'Новое название',
      value: p.name,
      iconName: 'pencil'
    });
    if (!name) return;
    p.name = name;
    await storage.savePlaylists(this.playlists);
    await this.load();
    this.render();
  }

  async deletePlaylist() {
    const p = this.playlist;
    if (!p || p.id === 'favorites') return;
    const ok = await this.modal.confirm({
      title: `Удалить «${p.name}»?`,
      text: 'Треки останутся в «Перехвачено», удалится только плейлист.',
      confirmText: 'Удалить',
      danger: true,
      iconName: 'trash'
    });
    if (!ok) return;
    await storage.deletePlaylist(p.id);
    await this.load();
    this.playlistId = this.playlists[0] ? this.playlists[0].id : 'favorites';
    this.render();
    this.toast.show('Плейлист удалён', { tone: 'danger' });
  }

  async toggleLike() {
    if (!this.currentTrack) return;
    let fav = this.playlists.find((p) => p.id === 'favorites');
    if (!fav) {
      await storage.getPlaylists();
      await this.load();
      fav = this.playlists.find((p) => p.id === 'favorites');
    }
    if (!fav) return;
    const exists = fav.tracks.some((t) => t.id === this.currentTrack.id);
    if (exists) {
      await storage.removeTrackFromPlaylist('favorites', this.currentTrack.id);
      this.toast.show('Убрано из избранного', { iconName: 'heart' });
    } else {
      await storage.addTrackToPlaylist('favorites', { ...this.currentTrack }, null, true);
      this.toast.show('В избранном', { iconName: 'heart' });
    }
    await this.load();
    this.render();
  }

  async clearHistory() {
    const ok = await this.modal.confirm({
      title: 'Очистить историю?',
      text: 'Записи о прослушиваниях будут удалены. Треки и плейлисты останутся на месте.',
      confirmText: 'Очистить',
      danger: true,
      iconName: 'trash'
    });
    if (!ok) return;
    await storage.clearHistory();
    this.history = [];
    this.render();
    this.toast.show('История очищена', { iconName: 'trash' });
  }

  sleepMenu(anchor) {
    const mk = (min, label) => ({
      icon: 'sleep',
      label,
      onClick: async () => {
        await toEngine('SET_SLEEP', { minutes: min });
        this.sleepUntil = min ? Date.now() + min * 60000 : 0;
        this.renderPlayer();
        this.toast.show(min ? `Сон через ${min} мин` : 'Таймер сна выключен', { iconName: 'sleep' });
      }
    });
    const items = [mk(15, '15 минут'), mk(30, '30 минут'), mk(45, '45 минут'), mk(60, '1 час')];
    if (this.sleepUntil > Date.now()) items.push({ sep: true }, mk(0, 'Выключить таймер'));
    this.menu.openFor(anchor, items);
  }
}

const app = new PopupController();
app.init().catch((err) => {
  console.error('[FourFour popup]', err);
  const host = document.getElementById('toasts');
  if (host) host.innerHTML = `<div class="toast toast-danger toast-in"><div class="toast-text">Ошибка запуска: ${escapeHtml(String(err.message || err))}</div></div>`;
});
