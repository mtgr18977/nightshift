import { SETTINGS, onSettingsChange } from '../settings/settings';
import { sfx } from './Sound';

/**
 * Música gerada na hora, uma por fase, no estilo chip de 8 bits.
 *
 * Cada fase tem tom, escala, andamento e sequência de acordes próprios; a
 * melodia e os arpejos saem de uma semente fixa, então a mesma fase sempre
 * toca a mesma música. Um sequenciador agenda notas em semicolcheias com um
 * pouco de antecedência (padrão "lookahead" do Web Audio).
 *
 * Camadas por intensidade (o volume de cada canal muda suave):
 *  - calma (menu e contagem entre ondas): pad, baixo, arpejo baixo, chimbal
 *  - combate: entra a bateria, o baixo cresce
 *  - final (última onda ou chefe): entra a melodia e o andamento sobe 8%
 */
export type Intensity = 'calma' | 'combate' | 'final';

interface Theme {
  /** Nota MIDI da tônica (57 = Lá 3). */
  root: number;
  scale: readonly number[];
  bpm: number;
  /** Graus da escala (0 = tônica), um acorde por compasso. */
  chords: readonly number[];
  seed: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
const HARMONIC = [0, 2, 3, 5, 7, 8, 11];

const THEMES: Record<string, Theme> = {
  vigilia: { root: 57, scale: MINOR, bpm: 120, chords: [0, 5, 2, 6], seed: 11 },
  estufa: { root: 50, scale: DORIAN, bpm: 108, chords: [0, 3, 0, 4], seed: 23 },
  fundicao: { root: 52, scale: PHRYGIAN, bpm: 132, chords: [0, 1, 0, 6], seed: 37 },
  arquivo: { root: 49, scale: HARMONIC, bpm: 96, chords: [0, 3, 4, 0], seed: 41 },
  nucleo: { root: 53, scale: MINOR, bpm: 140, chords: [0, 5, 6, 4], seed: 59 },
  // Capítulo 1: variações do tema da Vigília (mesma semente, mesma frase).
  refeitorio: { root: 57, scale: DORIAN, bpm: 112, chords: [0, 5, 2, 6], seed: 11 },
  dormitorios: { root: 55, scale: MINOR, bpm: 100, chords: [0, 5, 3, 6], seed: 11 },
  coliseu: { root: 59, scale: MINOR, bpm: 132, chords: [0, 5, 2, 6], seed: 11 },
  mercado: { root: 57, scale: HARMONIC, bpm: 124, chords: [0, 5, 2, 4], seed: 11 },
  // Chefes com tema próprio.
  carregador: { root: 50, scale: PHRYGIAN, bpm: 148, chords: [0, 1, 5, 1], seed: 73 },
};

/** Arena cujo chefe tem tema próprio (toca quando ele chega). */
const BOSS_THEMES: Record<string, string> = { mercado: 'carregador' };

/** Tema a tocar na arena: o do chefe, se ele já chegou e tiver um. */
export function themeFor(levelId: string, boss: boolean): string {
  return (boss && BOSS_THEMES[levelId]) || levelId;
}

type Channel = 'pad' | 'bass' | 'arp' | 'lead' | 'kick' | 'snare' | 'hat';

const LAYERS: Record<Intensity, Record<Channel, number>> = {
  calma: { pad: 0.55, bass: 0.55, arp: 0.3, lead: 0, kick: 0, snare: 0, hat: 0.35 },
  combate: { pad: 0.3, bass: 1, arp: 0.6, lead: 0, kick: 1, snare: 0.8, hat: 0.7 },
  final: { pad: 0.3, bass: 1, arp: 0.7, lead: 0.9, kick: 1, snare: 1, hat: 0.9 },
};

/** Gerador pseudoaleatório com semente (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** Padrões de uma fase: 4 compassos de 16 semicolcheias. */
interface Patterns {
  /** Nota MIDI ou null (pausa), por passo, 64 passos. */
  lead: (number | null)[];
  bass: (number | null)[];
  arp: number[];
  kick: boolean[];
  snare: boolean[];
  hat: boolean[];
  /** Notas do acorde de cada compasso. */
  chordNotes: number[][];
}

function degree(t: Theme, d: number, octave = 0): number {
  const n = t.scale.length;
  const o = Math.floor(d / n);
  const i = ((d % n) + n) % n;
  return t.root + t.scale[i] + 12 * (o + octave);
}

function compose(t: Theme): Patterns {
  const r = rng(t.seed);
  const chordNotes = t.chords.map((c) => [degree(t, c), degree(t, c + 2), degree(t, c + 4)]);

  // Baixo: tônica do acorde nas batidas, com uma passagem por oitava ou quinta.
  const bass: (number | null)[] = [];
  const bassShape = [0, null, 0, null, 12, null, 0, 7, 0, null, 0, null, 12, 7, 0, null] as const;
  for (let bar = 0; bar < 4; bar++) {
    for (const s of bassShape) bass.push(s === null ? null : chordNotes[bar][0] - 24 + s);
  }

  // Arpejo: notas do acorde subindo e descendo, uma oitava acima.
  const arp: number[] = [];
  const order = r() < 0.5 ? [0, 1, 2, 1] : [0, 2, 1, 2];
  for (let bar = 0; bar < 4; bar++) for (let s = 0; s < 16; s++) arp.push(chordNotes[bar][order[s % 4]] + 12);

  // Melodia: motivo de 2 compassos feito de graus da escala, repetido com variação.
  const motif: (number | null)[] = [];
  let d = 4;
  for (let s = 0; s < 32; s++) {
    const onBeat = s % 4 === 0;
    if (!onBeat && r() < 0.45) {
      motif.push(null);
      continue;
    }
    d += Math.round((r() - 0.5) * 4);
    d = Math.max(0, Math.min(9, d));
    motif.push(d);
  }
  const lead: (number | null)[] = [];
  for (let bar = 0; bar < 4; bar++) {
    for (let s = 0; s < 16; s++) {
      const m = motif[(bar % 2) * 16 + s];
      // Compassos 3 e 4: a mesma frase, presa ao acorde do momento.
      lead.push(m === null ? null : degree(t, m + (bar >= 2 ? t.chords[bar] - t.chords[bar - 2] : 0), 1));
    }
  }

  const kick: boolean[] = [];
  const snare: boolean[] = [];
  const hat: boolean[] = [];
  for (let bar = 0; bar < 4; bar++) {
    for (let s = 0; s < 16; s++) {
      kick.push(s % 8 === 0 || (bar === 3 && s === 14) || (s === 10 && r() < 0.5));
      snare.push(s % 8 === 4 || (bar === 3 && s >= 13));
      hat.push(s % 2 === 0 || r() < 0.25);
    }
  }
  return { lead, bass, arp, kick, snare, hat, chordNotes };
}

const LOOKAHEAD = 0.15;
const TICK_MS = 25;

export class Music {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private channels = new Map<Channel, GainNode>();
  private noise: AudioBuffer | null = null;
  private timer = 0;
  private theme: Theme = THEMES.vigilia;
  private pat: Patterns = compose(THEMES.vigilia);
  private step = 0;
  private nextTime = 0;
  private intensity: Intensity = 'calma';
  private playing = false;
  private ducked = false;
  private wanted: { level: string; intensity: Intensity } | null = null;

