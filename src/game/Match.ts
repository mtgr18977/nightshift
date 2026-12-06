import { Cutscene, chapterIntro, chapterOutro } from './ui/Cutscene';
import * as THREE from 'three';
import type { Game, GameSystem } from './Game';
import { emptyStats, type GameState, type MatchStats } from './GameState';
import { canSaveCheckpoint, checkpointStats } from './matchRules';
import { HUD, type MenuModel, type MinimapData } from './ui/HUD';
import type { Enemy, EnemyKind } from './enemies/Enemy';
import type { Hive } from './enemies/Hive';
import { WaveManager, type WaveEnemy, type WaveEvent } from './waves/WaveManager';
import { CHAPTERS, LEVELS, chapterOf, levelById, type LevelDef } from './levels/levels';
import { onLanguageChange, t } from './i18n';
import { DIFFICULTIES, difficultyById, type Difficulty, type DifficultyId } from './levels/difficulty';
import { Progress, type Checkpoint } from './levels/progress';
import { PACE, PACES, setPace, type PaceId } from './pace';
import { sfx } from './audio/Sound';
import { music, themeFor, type Intensity } from './audio/Music';
import { ambience } from './audio/Ambience';
import { Mug } from './world/Mug';
import { SETTINGS, updateSettings } from './settings/settings';
import { BossObjective, CoresObjective, ElevatorObjective, ValvesObjective, type Objective, type ObjectiveHost } from './levels/objectives';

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
    readonly weapons: readonly { readonly label: string; ammo: number; reserve: number }[];
    select(i: number): void;
  };
  refillAmmo(fraction: number): void;
}

/** "Fase 2-1 Estufa, onda 3, Normal" para o Continuar e os perfis. */
function checkpointLabel(c: Checkpoint): string {
  const T = t();
  const l = levelById(c.level);
  const pace = c.pace === 'rapido' ? T.paces.rapido.name : null;
  return T.save.checkpoint(l.code, T.levels[l.id].name, c.wavesDone + 1, T.difficulties[difficultyById(c.difficulty).id].name, pace);
}

/** "hoje 18:40", "ontem 09:12" ou "28/11 21:05". */
function when(ms: number): string {
  const d = new Date(ms);
  const S = t().save;
  const hm = d.toLocaleTimeString(S.locale, { hour: '2-digit', minute: '2-digit' });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  if (diff === 0) return S.today(hm);
  if (diff === 1) return S.yesterday(hm);
  return `${d.toLocaleDateString(S.locale, { day: '2-digit', month: '2-digit' })} ${hm}`;
}

/** "1:05" a partir de segundos. */
function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Fração da reserva de cada arma devolvida ao fim de uma onda. */
const WAVE_CLEAR_AMMO = 0.4;

/** Distância mínima (m) entre o jogador e o ponto onde um inimigo nasce. */
const MIN_SPAWN_DISTANCE = 12;
/** Estação de vida: quanto cura e quanto tempo leva para voltar (s). PALPITE. */
const STATION_HEAL = 40;
const STATION_COOLDOWN = 30;

interface HiveSlot {
  /** Posição da colmeia na lista do mapa (para o jogo salvo). */
  spot: number;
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
  /** Estatísticas no começo da onda em andamento (o jogo salvo recomeça a onda). */
  private waveStartStats: MatchStats = emptyStats();
  /** Vitória já registrada nesta partida: win() não roda duas vezes e nada mais é salvo. */
  private finished = false;
  level: LevelDef;
  difficulty: Difficulty;

  private combat: CombatPort | null = null;
  private pendingStart = true;
  private hives: HiveSlot[] = [];
  /** Tempo até cada estação de vida voltar (s), pela ordem do mapa. */
  private stationCooldown: number[] = [];
  private hivesDestroyed = 0;
  /** Colmeias que já estavam destruídas no jogo salvo. */
  private hivesBefore: number[] = [];
  /** Jogo salvo a retomar na próxima partida (Continuar). */
  private resumeFrom: Checkpoint | null = null;
  /** Objetivo das fases 3 a 5 (válvulas, núcleos, chefe). */
  private objective: Objective | null = null;
  /** Tema do chefe tocando. */
  private bossMusic = false;
  /** Caneca escondida da arena (some depois de pega). */
  private mug: Mug | null = null;
  /** Fim de capítulo jogado em sequência: o resumo que a tela de resultado mostra. */
  private chapterDone: ReturnType<Progress['recordArena']> = undefined;
  /** Células do labirinto já visitadas (mini-mapa). */
  private visited = new Set<number>();
  private justUnlockedNightmare = false;
  private hudRaf = 0;
  /** Último segundo da contagem que já bipou. */
  private lastTick = 0;
  private lastFrame = performance.now();
  private readonly unsubscribers: (() => void)[] = [];

