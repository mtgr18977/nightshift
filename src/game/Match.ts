import * as THREE from 'three';
import type { Game, GameSystem } from './Game';
import { emptyStats, type GameState, type MatchStats } from './GameState';
import { HUD } from './ui/HUD';
import type { EnemyKind } from './enemies/Enemy';
import { WaveManager, type WaveEnemy, type WaveEvent } from './waves/WaveManager';
import { WAVE_CLEAR_HEAL } from './waves/waveConfig';

/** O que o Match precisa do sistema de combate (rifle + inimigos). */
export interface CombatPort {
  spawnGroup(kind: EnemyKind, position: THREE.Vector3, count: number, hpMultiplier: number): WaveEnemy[];
  readonly rifle: {
    readonly ammo: number;
    readonly reserve: number;
    readonly magSize: number;
    readonly reloading: boolean;
    readonly reloadProgress: number;
  };
}

/** Distância mínima (m) entre o jogador e o ponto onde um inimigo nasce. */
const MIN_SPAWN_DISTANCE = 12;

/**
 * Ciclo da partida: ondas, condição de vitória/derrota, estatísticas e HUD.
 * Plugado no Game como sistema; as telas chamam game.start/resume/toMenu.
 */
export class Match implements GameSystem {
  readonly hud: HUD;
  readonly waves: WaveManager<WaveEnemy>;
  stats: MatchStats = emptyStats();

  private combat: CombatPort | null = null;
  private pendingStart = true;
  private hudRaf = 0;
  private lastFrame = performance.now();
  private readonly unsubscribers: (() => void)[] = [];

  constructor(container: HTMLElement, private readonly game: Game) {
    this.hud = new HUD(container, {
      onStart: () => game.start(),
      onResume: () => game.resume(),
      onRestart: () => game.start(),
      onMenu: () => game.toMenu(),
    });
    this.waves = new WaveManager<WaveEnemy>(
      (kind, size, hp, i) => this.spawnEnemy(kind, size, hp, i),
      (e) => this.onWaveEvent(e),
    );
    this.unsubscribers.push(
      game.onStateChange((s) => this.onStateChange(s)),
      game.player.onDamage((amount) => {
        this.stats.damageTaken += amount;
        this.hud.flashDamage(amount);
      }),
    );
    game.addSystem(this);
    // O HUD continua animando (banner, vinheta) mesmo pausado; barato, só toca no DOM quando muda.
    this.hudRaf = requestAnimationFrame(this.tickHud);
  }

  setCombat(combat: CombatPort): void {
    this.combat = combat;
  }

  // ---------- Eventos do combate (ligar em CombatEvents) ----------
  recordShot(): void {
    this.stats.shotsFired++;
  }
  /** `weak` = acertou ponto fraco (ainda não aparece no HUD). */
  recordHit(killed: boolean, _weak = false): void {
    this.stats.shotsHit++;
    this.hud.flashHit(killed);
  }
  recordKill(): void {
    this.stats.kills++;
  }

  // ---------- GameSystem ----------
  update(dt: number): void {
    if (this.pendingStart) {
      this.pendingStart = false;
      this.waves.start();
    }
    this.stats.timeSeconds += dt;
    this.waves.update(dt);
    if (this.game.player.dead) {
      this.game.end('defeat');
    }
  }

  reset(): void {
    this.waves.reset();
    this.stats = emptyStats();
    this.pendingStart = true;
  }

  dispose(): void {
    cancelAnimationFrame(this.hudRaf);
    for (const u of this.unsubscribers) u();
    this.hud.dispose();
  }

  // ---------- Internos ----------
  private onStateChange(s: GameState): void {
    this.hud.setState(s, this.stats);
  }

  private onWaveEvent(e: WaveEvent): void {
    switch (e.type) {
      case 'waveStart':
        this.game.setPhase('playing');
        this.hud.showBanner(`ONDA ${e.wave}`, 2, e.wave === this.waves.totalWaves ? 'Última onda' : undefined);
        break;
      case 'waveCleared':
        this.stats.wavesCleared = e.wave;
        if (e.wave < this.waves.totalWaves) {
          const before = this.game.player.health;
          this.game.player.heal(WAVE_CLEAR_HEAL);
          const healed = Math.round(this.game.player.health - before);
          this.hud.showBanner('ONDA CONCLUÍDA', 3, healed > 0 ? `+${healed} de vida · próxima onda em instantes` : 'Próxima onda em instantes');
          this.game.setPhase('waveBreak');
        }
        break;
      case 'allCleared':
        this.game.end('victory');
        break;
    }
  }

  /** Escolhe um ponto de spawn longe do jogador, variando entre os disponíveis. */
  private spawnEnemy(kind: EnemyKind, size: number, hpMultiplier: number, index: number): WaveEnemy[] {
    const points = this.game.arena.droneSpawns;
    const player = this.game.player.position;
    const far = points.filter((p) => p.distanceTo(player) >= MIN_SPAWN_DISTANCE);
    let point: THREE.Vector3;
    if (far.length > 0) {
      point = far[(index * 7 + Math.floor(Math.random() * far.length)) % far.length];
    } else {
      point = points.reduce((a, b) => (a.distanceTo(player) >= b.distanceTo(player) ? a : b));
    }
    if (!this.combat) throw new Error('Match: sistema de combate não conectado (setCombat).');
    return this.combat.spawnGroup(kind, point.clone(), size, hpMultiplier);
  }

  private tickHud = (now: number): void => {
    this.hudRaf = requestAnimationFrame(this.tickHud);
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const rifle = this.combat?.rifle;
    this.hud.update(
      {
        health: this.game.player.health,
        maxHealth: this.game.player.maxHealth,
        ammo: rifle?.ammo ?? 0,
        magazine: rifle?.magSize ?? 0,
        reserve: rifle?.reserve ?? 0,
        reloading: rifle?.reloading ?? false,
        reloadProgress: rifle?.reloadProgress ?? 0,
        wave: Math.max(1, this.waves.wave),
        totalWaves: this.waves.totalWaves,
        enemiesRemaining: this.waves.remaining,
      },
      dt,
    );
  };
}
