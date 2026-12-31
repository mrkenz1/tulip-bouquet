// A tiny music box. "Jingle Bells" (1857, public domain), one line per gift.
const G4 = 67, A4 = 69, C5 = 72, D5 = 74, E5 = 76, F5 = 77, G5 = 79;
const chorus = [
  [[E5, 1], [E5, 1], [E5, 2], [E5, 1], [E5, 1], [E5, 2], [E5, 1], [G5, 1], [C5, 1.5], [D5, 0.5], [E5, 4]],
  [[F5, 1], [F5, 1], [F5, 1.5], [F5, 0.5], [F5, 1], [E5, 1], [E5, 1], [E5, 0.5], [E5, 0.5], [E5, 1], [D5, 1], [D5, 1], [E5, 1], [D5, 2], [G5, 2]],
  [[F5, 1], [F5, 1], [F5, 1.5], [F5, 0.5], [F5, 1], [E5, 1], [E5, 1], [E5, 0.5], [E5, 0.5], [G5, 1], [G5, 1], [F5, 1], [D5, 1], [C5, 4]],
];
const LINES = [
  [[G4, 1], [E5, 1], [D5, 1], [C5, 1], [G4, 3], [G4, 0.5], [G4, 0.5], [G4, 1], [E5, 1], [D5, 1], [C5, 1], [A4, 4]],
  chorus[0], chorus[1], chorus[0], chorus[2],
];
const SONG = [...chorus[0], ...chorus[1], ...chorus[0], ...chorus[2]];

export class MusicBox {
  constructor(on) { this.on = on; this.ctx = null; this.playing = []; }

  // Must be called from a tap, phones block sound otherwise.
  wake() {
    if (!this.on) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!this.ctx) {
      this.ctx = new Audio();
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.5;
      const echo = this.ctx.createDelay(1);
      const back = this.ctx.createGain();
      echo.delayTime.value = 0.27; back.gain.value = 0.26;
      this.out.connect(this.ctx.destination);
      this.out.connect(echo); echo.connect(back); back.connect(echo); back.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  note(midi, at, level = 0.3) {
    const f = 440 * 2 ** ((midi + 12 - 69) / 12);
    for (const [ratio, gain, length] of [[1, 1, 1.5], [2.0, 0.22, 0.7], [5.4, 0.10, 0.16]]) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.frequency.value = f * ratio;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(level * gain, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + length);
      o.connect(g).connect(this.out);
      o.start(at); o.stop(at + length + 0.05);
      this.playing.push(o);
      o.onended = () => { this.playing = this.playing.filter((x) => x !== o); };
    }
  }

  play(notes, beat, delay) {
    if (!this.on || !this.ctx) return;
    this.stop();
    let at = this.ctx.currentTime + delay;
    for (const [midi, beats] of notes) {
      this.note(midi, at);
      if (beats >= 3) { this.note(midi - 12, at + beat, 0.13); this.note(midi - 5, at + beat * 2, 0.10); }
      at += beats * beat;
    }
  }

  line(n, delay) { this.play(LINES[n % LINES.length], 0.25, delay); }

  song(delay) { this.play(SONG, 0.27, delay); }

  sparkle() {
    if (!this.on || !this.ctx) return;
    [C5, E5, G5].forEach((m, i) => this.note(m + 12, this.ctx.currentTime + i * 0.06, 0.09));
  }

  stop() { this.playing.forEach((o) => { try { o.stop(); } catch { /* already ended */ } }); this.playing = []; }

  toggle() { this.on = !this.on; if (this.on) this.wake(); else this.stop(); return this.on; }
}
