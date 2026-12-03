import { beforeEach, describe, expect, it } from 'vitest';
import { Progress } from '../src/game/levels/progress';

const IDS = ['a', 'b', 'c'];

describe('Progress (jogo salvo)', () => {
  beforeEach(() => localStorage.clear());

  it('libera as fases em sequência', () => {
    const p = new Progress(IDS);
    expect(IDS.map((id) => p.isLevelUnlocked(id))).toEqual([true, false, false]);
    p.recordClear('a', 'facil');
    expect(IDS.map((id) => p.isLevelUnlocked(id))).toEqual([true, true, false]);
  });

  it('libera o Pesadelo só com todas no Difícil (e avisa uma vez)', () => {
    const p = new Progress(IDS);
    expect(p.recordClear('a', 'dificil')).toBe(false);
    expect(p.recordClear('b', 'normal')).toBe(false);
    expect(p.recordClear('c', 'dificil')).toBe(false);
    expect(p.nightmareUnlocked).toBe(false);
    expect(p.recordClear('b', 'dificil')).toBe(true);
    expect(p.recordClear('b', 'pesadelo')).toBe(false);
  });

  it('vencer apaga o ponto salvo', () => {
    const p = new Progress(IDS);
    p.saveCheckpoint({ level: 'a', difficulty: 'normal' } as never);
    expect(p.checkpoint).toBeDefined();
    p.recordClear('a', 'normal');
    expect(p.checkpoint).toBeUndefined();
  });

  it('guarda no navegador e lê de volta', () => {
    new Progress(IDS).recordClear('a', 'normal');
    expect(new Progress(IDS).clearedOn('a')).toEqual(['normal']);
  });

  it('perfis não se misturam', () => {
    const p = new Progress(IDS);
    p.recordClear('a', 'normal');
    p.load(1);
    expect(p.clearedOn('a')).toEqual([]);
    p.load(0);
    expect(p.clearedOn('a')).toEqual(['normal']);
  });

  it('save corrompido vira perfil vazio em vez de quebrar', () => {
    const p = new Progress(IDS);
    p.recordClear('a', 'normal');
    for (let i = 0; i < localStorage.length; i++) localStorage.setItem(localStorage.key(i)!, '{quebrado');
    const q = new Progress(IDS);
    expect(q.clearedOn('a')).toEqual([]);
    expect(q.isLevelUnlocked('a')).toBe(true);
  });

  it('canecas contam uma vez cada', () => {
    const p = new Progress(IDS);
    p.addMug('a', IDS);
    p.addMug('a', IDS);
    p.addMug('b', IDS);
    expect(p.mugCount(IDS)).toBe(2);
  });
});
