import * as THREE from 'three';
import type { LevelMap } from './LevelMap';
import type { HealthStation } from './HealthStation';

/**
 * Fachada estável do mapa atual. Player, Combat e inimigos guardam referências
 * para estas listas; ao trocar de fase o conteúdo é trocado no lugar, e as
 * referências continuam válidas.
 */
export class World {
  readonly colliders: THREE.Box3[] = [];
  readonly colliderMeshes: THREE.Object3D[] = [];
  readonly droneSpawns: THREE.Vector3[] = [];
  readonly spawnPoint = new THREE.Vector3();
  spawnYaw = 0;
  halfSize = 20;
  playerBound = 20;
  private map: LevelMap | null = null;

  constructor(private readonly scene: THREE.Scene) {}

  get current(): LevelMap | null {
    return this.map;
  }

  get hiveSpots(): readonly THREE.Vector3[] {
    return this.map?.hiveSpots ?? [];
  }

  load(map: LevelMap): void {
    this.unload();
    this.map = map;
    this.scene.add(map.group);
    this.colliders.push(...map.colliders);
    this.colliderMeshes.push(...map.colliderMeshes);
    this.droneSpawns.push(...map.droneSpawns);
    this.spawnPoint.copy(map.spawnPoint);
    this.spawnYaw = map.spawnYaw;
    this.halfSize = map.halfSize;
    this.playerBound = map.playerBound ?? map.halfSize;
  }

  get healthStations(): readonly HealthStation[] {
    return this.map?.healthStations ?? [];
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    this.map?.update?.(dt, playerPos);
    for (const h of this.healthStations) h.update(dt);
  }

  unload(): void {
    this.map?.dispose();
    this.map = null;
    this.colliders.length = 0;
    this.colliderMeshes.length = 0;
    this.droneSpawns.length = 0;
  }

  dispose(): void {
    this.unload();
  }
}