  constructor() {
    onSettingsChange(() => this.applyVolume());
  }

  /** Toca o tema da fase (troca suave se já estiver tocando outra). */
  play(levelId: string, intensity: Intensity = 'calma'): void {
    this.wanted = { level: levelId, intensity };
    if (!this.ensure()) return;
    const theme = THEMES[levelId] ?? THEMES.vigilia;
    if (theme !== this.theme || !this.playing) {
      this.theme = theme;
      this.pat = compose(theme);
      this.step = 0;
      this.nextTime = this.ctx!.currentTime + 0.1;
    }
    this.setIntensity(intensity);
    if (!this.playing) {
      this.playing = true;
      this.applyVolume();
      this.timer = window.setInterval(this.schedule, TICK_MS);
    }
  }

  setIntensity(i: Intensity): void {
    this.intensity = i;
    if (this.wanted) this.wanted.intensity = i;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [name, g] of this.channels) g.gain.setTargetAtTime(LAYERS[i][name], t, 0.6);
  }

  /** Abaixa o volume (pausa) sem parar. */
  duck(on: boolean): void {
    this.ducked = on;
    this.applyVolume();
  }

  /** Para com fade curto. */
  stop(): void {
    this.wanted = null;
    if (!this.playing || !this.ctx || !this.bus) return;
    this.playing = false;
    window.clearInterval(this.timer);
    this.bus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
  }

