export class AudioVisualizer {
  constructor(canvasElement) {
    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext('2d');
    this.animationId = null;
    this.isPlaying = false;
    this.barCount = 34;
    this.phase = 0;
  }

  setPlaying(playing) {
    if (this.isPlaying === playing) return;
    this.isPlaying = playing;
    if (this.isPlaying) {
      this._startLoop();
    } else {
      this._drawIdle();
    }
  }

  _startLoop() {
    if (this.animationId) cancelAnimationFrame(this.animationId);

    const render = () => {
      this._drawFrame();
      if (this.isPlaying) {
        this.animationId = requestAnimationFrame(render);
      } else {
        this._drawIdle();
      }
    };

    this.animationId = requestAnimationFrame(render);
  }

  _drawFrame() {
    const { width, height } = this.canvas;
    this.ctx.clearRect(0, 0, width, height);

    this.phase += 0.16;
    const gap = 3;
    const barWidth = (width - gap * (this.barCount - 1)) / this.barCount;

    for (let i = 0; i < this.barCount; i++) {
      const wave1 = Math.sin(this.phase + i * 0.35);
      const wave2 = Math.cos(this.phase * 1.8 - i * 0.25);
      const centerBoost = 1 - Math.abs(i - this.barCount / 2) / (this.barCount / 1.4);
      const value = Math.max(0.14, ((wave1 + wave2 + 2) / 4) * centerBoost);

      const barHeight = Math.max(3, value * (height - 4));
      const x = i * (barWidth + gap);
      const y = height - barHeight;

      const gradient = this.ctx.createLinearGradient(0, y, 0, height);
      gradient.addColorStop(0, '#f4f7fb');
      gradient.addColorStop(0.5, '#60a5fa');
      gradient.addColorStop(1, '#1d4ed8');

      this.ctx.fillStyle = gradient;
      this.ctx.beginPath();
      this.ctx.roundRect(x, y, barWidth, barHeight, 2);
      this.ctx.fill();
    }
  }

  _drawIdle() {
    const { width, height } = this.canvas;
    this.ctx.clearRect(0, 0, width, height);
    const gap = 3;
    const barWidth = (width - gap * (this.barCount - 1)) / this.barCount;

    this.ctx.fillStyle = '#253147';
    for (let i = 0; i < this.barCount; i++) {
      const x = i * (barWidth + gap);
      this.ctx.fillRect(x, height - 3, barWidth, 3);
    }
  }
}