  private readonly container: HTMLElement;

  constructor(container: HTMLElement, private readonly game: Game) {
    this.container = container;
    this.level = LEVELS[0];
    this.difficulty = difficultyById('normal');
    this.readChoices();

    this.hud = new HUD(container, {
      onStart: () => this.startFromMenu(container),
      onContinue: () => this.continueSaved(),
      onResume: () => game.resume(),
      onRestart: () => this.startLevel(),
      onMenu: () => game.toMenu(),
      onSaveAndQuit: () => {
        this.saveCheckpoint();
        game.toMenu();
      },
      onSelectSlot: (slot) => this.selectSlot(slot),
      onRenameSlot: (slot, name) => {
        this.progress.rename(slot, name);
        this.refreshMenu();
      },
      onEraseSlot: (slot) => {
        this.progress.erase(slot);
        if (slot === this.progress.slot) this.selectSlot(slot);
        else this.refreshMenu();
      },
      onNext: () => {
        const next = this.nextLevel();
        if (next) this.select(next.id, this.difficulty.id);
        // Se a próxima abre um capítulo com abertura, a abertura toca antes.
        this.startFromMenu(container);
      },
      onSelectChapter: (id) => this.selectChapter(id),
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
    // Fechou a aba no meio da partida: salva onde estava.
    window.addEventListener('pagehide', this.onPageHide);
    this.applyLevel();
    this.refreshMenu();
    // Trocou o idioma nos ajustes: o menu remonta com os textos novos.
    this.unsubscribers.push(onLanguageChange(() => this.refreshMenu()));
    // Fica pedido: começa a tocar no primeiro clique ou tecla (o navegador exige um gesto).
    music.play(this.level.id, 'calma');
    this.hudRaf = requestAnimationFrame(this.tickHud);
  }

  setCombat(combat: CombatPort): void {
    this.combat = combat;
  }

  /** Fase, dificuldade e ritmo que o perfil usou por último. */
  private readChoices(): void {
    this.level = levelById(this.progress.lastLevel);
    if (!this.progress.isLevelUnlocked(this.level.id)) this.level = LEVELS[0];
    const last = this.progress.lastDifficulty;
    this.difficulty = difficultyById(last && this.isDifficultyUnlocked(last) ? last : 'normal');
    setPace((this.progress.pace as PaceId) ?? 'padrao');
    this.game.setFov(PACE.fov);
  }

  /** Troca de perfil (tela Perfis). */
  selectSlot(slot: number): void {
    const before = this.level;
    this.progress.load(slot);
    this.readChoices();
    if (this.level !== before) this.applyLevel();
    this.applyDifficulty();
    this.refreshMenu();
    if (this.game.state === 'menu') music.play(this.level.id, 'calma');
  }

  /** Continuar: volta à fase salva, com vida, munição, onda e objetivo de quando salvou. */
  continueSaved(): void {
    const c = this.progress.checkpoint;
    if (!c || !this.progress.isLevelUnlocked(c.level)) return;
    this.level = levelById(c.level);
    if (this.isDifficultyUnlocked(c.difficulty)) this.difficulty = difficultyById(c.difficulty);
    setPace(c.pace === 'rapido' ? 'rapido' : 'padrao');
    this.game.setFov(PACE.fov);
    this.progress.remember(this.level.id, this.difficulty.id);
    this.applyLevel();
    this.game.start();
    // game.start() já zerou tudo: agora põe o jogador, a vida e as armas como estavam.
    const p = this.game.player;
    p.spawn(new THREE.Vector3(...c.pos), c.yaw);
    p.health = Math.max(1, Math.min(p.maxHealth, c.health));
    const weapons = this.combat?.arsenal.weapons ?? [];
    c.ammo.forEach((a, i) => {
      const w = weapons[i];
      if (!w) return;
      w.ammo = a.ammo;
      w.reserve = a.reserve;
    });
    this.combat?.arsenal.select(c.weapon);
    this.stats = { ...emptyStats(), ...c.stats, wavesCleared: c.wavesDone };
    this.waveStartStats = { ...this.stats };
    this.resumeFrom = c;
  }

  /**
   * Salva a partida em andamento no perfil. Chamado ao fim de cada onda, a
   * cada passo do objetivo e em "Salvar e sair". Inimigos vivos não entram:
   * a onda em andamento recomeça ao continuar (e os abates dela também).
   */
  saveCheckpoint(): void {
    const ok = canSaveCheckpoint({ inMatch: this.game.inMatch, dead: this.game.player.dead, finished: this.finished, pendingStart: this.pendingStart });
    if (!ok) return;
    const p = this.game.player;
    const inWave = this.game.state === 'playing' || (this.game.state === 'paused' && !this.waves.inBreak);
    const restarts = inWave && this.waves.remaining > 0;
    const wavesDone = Math.max(0, this.waves.wave - (restarts ? 1 : 0));
    const st = checkpointStats(this.stats, this.waveStartStats, restarts);
    let objective: unknown;
    if (this.objective) objective = this.objective.save();
    else if (this.level.objective.kind === 'hives') objective = this.hives.filter((h) => !h.hive.alive).map((h) => h.spot).concat(this.hivesBefore);
    this.progress.saveCheckpoint({
      level: this.level.id,
      difficulty: this.difficulty.id,
      pace: PACE.id,
      wavesDone,
      health: p.health,
      pos: [p.position.x, p.position.y, p.position.z],
      yaw: p.yaw,
      weapon: this.combat?.arsenal.selected ?? 0,
      ammo: (this.combat?.arsenal.weapons ?? []).map((w) => ({ ammo: w.ammo, reserve: Math.floor(w.reserve) })),
      stats: { kills: st.kills, shotsFired: st.shotsFired, shotsHit: st.shotsHit, damageTaken: st.damageTaken, timeSeconds: st.timeSeconds },
      objective,
      savedAt: Date.now(),
    });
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
      const from = this.resumeFrom;
      this.resumeFrom = null;
      this.hivesBefore = from && Array.isArray(from.objective) && this.level.objective.kind === 'hives' ? (from.objective as number[]) : [];
      this.spawnHives();
      this.objective = this.makeObjective();
      this.objective?.start();
      if (from) {
        if (this.objective && from.objective !== undefined) this.objective.restore(from.objective);
        this.waves.resumeAfter(from.wavesDone);
        if (from.wavesDone > 0) this.game.setPhase('waveBreak');
        this.hud.showBanner(t().banner.gameLoaded, 2.5, from.wavesDone > 0 ? t().banner.waveIncoming(from.wavesDone + 1) : undefined);
      } else {
        this.waves.start();
      }
      // Cartão de título: "1-2 · Refeitório" no canto, por alguns segundos.
      this.hud.showTitleCard(`${this.level.code} · ${t().levels[this.level.id].name}`, 3);
    }
    this.stats.timeSeconds += dt;
    this.updateMug(dt);
    this.waves.update(dt);
    this.updateHives(dt);
    if (this.game.state !== 'victory') this.objective?.update(dt);
    // O chefe chegou (ou saiu): troca para o tema dele.
    const boss = !!this.objective?.bossActive;
    if (boss !== this.bossMusic) {
      this.bossMusic = boss;
      if (this.game.state === 'playing') music.play(this.musicId(), this.combatIntensity());
    }
    // Venceu neste quadro: estação, chão que machuca e morte não contam mais.
    if (this.finished) return;
    this.updateStations(dt);
    this.updateHazards(dt);
    this.updateVisited();
    if (this.game.player.dead) {
      this.game.end('defeat');
    }
  }

  reset(): void {
    this.applyDifficulty();
    this.placeMug();
    this.chapterDone = undefined;
    this.stats = emptyStats();
    this.waveStartStats = emptyStats();
    this.finished = false;
    this.hives = [];
    this.hivesDestroyed = 0;
    this.hivesBefore = [];
    this.objective = null;
    this.bossMusic = false;
    this.visited.clear();
    this.stationCooldown = [];
    for (const st of this.game.arena.healthStations) st.setReady(true);
    this.justUnlockedNightmare = false;
    this.pendingStart = true;
  }

  private onPageHide = (): void => this.saveCheckpoint();

  dispose(): void {
    window.removeEventListener('pagehide', this.onPageHide);
    cancelAnimationFrame(this.hudRaf);
    for (const u of this.unsubscribers) u();
    this.hud.dispose();
  }

  // ---------- Fase e dificuldade ----------
  /** Jogar no menu: na fase que abre um capítulo, a abertura toca antes; a partida começa no toque que a fecha. */
  private startFromMenu(container: HTMLElement): void {
    if (chapterIntro(this.level.id) === null) {
      this.startLevel();
      return;
    }
    (document.activeElement as HTMLElement | null)?.blur?.();
    new Cutscene(container, () => this.startLevel());
  }

  /** Toda partida começa com o mapa refeito (anéis caídos, válvulas e núcleos voltam). */
  private startLevel(): void {
    // Partida nova substitui o jogo salvo deste perfil.
    this.progress.clearCheckpoint();
    this.resumeFrom = null;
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
      checkpoint: () => this.saveCheckpoint(),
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
      case 'keycard':
        return new CoresObjective(host, 'keycard', [], [['crawler', 2], ['sweeper', 2]]);
      case 'boss':
        return new BossObjective(host);
      case 'elevator':
        return new ElevatorObjective(host, o.hold, o.radius);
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

  /** Escolheu um capítulo: fica na arena atual se for dele, senão na primeira. */
  private selectChapter(id: string): void {
    const ch = CHAPTERS.find((c) => c.id === id);
    if (!ch || chapterOf(this.level) === ch) return;
    this.select(ch.arenas[0].id, this.difficulty.id);
  }

  private nextLevel(): LevelDef | undefined {
    const next = LEVELS[LEVELS.indexOf(this.level) + 1];
    return next && this.progress.isLevelUnlocked(next.id) ? next : undefined;
  }

  private refreshMenu(): void {
    const total = LEVELS.length;
    const clearedCount = (id: string) => this.progress.clearedOn(id).length > 0;
    const c = this.progress.checkpoint;
    const T = t();
    const chapter = chapterOf(this.level);
    const m: MenuModel = {
      chapters: CHAPTERS.map((ch) => ({
        id: ch.id,
        label: `${ch.number} ${T.chapters[ch.id]}`,
        hint: ch.arenas.map((l) => T.levels[l.id].name).join(' · '),
        locked: !this.progress.isLevelUnlocked(ch.arenas[0].id),
        cleared: ch.arenas.every((l) => clearedCount(l.id)),
        clearedTag: T.menu.chapterCleared,
      })),
      selectedChapter: chapter.id,
      levels: chapter.arenas.map((l) => ({
        id: l.id,
        label: `${l.code} ${T.levels[l.id].name}`,
        hint: T.levels[l.id].lead,
        locked: !this.progress.isLevelUnlocked(l.id),
        cleared: clearedCount(l.id),
      })),
      selectedLevel: this.level.id,
      difficulties: DIFFICULTIES.map((d) => {
        const locked = !this.isDifficultyUnlocked(d.id);
        return { id: d.id, label: T.difficulties[d.id].name, hint: locked ? T.nightmareLocked : T.difficulties[d.id].hint, locked };
      }),
      selectedDifficulty: this.difficulty.id,
      paces: PACES.map((p) => ({ id: p.id, label: T.paces[p.id].name, hint: T.paces[p.id].hint, locked: false })),
      selectedPace: PACE.id,
      slot: this.progress.slot,
      slotName: this.progress.name,
      clearedLabel: `${LEVELS.filter((l) => clearedCount(l.id)).length}/${total}`,
      continueInfo: c && this.progress.isLevelUnlocked(c.level) ? checkpointLabel(c) : null,
      slots: this.progress.summaries().map((s) => ({
        slot: s.slot,
        name: s.name,
        empty: s.empty,
        active: s.slot === this.progress.slot,
        title: s.empty ? T.save.empty : T.save.clearedOf(s.cleared, total),
        detail: s.checkpoint
          ? T.save.saved(checkpointLabel(s.checkpoint), when(s.checkpoint.savedAt))
          : s.empty
            ? T.save.none
            : T.save.noRun(s.touchedAt ? when(s.touchedAt) : null),
      })),
    };
    this.hud.setMenu(m);
  }

  // ---------- Colmeias (Fase 2) ----------
  private spawnHives(): void {
    if (this.level.objective.kind !== 'hives' || !this.combat) return;
    const spots = this.game.arena.hiveSpots;
    const o = this.level.objective;
    this.hives = spots
      .slice(0, o.count)
      .map((p, i) => ({ p, i }))
      .filter(({ i }) => !this.hivesBefore.includes(i))
      .flatMap(({ p, i }) => {
        const hive = this.combat!.spawnGroup('hive', p.clone(), 1, this.difficulty.enemyHp)[0] as unknown as Hive | undefined;
        if (!hive) return [];
        // Primeiro bando sai escalonado, para as 3 não soltarem juntas.
        return [{ spot: i, hive, timer: o.spawnEvery * (0.5 + i * 0.35), wasps: [] }];
      });
    this.hivesDestroyed = this.hivesBefore.length;
  }

  private updateHives(dt: number): void {
    const o = this.level.objective;
    if (o.kind !== 'hives' || !this.combat) return;
    // Conta pela vida da colmeia (não pelo abate): explosão de rastejador também derruba.
    const dead = this.hivesBefore.length + this.hives.filter((s) => !s.hive.alive).length;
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
      this.hud.showBanner(t().banner.hiveDestroyed, 2.5, t().banner.left(left));
      sfx.play('objective');
      this.saveCheckpoint();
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
      this.hud.showBanner(t().banner.healthGained(Math.round(p.health - before)), 1.5);
      sfx.play('heal');
    });
  }

