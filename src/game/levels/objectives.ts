import * as THREE from 'three';
import type { Game } from '../Game';
import type { EnemyKind } from '../enemies/Enemy';
import type { Heart } from '../enemies/Heart';
import type { WaveEnemy } from '../waves/WaveManager';
import type { Difficulty } from './difficulty';
import { t } from '../i18n';
import { B, pad } from '../input/Gamepad';

/** O que um objetivo pode usar do Match. */
export interface ObjectiveHost {
  readonly game: Game;
  readonly difficulty: Difficulty;
  spawn(kind: EnemyKind, at: THREE.Vector3, count: number, hp: number): WaveEnemy[];
  /** Inimigos extras perto de um ponto, mas longe do jogador (pontos do mapa). */
  spawnNear(kind: EnemyKind, count: number): void;
  banner(text: string, seconds?: number, sub?: string): void;
  win(): void;
  /** Salva o jogo (um passo do objetivo foi cumprido). */
  checkpoint(): void;
}

/** Objetivos das fases 3 a 5 (as fases 1 e 2 continuam no Match). */
export interface Objective {
  start(): void;
  update(dt: number): void;
  /** Linha principal do HUD ("VÁLVULAS 1/3"). */
  text(): string;
  /** Linha da tela de resultado. */
  resultRow(): [string, string];
  readonly victoryTitle: string;
  /** Aviso de interação (barra de "segure E"), ou null. */
  prompt(): { text: string; progress: number } | null;
  /** Estado para o jogo salvo (JSON). */
  save(): unknown;
  /** Volta ao estado salvo. Chamar logo depois de start(). */
  restore(data: unknown): void;
}

function flags(data: unknown, n: number): boolean[] {
  const a = Array.isArray(data) ? data : [];
  return Array.from({ length: n }, (_, i) => a[i] === true);
}

/** Fundição: abrir válvulas segurando E perto delas. Levar dano zera a válvula em curso. */
export class ValvesObjective implements Objective {
  get victoryTitle(): string {
    return t().objectives.valves.victory;
  }
  private opened: boolean[] = [];
  private progress: number[] = [];
  private near = -1;
  private hurtListener: (() => void) | null = null;

  constructor(private readonly host: ObjectiveHost, private readonly hold: number, private readonly radius: number) {}

  private get spots(): readonly THREE.Vector3[] {
    return this.host.game.arena.current?.valveSpots ?? [];
  }

  start(): void {
    this.opened = this.spots.map(() => false);
    this.progress = this.spots.map(() => 0);
    this.spots.forEach((_, i) => this.host.game.arena.current?.setMarker?.('valve', i, 0));
    this.hurtListener?.();
    this.hurtListener = this.host.game.player.onDamage((amount) => {
      if (amount <= 0) return;
      if (this.near >= 0 && !this.opened[this.near] && this.progress[this.near] > 0) {
        this.progress[this.near] = 0;
        this.host.banner(t().objectives.valves.interrupted, 1, t().objectives.valves.interruptedSub);
      }
    });
  }

  update(dt: number): void {
    const p = this.host.game.player;
    const feet = p.position.y - 1.65;
    this.near = -1;
    this.spots.forEach((s, i) => {
      if (this.opened[i]) return;
      const d = Math.hypot(p.position.x - s.x, p.position.z - s.z);
      if (d < this.radius && Math.abs(feet - s.y) < 1.2) this.near = i;
    });
    const map = this.host.game.arena.current;
    this.spots.forEach((_, i) => {
      if (!this.opened[i]) map?.setMarker?.('valve', i, i === this.near && this.progress[i] > 0 ? 1 : 0);
    });
    p.nearUse = this.near >= 0;
    if (this.near < 0) return;
    const i = this.near;
    if (this.host.game.input.isDown('KeyE') || pad.isDown(B.west)) {
      this.progress[i] += dt / this.hold;
      if (this.progress[i] >= 1) {
        this.opened[i] = true;
        map?.setMarker?.('valve', i, 2);
        const left = this.opened.filter((o) => !o).length;
        if (left === 0) this.host.win();
        else {
          this.host.banner(t().objectives.valves.opened, 2.5, t().banner.left(left));
          // Cada válvula aberta chama reforços.
          this.host.spawnNear('drone', 2);
          this.host.checkpoint();
        }
      }
    } else {
      this.progress[i] = Math.max(0, this.progress[i] - dt * 0.5);
    }
  }

  text(): string {
    return t().objectives.valves.hud(this.opened.filter(Boolean).length, this.spots.length);
  }
  resultRow(): [string, string] {
    return [t().objectives.valves.row, `${this.opened.filter(Boolean).length} / ${this.spots.length}`];
  }
  prompt(): { text: string; progress: number } | null {
    if (this.near < 0) return null;
    const V = t().objectives.valves;
    return { text: pad.using ? V.promptPad(pad.name('west')) : V.prompt, progress: this.progress[this.near] };
  }
  save(): unknown {
    return this.opened;
  }
  restore(data: unknown): void {
    this.opened = flags(data, this.spots.length);
    this.opened.forEach((o, i) => o && this.host.game.arena.current?.setMarker?.('valve', i, 2));
  }
}

/** Reforços chamados por um passo do objetivo. */
type Reinforcements = readonly [EnemyKind, number][];

/**
 * Arquivo: pegar os núcleos (encostar) e voltar à saída. Os Dormitórios usam o
 * mesmo objetivo com um item só (o cartão de acesso) e outros textos.
 */
export class CoresObjective implements Objective {
  get victoryTitle(): string {
    return this.texts().victory;
  }
  private taken: boolean[] = [];
  private returning = false;

