import * as THREE from 'three';
import { SETTINGS, onSettingsChange } from '../settings/settings';

/**
 * Sons gerados na hora com Web Audio: nenhum arquivo de áudio.
 * Cada som é uma "receita" de osciladores (quadrada, dente de serra, seno)
 * e ruído filtrado, com envelope curto, no espírito dos chips de 8 bits.
 *
 * Uso: `sfx.play('rifle')` ou, com posição no mundo, `sfx.play('enemyShot', { at })`:
 * o som cai com a distância e vai para o lado certo (pan estéreo) em relação à câmera.
 *
 * O navegador só libera áudio depois de um gesto do usuário; `sfx.unlock()` é
 * chamado no primeiro clique ou tecla, e sons pedidos antes disso são ignorados.
 */
export type SoundName =
  | 'rifle' | 'scatter' | 'arcRelease' | 'arcReady' | 'mortarLaunch'
  | 'explosion' | 'enemyDeath' | 'enemyShot' | 'reflect' | 'spawn'
  | 'reloadStart' | 'reloadEnd' | 'switch' | 'hit' | 'kill'
  | 'hurt' | 'step' | 'jump' | 'land' | 'heal'
  | 'waveStart' | 'waveClear' | 'tick' | 'objective' | 'victory' | 'defeat' | 'ui';

export interface PlayOptions {
  /** Posição no mundo: aplica queda com a distância e pan estéreo. */
  at?: THREE.Vector3;
  /** Volume relativo (1 = o da receita). */
  gain?: number;
  /** Tamanho (explosões): 1 = normal. */
  size?: number;
}

/** Intervalo mínimo (s) entre duas vezes do mesmo som: evita "metralhar" o mesmo efeito. */
const MIN_GAP: Partial<Record<SoundName, number>> = {
  enemyDeath: 0.04, enemyShot: 0.05, hit: 0.03, step: 0.12, spawn: 0.08, explosion: 0.05, reflect: 0.05, hurt: 0.08,
};
/** Vozes simultâneas no máximo; acima disso o som novo é descartado. */
const MAX_VOICES = 32;
/** Distância (m) em que um som posicionado cai para metade do volume. */
const HALF_DISTANCE = 10;

type Recipe = (v: Voice, o: Required<Pick<PlayOptions, 'size'>>) => void;

/** Um som em construção: monta nós ligados à saída `out` a partir do instante `t`. */
class Voice {
  /** Fim do último nó agendado (para contar vozes ativas). */
  end = 0;
  constructor(
    readonly ctx: AudioContext,
    readonly out: AudioNode,
    readonly t: number,
    private readonly noiseBuf: AudioBuffer,
  ) {}

  private env(gain: number, at: number, dur: number, attack = 0.004): GainNode {
    const g = this.ctx.createGain();
    const t0 = this.t + at;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    g.connect(this.out);
    this.end = Math.max(this.end, t0 + dur);
    return g;
  }

  /** Oscilador com glissando de f0 para f1. */
  tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, at = 0, attack?: number): void {
    const o = this.ctx.createOscillator();
    o.type = type;
    const t0 = this.t + at;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    o.connect(this.env(gain, at, dur, attack));
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  /** Ruído branco passando por um filtro cuja frequência vai de f0 a f1. */
  noise(filter: BiquadFilterType, f0: number, f1: number, dur: number, gain: number, at = 0, q = 0.8, attack?: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.Q.value = q;
    const t0 = this.t + at;
    f.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    src.connect(f).connect(this.env(gain, at, dur, attack));
    // Começa num ponto aleatório do ruído: dois sons iguais seguidos não soam idênticos.
    src.start(t0, Math.random() * 0.9);
    src.stop(t0 + dur + 0.02);
  }

  /** Sequência de notas curtas (arpejo). */
  notes(type: OscillatorType, freqs: readonly number[], step: number, dur: number, gain: number, at = 0): void {
    freqs.forEach((f, i) => this.tone(type, f, f, dur, gain, at + i * step));
  }
}

const jitter = (f: number, amount = 0.06) => f * (1 + (Math.random() * 2 - 1) * amount);

