import { WAVES, WAVE_BREAK_SECONDS, type WaveDef } from './waveConfig';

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
 * que cria um inimigo (o ponto de spawn fica a cargo de quem chama) e conta
 * quantos ainda estão vivos.
 */
export class WaveManager<E extends WaveEnemy> {
  private waveIndex = -1;
  private spawned = 0;
  private spawnTimer = 0;
  private breakTimer = 0;
  private active: E[] = [];
  private finished = false;

  constructor(
    private readonly spawn: (hpMultiplier: number, spawnIndex: number) => E,
    private readonly emit: (e: WaveEvent) => void,
    private readonly waves: readonly WaveDef[] = WAVES,
  ) {}

  /** Número da onda atual, de 1 a N (0 antes de começar). */
  get wave(): number {
    return this.waveIndex + 1;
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
    const def = this.waves[this.waveIndex];
    return def.count - this.spawned + this.aliveCount();
  }
  get enemies(): readonly E[] {
    return this.active;
  }

  start(): void {
    this.reset();
    this.beginWave(0);
  }

  reset(): void {
    this.waveIndex = -1;
    this.spawned = 0;
    this.spawnTimer = 0;
    this.breakTimer = 0;
    this.active = [];
    this.finished = false;
  }

  update(dt: number): void {
    if (this.finished || this.waveIndex < 0) return;

    if (this.breakTimer > 0) {
      this.breakTimer -= dt;
      if (this.breakTimer <= 0) {
        this.breakTimer = 0;
        this.beginWave(this.waveIndex + 1);
      }
      return;
    }

    this.active = this.active.filter((e) => e.alive);
    const def = this.waves[this.waveIndex];

    if (this.spawned < def.count && this.active.length < def.maxAlive) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.active.push(this.spawn(def.hpMultiplier, this.spawned));
        this.spawned++;
        this.spawnTimer = def.spawnInterval;
      }
    }

    if (this.spawned >= def.count && this.active.length === 0) {
      this.emit({ type: 'waveCleared', wave: this.wave });
      if (this.waveIndex + 1 >= this.waves.length) {
        this.finished = true;
        this.emit({ type: 'allCleared' });
      } else {
        this.breakTimer = WAVE_BREAK_SECONDS;
      }
    }
  }

  private aliveCount(): number {
    let n = 0;
    for (const e of this.active) if (e.alive) n++;
    return n;
  }

  private beginWave(index: number): void {
    this.waveIndex = index;
    this.spawned = 0;
    this.spawnTimer = 0.5;
    this.active = [];
    this.emit({ type: 'waveStart', wave: this.wave });
  }
}