  /** Para o minimapa. */
  get takenFlags(): readonly boolean[] {
    return this.taken;
  }
  get isReturning(): boolean {
    return this.returning;
  }

  constructor(
    private readonly host: ObjectiveHost,
    private readonly variant: 'cores' | 'keycard' = 'cores',
    /** A cada item pego (menos o último) e ao pegar o último. */
    private readonly onTake: Reinforcements = [['crawler', 2]],
    private readonly onAll: Reinforcements = [['crawler', 2], ['specter', 1]],
  ) {}

  private texts() {
    return t().objectives[this.variant];
  }

  private get map() {
    return this.host.game.arena.current;
  }

  start(): void {
    const spots = this.map?.coreSpots ?? [];
    this.taken = spots.map(() => false);
    this.returning = false;
    spots.forEach((_, i) => this.map?.setMarker?.('core', i, 0));
    this.map?.setMarker?.('exit', 0, 0);
  }

  update(): void {
    const p = this.host.game.player.position;
    const spots = this.map?.coreSpots ?? [];
    spots.forEach((s, i) => {
      if (this.taken[i]) return;
      if (Math.hypot(p.x - s.x, p.z - s.z) < 1.3) {
        this.taken[i] = true;
        this.map?.setMarker?.('core', i, 1);
        const left = this.taken.filter((t) => !t).length;
        // Pegar um item acorda a fase: reforços.
        for (const [kind, n] of left > 0 ? this.onTake : this.onAll) this.host.spawnNear(kind, n);
        if (left > 0) this.host.banner(this.texts().collected, 2.5, t().banner.left(left));
        else {
          this.returning = true;
          this.map?.setMarker?.('exit', 0, 1);
          this.host.banner(this.texts().all, 3, this.texts().allSub);
        }
        this.host.checkpoint();
      }
    });
    const exit = this.map?.exitSpot;
    if (this.returning && exit && Math.hypot(p.x - exit.x, p.z - exit.z) < 1.6) this.host.win();
  }

  text(): string {
    const C = this.texts();
    return this.returning ? C.returnHud : C.hud(this.taken.filter(Boolean).length, this.taken.length);
  }
  resultRow(): [string, string] {
    return [this.texts().row, `${this.taken.filter(Boolean).length} / ${this.taken.length}`];
  }
  prompt(): null {
    return null;
  }
  save(): unknown {
    return this.taken;
  }
  restore(data: unknown): void {
    this.taken = flags(data, this.taken.length);
    this.taken.forEach((t, i) => t && this.map?.setMarker?.('core', i, 1));
    this.returning = this.taken.length > 0 && this.taken.every(Boolean);
    if (this.returning) this.map?.setMarker?.('exit', 0, 1);
  }
}

/** Núcleo: derrotar o Coração. A cada terço de vida, o anel de fora do chão cai. */
export class BossObjective implements Objective {
  get victoryTitle(): string {
    return t().objectives.boss.victory;
  }
  private boss: Heart | null = null;
  private stage = 0;
  private warnTimer = -1;

  constructor(private readonly host: ObjectiveHost) {}

  start(): void {
    const spot = this.host.game.arena.current?.bossSpot ?? new THREE.Vector3(0, 4, 0);
    this.boss = this.host.spawn('heart', spot.clone(), 1, this.host.difficulty.enemyHp)[0] as unknown as Heart;
    this.stage = 0;
    this.warnTimer = -1;
    this.host.banner(t().objectives.boss.awake, 3, t().objectives.boss.awakeSub);
  }

  update(dt: number): void {
    const b = this.boss;
    if (!b) return;
    if (!b.alive) {
      this.boss = null;
      this.host.win();
      return;
    }
    const frac = b.hp / b.maxHp;
    const want = frac <= 1 / 3 ? 2 : frac <= 2 / 3 ? 1 : 0;
    if (want > this.stage && this.warnTimer < 0) {
      this.warnTimer = 3;
      this.host.game.arena.current?.dropRing?.(this.stage + 1, true);
      const B = t().objectives.boss;
      this.host.banner(B.floor, 3, this.stage === 0 ? B.floorOuter : B.floorInner);
    }
    if (this.warnTimer >= 0) {
      this.warnTimer -= dt;
      if (this.warnTimer < 0) {
        this.stage++;
        this.host.game.arena.current?.dropRing?.(this.stage, false);
        this.host.spawnNear('guardian', 1);
        this.host.spawnNear('drone', 2);
        this.host.checkpoint();
      }
    }
  }

  get bossFraction(): number {
    return this.boss ? this.boss.hp / this.boss.maxHp : 0;
  }

  text(): string {
    return t().objectives.boss.hud(Math.ceil(this.bossFraction * 100));
  }
  resultRow(): [string, string] {
    const B = t().objectives.boss;
    return [B.row, this.boss && this.boss.alive ? B.hp(Math.ceil(this.bossFraction * 100)) : B.destroyed];
  }
  prompt(): null {
    return null;
  }
  save(): unknown {
    return { stage: this.stage, hp: this.bossFraction };
  }
  /** Vida do Coração e anéis que já caíram. */
  restore(data: unknown): void {
    const d = (data ?? {}) as { stage?: number; hp?: number };
    const stage = Math.max(0, Math.min(2, Math.floor(d.stage ?? 0)));
    for (let s = 1; s <= stage; s++) this.host.game.arena.current?.dropRing?.(s, false);
    this.stage = stage;
    if (this.boss && typeof d.hp === 'number' && d.hp > 0) this.boss.hp = Math.max(1, Math.round(this.boss.maxHp * Math.min(1, d.hp)));
  }
}
