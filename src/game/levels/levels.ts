import { Arena } from '../world/Arena';
import { MessHall } from '../world/MessHall';
import { Dormitory } from '../world/Dormitory';
import { Colosseum } from '../world/Colosseum';
import { NightMarket } from '../world/NightMarket';
import { Greenhouse, GREEN } from '../world/Greenhouse';
import { Foundry, FORGE } from '../world/Foundry';
import { Archive, ARCHIVE } from '../world/Archive';
import { CoreChamber, HEART_ROOM } from '../world/CoreChamber';
import type { LevelMap } from '../world/LevelMap';
import { PALETTE, PALETTE_LIST } from '../render/palette';
import type { WaveDef } from '../waves/waveConfig';
import type { EnemyKind } from '../enemies/Enemy';
import chaptersFile from '../../../data/chapters.json';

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
  | { kind: 'keycard' }
  /** Segurar a plataforma do elevador `hold` segundos (a `radius` m); depois, o Carregador. */
  | { kind: 'elevator'; hold: number; radius: number }
  | { kind: 'boss' };

export interface LevelDef {
  id: string;
  /** Posição na campanha (1..), contando todos os capítulos. */
  number: number;
  /** Capítulo (1..) e posição da arena dentro dele (1..). */
  chapter: number;
  arena: number;
  /** "1-2": capítulo e arena, como aparece no menu. */
  code: string;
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
  /** Caneca escondida (pé da caneca). */
  mug?: readonly [number, number, number];
}

/** 6 cores fixas em todas as fases (contorno, sombras, texto, dano). */
const FIXED = [PALETTE.noite, PALETTE.berinjela, PALETTE.ameixa, PALETTE.lilas, PALETTE.creme, PALETTE.coral];

/**
 * O desenho de cada mapa continua no código; o arquivo da arena diz qual usar
 * (campo "map"). A paleta vem junto, porque o mapa pinta com as cores dela.
 */
const MAPS: Record<string, { palette: readonly number[]; make(): LevelMap }> = {
  vigilia: { palette: PALETTE_LIST, make: () => new Arena() },
  refeitorio: { palette: PALETTE_LIST, make: () => new MessHall() },
  dormitorios: { palette: PALETTE_LIST, make: () => new Dormitory() },
  coliseu: { palette: PALETTE_LIST, make: () => new Colosseum() },
  mercado: { palette: PALETTE_LIST, make: () => new NightMarket() },
  estufa: { palette: [...FIXED, ...Object.values(GREEN)], make: () => new Greenhouse() },
  fundicao: { palette: [...FIXED, ...Object.values(FORGE)], make: () => new Foundry() },
  arquivo: { palette: [...FIXED, ...Object.values(ARCHIVE)], make: () => new Archive() },
  nucleo: { palette: [...FIXED, ...Object.values(HEART_ROOM)], make: () => new CoreChamber() },
};

/** Forma de data/arenas/<id>.json (ver data/README.md). */
interface ArenaFile {
  id: string;
  map: string;
  fog: { color: string; near: number; far: number };
  loopWaves: boolean;
  objective: ObjectiveDef;
  flashlight?: boolean;
  minimap?: boolean;
  mug?: [number, number, number];
  waves: { enemies: [string, number][]; hp: number; maxAlive: number; interval: number }[];
}

const ARENA_FILES = import.meta.glob<ArenaFile>('../../../data/arenas/*.json', { eager: true, import: 'default' });

function arenaFile(id: string): ArenaFile {
  const f = Object.values(ARENA_FILES).find((a) => a.id === id);
  if (!f) throw new Error(`data/arenas/${id}.json não existe`);
  return f;
}

function toLevel(f: ArenaFile, number: number, chapter: number, arena: number): LevelDef {
  const map = MAPS[f.map];
  if (!map) throw new Error(`arena ${f.id}: mapa "${f.map}" não existe`);
  return {
    id: f.id,
    number,
    chapter,
    arena,
    code: `${chapter}-${arena}`,
    palette: map.palette,
    fog: { color: parseInt(f.fog.color.replace('#', ''), 16), near: f.fog.near, far: f.fog.far },
    makeMap: map.make,
    waves: f.waves.map((w) => ({
      enemies: Object.fromEntries(w.enemies) as Partial<Record<EnemyKind, number>>,
      hpMultiplier: w.hp,
      maxAlive: w.maxAlive,
      spawnInterval: w.interval,
    })),
    loopWaves: f.loopWaves,
    objective: f.objective,
    flashlight: f.flashlight,
    minimap: f.minimap,
    mug: f.mug,
  };
}

export interface ChapterDef {
  id: string;
  /** 1.. */
  number: number;
  arenas: readonly LevelDef[];
}

/** Capítulos e arenas na ordem de data/chapters.json. */
export const CHAPTERS: readonly ChapterDef[] = (() => {
  let n = 0;
  return chaptersFile.chapters.map((c, ci) => ({
    id: c.id,
    number: ci + 1,
    arenas: c.arenas.map((id, ai) => toLevel(arenaFile(id), ++n, ci + 1, ai + 1)),
  }));
})();

/** A campanha inteira, em ordem: vencer uma arena libera a seguinte. */
export const LEVELS: readonly LevelDef[] = CHAPTERS.flatMap((c) => c.arenas);

export function levelById(id: string | undefined): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}

export function chapterOf(level: LevelDef): ChapterDef {
  return CHAPTERS[level.chapter - 1];
}
