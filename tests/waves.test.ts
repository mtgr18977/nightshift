import { describe, expect, it } from 'vitest';
import { WaveManager, buildQueue, type WaveEvent } from '../src/game/waves/WaveManager';
import { WASP_BAND, type WaveDef } from '../src/game/waves/waveConfig';

const wave = (enemies: WaveDef['enemies'], maxAlive = 3): WaveDef => ({ enemies, hpMultiplier: 1, maxAlive, spawnInterval: 0.5 });

describe('buildQueue', () => {
  it('alterna os tipos e junta vespas em bandos', () => {
    const q = buildQueue(wave({ drone: 2, wasp: 7, crawler: 1 }));
    expect(q.map((u) => u.kind)).toEqual(['drone', 'wasp', 'crawler', 'drone', 'wasp']);
    expect(q.filter((u) => u.kind === 'wasp').map((u) => u.size)).toEqual([WASP_BAND, 7 - WASP_BAND]);
  });

  it('a dificuldade muda os comuns, mas não Sentinela e Guardião', () => {
    const q = buildQueue(wave({ drone: 4, sentinel: 1, guardian: 1 }), 1.5);
    const count = (k: string) => q.filter((u) => u.kind === k).reduce((n, u) => n + u.size, 0);
    expect(count('drone')).toBe(6);
    expect(count('sentinel')).toBe(1);
    expect(count('guardian')).toBe(1);
  });

  it('nunca zera um tipo comum que existia', () => {
    const q = buildQueue(wave({ drone: 1 }), 0.2);
    expect(q).toHaveLength(1);
  });
});

/** Inimigo de mentira: basta poder morrer. */
class Dummy {
  alive = true;
}

function setup(waves: WaveDef[], loop = false) {
  const events: WaveEvent[] = [];
  const all: Dummy[] = [];
  const wm = new WaveManager<Dummy>(
    (_kind, size) => {
      const g = Array.from({ length: size }, () => new Dummy());
      all.push(...g);
      return g;
    },
    (e) => events.push(e),
  );
  wm.configure({ waves, loop, breakSeconds: 2, countMult: 1, hpMult: 1 });
  const killAll = () => all.forEach((d) => (d.alive = false));
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.05) wm.update(0.05);
  };
  return { wm, events, all, killAll, run };
}

describe('WaveManager', () => {
  it('respeita o máximo de vivos ao mesmo tempo', () => {
    const { wm, all, run } = setup([wave({ drone: 6 }, 2)]);
    wm.start();
    run(10);
    expect(all).toHaveLength(2);
  });

  it('passa pelas ondas com pausa entre elas e termina', () => {
    const { wm, events, killAll, run } = setup([wave({ drone: 2 }), wave({ crawler: 1 })]);
    wm.start();
    run(2);
    killAll();
    run(0.1);
    expect(events.map((e) => e.type)).toEqual(['waveStart', 'waveCleared']);
    expect(wm.inBreak).toBe(true);
    run(2.5);
    killAll();
    run(1);
    killAll();
    run(0.1);
    expect(events.map((e) => e.type)).toEqual(['waveStart', 'waveCleared', 'waveStart', 'waveCleared', 'allCleared']);
  });

  it('com repetição, a última onda volta e a contagem continua', () => {
    const { wm, events, killAll, run } = setup([wave({ drone: 1 })], true);
    wm.start();
    for (let i = 0; i < 3; i++) {
      run(1);
      killAll();
      run(2.5);
    }
    expect(events.some((e) => e.type === 'allCleared')).toBe(false);
    expect(wm.wave).toBeGreaterThanOrEqual(3);
  });
});
