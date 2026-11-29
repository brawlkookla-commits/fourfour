/**
 * Живой эквалайзер в карточке плеера.
 * Рисует плавные столбики, читая цвета темы из CSS-переменных.
 */
export class AudioVisualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.isPlaying = false;
    this.phase = 0;
    this.rafId = null;
    this.heights = [];
    this.barCount = 44;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
    this.barCount = Math.max(24, Math.min(56, Math.floor(w / 7)));
    this.heights = new Array(this.barCount).fill(0.12);
    if (!this.isPlaying) this.drawIdle();
    else this.drawFrame();
  }

  setPlaying(playing) {
    if (this.isPlaying === playing) return;
    this.isPlaying = playing;
    if (playing) this.start();
    else {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
      this.drawIdle();
    }
  }

  start() {
    if (!this.isPlaying) {
      this.drawIdle();
      return;
    }
    if (this.rafId) return;
    const loop = () => {
      this.drawFrame();
      this.rafId = this.isPlaying ? requestAnimationFrame(loop) : null;
    };
    this.rafId = requestAnimationFrame(loop);
  }

  _colors() {
    const cs = getComputedStyle(this.canvas);
    return {
      a: cs.getPropertyValue('--viz-a').trim() || '#38bdf8',
      b: cs.getPropertyValue('--viz-b').trim() || '#a78bfa',
      idle: cs.getPropertyValue('--viz-idle').trim() || 'rgba(148,163,184,.25)'
    };
  }

  drawFrame() {
    const { ctx, w, h } = this;
    if (!w) return;
    ctx.clearRect(0, 0, w, h);
    this.phase += 0.09;
    const { a, b, idle } = this._colors();
    const gap = 3;
    const bw = Math.max(2, (w - gap * (this.barCount - 1)) / this.barCount);

    for (let i = 0; i < this.barCount; i++) {
      const wave1 = Math.sin(this.phase + i * 0.32);
      const wave2 = Math.cos(this.phase * 1.7 - i * 0.21);
      const wave3 = Math.sin(this.phase * 0.6 + i * 0.9) * 0.35;
      const centerBoost = 1 - Math.abs(i - this.barCount / 2) / (this.barCount * 0.9);
      const target = Math.max(0.1, ((wave1 + wave2 + wave3 + 2.35) / 4.7) * (0.45 + centerBoost * 0.75));
      this.heights[i] += (target - this.heights[i]) * 0.22;

      const bh = Math.max(2.5, this.heights[i] * (h - 6));
      const x = i * (bw + gap);
      const y = h - bh;

      const grad = ctx.createLinearGradient(0, y, 0, h);
      grad.addColorStop(0, a);
      grad.addColorStop(1, b);
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.55 + centerBoost * 0.45;
      ctx.beginPath();
      ctx.roundRect(x, y, bw, bh, Math.min(3, bw / 2));
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = idle;
    ctx.fillRect(0, h - 1, w, 1);
  }

  drawIdle() {
    const { ctx, w, h } = this;
    if (!w) return;
    ctx.clearRect(0, 0, w, h);
    const { a, b } = this._colors();
    const gap = 3;
    const bw = Math.max(2, (w - gap * (this.barCount - 1)) / this.barCount);
    const n = this.barCount;

    ctx.save();
    ctx.globalAlpha = 0.6;
    for (let i = 0; i < n; i++) {
      const envelope = Math.sin((i / (n - 1)) * Math.PI);
      const wobble = 0.55 + 0.45 * Math.abs(Math.sin(i * 0.55));
      const bh = Math.max(3, Math.min(h - 8, (0.14 + 0.26 * envelope * wobble) * h));
      const x = i * (bw + gap);
      const y = h - bh;
      const grad = ctx.createLinearGradient(0, y, 0, h);
      grad.addColorStop(0, a);
      grad.addColorStop(1, b);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, bw, bh, Math.min(3, bw / 2));
      ctx.fill();
    }
    ctx.restore();
  }
}
