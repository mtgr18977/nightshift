import { SETTINGS, onSettingsChange } from '../settings/settings';
import { sfx } from './Sound';

/**
 * Som de fundo de algumas arenas, gerado na hora e em laço enquanto a partida roda:
 *  - hum (Refeitório): geladeira zumbindo, com o motor indo e voltando
 *  - vent (Dormitórios): ventilação, um sopro que cresce e diminui
 *  - crackle (Mercado Noturno): lanternas estalando por cima de um zumbido de neon
 *
 * Usa o volume dos efeitos.
 */
type Kind = 'hum' | 'vent' | 'crackle';

const BY_ARENA: Record<string, Kind> = { refeitorio: 'hum', dormitorios: 'vent', mercado: 'crackle' };

export class Ambience {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private kind: Kind | null = null;
  private nodes: AudioScheduledSourceNode[] = [];
  private timer = 0;
  private ducked = false;
  private noise: AudioBuffer | null = null;

  constructor() {
    onSettingsChange(() => this.applyVolume());
  }

  /** Toca o fundo da arena (nada, se ela não tiver um). */
  play(arenaId: string): void {
    const kind = BY_ARENA[arenaId] ?? null;
    if (kind === this.kind) return this.applyVolume();
    this.stop();
    if (!kind || !this.ensure()) return;
    this.kind = kind;
    this.build(kind);
    this.applyVolume();
  }

  duck(on: boolean): void {
    this.ducked = on;
    this.applyVolume();
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.timer = 0;
    if (this.ctx && this.bus) {
      const t = this.ctx.currentTime;
      this.bus.gain.setTargetAtTime(0, t, 0.15);
      for (const n of this.nodes) n.stop(t + 0.8);
      // Barramento novo para o próximo fundo; o antigo some sozinho.
      this.bus = null;
    }
    this.nodes = [];
    this.kind = null;
  }

  private ensure(): boolean {
    const ctx = sfx.context;
    const out = sfx.output;
    if (!ctx || !out) return false;
    this.ctx = ctx;
    if (!this.noise) {
      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(out);
    return true;
  }

  private applyVolume(): void {
    if (!this.ctx || !this.bus || !this.kind) return;
    const v = SETTINGS.sfxVolume ** 2 * (this.ducked ? 0.35 : 1);
    this.bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.5);
  }

  private osc(type: OscillatorType, hz: number): OscillatorNode {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    this.nodes.push(o);
    return o;
  }

  private lfo(hz: number, depth: number, target: AudioParam, phase = 0): void {
    const o = this.osc('sine', hz);
    const g = this.ctx!.createGain();
    g.gain.value = depth;
    o.connect(g).connect(target);
    o.start(this.ctx!.currentTime + phase / hz);
  }

  private noiseSrc(): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    this.nodes.push(s);
    return s;
  }

  private build(kind: Kind): void {
    const ctx = this.ctx!;
    const bus = this.bus!;
    const t = ctx.currentTime;
    const filter = (type: BiquadFilterType, hz: number, q = 0.7) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      return f;
    };
    if (kind === 'hum') {
      const lp = filter('lowpass', 300);
      const g = ctx.createGain();
      g.gain.value = 0.03;
      this.lfo(0.25, 0.0075, g.gain);
      lp.connect(g).connect(bus);
      const a = this.osc('sawtooth', 55);
      const ga = ctx.createGain();
      ga.gain.value = 0.6;
      a.connect(ga).connect(lp);
      const b = this.osc('square', 110);
      const gb = ctx.createGain();
      gb.gain.value = 0.3;
      b.connect(gb).connect(lp);
      a.start(t);
      b.start(t);
    } else if (kind === 'vent') {
      const bp = filter('bandpass', 500, 0.6);
      const g = ctx.createGain();
      g.gain.value = 0.06;
      this.lfo(0.12, 200, bp.frequency);
      this.lfo(0.12, 0.018, g.gain, 0.25);
      const n = this.noiseSrc();
      n.connect(bp).connect(g).connect(bus);
      n.start(t);
    } else {
      const lp = filter('lowpass', 400);
      const g = ctx.createGain();
      g.gain.value = 0.012;
      const o = this.osc('square', 120);
      o.connect(lp).connect(g).connect(bus);
      o.start(t);
      let next = t + 0.3;
      this.timer = window.setInterval(() => {
        if (!this.ctx || this.kind !== 'crackle' || !this.bus) return;
        const now = this.ctx.currentTime;
        if (next < now) next = now + 0.05;
        while (next < now + 0.2) {
          this.burst(next);
          next += 0.15 + Math.random() * 0.9;
        }
      }, 50);
    }
  }

  /** Estalos curtos de lanterna, de 1 a 4 seguidos, de um lado. */
  private burst(t: number): void {
    const ctx = this.ctx!;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    pan.connect(this.bus!);
    const n = 1 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const at = t + Math.random() * 0.08;
      const dur = 0.012 + Math.random() * 0.018;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 2500;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.04 + Math.random() * 0.06, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(f).connect(g).connect(pan);
      src.start(at, Math.random() * 1.5);
      src.stop(at + dur + 0.02);
    }
  }
}

export const ambience = new Ambience();
