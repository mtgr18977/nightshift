import { beforeEach, describe, expect, it } from 'vitest';
import { Progress, cleanProfileName } from '../src/game/levels/progress';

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

describe('nome dos perfis', () => {
  beforeEach(() => localStorage.clear());

  it('limpa o nome: maiúsculas, acentos do português, sem símbolos, até 12', () => {
    expect(cleanProfileName('  joão  da   silva ')).toBe('JOÃO DA SILV');
    expect(cleanProfileName('Ana_💥#2')).toBe('ANA2');
    expect(cleanProfileName('   ')).toBe('');
  });

  it('guarda o nome de outro perfil sem trocar o perfil em uso', () => {
    const p = new Progress(IDS);
    p.rename(2, 'Paulo');
    expect(p.slot).toBe(0);
    expect(p.name).toBeUndefined();
    const s = p.summaries()[2];
    expect(s.name).toBe('PAULO');
    expect(s.empty).toBe(false);
    p.load(2);
    expect(p.name).toBe('PAULO');
  });

  it('nome vazio volta para o padrão, e apagar o perfil apaga o nome', () => {
    const p = new Progress(IDS);
    p.rename(0, 'Teste');
    p.rename(0, '');
    expect(p.name).toBeUndefined();
    p.rename(1, 'X');
    p.erase(1);
    expect(p.summaries()[1].name).toBeUndefined();
  });

  it('o nome sobrevive ao progresso salvo depois', () => {
    const p = new Progress(IDS);
    p.rename(0, 'Ana');
    p.recordClear('a', 'normal');
    expect(new Progress(IDS).name).toBe('ANA');
  });
});
