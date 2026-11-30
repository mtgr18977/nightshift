import { Arena } from '../world/Arena';
import { Greenhouse, GREEN } from '../world/Greenhouse';
import { Foundry, FORGE } from '../world/Foundry';
import { Archive, ARCHIVE } from '../world/Archive';
import { CoreChamber, HEART_ROOM } from '../world/CoreChamber';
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
    }
  | { kind: 'valves'; hold: number; radius: number }
  | { kind: 'cores' }
  | { kind: 'boss' };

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
  /** Fase escura: lanterna presa à câmera. */
  flashlight?: boolean;
  /** Mostra o mini-mapa do labirinto. */
  minimap?: boolean;
}

/** 6 cores fixas em todas as fases (contorno, sombras, texto, dano). */
const FIXED = [PALETTE.noite, PALETTE.berinjela, PALETTE.ameixa, PALETTE.lilas, PALETTE.creme, PALETTE.coral];

/** Reforços da Estufa: rastejadores saindo da folhagem e drones; as vespas vêm das colmeias. */
const GREENHOUSE_WAVES: readonly WaveDef[] = [
  { enemies: { crawler: 3, drone: 2 }, hpMultiplier: 1.0, maxAlive: 4, spawnInterval: 1.6 },
  { enemies: { crawler: 4, drone: 3, specter: 1 }, hpMultiplier: 1.1, maxAlive: 5, spawnInterval: 1.4 },
  { enemies: { crawler: 5, drone: 3, sentinel: 1, prism: 1 }, hpMultiplier: 1.2, maxAlive: 6, spawnInterval: 1.2 },
];

/** Fundição: drones e rastejadores no chão, Sentinela e Prisma guardando o alto. */
const FOUNDRY_WAVES: readonly WaveDef[] = [
  { enemies: { drone: 3, crawler: 2 }, hpMultiplier: 1.1, maxAlive: 4, spawnInterval: 1.6 },
  { enemies: { drone: 3, crawler: 3, sentinel: 1 }, hpMultiplier: 1.2, maxAlive: 5, spawnInterval: 1.4 },
  { enemies: { drone: 4, crawler: 2, wasp: 5, prism: 1 }, hpMultiplier: 1.3, maxAlive: 6, spawnInterval: 1.2 },
];

/** Arquivo: emboscadas nas curvas (rastejadores, Espectro) e vespas nos corredores. */
const ARCHIVE_WAVES: readonly WaveDef[] = [
  { enemies: { crawler: 3, drone: 2 }, hpMultiplier: 1.2, maxAlive: 4, spawnInterval: 1.8 },
  { enemies: { crawler: 3, wasp: 5, specter: 1 }, hpMultiplier: 1.3, maxAlive: 5, spawnInterval: 1.5 },
  { enemies: { crawler: 4, drone: 2, sentinel: 1, specter: 1 }, hpMultiplier: 1.4, maxAlive: 6, spawnInterval: 1.3 },
];

/** Núcleo: só apoio, o perigo é o Coração. */
const CORE_WAVES: readonly WaveDef[] = [
  { enemies: { drone: 3, wasp: 5 }, hpMultiplier: 1.2, maxAlive: 4, spawnInterval: 1.8 },
  { enemies: { drone: 3, crawler: 2, prism: 1 }, hpMultiplier: 1.3, maxAlive: 4, spawnInterval: 1.6 },
  { enemies: { wasp: 10, drone: 2 }, hpMultiplier: 1.4, maxAlive: 5, spawnInterval: 1.5 },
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
  {
    id: 'fundicao',
    number: 3,
    name: 'Fundição',
    lead: 'O forno vai explodir. Abra as 3 válvulas de resfriamento: no chão, numa plataforma e no alto da torre.',
    palette: [...FIXED, ...Object.values(FORGE)],
    fog: { color: 0x2b2228, near: 18, far: 80 },
    makeMap: () => new Foundry(),
    waves: FOUNDRY_WAVES,
    loopWaves: true,
    objective: { kind: 'valves', hold: 4, radius: 1.8 },
  },
  {
    id: 'arquivo',
    number: 4,
    name: 'Arquivo',
    lead: 'Labirinto de servidores no escuro. Pegue os 3 núcleos de dados e volte à saída.',
    palette: [...FIXED, ...Object.values(ARCHIVE)],
    fog: { color: 0x14101d, near: 3, far: 22 },
    makeMap: () => new Archive(),
    waves: ARCHIVE_WAVES,
    loopWaves: true,
    objective: { kind: 'cores' },
    flashlight: true,
    minimap: true,
  },
  {
    id: 'nucleo',
    number: 5,
    name: 'Núcleo',
    lead: 'O Coração da estação acordou. Derrube-o antes que o chão desabe de vez.',
    palette: [...FIXED, ...Object.values(HEART_ROOM)],
    fog: { color: 0x1b1029, near: 20, far: 90 },
    makeMap: () => new CoreChamber(),
    waves: CORE_WAVES,
    loopWaves: true,
    objective: { kind: 'boss' },
  },
];

export function levelById(id: string | undefined): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}
