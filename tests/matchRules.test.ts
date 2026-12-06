import { describe, expect, it } from 'vitest';
import { emptyStats } from '../src/game/GameState';
import { canSaveCheckpoint, checkpointStats } from '../src/game/matchRules';

describe('estatísticas do jogo salvo', () => {
  const start = { ...emptyStats(), kills: 10, shotsFired: 80, shotsHit: 40, damageTaken: 25, timeSeconds: 120 };
  const now = { ...start, kills: 14, shotsFired: 95, shotsHit: 48, damageTaken: 31, timeSeconds: 150 };

  it('no meio da onda guarda os abates do começo dela (a onda recomeça ao continuar)', () => {
    const s = checkpointStats(now, start, true);
    expect(s.kills).toBe(10);
    // Tiros, dano e tempo aconteceram de fato.
    expect(s.shotsFired).toBe(95);
    expect(s.damageTaken).toBe(31);
    expect(s.timeSeconds).toBe(150);
  });

  it('entre ondas guarda tudo como está', () => {
    expect(checkpointStats(now, start, false)).toEqual(now);
  });
});

describe('quando o jogo pode ser salvo', () => {
  const base = { inMatch: true, dead: false, finished: false, pendingStart: false };

  it('salva durante a partida', () => {
    expect(canSaveCheckpoint(base)).toBe(true);
  });

  it.each([
    ['fora da partida', { inMatch: false }],
    ['com o jogador morto', { dead: true }],
    ['depois da vitória', { finished: true }],
    ['antes do primeiro quadro', { pendingStart: true }],
  ])('não salva %s', (_name, patch) => {
    expect(canSaveCheckpoint({ ...base, ...patch })).toBe(false);
  });
});
