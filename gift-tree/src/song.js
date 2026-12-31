// The background song: an ordinary audio file that repeats.
export class Song {
  constructor(src) {
    this.on = true;       // what the visitor wants
    this.started = false; // true once a tap (or the browser) allowed sound
    this.audio = new Audio(src);
    this.audio.loop = true;
    this.audio.preload = 'auto';
    // Quiet while the visitor is in another app, back when they return
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.audio.pause();
      else if (this.started && this.on) this.audio.play().catch(() => {});
    });
  }

  async play() {
    await this.audio.play();
    this.started = true;
  }

  toggle() {
    this.on = !this.on;
    if (this.on) this.play().catch(() => {}); else this.audio.pause();
    return this.on;
  }
}
