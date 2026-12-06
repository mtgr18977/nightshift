import type { MatchStats } from './GameState';

/**
 * Regras do jogo salvo e do fim de partida, separadas do Match para poderem
 * ser testadas sem cena, HUD nem áudio.
 */

/**
 * Estatísticas que vão para o jogo salvo. Se a onda em andamento recomeça ao
 * continuar, os abates dela contariam duas vezes: vale o número de abates do
 * início da onda. Tiros, dano e tempo aconteceram de fato e ficam como estão.
 */
export function checkpointStats(now: MatchStats, waveStart: MatchStats, waveRestarts: boolean): MatchStats {
  return { ...now, kills: waveRestarts ? waveStart.kills : now.kills };
}

/** Pode gravar o jogo salvo agora? Nunca depois do fim da partida nem com o jogador morto. */
export function canSaveCheckpoint(s: { inMatch: boolean; dead: boolean; finished: boolean; pendingStart: boolean }): boolean {
  return s.inMatch && !s.dead && !s.finished && !s.pendingStart;
}
