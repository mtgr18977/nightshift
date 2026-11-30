/** Parâmetros de balanceamento das cinco ondas (um único lugar para ajustar). */
export interface WaveDef {
  /** Total de drones na onda. */
  count: number;
  /** Multiplicador de vida dos drones. */
  hpMultiplier: number;
  /** Máximo de drones vivos ao mesmo tempo. */
  maxAlive: number;
  /** Segundos entre um spawn e outro. */
  spawnInterval: number;
}

export const WAVES: readonly WaveDef[] = [
  { count: 4, hpMultiplier: 1.0, maxAlive: 3, spawnInterval: 1.6 },
  { count: 6, hpMultiplier: 1.0, maxAlive: 4, spawnInterval: 1.4 },
  { count: 8, hpMultiplier: 1.2, maxAlive: 5, spawnInterval: 1.2 },
  { count: 10, hpMultiplier: 1.4, maxAlive: 6, spawnInterval: 1.0 },
  { count: 12, hpMultiplier: 1.7, maxAlive: 7, spawnInterval: 0.9 },
];

/** Pausa entre ondas (segundos) e vida restaurada ao concluir uma onda. */
export const WAVE_BREAK_SECONDS = 4;
export const WAVE_CLEAR_HEAL = 25;
