import type { EnemyKind } from '../enemies/Enemy';

/** Parâmetros de balanceamento das ondas (um único lugar para ajustar). */
export interface WaveDef {
  /** Quantos de cada tipo entram na onda. Vespas contam por indivíduo. */
  enemies: Partial<Record<EnemyKind, number>>;
  /** Multiplicador de vida dos inimigos. */
  hpMultiplier: number;
  /** Máximo de grupos vivos ao mesmo tempo (um bando de vespas ocupa uma vaga). */
  maxAlive: number;
  /** Segundos entre um spawn e outro. */
  spawnInterval: number;
}

/** Vespas nascem em bandos deste tamanho. */
export const WASP_BAND = 5;

export const WAVES: readonly WaveDef[] = [
  { enemies: { drone: 4 }, hpMultiplier: 1.0, maxAlive: 3, spawnInterval: 1.6 },
  { enemies: { drone: 4, crawler: 4 }, hpMultiplier: 1.0, maxAlive: 5, spawnInterval: 1.4 },
  { enemies: { drone: 4, crawler: 3, wasp: 10, prism: 1 }, hpMultiplier: 1.2, maxAlive: 6, spawnInterval: 1.2 },
  { enemies: { drone: 4, crawler: 3, wasp: 5, sentinel: 1, specter: 1 }, hpMultiplier: 1.4, maxAlive: 7, spawnInterval: 1.0 },
  { enemies: { drone: 5, crawler: 4, wasp: 10, sentinel: 1, guardian: 1, specter: 2, prism: 2 }, hpMultiplier: 1.5, maxAlive: 8, spawnInterval: 0.9 },
];

/** Pausa entre ondas (segundos) e vida restaurada ao concluir uma onda. */
export const WAVE_BREAK_SECONDS = 4;
export const WAVE_CLEAR_HEAL = 25;
