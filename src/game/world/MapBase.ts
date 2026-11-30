import * as THREE from 'three';
import { CONFIG } from '../config';
import { createRng } from './random';
import { makePanelTexture, type PanelTextureOptions } from './textures';
import { toon, type ToonParams } from '../render/materials';
import { PALETTE } from '../render/palette';
import { HealthStation } from './HealthStation';
import type { Hazard, LevelMap } from './LevelMap';

/**
 * Base dos mapas das fases 3 a 5: guarda materiais, geometrias e texturas
 * para liberar tudo no dispose, e junta ajudantes repetidos (caixa sólida,
 * escada, estação de vida, céu, paredes externas).
 */
export abstract class MapBase implements LevelMap {
  readonly group = new THREE.Group();
  readonly colliders: THREE.Box3[] = [];
  readonly colliderMeshes: THREE.Object3D[] = [];
  readonly droneSpawns: THREE.Vector3[] = [];
  readonly healthStations: HealthStation[] = [];
  readonly hazards: Hazard[] = [];
  readonly halfSize = CONFIG.arena.size / 2;
  spawnPoint = new THREE.Vector3(0, CONFIG.player.eyeHeight, CONFIG.arena.size / 2 - 2.5);
  spawnYaw = 0;
  protected readonly rng: () => number;
  protected time = 0;
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries = new Set<THREE.BufferGeometry>();

  constructor(seed: number, name: string) {
    this.rng = createRng(seed);
    this.group.name = name;
  }

  /** Chamar no fim do construtor da subclasse: gera as caixas de colisão. */
  protected finish(): void {
    this.group.updateMatrixWorld(true);
    for (const m of this.colliderMeshes) {
      if (m.name !== 'floor') this.colliders.push(new THREE.Box3().setFromObject(m));
    }
  }

  update(dt: number, _playerPos?: THREE.Vector3): void {
    this.time += dt;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    for (const h of this.healthStations) h.dispose();
    this.geometries.clear();
  }

  // ---------------------------------------------------------------- ajudantes

  protected mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }
  protected toon(p: ToonParams): THREE.MeshToonMaterial {
    return this.mat(toon(p));
  }
  protected basic(color: number): THREE.MeshBasicMaterial {
    return this.mat(new THREE.MeshBasicMaterial({ color }));
  }
  protected geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.add(g);
    return g;
  }
  protected trackTexture(t: THREE.Texture): void {
    this.textures.push(t);
  }
  protected panel(opts: PanelTextureOptions, repeatX = 1, repeatY = 1): THREE.Texture {
    const t = makePanelTexture(opts);
    t.repeat.set(repeatX, repeatY);
    this.textures.push(t);
    return t;
  }

  /** Caixa sólida (colide e para tiro) com base em `y0`. */
  protected block(x: number, y0: number, z: number, w: number, h: number, d: number, m: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y0 + h / 2, z);
    this.group.add(mesh);
    this.colliderMeshes.push(mesh);
    return mesh;
  }

  /** Caixa só visual. */
  protected deco(x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w, h, d)), m);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    return mesh;
  }

  /**
   * Escada reta de degraus maciços (sobe andando: cada degrau ≤ 0,5 m).
   * Começa em (x, z), sobe na direção `dir` até `top`.
   */
  protected stairs(x: number, z: number, dir: 'x+' | 'x-' | 'z+' | 'z-', top: number, width: number, m: THREE.Material, edge?: THREE.Material, base = 0): void {
    const steps = Math.max(1, Math.ceil((top - base) / 0.45 - 1e-6));
    const rise = (top - base) / steps;
    const depth = 0.8;
    for (let i = 0; i < steps; i++) {
      const h = base + rise * (i + 1);
      const along = depth * i + depth / 2;
      const px = dir === 'x+' ? x + along : dir === 'x-' ? x - along : x;
      const pz = dir === 'z+' ? z + along : dir === 'z-' ? z - along : z;
      const alongX = dir[0] === 'x';
      this.block(px, 0, pz, alongX ? depth : width, h, alongX ? width : depth, m);
      if (edge) this.deco(px, h + 0.02, pz, alongX ? 0.08 : width + 0.02, 0.04, alongX ? width + 0.02 : 0.08, edge);
    }
  }

  protected station(p: THREE.Vector3, color?: number): HealthStation {
    const st = new HealthStation(p, color);
    this.group.add(st.group);
    this.healthStations.push(st);
    return st;
  }

  /** Paredes externas sólidas (quadrado de 40 m). */
  protected outerWalls(m: THREE.Material, height: number = CONFIG.arena.wallHeight): void {
    const half = this.halfSize;
    const t = CONFIG.arena.wallThickness;
    const size = half * 2;
    this.block(0, 0, -half - t / 2, size + 2 * t, height, t, m);
    this.block(0, 0, half + t / 2, size + 2 * t, height, t, m);
    this.block(-half - t / 2, 0, 0, t, height, size, m);
    this.block(half + t / 2, 0, 0, t, height, size, m);
  }

  /** Piso plano (só raycast, o jogador já trata y = 0). */
  protected floor(m: THREE.Material, size = this.halfSize * 2): THREE.Mesh {
    const f = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(size, size)), m);
    f.rotation.x = -Math.PI / 2;
    f.name = 'floor';
    this.group.add(f);
    this.colliderMeshes.push(f);
    return f;
  }

  protected stars(count = 1000, color: number = PALETTE.creme): void {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = this.rng() * 2 - 1;
      const t = this.rng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = 160 * s * Math.cos(t);
      pos[i * 3 + 1] = Math.abs(160 * u) * 0.9 + 10;
      pos[i * 3 + 2] = 160 * s * Math.sin(t);
    }
    const g = this.geo(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.group.add(new THREE.Points(g, this.mat(new THREE.PointsMaterial({ color, size: 1, sizeAttenuation: false, fog: false }))));
  }

  /** Área retangular que machuca. */
  protected rectHazard(minX: number, maxX: number, minZ: number, maxZ: number, dps: number): Hazard {
    const h: Hazard = { dps, active: true, contains: (x, z) => x >= minX && x <= maxX && z >= minZ && z <= maxZ };
    this.hazards.push(h);
    return h;
  }
}
