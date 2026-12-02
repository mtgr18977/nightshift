import type { EnemyKind } from '../enemies/Enemy';
import { WAVE_BREAK_SECONDS, WASP_BAND, type WaveDef } from './waveConfig';

/** Uma entrada da fila de spawn: um tipo e quantos nascem juntos. */
export interface SpawnUnit {
  kind: EnemyKind;
  size: number;
}

/**
 * Monta a fila da onda alternando os tipos (drone, rastejador, vespa...),
 * para a mistura aparecer desde o começo. Vespas vão em bandos.
 */
export function buildQueue(def: WaveDef, countMult = 1): SpawnUnit[] {
  const lists: SpawnUnit[][] = [];
  for (const [kind, base] of Object.entries(def.enemies) as [EnemyKind, number][]) {
    // A dificuldade muda a quantidade dos inimigos comuns; Sentinela e Guardião ficam como estão.
    const scalable = kind === 'drone' || kind === 'crawler' || kind === 'sweeper' || kind === 'wasp';
    const n = scalable && base > 0 ? Math.max(1, Math.round(base * countMult)) : base;
    const list: SpawnUnit[] = [];
    const band = kind === 'wasp' ? WASP_BAND : 1;
    for (let left = n; left > 0; left -= band) list.push({ kind, size: Math.min(band, left) });
    if (list.length) lists.push(list);
  }
  const out: SpawnUnit[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

/** O mínimo que o WaveManager precisa saber de um inimigo. */
export interface WaveEnemy {
  readonly alive: boolean;
}

export type WaveEvent =
  | { type: 'waveStart'; wave: number }
  | { type: 'waveCleared'; wave: number }
  | { type: 'allCleared' };

/**
 * Controla a progressão das ondas. Não conhece Three.js: recebe uma função
 * que cria um grupo de inimigos (o ponto de spawn fica a cargo de quem chama) e conta
 * quantos ainda estão vivos.
 */
export class WaveManager<E extends WaveEnemy> {
  private waveIndex = -1;
  private queue: SpawnUnit[] = [];
  private spawned = 0;
  private spawnTimer = 0;
  private breakTimer = 0;
  /** Grupos vivos (um bando de vespas é um grupo). */
  private active: E[][] = [];
  private finished = false;
  /** Ondas iniciadas nesta partida (passa de N quando as ondas se repetem). */
  private round = 0;
  private loop = false;
  private breakSeconds = WAVE_BREAK_SECONDS;
  private countMult = 1;
  private hpMult = 1;
  /** Ritmo Rápido: inimigos nascem em intervalos menores. */
  private spawnIntervalMult = 1;

  constructor(
    private readonly spawn: (kind: EnemyKind, size: number, hpMultiplier: number, spawnIndex: number) => E[],
    private readonly emit: (e: WaveEvent) => void,
    private waves: readonly WaveDef[] = [],
  ) {}

  /**
   * Ajusta para a fase e a dificuldade. `loop`: depois da última onda, ela se
   * repete (a fase acaba por outro objetivo).
   */
  configure(opts: { waves: readonly WaveDef[]; loop: boolean; breakSeconds: number; countMult: number; hpMult: number; spawnIntervalMult?: number }): void {
    this.waves = opts.waves;
    this.loop = opts.loop;
    this.breakSeconds = opts.breakSeconds;
    this.countMult = opts.countMult;
    this.hpMult = opts.hpMult;
    this.spawnIntervalMult = opts.spawnIntervalMult ?? 1;
    this.reset();
  }

  /** Número da onda atual, de 1 a N (0 antes de começar). Com repetição, continua contando. */
  get wave(): number {
    return this.round;
  }
  get looping(): boolean {
    return this.loop;
  }
  /** Duração total da contagem entre ondas (s). */
  get breakDuration(): number {
    return this.breakSeconds;
  }
  get totalWaves(): number {
    return this.waves.length;
  }
  get inBreak(): boolean {
    return this.breakTimer > 0;
  }
  get breakRemaining(): number {
    return this.breakTimer;
  }
  /** Inimigos que faltam derrotar na onda (vivos + ainda não criados). */
  get remaining(): number {
    if (this.waveIndex < 0 || this.finished) return 0;
    let pending = 0;
    for (let i = this.spawned; i < this.queue.length; i++) pending += this.queue[i].size;
    return pending + this.aliveCount();
  }
  get enemies(): readonly E[] {
    return this.active.flat();
  }

  start(): void {
    this.reset();
    this.beginWave(0);
  }

  /**
   * Retoma um jogo salvo: `done` ondas já foram vencidas, então começa a
   * contagem para a seguinte (dá tempo de se situar).
   */
  resumeAfter(done: number): void {
    this.reset();
    if (done <= 0) {
      this.beginWave(0);
      return;
    }
    this.round = done;
    this.waveIndex = Math.min(done, this.waves.length) - 1;
    this.breakTimer = this.breakSeconds;
  }

  reset(): void {
    this.waveIndex = -1;
    this.queue = [];
    this.spawned = 0;
    this.spawnTimer = 0;
    this.breakTimer = 0;
    this.active = [];
    this.finished = false;
    this.round = 0;
  }

  /** Para de criar inimigos (o objetivo da fase foi cumprido). */
  stop(): void {
    this.finished = true;
    this.breakTimer = 0;
  }

  update(dt: number): void {
    if (this.finished || this.waveIndex < 0) return;

    if (this.breakTimer > 0) {
      this.breakTimer -= dt;
      if (this.breakTimer <= 0) {
        this.breakTimer = 0;
        this.beginWave(Math.min(this.waveIndex + 1, this.waves.length - 1));
      }
      return;
    }

    this.active = this.active.filter((g) => g.some((e) => e.alive));
    const def = this.waves[this.waveIndex];

    if (this.spawned < this.queue.length && this.active.length < def.maxAlive) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const unit = this.queue[this.spawned];
        this.active.push(this.spawn(unit.kind, unit.size, def.hpMultiplier * this.hpMult, this.spawned));
        this.spawned++;
        this.spawnTimer = def.spawnInterval * this.spawnIntervalMult;
      }
    }

    if (this.spawned >= this.queue.length && this.active.length === 0) {
      this.emit({ type: 'waveCleared', wave: this.wave });
      if (this.waveIndex + 1 >= this.waves.length && !this.loop) {
        this.finished = true;
        this.emit({ type: 'allCleared' });
      } else {
        this.breakTimer = this.breakSeconds;
      }
    }
  }

  private aliveCount(): number {
    let n = 0;
    for (const g of this.active) for (const e of g) if (e.alive) n++;
    return n;
  }

  private beginWave(index: number): void {
    this.waveIndex = index;
    this.round++;
    this.queue = buildQueue(this.waves[index], this.countMult);
    this.spawned = 0;
    this.spawnTimer = 0.5;
    this.active = [];
    this.emit({ type: 'waveStart', wave: this.wave });
  }
}
