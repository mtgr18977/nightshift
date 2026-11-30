import { Arena } from '../world/Arena';
import { Greenhouse, GREEN } from '../world/Greenhouse';
import type { LevelMap } from '../world/LevelMap';
import { PALETTE, PALETTE_LIST } from '../render/palette';
import { CONFIG } from '../config';
import { WAVES, type WaveDef } from '../waves/waveConfig';

/** Como se vence a fase. */
export type ObjectiveDef =
  | { kind: 'waves' }
  | {
      kind: 'hives';
      count: number;
      /** Segundos entre bandos soltos por cada colmeia. */
      spawnEvery: number;
      /** Vespas por bando. */
      waspsPerSpawn: number;
      /** Teto de vespas vivas vindas das colmeias. */
      maxWasps: number;
    };

export interface LevelDef {
  id: string;
  number: number;
  name: string;
  /** Uma frase para o menu. */
  lead: string;
  /** 16 cores; a primeira é a do contorno (a mais escura). */
  palette: readonly number[];
  fog: { color: number; near: number; far: number };
  makeMap(): LevelMap;
  waves: readonly WaveDef[];
  /** Ondas recomeçam da última até o objetivo ser cumprido. */
  loopWaves: boolean;
  objective: ObjectiveDef;
}

/** 6 cores fixas em todas as fases (contorno, sombras, texto, dano). */
const FIXED = [PALETTE.noite, PALETTE.berinjela, PALETTE.ameixa, PALETTE.lilas, PALETTE.creme, PALETTE.coral];

/** Reforços da Estufa: rastejadores saindo da folhagem e drones; as vespas vêm das colmeias. */
const GREENHOUSE_WAVES: readonly WaveDef[] = [
  { enemies: { crawler: 3, drone: 2 }, hpMultiplier: 1.0, maxAlive: 4, spawnInterval: 1.6 },
  { enemies: { crawler: 4, drone: 3, specter: 1 }, hpMultiplier: 1.1, maxAlive: 5, spawnInterval: 1.4 },
  { enemies: { crawler: 5, drone: 3, sentinel: 1, prism: 1 }, hpMultiplier: 1.2, maxAlive: 6, spawnInterval: 1.2 },
];

export const LEVELS: readonly LevelDef[] = [
  {
    id: 'vigilia',
    number: 1,
    name: 'Vigília',
    lead: 'Sobreviva a 5 ondas de máquinas corrompidas na arena da estação.',
    palette: PALETTE_LIST,
    fog: { color: CONFIG.colors.fog, near: 24, far: 95 },
    makeMap: () => new Arena(),
    waves: WAVES,
    loopWaves: false,
    objective: { kind: 'waves' },
  },
  {
    id: 'estufa',
    number: 2,
    name: 'Estufa',
    lead: 'Pragas tomaram o jardim. Destrua as 3 colmeias antes que as vespas tomem tudo.',
    palette: [...FIXED, ...Object.values(GREEN)],
    fog: { color: 0x2a1a3a, near: 16, far: 75 },
    makeMap: () => new Greenhouse(),
    waves: GREENHOUSE_WAVES,
    loopWaves: true,
    objective: { kind: 'hives', count: 3, spawnEvery: 9, waspsPerSpawn: 3, maxWasps: 12 },
  },
];

export function levelById(id: string | undefined): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}