  /** Chamar depois que o áudio for liberado: começa o que foi pedido antes disso. */
  resumePending(): void {
    if (this.wanted && !this.playing) this.play(this.wanted.level, this.wanted.intensity);
  }

  private ensure(): boolean {
    if (this.ctx) return this.ctx.state === 'running' || this.ctx.state === 'suspended';
    const ctx = sfx.context;
    const out = sfx.output;
    if (!ctx || !out) return false;
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(out);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    for (const name of Object.keys(LAYERS.calma) as Channel[]) {
      const g = ctx.createGain();
      g.gain.value = LAYERS.calma[name];
      let tail: AudioNode = g;
      // Baixo e pad com filtro: graves cheios sem chiado de onda quadrada.
      if (name === 'bass' || name === 'pad') {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = name === 'bass' ? 900 : 1600;
        g.connect(f);
        tail = f;
      }
      tail.connect(this.bus);
      this.channels.set(name, g);
    }
    return true;
  }

  private applyVolume(): void {
    if (!this.ctx || !this.bus || !this.playing) return;
    const v = SETTINGS.musicVolume ** 2 * (this.ducked ? 0.35 : 1);
    this.bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2);
  }

  private schedule = (): void => {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    // Aba escondida ou atraso grande: recomeça do agora, sem despejar notas atrasadas.
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    const bpm = this.theme.bpm * (this.intensity === 'final' ? 1.08 : 1);
    const stepDur = 60 / bpm / 4;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.step = (this.step + 1) % 64;
      this.nextTime += stepDur;
    }
  };

  private playStep(s: number, t: number, dur: number): void {
    const p = this.pat;
    const bar = Math.floor(s / 16);
    if (s % 16 === 0) for (const n of p.chordNotes[bar]) this.tone('pad', 'triangle', midiHz(n), t, dur * 15, 0.08, 0.08);
    const b = p.bass[s];
    if (b !== null) this.tone('bass', 'square', midiHz(b), t, dur * 1.6, 0.22);
    this.tone('arp', 'square', midiHz(p.arp[s]), t, dur * 0.7, 0.05);
    const l = p.lead[s];
    if (l !== null) this.tone('lead', 'square', midiHz(l), t, dur * 1.8, 0.09, 0.01, true);
    if (p.kick[s]) this.kick(t);
    if (p.snare[s]) this.noiseHit('snare', 'bandpass', 1800, t, 0.12, 0.35);
    if (p.hat[s]) this.noiseHit('hat', 'highpass', 7000, t, 0.03, s % 4 === 2 ? 0.16 : 0.1);
  }

  private tone(ch: Channel, type: OscillatorType, hz: number, t: number, dur: number, gain: number, attack = 0.005, vibrato = false): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.channels.get(ch)!);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(hz, t);
    if (vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 6;
      depth.gain.value = hz * 0.012;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t + 0.08);
      lfo.stop(t + dur + 0.02);
    }
    o.connect(g);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private kick(t: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    g.connect(this.channels.get('kick')!);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.2);
  }

  private noiseHit(ch: Channel, type: BiquadFilterType, freq: number, t: number, dur: number, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.channels.get(ch)!);
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur + 0.02);
  }
}

export const music = new Music();
