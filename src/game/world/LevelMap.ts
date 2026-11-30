import type * as THREE from 'three';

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
  /** Onde ficam as colmeias (só fases com esse objetivo). */
  readonly hiveSpots?: readonly THREE.Vector3[];
  /** Animação do cenário (opcional). */
  update?(dt: number, playerPos: THREE.Vector3): void;
  dispose(): void;
}
