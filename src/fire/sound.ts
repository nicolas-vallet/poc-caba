import type { Vehicle } from '../vehicles/fleet';
import type { Jet } from './brigade';
import type { Fires } from './fires';

interface Out { ctx: BaseAudioContext; out: AudioNode }
interface Loop { gain: GainNode; at: PannerNode }

/** The roar of fires, water, sirens and things that burst, all computed: no recording. */
export class FireSound {
  private o: Out | null = null;
  private noise: AudioBuffer | null = null;
  private roar: Loop | null = null;
  private hiss: Loop | null = null;
  private sirens = new Map<Vehicle, Loop & { osc: OscillatorNode; lfo: OscillatorNode }>();

  private start(o: Out): void {
    this.o = o;
    const { ctx } = o, n = ctx.sampleRate * 3, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noise = b;
    this.roar = this.loop('lowpass', 260, 14);
    this.hiss = this.loop('bandpass', 3800, 7);
  }

  private pan(ref: number): PannerNode {
    return new PannerNode(this.o!.ctx, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: ref, rolloffFactor: 1.2, maxDistance: 300 });
  }

  private loop(type: BiquadFilterType, hz: number, ref: number): Loop {
    const { ctx, out } = this.o!, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gain = ctx.createGain(), at = this.pan(ref);
    s.buffer = this.noise;
    s.loop = true;
    f.type = type;
    f.frequency.value = hz;
    gain.gain.value = 0;
    s.connect(f).connect(gain).connect(at).connect(out);
    s.start();
    return { gain, at };
  }

  /** A short noise: crack of wood, tyre, window. */
  bang(x: number, y: number, z: number, what: 'crack' | 'tyre' | 'glass' | 'gas' | 'fuel'): void {
    if (!this.o) return;
    const { ctx, out } = this.o, t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), at = this.pan(what === 'crack' ? 4 : 14);
    const [hz, type, loud, long] = ({ crack: [1500 + Math.random() * 2500, 'bandpass', 0.25 + Math.random() * 0.5, 0.03], tyre: [420, 'lowpass', 1.6, 0.35], glass: [5200, 'highpass', 0.5, 0.5], gas: [900, 'bandpass', 1.1, 5.5], fuel: [180, 'lowpass', 2, 0.9] } as const)[what];
    s.buffer = this.noise;
    f.type = type;
    f.frequency.value = hz;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + (what === 'fuel' ? 0.12 : 0.004));
    g.gain.exponentialRampToValueAtTime(0.001, t + long);
    this.put(at, x, y, z);
    s.connect(f).connect(g).connect(at).connect(out);
    s.start(t, Math.random() * 2);
    s.stop(t + long + 0.05);
    s.onended = () => at.disconnect();
  }

  private put(p: PannerNode, x: number, y: number, z: number): void { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }

  update(dt: number, o: Out | null, fires: Fires, jets: readonly Jet[], sirens: Iterable<Vehicle>, x: number, z: number): void {
    if (!this.o) { if (o && (fires.list.length || [...sirens].length)) this.start(o); else return; }
    const near = <T extends { x: number; z: number }>(l: readonly T[], k: (o: T) => number) => l.reduce<T | null>((b, s) => (!b || k(s) / (6 + Math.hypot(s.x - x, s.z - z)) > k(b) / (6 + Math.hypot(b.x - x, b.z - z)) ? s : b), null);
    const s = near(fires.sources, (q) => q.power), ease = Math.min(1, dt * 4), to = (l: Loop, v: number) => { l.gain.gain.value += (v - l.gain.gain.value) * ease; };
    to(this.roar!, s ? Math.min(2.2, 0.25 + Math.sqrt(fires.power / 1000) * 0.5) : 0);
    if (s) {
      this.put(this.roar!.at, s.x, s.y + 1, s.z);
      if (Math.random() < dt * Math.min(16, 3 + Math.sqrt(s.power / 100)) && Math.hypot(s.x - x, s.z - z) < 50) this.bang(s.x, s.y, s.z, 'crack');
    }
    const j = near(jets, () => 1);
    to(this.hiss!, j ? 0.35 : 0);
    if (j) this.put(this.hiss!.at, j.x, j.y, j.z);
    const on = new Set([...sirens].filter((v) => Math.hypot(v.x - x, v.z - z) < 240));
    for (const [v, l] of this.sirens) if (!on.has(v)) { const t = this.o!.ctx.currentTime; l.gain.gain.linearRampToValueAtTime(0, t + 0.3); l.osc.stop(t + 0.4); l.lfo.stop(t + 0.4); l.osc.onended = () => l.at.disconnect(); this.sirens.delete(v); }
    for (const v of on) {
      let l = this.sirens.get(v);
      if (!l && this.sirens.size < 3) {
        const { ctx, out } = this.o!, osc = ctx.createOscillator(), lfo = ctx.createOscillator(), deep = ctx.createGain(), soft = ctx.createBiquadFilter(), gain = ctx.createGain(), at = this.pan(11), slow = v.kind === 'autobomba';
        // A slow wail for the fire engines, a quicker one for the ambulances
        osc.type = 'sawtooth';
        osc.frequency.value = slow ? 820 : 980;
        lfo.frequency.value = slow ? 0.24 : 0.55;
        deep.gain.value = slow ? 360 : 330;
        soft.type = 'lowpass';
        soft.frequency.value = 2100;
        gain.gain.value = 0;
        gain.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 0.4);
        lfo.connect(deep).connect(osc.frequency);
        osc.connect(soft).connect(gain).connect(at).connect(out);
        osc.start();
        lfo.start();
        l = { osc, lfo, gain, at };
        this.sirens.set(v, l);
      }
      if (l) this.put(l.at, v.x, 2.6, v.z);
    }
  }
}
