import type * as THREE from 'three';
import type { Vehicle } from './fleet';

/** Notes of each horn, Hz. Cars have one of several pairs. */
const CARS = [[400, 500], [435, 545], [350, 440], [415, 520]];
const NOTES: Record<string, number[] | undefined> = { moto: [540], camion: [185, 233, 294], colectivo: [220, 277, 330], ambulancia: [370, 466], patrullero: [400, 503], autobomba: [185, 233, 277] };
const notes = (v: Vehicle) => NOTES[v.kind] ?? CARS[v.id % CARS.length];

/** Rest after which a bell rings again while the key is held, s. */
const RING = 0.45;

interface Voice { at: PannerNode | GainNode; gain: GainNode; stop: (t: number) => void; until: number; v: Vehicle }

/** Horns and bells, made of plain oscillators: no sound file. Silent until `start`, which needs a click. */
export class Horns {
  private ctx: BaseAudioContext | null = null;
  private out: AudioNode | null = null;
  private voices: Voice[] = [];
  private mine: Voice | null = null;
  private rang = -1;

  start(ctx: BaseAudioContext | null = typeof AudioContext === 'undefined' ? null : new AudioContext()): void {
    if (this.ctx || !ctx) return;
    this.ctx = ctx;
    // Several horns at once never clip.
    const limit = ctx.createDynamicsCompressor(), master = ctx.createGain();
    master.gain.value = 0.7;
    limit.connect(master).connect(ctx.destination);
    this.out = limit;
  }

  /** For the other sounds of the street, once it has started. */
  get output(): { ctx: BaseAudioContext; out: AudioNode } | null { return this.ctx && this.out ? { ctx: this.ctx, out: this.out } : null; }

  private voice(v: Vehicle, mine: boolean): Voice {
    const ctx = this.ctx!, t = ctx.currentTime, gain = ctx.createGain(), bell = v.kind === 'bici';
    let at: PannerNode | GainNode;
    if (mine) at = ctx.createGain();
    else {
      at = new PannerNode(ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 9, rolloffFactor: 1.1, maxDistance: 200 });
      this.move(at as PannerNode, v);
    }
    gain.connect(at).connect(this.out!);
    const oscs: OscillatorNode[] = [];
    if (bell) {
      [2150, 3420, 5630].forEach((f, k) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f;
        for (const d of [0, 0.13]) { g.gain.setValueAtTime(0.16 / (k + 1), t + d); g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.125 + (d ? 0.4 : 0)); }
        o.connect(g).connect(gain);
        oscs.push(o);
      });
      gain.gain.value = 1;
    } else {
      // A membrane and its trumpet: rich in harmonics, loudest near 2 kHz, little bass.
      const big = v.spec.mass > 5000, low = ctx.createBiquadFilter(), peak = ctx.createBiquadFilter(), high = ctx.createBiquadFilter(), list = notes(v);
      low.type = 'lowpass';
      low.frequency.value = big ? 2400 : 4200;
      peak.type = 'peaking';
      peak.frequency.value = big ? 900 : 2100;
      peak.gain.value = 9;
      high.type = 'highpass';
      high.frequency.value = big ? 130 : 300;
      for (const f of list) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * 0.97, t);
        o.frequency.linearRampToValueAtTime(f, t + 0.04);
        g.gain.value = 0.16 / list.length;
        o.connect(g).connect(low);
        oscs.push(o);
      }
      low.connect(peak).connect(high).connect(gain);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(1, t + 0.02);
    }
    for (const o of oscs) o.start(t);
    const voice: Voice = {
      at, gain, v, until: Infinity,
      stop: (e) => {
        voice.until = e;
        if (!bell) { gain.gain.setValueAtTime(1, e); gain.gain.linearRampToValueAtTime(0, e + 0.05); }
        for (const o of oscs) o.stop(e + 0.08);
      },
    };
    this.voices.push(voice);
    return voice;
  }

  /** A driver's horn, for so many seconds. */
  blow(v: Vehicle, seconds: number): void {
    if (!this.ctx || this.voices.length > 5) return;
    this.voice(v, false).stop(this.ctx.currentTime + (v.kind === 'bici' ? 0.6 : seconds));
  }

  /** The horn under the player's hand: sounds as long as this is called with a vehicle. */
  hold(v: Vehicle | null): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (v?.kind === 'bici') {
      if (t - this.rang > RING) { this.rang = t; this.voice(v, true).stop(t + 0.6); }
      return;
    }
    if (this.mine && this.mine.v !== v) {
      // Even a quick tap is heard.
      this.mine.stop(t + 0.1);
      this.mine = null;
    }
    if (v && !this.mine) this.mine = this.voice(v, true);
  }

  private move(p: PannerNode, v: Vehicle): void {
    p.positionX.value = v.x;
    p.positionY.value = 0.7;
    p.positionZ.value = v.z;
  }

  /** Once per frame: the ears are at the camera. */
  update(camera: THREE.Camera): void {
    if (!this.ctx) return;
    const l = this.ctx.listener, e = camera.matrixWorld.elements, t = this.ctx.currentTime;
    // Firefox has the older calls only.
    if (l.positionX) {
      [l.positionX.value, l.positionY.value, l.positionZ.value] = [e[12], e[13], e[14]];
      [l.forwardX.value, l.forwardY.value, l.forwardZ.value] = [-e[8], -e[9], -e[10]];
      [l.upX.value, l.upY.value, l.upZ.value] = [e[4], e[5], e[6]];
    } else {
      l.setPosition(e[12], e[13], e[14]);
      l.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
    }
    this.voices = this.voices.filter((o) => {
      if (o.until + 0.1 < t) { o.at.disconnect(); return false; }
      if (o.at instanceof PannerNode) this.move(o.at, o.v);
      return true;
    });
  }
}
