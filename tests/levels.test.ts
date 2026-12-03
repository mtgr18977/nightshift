import { describe, expect, it } from 'vitest';
import { CHAPTERS, LEVELS } from '../src/game/levels/levels';

const KINDS = ['drone', 'crawler', 'sweeper', 'wasp', 'sentinel', 'guardian', 'hive', 'specter', 'prism', 'heart', 'loader'];

describe('arenas em data/', () => {
  it('ids únicos e códigos "capítulo-arena" em ordem', () => {
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(LEVELS.length);
    for (const c of CHAPTERS) c.arenas.forEach((l, i) => expect(l.code).toBe(`${l.chapter}-${i + 1}`));
  });

  it.each(LEVELS.map((l) => [l.id, l] as const))('%s: ondas válidas', (_id, l) => {
    expect(l.waves.length).toBeGreaterThan(0);
    for (const w of l.waves) {
      expect(w.maxAlive).toBeGreaterThan(0);
      expect(w.spawnInterval).toBeGreaterThan(0);
      expect(w.hpMultiplier).toBeGreaterThan(0);
      for (const [kind, n] of Object.entries(w.enemies)) {
        expect(KINDS).toContain(kind);
        expect(n).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it.each(LEVELS.map((l) => [l.id, l] as const))('%s: paleta de 16 cores e neblina coerente', (_id, l) => {
    expect(l.palette).toHaveLength(16);
    expect(l.fog.near).toBeLessThan(l.fog.far);
  });
});