  // ---------- Fim de fase ----------
  /** Põe a caneca da arena no mapa, se ela ainda não foi achada neste perfil. */
  private placeMug(): void {
    this.mug?.dispose();
    this.mug = null;
    const at = this.level.mug;
    const map = this.game.arena.current;
    if (!at || !map || this.progress.hasMug(this.level.id)) return;
    this.mug = new Mug(new THREE.Vector3(...at));
    map.group.add(this.mug.group);
  }

  private updateMug(dt: number): void {
    const m = this.mug;
    if (!m) return;
    m.update(dt);
    const feet = this.game.player.position.clone();
    feet.y = this.game.player.feetY;
    if (!m.reach(feet)) return;
    m.dispose();
    this.mug = null;
    const ids = chapterOf(this.level).arenas.filter((a) => a.mug).map((a) => a.id);
    const n = this.progress.addMug(this.level.id, ids);
    const all = n === ids.length && !SETTINGS.weaponSkinUnlocked;
    if (all) updateSettings({ weaponSkinUnlocked: true });
    this.hud.showBanner(t().banner.mug, 2.5, all ? t().banner.mugsAll : t().banner.mugCount(n, ids.length));
    sfx.play('heal');
  }

  private win(): void {
    if (this.finished) return;
    this.finished = true;
    this.stats.wavesCleared = Math.max(this.stats.wavesCleared, this.waves.wave);
    const ch = chapterOf(this.level);
    const st = this.stats;
    this.chapterDone = this.progress.recordArena(ch.id, this.level.arena - 1, ch.arenas.length - 1, this.difficulty.id, {
      time: st.timeSeconds,
      kills: st.kills,
      shotsFired: st.shotsFired,
      shotsHit: st.shotsHit,
      damageTaken: st.damageTaken,
    });
    this.justUnlockedNightmare = this.progress.recordClear(this.level.id, this.difficulty.id);
    this.refreshMenu();
    this.game.end('victory');
    // Última arena do capítulo: o encerramento toca por cima da tela de resultado.
    if (this.level.arena === ch.arenas.length && chapterOutro(ch.id)) {
      window.setTimeout(() => {
        if (this.game.state !== 'victory') return;
        (document.activeElement as HTMLElement | null)?.blur?.();
        new Cutscene(this.container, () => this.hud.focusResult(), ch.id);
      }, 1500);
    }
  }

