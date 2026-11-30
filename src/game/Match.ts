import * as THREE from 'three';
import type { Game, GameSystem } from './Game';
import { emptyStats, type GameState, type MatchStats } from './GameState';
import { HUD, type MenuModel, type MinimapData } from './ui/HUD';
import type { Enemy, EnemyKind } from './enemies/Enemy';
import type { Hive } from './enemies/Hive';
import { WaveManager, type WaveEnemy, type WaveEvent } from './waves/WaveManager';
import { LEVELS, levelById, type LevelDef } from './levels/levels';
import { DIFFICULTIES, difficultyById, type Difficulty, type DifficultyId } from './levels/difficulty';
import { Progress } from './levels/progress';
import { PACE, PACES, setPace, type PaceId } from './pace';
import { sfx } from './audio/Sound';
import { music, type Intensity } from './audio/Music';
import { BossObjective, CoresObjective, ValvesObjective, type Objective, type ObjectiveHost } from './levels/objectives';

/** O que o Match precisa do sistema de combate (armas + inimigos). */
export interface CombatPort {
  spawnGroup(kind: EnemyKind, position: THREE.Vector3, count: number, hpMultiplier: number): WaveEnemy[];
  /** Arma em mãos. */
  readonly weapon: {
    readonly label: string;
    readonly ammo: number;
    readonly reserve: number;
    readonly magSize: number;
    readonly reloading: boolean;
    readonly reloadProgress: number;
    readonly charge: number;
  };
  readonly arsenal: {
    /** Arma escolhida (0..), já contando uma troca em andamento. */
    readonly selected: number;
    readonly weapons: readonly { readonly label: string; readonly ammo: number }[];
  };
  refillAmmo(fraction: number): void;
}

/** Fração da reserva de cada arma devolvida ao fim de uma onda. */
const WAVE_CLEAR_AMMO = 0.4;

/** Distância mínima (m) entre o jogador e o ponto onde um inimigo nasce. */
const MIN_SPAWN_DISTANCE = 12;
/** Estação de vida: quanto cura e quanto tempo leva para voltar (s). PALPITE. */
const STATION_HEAL = 40;
const STATION_COOLDOWN = 30;

interface HiveSlot {
  hive: Hive;
  timer: number;
  wasps: WaveEnemy[];
}

/**
 * Ciclo da partida: fase e dificuldade escolhidas, ondas, objetivo da fase,
 * vitória/derrota, progresso salvo e HUD. Plugado no Game como sistema.
 */
export class Match implements GameSystem {
  readonly hud: HUD;
  readonly waves: WaveManager<WaveEnemy>;
  readonly progress = new Progress(LEVELS.map((l) => l.id));
  stats: MatchStats = emptyStats();
  level: LevelDef;
  difficulty: Difficulty;

  private combat: CombatPort | null = null;
  private pendingStart = true;
  private hives: HiveSlot[] = [];
  /** Tempo até cada estação de vida voltar (s), pela ordem do mapa. */
  private stationCooldown: number[] = [];
  private hivesDestroyed = 0;
  /** Objetivo das fases 3 a 5 (válvulas, núcleos, chefe). */
  private objective: Objective | null = null;
  /** Células do labirinto já visitadas (mini-mapa). */
  private visited = new Set<number>();
  private justUnlockedNightmare = false;
  private hudRaf = 0;
  /** Último segundo da contagem que já bipou. */
  private lastTick = 0;
  private lastFrame = performance.now();
  private readonly unsubscribers: (() => void)[] = [];

