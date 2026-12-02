import type * as THREE from 'three';
import type { HealthStation } from './HealthStation';

/** Área do chão que machuca quem pisa (metal líquido, vazio). */
export interface Hazard {
  /** O ponto (x, z) do chão está dentro da área? */
  contains(x: number, z: number): boolean;
  /** Dano por segundo para quem estiver com os pés no chão (y < 0,35 m). */
  dps: number;
  active: boolean;
}

/** Labirinto, para o mini-mapa: paredes por célula (N, L, S, O). */
export interface MazeInfo {
  cols: number;
  rows: number;
  cell: number;
  originX: number;
  originZ: number;
  /** walls[row * cols + col] = [norte, leste, sul, oeste] (true = parede). */
  walls: readonly (readonly [boolean, boolean, boolean, boolean])[];
}

/**
 * O que todo mapa de fase entrega ao jogo. A Arena (Fase 1) e a Estufa
 * (Fase 2) implementam isto; o World copia os dados para listas estáveis.
 */
export interface LevelMap {
  readonly group: THREE.Group;
  /** Caixas sólidas (jogador e inimigos colidem). */
  readonly colliders: THREE.Box3[];
  /** Meshes sólidos para raycast (tiro, linha de visão), inclui o piso. */
  readonly colliderMeshes: THREE.Object3D[];
  readonly spawnPoint: THREE.Vector3;
  readonly spawnYaw: number;
  /** Pontos onde inimigos podem surgir (no ar; os de chão descem ao piso). */
  readonly droneSpawns: THREE.Vector3[];
  /** Metade do lado interno (m). */
  readonly halfSize: number;
  /** Até onde o jogador pode ir (m, metade do lado). Maior que halfSize quando há passagens fora da sala. */
  readonly playerBound?: number;
  /** Estações de vida (recompensa de exploração). */
  readonly healthStations?: readonly HealthStation[];
  /** Onde ficam as colmeias (só fases com esse objetivo). */
  readonly hiveSpots?: readonly THREE.Vector3[];
  /** Áreas que machucam (Fundição, Núcleo). */
  readonly hazards?: readonly Hazard[];
  /** Válvulas a abrir (Fundição): posição do pé da válvula. */
  readonly valveSpots?: readonly THREE.Vector3[];
  /** Núcleos de dados a coletar e a saída (Arquivo). */
  readonly coreSpots?: readonly THREE.Vector3[];
  readonly exitSpot?: THREE.Vector3;
  readonly maze?: MazeInfo;
  /** Plataforma do elevador a segurar (Mercado Noturno). */
  readonly elevatorSpot?: THREE.Vector3;
  /** Onde nasce o chefe (Núcleo, Mercado Noturno). */
  readonly bossSpot?: THREE.Vector3;
  /** Núcleo: derruba o anel externo `stage` (1 = mais externo). `warn` = só pisca. */
  dropRing?(stage: number, warn: boolean): void;
  /** Visual de objetivo: liga/desliga (válvula aberta, núcleo pego, saída ativa). */
  setMarker?(kind: 'valve' | 'core' | 'exit', index: number, state: number): void;
  /** Animação do cenário (opcional). */
  update?(dt: number, playerPos: THREE.Vector3): void;
  dispose(): void;
}
