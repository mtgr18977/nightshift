/** Estados de alto nível da partida. */
export type GameState = 'menu' | 'playing' | 'paused' | 'waveBreak' | 'victory' | 'defeat';

/** Estados em que a simulação (movimento, IA, dano, tiro) avança. */
export const SIMULATING: ReadonlySet<GameState> = new Set<GameState>(['playing', 'waveBreak']);

/** Estatísticas exibidas na tela de resultado. */
export interface MatchStats {
  wavesCleared: number;
  kills: number;
  shotsFired: number;
  shotsHit: number;
  damageTaken: number;
  timeSeconds: number;
}

export function emptyStats(): MatchStats {
  return { wavesCleared: 0, kills: 0, shotsFired: 0, shotsHit: 0, damageTaken: 0, timeSeconds: 0 };
}