const RECIPES: Record<SoundName, Recipe> = {
  // ---------- Armas ----------
  rifle: (v) => {
    v.tone('square', jitter(900), 180, 0.09, 0.22);
    v.noise('highpass', 3500, 3500, 0.035, 0.18);
  },
  scatter: (v) => {
    v.noise('lowpass', 3000, 250, 0.3, 0.7);
    v.tone('sine', 130, 40, 0.18, 0.6);
    v.tone('square', 220, 70, 0.08, 0.12);
  },
  arcRelease: (v) => {
    v.tone('sawtooth', 1900, 110, 0.38, 0.28);
    v.tone('square', 95, 45, 0.3, 0.18);
    v.noise('bandpass', 4000, 600, 0.25, 0.3, 0, 2);
  },
  arcReady: (v) => v.notes('square', [1320, 1760], 0.055, 0.06, 0.1),
  mortarLaunch: (v) => {
    v.tone('sine', 240, 70, 0.2, 0.55);
    v.noise('lowpass', 900, 200, 0.12, 0.25);
  },
  explosion: (v, o) => {
    const d = 0.7 + 0.5 * o.size;
    v.noise('lowpass', 2200, 70, d, 0.85, 0, 0.7, 0.002);
    v.tone('sine', 75, 26, d * 0.7, 0.75, 0, 0.002);
    v.noise('bandpass', 900, 300, 0.12, 0.3, 0.05, 1.5);
  },
  reloadStart: (v) => {
    v.noise('bandpass', 2200, 2200, 0.03, 0.4, 0, 3);
    v.tone('square', 320, 260, 0.035, 0.15, 0.07);
  },
  reloadEnd: (v) => {
    v.tone('square', 520, 480, 0.03, 0.16);
    v.noise('bandpass', 3000, 3000, 0.025, 0.35, 0.07, 3);
    v.tone('square', 780, 760, 0.04, 0.16, 0.08);
  },
  switch: (v) => v.tone('square', 600, 950, 0.05, 0.12),

  // ---------- Acertos e inimigos ----------
  hit: (v) => v.tone('square', 1500, 1400, 0.03, 0.13),
  kill: (v) => v.notes('square', [1200, 1800], 0.045, 0.05, 0.16),
  enemyDeath: (v, o) => {
    const d = 0.25 + 0.35 * o.size;
    v.noise('lowpass', 1800, 90, d, 0.5, 0, 0.7, 0.002);
    v.tone('square', jitter(300, 0.15), 50, d * 0.8, 0.15);
  },
  enemyShot: (v) => v.tone('square', jitter(720, 0.1), 340, 0.13, 0.16),
  reflect: (v) => {
    v.tone('triangle', 2400, 2300, 0.16, 0.14);
    v.tone('triangle', 3300, 3200, 0.1, 0.08, 0.02);
  },
  spawn: (v) => {
    v.tone('sine', 180, 820, 0.28, 0.12, 0, 0.08);
    v.noise('bandpass', 600, 2400, 0.25, 0.06, 0, 4, 0.08);
  },

  // ---------- Jogador ----------
  hurt: (v) => {
    v.tone('sine', 190, 55, 0.22, 0.6);
    v.noise('lowpass', 700, 200, 0.15, 0.35);
  },
  step: (v) => {
    v.noise('lowpass', jitter(900, 0.2), 250, 0.06, 0.32, 0, 0.7);
    v.tone('sine', jitter(110, 0.1), 70, 0.05, 0.12);
  },
  jump: (v) => v.tone('square', 250, 430, 0.08, 0.09),
  land: (v) => {
    v.noise('lowpass', 600, 150, 0.09, 0.3);
    v.tone('sine', 95, 50, 0.09, 0.3);
  },
  heal: (v) => v.notes('square', [523, 659, 784, 1046], 0.06, 0.07, 0.09),

  // ---------- Partida e interface ----------
  waveStart: (v) => {
    v.notes('square', [440, 330, 440, 330], 0.14, 0.11, 0.16);
    v.tone('sawtooth', 110, 110, 0.6, 0.06, 0, 0.05);
  },
  waveClear: (v) => {
    v.notes('triangle', [523, 659, 784], 0.07, 0.5, 0.11);
    v.tone('square', 1046, 1046, 0.35, 0.04, 0.21);
  },
  tick: (v) => v.tone('square', 1000, 1000, 0.05, 0.14),
  objective: (v) => v.notes('triangle', [784, 1046, 1318], 0.08, 0.25, 0.13),
  victory: (v) => {
    v.notes('square', [523, 659, 784, 1046], 0.12, 0.14, 0.09);
    v.notes('triangle', [523, 659, 784], 0, 1.1, 0.08, 0.5);
  },
  defeat: (v) => {
    v.tone('sawtooth', 330, 70, 1.1, 0.12);
    v.notes('triangle', [392, 311, 262], 0.25, 0.3, 0.1);
  },
  ui: (v) => v.tone('square', 1400, 1300, 0.025, 0.08),
};

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private listener: THREE.Object3D | null = null;
  private readonly last = new Map<SoundName, number>();
  private voiceEnds: number[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly inv = new THREE.Matrix4();

  constructor() {
    onSettingsChange(() => this.applyVolume());
  }

  /** Cria (ou retoma) o AudioContext. Chamar dentro de um gesto do usuário. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      const ctx = this.ctx;
      // Compressor no fim: muitos sons juntos não estouram.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.connect(comp);
      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(this.master);
      const len = ctx.sampleRate;
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.applyVolume();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
  }

  /** Objeto que "ouve" (a câmera): referência para distância e lado. */
  setListener(obj: THREE.Object3D): void {
    this.listener = obj;
  }

  /** Saída para outros módulos de áudio (música no P3). */
  get context(): AudioContext | null {
    return this.ctx;
  }
  get output(): AudioNode | null {
    return this.master;
  }

  play(name: SoundName, opts: PlayOptions = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.noiseBuf || ctx.state !== 'running') return;
    if (SETTINGS.masterVolume <= 0 || SETTINGS.sfxVolume <= 0) return;
    const now = ctx.currentTime;
    const gap = MIN_GAP[name];
    if (gap !== undefined && now - (this.last.get(name) ?? -1) < gap) return;
    this.voiceEnds = this.voiceEnds.filter((e) => e > now);
    if (this.voiceEnds.length >= MAX_VOICES) return;

    let gain = opts.gain ?? 1;
    let pan = 0;
    if (opts.at && this.listener) {
      // Posição no espaço da câmera: x = direita, -z = frente.
      this.listener.updateMatrixWorld();
      const p = this.tmp.copy(opts.at).applyMatrix4(this.inv.copy(this.listener.matrixWorld).invert());
      const dist = p.length();
      gain *= 1 / (1 + (dist / HALF_DISTANCE) ** 2);
      pan = dist > 0.5 ? THREE.MathUtils.clamp(p.x / dist, -1, 1) * 0.85 : 0;
      if (gain < 0.02) return;
    }
    this.last.set(name, now);

    const out = ctx.createGain();
    out.gain.value = gain;
    let tail: AudioNode = out;
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      out.connect(p);
      tail = p;
    }
    tail.connect(this.sfxBus);
    const v = new Voice(ctx, out, now + 0.005, this.noiseBuf);
    RECIPES[name](v, { size: opts.size ?? 1 });
    this.voiceEnds.push(v.end);
    // Desliga a cadeia quando o som acaba (os nós de fonte já param sozinhos).
    const ms = Math.max(0, (v.end - now) * 1000 + 100);
    window.setTimeout(() => {
      out.disconnect();
      if (tail !== out) tail.disconnect();
    }, ms);
  }

  private applyVolume(): void {
    if (!this.ctx || !this.master || !this.sfxBus) return;
    const t = this.ctx.currentTime;
    // Curva quadrática: o meio da barra soa como "meio volume" para o ouvido.
    this.master.gain.setTargetAtTime(SETTINGS.masterVolume ** 2, t, 0.02);
    this.sfxBus.gain.setTargetAtTime(SETTINGS.sfxVolume ** 2, t, 0.02);
  }
}

/** Instância única do jogo. */
export const sfx = new Sound();

/**
 * Depuração: grava uma lista de sons em sequência num buffer (sem tocar),
 * para ouvir ou medir fora do jogo. No console: `await sfxDemo()` baixa um .wav.
 */
export async function renderSounds(names: readonly SoundName[], spacing = 0.9, sampleRate = 44100): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, Math.ceil((names.length * spacing + 1.5) * sampleRate), sampleRate);
  const noiseBuf = ctx.createBuffer(1, sampleRate, sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const bus = ctx.createGain();
  bus.gain.value = 0.8;
  bus.connect(ctx.destination);
  names.forEach((n, i) => RECIPES[n](new Voice(ctx as unknown as AudioContext, bus, 0.2 + i * spacing, noiseBuf), { size: 1 }));
  return ctx.startRendering();
}

/** Todos os nomes de som, na ordem das receitas. */
export const SOUND_NAMES = Object.keys(RECIPES) as SoundName[];
