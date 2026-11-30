import type { DifficultyId } from './difficulty';

/**
 * Progresso salvo no navegador (localStorage). Se o armazenamento falhar
 * (aba anônima, bloqueio), o jogo segue funcionando só na memória.
 *
 * Regras:
 *  - Fase 1 sempre liberada; cada fase vencida (em qualquer dificuldade) libera a próxima.
 *  - Pesadelo libera quando todas as fases foram vencidas no Difícil (ou no Pesadelo).
 */
const KEY = 'orbita.progress.v1';

interface Data {
  /** Por fase, as dificuldades em que ela já foi vencida. */
  cleared: Record<string, DifficultyId[]>;
  lastLevel?: string;
  lastDifficulty?: DifficultyId;
  /** Ritmo escolhido no menu ('padrao' | 'rapido'). */
  pace?: string;
}

export class Progress {
  private data: Data = { cleared: {} };

  constructor(private readonly levelIds: readonly string[]) {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Data>;
        if (parsed && typeof parsed.cleared === 'object' && parsed.cleared) this.data = { ...this.data, ...parsed, cleared: parsed.cleared };
      }
    } catch {
      /* sem armazenamento: fica só na memória */
    }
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

  /** Registra a vitória. Devolve true se isto acabou de liberar o Pesadelo. */
  recordClear(id: string, difficulty: DifficultyId): boolean {
    const before = this.nightmareUnlocked;
    const list = (this.data.cleared[id] ??= []);
    if (!list.includes(difficulty)) list.push(difficulty);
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
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* ignora */
    }
  }
}
