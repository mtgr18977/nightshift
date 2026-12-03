import type { DifficultyId } from './difficulty';

/**
 * Progresso salvo no navegador (localStorage), em 3 perfis. Se o armazenamento
 * falhar (aba anônima, bloqueio), o jogo segue funcionando só na memória.
 *
 * Regras:
 *  - Fase 1 sempre liberada; cada fase vencida (em qualquer dificuldade) libera a próxima.
 *  - Pesadelo libera quando todas as fases foram vencidas no Difícil (ou no Pesadelo).
 *  - Cada perfil guarda também um "ponto salvo" da partida em andamento (Continuar).
 */
const BASE_KEY = 'orbita.progress.v1';
const SLOT_KEY = 'orbita.slot';
export const SLOT_COUNT = 3;
/** Tamanho máximo do nome de um perfil. */
export const PROFILE_NAME_MAX = 12;

/**
 * Nome de perfil só com o que a fonte do jogo desenha: letras maiúsculas
 * (com os acentos do português), números, espaço e - . '
 */
export function cleanProfileName(raw: string): string {
  return onlyDrawable(raw).replace(/ +/g, ' ').trim().slice(0, PROFILE_NAME_MAX).trim();
}

/** Filtro enquanto se digita: maiúsculas e caracteres que a fonte desenha (mantém espaços). */
export function filterProfileName(raw: string): string {
  return onlyDrawable(raw).slice(0, PROFILE_NAME_MAX);
}

