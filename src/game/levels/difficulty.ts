/** Níveis de dificuldade. Pesadelo começa bloqueado (ver progress.ts). */
export type DifficultyId = 'facil' | 'normal' | 'dificil' | 'pesadelo';

export interface Difficulty {
  id: DifficultyId;
  name: string;
  /** Uma linha para o menu. */
  hint: string;
  /** Multiplica a vida dos inimigos (e das colmeias). */
  enemyHp: number;
  /** Multiplica o dano que o jogador recebe. */
  damageTaken: number;
  /** Multiplica quantos inimigos vêm por onda (drones, rastejadores, vespas). */
  enemyCount: number;
  /** Vida recuperada ao fim de cada onda. */
  waveHeal: number;
  /** Segundos de contagem regressiva entre ondas. */
  breakSeconds: number;
}

/** Números são PALPITE até alguém jogar as 4 dificuldades. */
export const DIFFICULTIES: readonly Difficulty[] = [
  { id: 'facil', name: 'Fácil', hint: 'Menos inimigos, menos dano', enemyHp: 0.75, damageTaken: 0.6, enemyCount: 0.8, waveHeal: 40, breakSeconds: 10 },
  { id: 'normal', name: 'Normal', hint: 'Como o jogo foi pensado', enemyHp: 1, damageTaken: 1, enemyCount: 1, waveHeal: 25, breakSeconds: 8 },
  { id: 'dificil', name: 'Difícil', hint: 'Mais inimigos, mais resistentes', enemyHp: 1.3, damageTaken: 1.35, enemyCount: 1.2, waveHeal: 15, breakSeconds: 6 },
  { id: 'pesadelo', name: 'Pesadelo', hint: 'Sem cura entre ondas', enemyHp: 1.6, damageTaken: 1.75, enemyCount: 1.4, waveHeal: 0, breakSeconds: 5 },
];

export function difficultyById(id: DifficultyId): Difficulty {
  return DIFFICULTIES.find((d) => d.id === id) ?? DIFFICULTIES[1];
}
