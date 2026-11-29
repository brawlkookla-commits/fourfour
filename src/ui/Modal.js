import { icon } from './icons.js';
import { escapeHtml } from './dom.js';

/** Диалоги внутри popup: prompt / confirm / выбор из списка. */
export class Modal {
  constructor(host) {
    this.host = host;
    this.current = null;
  }

  _shell({ title, subtitle, body, actions, iconName }) {
    this.close();
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML =
      `<div class="modal" role="dialog" aria-modal="true">` +
        `<div class="modal-head">` +
          `<div class="modal-icon">${icon(iconName || 'sparkles')}</div>` +
          `<div><div class="modal-title">${escapeHtml(title)}</div>` +
          (subtitle ? `<div class="modal-sub">${escapeHtml(subtitle)}</div>` : '') +
          `</div>` +
          `<button class="icon-btn modal-x" data-close>${icon('close')}</button>` +
        `</div>` +
        `<div class="modal-body">${body}</div>` +
        `<div class="modal-actions">${actions}</div>` +
      `</div>`;

    const finish = (value) => {
      overlay.classList.add('closing');
      setTimeout(() => overlay.remove(), 160);
      if (this.current && this.current.overlay === overlay) this.current = null;
      return value;
    };

    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) finish(null);
    });
    overlay.querySelector('[data-close]').addEventListener('click', () => finish(null));

    this.host.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('open'));
    this.current = { overlay, finish };
    return { overlay, finish };
  }

  close() {
    if (this.current) {
      this.current.overlay.remove();
      this.current = null;
    }
  }

  info({ title, subtitle, body, iconName = 'sparkles', okText = 'Понятно' }) {
    const { overlay, finish } = this._shell({
      title,
      subtitle,
      iconName,
      body,
      actions: `<button class="btn btn-primary btn-block" data-ok>${escapeHtml(okText)}</button>`
    });
    return new Promise((resolve) => {
      overlay.querySelector('[data-ok]').addEventListener('click', () => resolve(finish(true)));
    });
  }

  prompt({ title, subtitle, label, value = '', placeholder = '', confirmText = 'Сохранить', iconName = 'pencil' }) {
    return new Promise((resolve) => {
      const { overlay, finish } = this._shell({
        title,
        subtitle,
        iconName,
        body:
          `<label class="field-label">${escapeHtml(label || '')}</label>` +
          `<input class="field-input" id="modal-input" type="text" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" maxlength="120">`,
        actions:
          `<button class="btn btn-ghost" data-cancel>Отмена</button>` +
          `<button class="btn btn-primary" data-ok>${escapeHtml(confirmText)}</button>`
      });

      const input = overlay.querySelector('#modal-input');
      const ok = () => {
        const v = input.value.trim();
        if (!v) {
          input.classList.add('shake');
          setTimeout(() => input.classList.remove('shake'), 400);
          return;
        }
        resolve(finish(v));
      };

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') ok();
        if (e.key === 'Escape') resolve(finish(null));
      });
      overlay.querySelector('[data-ok]').addEventListener('click', ok);
      overlay.querySelector('[data-cancel]').addEventListener('click', () => resolve(finish(null)));
      setTimeout(() => {
        input.focus();
        input.select();
      }, 60);
    });
  }

  confirm({ title, subtitle, text, confirmText = 'Подтвердить', danger = false, iconName = 'trash' }) {
    return new Promise((resolve) => {
      const { overlay, finish } = this._shell({
        title,
        subtitle,
        iconName,
        body: `<p class="modal-text">${escapeHtml(text || '')}</p>`,
        actions:
          `<button class="btn btn-ghost" data-cancel>Отмена</button>` +
          `<button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${escapeHtml(confirmText)}</button>`
      });

      overlay.querySelector('[data-ok]').addEventListener('click', () => resolve(finish(true)));
      overlay.querySelector('[data-cancel]').addEventListener('click', () => resolve(finish(false)));
    });
  }

  pick({ title, subtitle, items, emptyText = 'Пока пусто', iconName = 'folderPlus' }) {
    return new Promise((resolve) => {
      const rows = items.length
        ? items
            .map(
              (it) =>
                `<button class="pick-row" data-id="${escapeHtml(it.id)}">` +
                  `<span class="pick-dot" style="--c:${it.color || 'var(--accent)'}"></span>` +
                  `<span class="pick-name">${escapeHtml(it.name)}</span>` +
                  `<span class="pick-count">${it.count}</span>` +
                  `${icon('chevronRight', 'ic pick-arrow')}` +
                `</button>`
            )
            .join('')
        : `<div class="pick-empty">${escapeHtml(emptyText)}</div>`;

      const { overlay, finish } = this._shell({
        title,
        subtitle,
        iconName,
        body: `<div class="pick-list">${rows}</div>`,
        actions: `<button class="btn btn-ghost btn-block" data-cancel>Отмена</button>`
      });

      overlay.querySelectorAll('.pick-row').forEach((row) => {
        row.addEventListener('click', () => resolve(finish(row.dataset.id)));
      });
      overlay.querySelector('[data-cancel]').addEventListener('click', () => resolve(finish(null)));
    });
  }
}