function onlyDrawable(raw: string): string {
  return raw.toLocaleUpperCase('pt-BR').replace(/[^A-Z0-9ÁÀÂÃÉÊÍÓÔÕÚÇ .'-]/g, '');
}

/** Perfil 1 usa a chave antiga, então quem já jogava não perde nada. */
function keyFor(slot: number): string {
  return slot === 0 ? BASE_KEY : `${BASE_KEY}.s${slot + 1}`;
}

/** Partida em andamento: o que o Continuar recupera. */
export interface Checkpoint {
  level: string;
  difficulty: DifficultyId;
  pace: string;
  /** Ondas já concluídas (a próxima começa depois de uma contagem). */
  wavesDone: number;
  health: number;
  /** Onde o jogador estava (olhos) e para onde olhava. */
  pos: [number, number, number];
  yaw: number;
  weapon: number;
  ammo: { ammo: number; reserve: number }[];
  stats: { kills: number; shotsFired: number; shotsHit: number; damageTaken: number; timeSeconds: number };
  /** Estado do objetivo da fase (colmeias, válvulas, núcleos, chefe). */
  objective?: unknown;
  /** Quando foi salvo (ms desde 1970). */
  savedAt: number;
}

interface Data {
  /** Por fase, as dificuldades em que ela já foi vencida. */
  cleared: Record<string, DifficultyId[]>;
  lastLevel?: string;
  lastDifficulty?: DifficultyId;
  /** Ritmo escolhido no menu ('padrao' | 'rapido'). */
  pace?: string;
  checkpoint?: Checkpoint;
  /** Última vez que o perfil foi usado (ms). */
  touchedAt?: number;
  /** Nome que o jogador deu ao perfil (vazio = "Perfil N"). */
  name?: string;
  /** Arenas cuja caneca já foi achada. */
  mugs?: string[];
  /** Capítulo jogado arena após arena (para o resumo no fim). */
  run?: ChapterRun;
  /** Melhor tempo de cada capítulo, por dificuldade (s). */
  chapterBest?: Record<string, Partial<Record<DifficultyId, number>>>;
}

/** Soma de um capítulo jogado em sequência, desde a primeira arena. */
export interface ChapterRun {
  chapter: string;
  difficulty: DifficultyId;
  /** Próxima arena esperada (0..). */
  next: number;
  time: number;
  kills: number;
  shotsFired: number;
  shotsHit: number;
  damageTaken: number;
}

/** Números de uma arena vencida, para somar ao capítulo. */
export interface ArenaTotals {
  time: number;
  kills: number;
  shotsFired: number;
  shotsHit: number;
  damageTaken: number;
}

function read(slot: number): Data | null {
  try {
    const raw = localStorage.getItem(keyFor(slot));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Data>;
    if (parsed && typeof parsed.cleared === 'object' && parsed.cleared) return { ...parsed, cleared: parsed.cleared } as Data;
  } catch {
    /* sem armazenamento */
  }
  return null;
}

/** Resumo de um perfil para a tela de perfis. */
export interface SlotSummary {
  slot: number;
  /** Nome dado pelo jogador, se houver. */
  name?: string;
  empty: boolean;
  /** Fases vencidas (em qualquer dificuldade). */
  cleared: number;
  checkpoint?: Checkpoint;
  touchedAt?: number;
}

export class Progress {
  private data: Data = { cleared: {} };
  private _slot = 0;

  constructor(private readonly levelIds: readonly string[]) {
    let slot = 0;
    try {
      slot = Number(localStorage.getItem(SLOT_KEY) ?? 0);
    } catch {
      /* ignora */
    }
    this.load(Number.isInteger(slot) && slot >= 0 && slot < SLOT_COUNT ? slot : 0);
  }

  /** Perfil em uso (0..SLOT_COUNT-1). */
  get slot(): number {
    return this._slot;
  }

  /** Troca de perfil: recarrega tudo daquele perfil. */
  load(slot: number): void {
    this._slot = slot;
    this.data = read(slot) ?? { cleared: {} };
    try {
      localStorage.setItem(SLOT_KEY, String(slot));
    } catch {
      /* ignora */
    }
  }

  summaries(): SlotSummary[] {
    return Array.from({ length: SLOT_COUNT }, (_, slot) => {
      const d = slot === this._slot ? this.data : read(slot);
      const cleared = d ? this.levelIds.filter((id) => (d.cleared[id] ?? []).length > 0).length : 0;
      const empty = !d || (cleared === 0 && !d.checkpoint && !d.touchedAt && !d.name);
      return { slot, name: d?.name, empty, cleared, checkpoint: d?.checkpoint, touchedAt: d?.touchedAt };
    });
  }

  /** Nome do perfil em uso (undefined = sem nome). */
  get name(): string | undefined {
    return this.data.name;
  }

  /** Dá nome a um perfil (o em uso ou outro). Nome vazio volta para "Perfil N". */
  rename(slot: number, raw: string): void {
    const name = cleanProfileName(raw);
    const d = slot === this._slot ? this.data : (read(slot) ?? { cleared: {} });
    if (name) d.name = name;
    else delete d.name;
    try {
      localStorage.setItem(keyFor(slot), JSON.stringify(d));
    } catch {
      /* sem armazenamento */
    }
  }

  /** Apaga um perfil inteiro (progresso e ponto salvo). */
  erase(slot: number): void {
    try {
      localStorage.removeItem(keyFor(slot));
    } catch {
      /* ignora */
    }
    if (slot === this._slot) this.data = { cleared: {} };
  }

  isLevelUnlocked(id: string): boolean {
    const i = this.levelIds.indexOf(id);
    if (i <= 0) return i === 0;
    return (this.data.cleared[this.levelIds[i - 1]] ?? []).length > 0;
  }

  clearedOn(id: string): readonly DifficultyId[] {
    return this.data.cleared[id] ?? [];
  }

  get nightmareUnlocked(): boolean {
    return this.levelIds.every((id) => {
      const c = this.data.cleared[id] ?? [];
      return c.includes('dificil') || c.includes('pesadelo');
    });
  }

  /** Registra a vitória (e apaga o ponto salvo). Devolve true se isto acabou de liberar o Pesadelo. */
  recordClear(id: string, difficulty: DifficultyId): boolean {
    const before = this.nightmareUnlocked;
    const list = (this.data.cleared[id] ??= []);
    if (!list.includes(difficulty)) list.push(difficulty);
    delete this.data.checkpoint;
    this.save();
    return !before && this.nightmareUnlocked;
  }

  get lastLevel(): string | undefined {
    return this.data.lastLevel;
  }
  get lastDifficulty(): DifficultyId | undefined {
    return this.data.lastDifficulty;
  }
  remember(level: string, difficulty: DifficultyId): void {
    this.data.lastLevel = level;
    this.data.lastDifficulty = difficulty;
    this.save();
  }

  get pace(): string | undefined {
    return this.data.pace;
  }
  set pace(id: string | undefined) {
    this.data.pace = id;
    this.save();
  }

  get checkpoint(): Checkpoint | undefined {
    return this.data.checkpoint;
  }
  saveCheckpoint(c: Checkpoint): void {
    this.data.checkpoint = c;
    this.save();
  }
  clearCheckpoint(): void {
    if (!this.data.checkpoint) return;
    delete this.data.checkpoint;
    this.save();
  }

  hasMug(id: string): boolean {
    return (this.data.mugs ?? []).includes(id);
  }
  /** Guarda a caneca achada. Devolve quantas das `ids` já foram achadas. */
  addMug(id: string, ids: readonly string[]): number {
    const list = (this.data.mugs ??= []);
    if (!list.includes(id)) list.push(id);
    this.save();
    return this.mugCount(ids);
  }
  mugCount(ids: readonly string[]): number {
    return ids.filter((id) => this.hasMug(id)).length;
  }

  /**
   * Arena `arena` (0..) do capítulo vencida: soma ao capítulo se veio em
   * sequência desde a primeira. Na última, devolve o capítulo completo (e
   * guarda o recorde); antes disso, undefined.
   */
  recordArena(chapter: string, arena: number, last: number, difficulty: DifficultyId, t: ArenaTotals): { run: ChapterRun; best: number; record: boolean } | undefined {
    const r = this.data.run;
    let run: ChapterRun | undefined;
    if (arena === 0) run = { chapter, difficulty, next: 0, time: 0, kills: 0, shotsFired: 0, shotsHit: 0, damageTaken: 0 };
    else if (r && r.chapter === chapter && r.difficulty === difficulty && r.next === arena) run = r;
    if (!run) {
      delete this.data.run;
      this.save();
      return undefined;
    }
    run.next = arena + 1;
    run.time += t.time;
    run.kills += t.kills;
    run.shotsFired += t.shotsFired;
    run.shotsHit += t.shotsHit;
    run.damageTaken += t.damageTaken;
    if (arena < last) {
      this.data.run = run;
      this.save();
      return undefined;
    }
    delete this.data.run;
    const bests = (this.data.chapterBest ??= {});
    const byDiff = (bests[chapter] ??= {});
    const before = byDiff[difficulty];
    const record = before === undefined || run.time < before;
    if (record) byDiff[difficulty] = run.time;
    this.save();
    return { run, best: byDiff[difficulty] ?? run.time, record };
  }

  /** Depuração pelo console: window.progress.unlockAll() / reset(). */
  unlockAll(): void {
    for (const id of this.levelIds) this.data.cleared[id] = ['facil', 'normal', 'dificil'];
    this.save();
  }
  reset(): void {
    this.data = { cleared: {} };
    this.save();
  }

  private save(): void {
    this.data.touchedAt = Date.now();
    try {
      localStorage.setItem(keyFor(this._slot), JSON.stringify(this.data));
    } catch {
      /* ignora */
    }
  }
}
