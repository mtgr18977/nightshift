import type { EnemyKind } from '../enemies/Enemy';
import { WAVES, WAVE_BREAK_SECONDS, WASP_BAND, type WaveDef } from './waveConfig';

/** Uma entrada da fila de spawn: um tipo e quantos nascem juntos. */
export interface SpawnUnit {
  kind: EnemyKind;
  size: number;
}

/**
 * Monta a fila da onda alternando os tipos (drone, rastejador, vespa...),
 * para a mistura aparecer desde o começo. Vespas vão em bandos.
 */
export function buildQueue(def: WaveDef): SpawnUnit[] {
  const lists: SpawnUnit[][] = [];
  for (const [kind, n] of Object.entries(def.enemies) as [EnemyKind, number][]) {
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

  constructor(
    private readonly spawn: (kind: EnemyKind, size: number, hpMultiplier: number, spawnIndex: number) => E[],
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

  reset(): void {
    this.waveIndex = -1;
    this.queue = [];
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

    this.active = this.active.filter((g) => g.some((e) => e.alive));
    const def = this.waves[this.waveIndex];

    if (this.spawned < this.queue.length && this.active.length < def.maxAlive) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const unit = this.queue[this.spawned];
        this.active.push(this.spawn(unit.kind, unit.size, def.hpMultiplier, this.spawned));
        this.spawned++;
        this.spawnTimer = def.spawnInterval;
      }
    }

    if (this.spawned >= this.queue.length && this.active.length === 0) {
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
    for (const g of this.active) for (const e of g) if (e.alive) n++;
    return n;
  }

  private beginWave(index: number): void {
    this.waveIndex = index;
    this.queue = buildQueue(this.waves[index]);
    this.spawned = 0;
    this.spawnTimer = 0.5;
    this.active = [];
    this.emit({ type: 'waveStart', wave: this.wave });
  }
}