  constructor(container: HTMLElement, private readonly game: Game) {
    this.level = levelById(this.progress.lastLevel);
    if (!this.progress.isLevelUnlocked(this.level.id)) this.level = LEVELS[0];
    const last = this.progress.lastDifficulty;
    this.difficulty = difficultyById(last && this.isDifficultyUnlocked(last) ? last : 'normal');
    setPace((this.progress.pace as PaceId) ?? 'padrao');
    game.setFov(PACE.fov);

    this.hud = new HUD(container, {
      onStart: () => this.startLevel(),
      onResume: () => game.resume(),
      onRestart: () => this.startLevel(),
      onMenu: () => game.toMenu(),
      onNext: () => {
        const next = this.nextLevel();
        if (next) this.select(next.id, this.difficulty.id);
        this.startLevel();
      },
      onSelectLevel: (id) => this.select(id, this.difficulty.id),
      onSelectDifficulty: (id) => this.select(this.level.id, id as DifficultyId),
      onSelectPace: (id) => this.selectPace(id as PaceId),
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
    this.applyLevel();
    this.refreshMenu();
    // Fica pedido: começa a tocar no primeiro clique ou tecla (o navegador exige um gesto).
    music.play(this.level.id, 'calma');
    this.hudRaf = requestAnimationFrame(this.tickHud);
  }

  setCombat(combat: CombatPort): void {
    this.combat = combat;
  }

  /** Escolhe fase e dificuldade no menu (ignora o que estiver bloqueado). */
  select(levelId: string, difficultyId: DifficultyId): void {
    const level = levelById(levelId);
    if (this.progress.isLevelUnlocked(level.id) && level !== this.level) {
      this.level = level;
      this.applyLevel();
    }
    if (this.isDifficultyUnlocked(difficultyId)) this.difficulty = difficultyById(difficultyId);
    this.progress.remember(this.level.id, this.difficulty.id);
    this.applyDifficulty();
    this.refreshMenu();
    if (this.game.state === 'menu') music.play(this.level.id, 'calma');
  }

  /** Ritmo Padrão/Rápido, independente da dificuldade. */
  selectPace(id: PaceId): void {
    setPace(id);
    this.progress.pace = PACE.id;
    this.game.setFov(PACE.fov);
    this.applyDifficulty();
    this.refreshMenu();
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
  recordKill(_enemy?: Enemy): void {
    this.stats.kills++;
  }

  // ---------- GameSystem ----------
  update(dt: number): void {
    if (this.pendingStart) {
      this.pendingStart = false;
      this.spawnHives();
      this.objective = this.makeObjective();
      this.objective?.start();
      this.waves.start();
    }
    this.stats.timeSeconds += dt;
    this.waves.update(dt);
    this.updateHives(dt);
    if (this.game.state !== 'victory') this.objective?.update(dt);
    this.updateStations(dt);
    this.updateHazards(dt);
    this.updateVisited();
    if (this.game.player.dead) {
      this.game.end('defeat');
    }
  }

  reset(): void {
    this.applyDifficulty();
    this.stats = emptyStats();
    this.hives = [];
    this.hivesDestroyed = 0;
    this.objective = null;
    this.visited.clear();
    this.stationCooldown = [];
    for (const st of this.game.arena.healthStations) st.setReady(true);
    this.justUnlockedNightmare = false;
    this.pendingStart = true;
  }

  dispose(): void {
    cancelAnimationFrame(this.hudRaf);
    for (const u of this.unsubscribers) u();
    this.hud.dispose();
  }

  // ---------- Fase e dificuldade ----------
  /** Toda partida começa com o mapa refeito (anéis caídos, válvulas e núcleos voltam). */
  private startLevel(): void {
    this.applyLevel();
    this.game.start();
  }

  private applyLevel(): void {
    const l = this.level;
    this.game.loadLevel(l.makeMap(), l.palette, l.fog);
    this.game.setFlashlight(!!l.flashlight);
  }

  private makeObjective(): Objective | null {
    const o = this.level.objective;
    const host: ObjectiveHost = {
      game: this.game,
      difficulty: this.difficulty,
      spawn: (kind, at, count, hp) => this.combat?.spawnGroup(kind, at, count, hp) ?? [],
      spawnNear: (kind, count) => {
        if (!this.combat) return;
        for (let i = 0; i < count; i++) this.spawnEnemy(kind, kind === 'wasp' ? 3 : 1, this.difficulty.enemyHp, i);
      },
      banner: (text, seconds, sub) => {
        this.hud.showBanner(text, seconds, sub);
        sfx.play('objective');
      },
      win: () => {
        this.waves.stop();
        this.win();
      },
    };
    switch (o.kind) {
      case 'valves':
        return new ValvesObjective(host, o.hold, o.radius);
      case 'cores':
        return new CoresObjective(host);
      case 'boss':
        return new BossObjective(host);
      default:
        return null;
    }
  }

  /** Chão que machuca (metal líquido, vazio): só com os pés no chão. */
  private updateHazards(dt: number): void {
    const map = this.game.arena.current;
    if (!map?.hazards?.length) return;
    const p = this.game.player;
    if (p.position.y - 1.65 > 0.2) return;
    let dps = 0;
    for (const h of map.hazards) if (h.active && h.contains(p.position.x, p.position.z)) dps = Math.max(dps, h.dps);
    if (dps > 0) p.takeDamage(dps * dt);
  }

  private minimapData(): MinimapData | null {
    const map = this.game.arena.current;
    const mz = map?.maze;
    if (!this.level.minimap || !mz) return null;
    const p = this.game.player;
    const cores = this.objective instanceof CoresObjective ? this.objective : null;
    return {
      maze: mz,
      visited: this.visited,
      player: { x: p.position.x, z: p.position.z, yaw: p.yaw },
      cores: (map.coreSpots ?? []).map((s, i) => ({ x: s.x, z: s.z, taken: cores?.takenFlags[i] ?? false })),
      exit: map.exitSpot ? { x: map.exitSpot.x, z: map.exitSpot.z, active: cores?.isReturning ?? false } : null,
    };
  }

  private updateVisited(): void {
    const mz = this.game.arena.current?.maze;
    if (!mz) return;
    const p = this.game.player.position;
    const c = Math.floor((p.x - mz.originX) / mz.cell);
    const r = Math.floor((p.z - mz.originZ) / mz.cell);
    if (c >= 0 && c < mz.cols && r >= 0 && r < mz.rows) this.visited.add(r * mz.cols + c);
  }

  private applyDifficulty(): void {
    const d = this.difficulty;
    this.game.player.damageTakenMult = d.damageTaken;
    this.waves.configure({
      waves: this.level.waves,
      loop: this.level.loopWaves,
      breakSeconds: Math.max(2, Math.round(d.breakSeconds * PACE.breakMult)),
      countMult: d.enemyCount,
      hpMult: d.enemyHp,
      spawnIntervalMult: PACE.spawnIntervalMult,
    });
  }

  private isDifficultyUnlocked(id: DifficultyId): boolean {
    return id !== 'pesadelo' || this.progress.nightmareUnlocked;
  }

  private nextLevel(): LevelDef | undefined {
    const next = LEVELS[LEVELS.indexOf(this.level) + 1];
    return next && this.progress.isLevelUnlocked(next.id) ? next : undefined;
  }

  private refreshMenu(): void {
    const m: MenuModel = {
      lead: this.level.lead,
      levels: LEVELS.map((l) => ({
        id: l.id,
        label: `${l.number} ${l.name}`,
        locked: !this.progress.isLevelUnlocked(l.id),
        cleared: this.progress.clearedOn(l.id).length > 0,
      })),
      selectedLevel: this.level.id,
      difficulties: DIFFICULTIES.map((d) => ({
        id: d.id,
        label: d.name,
        hint: d.hint,
        locked: !this.isDifficultyUnlocked(d.id),
        lockHint: d.id === 'pesadelo' ? 'Pesadelo: vença todas as fases no Difícil para liberar' : undefined,
      })),
      selectedDifficulty: this.difficulty.id,
      paces: PACES.map((p) => ({ id: p.id, label: p.name, hint: p.hint })),
      selectedPace: PACE.id,
    };
    this.hud.setMenu(m);
  }

  // ---------- Colmeias (Fase 2) ----------
  private spawnHives(): void {
    if (this.level.objective.kind !== 'hives' || !this.combat) return;
    const spots = this.game.arena.hiveSpots;
    const o = this.level.objective;
    this.hives = spots.slice(0, o.count).map((p, i) => ({
      hive: this.combat!.spawnGroup('hive', p.clone(), 1, this.difficulty.enemyHp)[0] as unknown as Hive,
      // Primeiro bando sai escalonado, para as 3 não soltarem juntas.
      timer: o.spawnEvery * (0.5 + i * 0.35),
      wasps: [],
    }));
  }

  private updateHives(dt: number): void {
    const o = this.level.objective;
    if (o.kind !== 'hives' || !this.combat) return;
    // Conta pela vida da colmeia (não pelo abate): explosão de rastejador também derruba.
    const dead = this.hives.filter((s) => !s.hive.alive).length;
    while (this.hivesDestroyed < dead) this.onHiveDestroyed();
    if (this.game.state === 'victory') return;
    let alive = 0;
    for (const s of this.hives) s.wasps = s.wasps.filter((w) => w.alive);
    for (const s of this.hives) alive += s.wasps.length;
    for (const s of this.hives) {
      if (!s.hive.alive) continue;
      s.timer -= dt;
      s.hive.charge = THREE.MathUtils.clamp(1 - s.timer / o.spawnEvery, 0, 1);
      if (s.timer > 0) continue;
      s.timer = o.spawnEvery;
      if (alive >= o.maxWasps) continue;
      const n = Math.max(1, Math.round(o.waspsPerSpawn * this.difficulty.enemyCount));
      const from = s.hive.position.clone().add(new THREE.Vector3(0, 3, 0));
      const band = this.combat.spawnGroup('wasp', from, n, this.difficulty.enemyHp);
      s.wasps.push(...band);
      alive += band.length;
    }
  }

  private onHiveDestroyed(): void {
    const o = this.level.objective;
    if (o.kind !== 'hives') return;
    this.hivesDestroyed++;
    const left = o.count - this.hivesDestroyed;
    if (left > 0) {
      this.hud.showBanner('COLMEIA DESTRUÍDA', 2.5, `Faltam ${left}`);
      sfx.play('objective');
    } else {
      this.waves.stop();
      this.win();
    }
  }

  // ---------- Estações de vida ----------
  private updateStations(dt: number): void {
    const p = this.game.player;
    this.game.arena.healthStations.forEach((st, i) => {
      if (!st.isReady) {
        this.stationCooldown[i] = (this.stationCooldown[i] ?? STATION_COOLDOWN) - dt;
        if (this.stationCooldown[i] <= 0) st.setReady(true);
        return;
      }
      if (p.health >= p.maxHealth) return;
      const dx = p.position.x - st.position.x;
      const dz = p.position.z - st.position.z;
      const feet = p.position.y - 1.65;
      if (dx * dx + dz * dz > 1.1 * 1.1 || Math.abs(feet - st.position.y) > 1) return;
      const before = p.health;
      p.heal(STATION_HEAL);
      st.setReady(false);
      this.stationCooldown[i] = STATION_COOLDOWN;
      this.hud.showBanner(`+${Math.round(p.health - before)} DE VIDA`, 1.5);
      sfx.play('heal');
    });
  }

  // ---------- Fim de fase ----------
  private win(): void {
    this.stats.wavesCleared = Math.max(this.stats.wavesCleared, this.waves.wave);
    this.justUnlockedNightmare = this.progress.recordClear(this.level.id, this.difficulty.id);
    this.refreshMenu();
    this.game.end('victory');
  }

  private objectiveText(): string {
    const o = this.level.objective;
    if (this.objective) return this.objective.text();
    if (o.kind === 'hives') return `COLMEIAS ${this.hivesDestroyed}/${o.count}`;
    return `ONDA ${Math.max(1, this.waves.wave)}/${this.waves.totalWaves}`;
  }

  private onStateChange(s: GameState): void {
    if (s === 'victory' || s === 'defeat') {
      const st = this.stats;
      const acc = st.shotsFired > 0 ? Math.round((st.shotsHit / st.shotsFired) * 100) : 0;
      const min = Math.floor(st.timeSeconds / 60);
      const sec = Math.floor(st.timeSeconds % 60).toString().padStart(2, '0');
      const o = this.level.objective;
      const goal: [string, string] = this.objective
        ? this.objective.resultRow()
        : o.kind === 'hives'
          ? ['Colmeias destruídas', `${this.hivesDestroyed} / ${o.count}`]
          : ['Ondas concluídas', `${st.wavesCleared} / ${this.waves.totalWaves}`];
      const victory = s === 'victory';
      sfx.play(victory ? 'victory' : 'defeat');
      this.hud.setResult({
        victory,
        title: victory ? (this.objective ? this.objective.victoryTitle : o.kind === 'hives' ? 'JARDIM LIMPO' : 'ESTAÇÃO DEFENDIDA') : 'VOCÊ CAIU',
        rows: [
          ['Fase', `${this.level.number} ${this.level.name}`],
          ['Dificuldade', PACE.id === 'padrao' ? this.difficulty.name : `${this.difficulty.name} + ${PACE.name}`],
          goal,
          ['Inimigos abatidos', String(st.kills)],
          ['Precisão', `${acc}% (${st.shotsHit}/${st.shotsFired})`],
          ['Dano recebido', String(Math.round(st.damageTaken))],
          ['Tempo', `${min}:${sec}`],
        ],
        hasNext: victory && !!this.nextLevel(),
        note: victory && this.justUnlockedNightmare ? 'PESADELO DESBLOQUEADO' : undefined,
      });
    }
    if (s === 'menu') this.refreshMenu();
    this.updateMusic(s);
    this.hud.setState(s);
  }

  /** Música: calma no menu e entre ondas, combate nas ondas, final na última onda ou no chefe. */
  private combatIntensity(): Intensity {
    const last = !this.waves.looping && this.waves.wave >= this.waves.totalWaves;
    return this.level.objective.kind === 'boss' || last ? 'final' : 'combate';
  }

  private updateMusic(s: GameState): void {
    music.duck(s === 'paused');
    if (s === 'menu') music.play(this.level.id, 'calma');
    else if (s === 'playing') music.play(this.level.id, this.combatIntensity());
    else if (s === 'waveBreak') music.setIntensity('calma');
    else if (s === 'victory' || s === 'defeat') music.stop();
  }

  private onWaveEvent(e: WaveEvent): void {
    switch (e.type) {
      case 'waveStart':
        this.game.setPhase('playing');
        sfx.play('waveStart');
        music.setIntensity(this.combatIntensity());
        this.hud.showBanner(
          `ONDA ${e.wave}`,
          2,
          this.waves.looping ? 'Reforços chegando' : e.wave === this.waves.totalWaves ? 'Última onda' : undefined,
        );
        break;
      case 'waveCleared':
        this.stats.wavesCleared = e.wave;
        if (this.waves.looping || e.wave < this.waves.totalWaves) {
          const before = this.game.player.health;
          this.game.player.heal(this.difficulty.waveHeal);
          this.combat?.refillAmmo(WAVE_CLEAR_AMMO);
          const healed = Math.round(this.game.player.health - before);
          sfx.play('waveClear');
          this.hud.showBanner('ONDA CONCLUÍDA', 3, healed > 0 ? `+${healed} de vida · munição reposta` : 'Munição reposta');
          this.game.setPhase('waveBreak');
        }
        break;
      case 'allCleared':
        if (this.level.objective.kind === 'waves') this.win();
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
    const w = this.combat?.weapon;
    const breakLeft = this.waves.inBreak ? this.waves.breakRemaining : null;
    // Bipe nos 3 últimos segundos da contagem entre ondas.
    const sec = this.game.state === 'waveBreak' && breakLeft !== null ? Math.ceil(breakLeft) : 0;
    if (sec !== this.lastTick && sec > 0 && sec <= 3) sfx.play('tick');
    this.lastTick = sec;
    const remaining = this.waves.remaining;
    this.hud.update(
      {
        health: this.game.player.health,
        maxHealth: this.game.player.maxHealth,
        weaponName: w?.label ?? '',
        weaponSlot: this.combat?.arsenal.selected ?? 0,
        weaponCount: this.combat?.arsenal.weapons.length ?? 1,
        charge: w?.charge ?? 0,
        ammo: w?.ammo ?? 0,
        magazine: w?.magSize ?? 0,
        reserve: Math.floor(w?.reserve ?? 0),
        reloading: w?.reloading ?? false,
        reloadProgress: w?.reloadProgress ?? 0,
        objective: this.objectiveText(),
        detail:
          this.level.objective.kind !== 'waves'
            ? `onda ${Math.max(1, this.waves.wave)} - ${remaining} inimigos`
            : `${remaining} inimigos restantes`,
        countdown: this.game.state === 'waveBreak' ? breakLeft : null,
        prompt: this.game.state === 'playing' ? this.objective?.prompt() ?? null : null,
        minimap: this.minimapData(),
      },
      dt,
    );
  };
}
