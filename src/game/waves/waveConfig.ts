import type { EnemyKind } from '../enemies/Enemy';

/** Uma onda. Os valores de cada arena ficam em data/arenas/<id>.json. */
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

/** Pausa entre ondas (segundos) e vida restaurada ao concluir uma onda. */
export const WAVE_BREAK_SECONDS = 4;
export const WAVE_CLEAR_HEAL = 25;
