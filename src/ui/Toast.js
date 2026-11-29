import { icon } from './icons.js';

/** Всплывающие уведомления с необязательным действием (например, «Отменить»). */
export class Toast {
  constructor(host) {
    this.host = host;
  }

  show(message, options = {}) {
    const { action, onAction, tone = 'default', timeout = 3200, iconName } = options;
    const node = document.createElement('div');
    node.className = 'toast toast-' + tone;
    node.innerHTML =
      `<div class="toast-icon">${icon(iconName || (tone === 'danger' ? 'trash' : 'check'))}</div>` +
      `<div class="toast-text">${message}</div>` +
      (action ? `<button class="toast-action">${action}</button>` : '');

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      node.classList.add('toast-out');
      setTimeout(() => node.remove(), 220);
    };

    if (action) {
      node.querySelector('.toast-action').addEventListener('click', () => {
        close();
        onAction && onAction();
      });
    }

    this.host.appendChild(node);
    requestAnimationFrame(() => node.classList.add('toast-in'));
    const timer = setTimeout(close, timeout);
    node.addEventListener('mouseenter', () => clearTimeout(timer));
    node.addEventListener('mouseleave', () => setTimeout(close, 900));

    while (this.host.children.length > 3) this.host.firstElementChild.remove();
    return close;
  }
}