  private objectiveText(): string {
    const o = this.level.objective;
    if (this.objective) return this.objective.text();
    if (o.kind === 'hives') return t().hud.hivesOf(this.hivesDestroyed, o.count);
    return t().hud.waveOf(Math.max(1, this.waves.wave), this.waves.totalWaves);
  }

  private onStateChange(s: GameState): void {
    if (s === 'victory' || s === 'defeat') {
      const st = this.stats;
      const acc = st.shotsFired > 0 ? Math.round((st.shotsHit / st.shotsFired) * 100) : 0;
      const min = Math.floor(st.timeSeconds / 60);
      const sec = Math.floor(st.timeSeconds % 60).toString().padStart(2, '0');
      const o = this.level.objective;
      const T = t();
      const R = T.result;
      const goal: [string, string] = this.objective
        ? this.objective.resultRow()
        : o.kind === 'hives'
          ? [R.hivesDestroyed, `${this.hivesDestroyed} / ${o.count}`]
          : [R.wavesCleared, `${st.wavesCleared} / ${this.waves.totalWaves}`];
      const diff = T.difficulties[this.difficulty.id].name;
      const victory = s === 'victory';
      sfx.play(victory ? 'victory' : 'defeat');
      const done = victory ? this.chapterDone : undefined;
      const ch = chapterOf(this.level);
      const mugIds = ch.arenas.filter((a) => a.mug).map((a) => a.id);
      const run = done?.run;
      const runAcc = run && run.shotsFired > 0 ? Math.round((run.shotsHit / run.shotsFired) * 100) : 0;
      this.hud.setResult({
        victory,
        title: victory ? (this.objective ? this.objective.victoryTitle : o.kind === 'hives' ? R.gardenCleared : R.stationDefended) : R.youFell,
        // Fim de capítulo jogado em sequência: o resumo do capítulo inteiro.
        rows: done && run ? [
          [R.chapter, `${ch.number} ${T.chapters[ch.id]}`],
          [R.difficulty, PACE.id === 'padrao' ? diff : `${diff} + ${T.paces[PACE.id].name}`],
          [R.chapterTime, clock(run.time)],
          [R.best, done.record ? R.newBest(clock(done.best)) : clock(done.best)],
          [R.kills, String(run.kills)],
          [R.accuracy, `${runAcc}% (${run.shotsHit}/${run.shotsFired})`],
          ...(mugIds.length ? [[R.mugs, `${this.progress.mugCount(mugIds)} / ${mugIds.length}`] as [string, string]] : []),
        ] : [
          [R.level, `${this.level.code} ${T.levels[this.level.id].name}`],
          [R.difficulty, PACE.id === 'padrao' ? diff : `${diff} + ${T.paces[PACE.id].name}`],
          goal,
          [R.kills, String(st.kills)],
          [R.accuracy, `${acc}% (${st.shotsHit}/${st.shotsFired})`],
          [R.damageTaken, String(Math.round(st.damageTaken))],
          [R.time, `${min}:${sec}`],
        ],
        hasNext: victory && !!this.nextLevel(),
        canContinue: !victory && !!this.progress.checkpoint,
        note: victory && this.justUnlockedNightmare ? R.nightmareUnlocked : undefined,
      });
    }
    if (s === 'menu') this.refreshMenu();
    this.updateMusic(s);
    this.hud.setState(s);
  }

