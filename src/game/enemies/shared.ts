import type * as THREE from 'three';

/** Geometrias compartilhadas entre todas as unidades de um tipo (criadas uma vez). */
const cache = new Map<string, THREE.BufferGeometry>();

export function sharedGeo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = cache.get(key) as T | undefined;
  if (!g) {
    g = make();
    cache.set(key, g);
  }
  return g;
}

/** Libera todas (só quando o jogo inteiro for encerrado). */
export function disposeEnemyGeometries(): void {
  for (const g of cache.values()) g.dispose();
  cache.clear();
}