  /** Música: calma no menu e entre ondas, combate nas ondas, final na última onda ou no chefe. */
  private combatIntensity(): Intensity {
    const last = !this.waves.looping && this.waves.wave >= this.waves.totalWaves;
    return this.level.objective.kind === 'boss' || this.bossMusic || last ? 'final' : 'combate';
  }

  private musicId(): string {
    return themeFor(this.level.id, this.bossMusic);
  }

  private updateMusic(s: GameState): void {
    music.duck(s === 'paused');
    ambience.duck(s === 'paused');
    if (s === 'menu') music.play(this.level.id, 'calma');
    else if (s === 'playing') music.play(this.musicId(), this.combatIntensity());
    else if (s === 'waveBreak') music.setIntensity('calma');
    else if (s === 'victory' || s === 'defeat') music.stop();
    if (s === 'playing' || s === 'waveBreak') ambience.play(this.level.id);
    else if (s !== 'paused') ambience.stop();
  }

  private onWaveEvent(e: WaveEvent): void {
    switch (e.type) {
      case 'waveStart':
        this.waveStartStats = { ...this.stats };
        this.game.setPhase('playing');
        sfx.play('waveStart');
        music.setIntensity(this.combatIntensity());
        this.hud.showBanner(
          t().hud.wave(e.wave),
          2,
          this.waves.looping ? t().banner.reinforcements : e.wave === this.waves.totalWaves ? t().banner.lastWave : undefined,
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
          this.hud.showBanner(t().banner.waveCleared, 3, healed > 0 ? t().banner.healedAndAmmo(healed) : t().banner.ammo);
          this.game.setPhase('waveBreak');
          this.saveCheckpoint();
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
      if (points.length === 0) throw new Error(`Match: a fase ${this.level.id} não tem pontos de spawn.`);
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
            ? t().hud.waveEnemies(Math.max(1, this.waves.wave), remaining)
            : t().hud.enemiesLeft(remaining),
        countdown: this.game.state === 'waveBreak' ? breakLeft : null,
        prompt: this.game.state === 'playing' ? this.objective?.prompt() ?? null : null,
        minimap: this.minimapData(),
        yaw: this.game.player.yaw,
      },
      dt,
    );
  };
}
