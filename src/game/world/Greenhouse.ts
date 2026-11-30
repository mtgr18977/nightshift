import * as THREE from 'three';
import { CONFIG } from '../config';
import { createRng, range } from './random';
import { makePanelTexture } from './textures';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import type { LevelMap } from './LevelMap';

/** Cores da Estufa (as 10 da fase + as fixas). Estão todas na paleta da fase. */
export const GREEN = {
  menta: 0x2fd67b,
  lima: 0xa6f04a,
  turquesa: 0x1fc9b8,
  musgo: 0x5e8c31,
  folha: 0x24452f,
  magenta: 0xff3ea5,
  rosa: 0xff8fd1,
  pessego: 0xff9e7a,
  violeta: 0x8b4dff,
  lavanda: 0xc59bff,
} as const;

type Cell = 'empty' | 'bed' | 'foliage' | 'tank' | 'hive';

/** Lado de cada célula da grade (m) e quantas células por lado. */
const CELL = 6;
const GRID = 6;

/**
 * Fase 2, Estufa: jardim hidropônico gerado por semente numa grade 6×6 de
 * células de 6 m. Cada célula sorteia canteiro baixo (cobertura, dá para
 * pular), folhagem alta (esconde, mas não para tiro), tanque d'água (sólido)
 * ou vazio. Obstáculos ocupam no máximo 4,4 m da célula, então sempre sobra
 * corredor de 1,6 m entre células vizinhas: todo ponto é alcançável.
 */
export class Greenhouse implements LevelMap {
  readonly group = new THREE.Group();
  readonly colliders: THREE.Box3[] = [];
  readonly colliderMeshes: THREE.Object3D[] = [];
  readonly droneSpawns: THREE.Vector3[] = [];
  readonly spawnPoint: THREE.Vector3;
  readonly spawnYaw = 0;
  readonly halfSize: number;
  /** Onde ficam as colmeias (no piso, centro da célula). */
  readonly hiveSpots: THREE.Vector3[] = [];

  private readonly rng: () => number;
  private readonly cells: Cell[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly leaves: { mesh: THREE.InstancedMesh; base: THREE.Matrix4[]; phase: number[] }[] = [];
  private time = 0;

  constructor(seed = 2027, hiveCount = 3) {
    this.rng = createRng(seed);
    this.halfSize = CONFIG.arena.size / 2;
    this.group.name = 'Greenhouse';
    this.spawnPoint = new THREE.Vector3(0, CONFIG.player.eyeHeight, this.halfSize - 2.5);

    this.planCells(hiveCount);
    this.buildLights();
    this.buildSky();
    this.buildFloor();
    this.buildWalls();
    this.buildRoof();
    this.buildCells();
    this.buildSpawns();

    this.group.updateMatrixWorld(true);
    for (const m of this.colliderMeshes) {
      if (m.name !== 'floor') this.colliders.push(new THREE.Box3().setFromObject(m));
    }
  }

  /** Folhagem balança devagar (em degraus, para combinar com o pixel art). */
  update(dt: number): void {
    this.time += dt;
    const step = Math.floor(this.time * 6) / 6;
    const m = new THREE.Matrix4();
    const r = new THREE.Matrix4();
    for (const l of this.leaves) {
      for (let i = 0; i < l.base.length; i++) {
        const a = Math.sin(step * 1.3 + l.phase[i]) * 0.06;
        r.makeRotationZ(a);
        m.copy(l.base[i]).multiply(r);
        l.mesh.setMatrixAt(i, m);
      }
      l.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    for (const l of this.leaves) l.mesh.dispose();
    this.geometries.clear();
  }

  // ---------------------------------------------------------------- ajudantes

  private mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.add(g);
    return g;
  }

  private solid(mesh: THREE.Mesh): THREE.Mesh {
    this.group.add(mesh);
    this.colliderMeshes.push(mesh);
    return mesh;
  }

  /** Centro (x, z) da célula. */
  private cellCenter(col: number, row: number): [number, number] {
    const start = -(GRID * CELL) / 2 + CELL / 2;
    return [start + col * CELL, start + row * CELL];
  }

  // ---------------------------------------------------------------- planta

  private planCells(hiveCount: number): void {
    // Linhas de baixo (z positivo) ficam perto do spawn do jogador.
    for (let row = 0; row < GRID; row++) {
      for (let col = 0; col < GRID; col++) {
        const nearSpawn = row >= GRID - 2 && (col === 2 || col === 3);
        let c: Cell = 'empty';
        if (!nearSpawn) {
          const r = this.rng();
          c = r < 0.3 ? 'bed' : r < 0.62 ? 'foliage' : r < 0.74 ? 'tank' : 'empty';
        } else if (row === GRID - 2 && this.rng() < 0.5) {
          c = 'foliage';
        }
        this.cells.push(c);
      }
    }

    // Colmeias: nas 4 linhas de cima, espalhadas (cada uma o mais longe possível das já escolhidas).
    const candidates: [number, number][] = [];
    for (let row = 0; row < GRID - 2; row++) for (let col = 0; col < GRID; col++) candidates.push([col, row]);
    const chosen: [number, number][] = [];
    // A primeira: a mais distante do spawn, com um pouco de sorteio entre as mais distantes.
    const far = candidates.filter(([, row]) => row === 0);
    chosen.push(far[Math.floor(this.rng() * far.length)]);
    while (chosen.length < hiveCount) {
      let best = candidates[0];
      let bestD = -1;
      for (const c of candidates) {
        const d = Math.min(...chosen.map((h) => Math.hypot(h[0] - c[0], h[1] - c[1])));
        const score = d + this.rng() * 0.6;
        if (score > bestD) {
          bestD = score;
          best = c;
        }
      }
      chosen.push(best);
    }
    for (const [col, row] of chosen) {
      this.cells[row * GRID + col] = 'hive';
      const [x, z] = this.cellCenter(col, row);
      this.hiveSpots.push(new THREE.Vector3(x, 0, z));
    }
  }

  // ---------------------------------------------------------------- construção

  private buildLights(): void {
    this.group.add(new THREE.HemisphereLight(GREEN.lavanda, GREEN.folha, 1.2));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 0.9));
    const key = new THREE.DirectionalLight(PALETTE.creme, 1.5);
    key.position.set(-10, 30, 6);
    this.group.add(key);
    // Luzes de cultivo: magenta (a cor clássica de estufa com LED).
    const h = this.halfSize - 6;
    for (const [x, z] of [[-h, -h], [h, -h], [-h, h], [h, h], [0, 0]]) {
      const l = new THREE.PointLight(GREEN.magenta, 30, 20, 1.6);
      l.position.set(x, 5.2, z);
      this.group.add(l);
    }
  }

  private buildSky(): void {
    const count = 1200;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = this.rng() * 2 - 1;
      const t = this.rng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = 160;
      pos[i * 3] = r * s * Math.cos(t);
      pos[i * 3 + 1] = Math.abs(r * u) * 0.9 + 10;
      pos[i * 3 + 2] = r * s * Math.sin(t);
    }
    const g = this.geo(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.group.add(new THREE.Points(g, this.mat(new THREE.PointsMaterial({ color: PALETTE.creme, size: 1, sizeAttenuation: false, fog: false }))));

    // Lua verde-lima com crateras em degraus.
    const moon = new THREE.Mesh(this.geo(new THREE.IcosahedronGeometry(14, 1)), this.mat(new THREE.MeshBasicMaterial({ color: GREEN.lima, fog: false })));
    moon.position.set(60, 70, -110);
    this.group.add(moon);
  }

  private buildFloor(): void {
    const size = CONFIG.arena.size;
    const t = makePanelTexture({ base: GREEN.folha, line: PALETTE.noite, divisions: 4, grime: 0.9, seed: 71 });
    this.textures.push(t);
    t.repeat.set(size / 4, size / 4);
    const floor = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(size, size)), this.mat(toon({ map: t })));
    floor.rotation.x = -Math.PI / 2;
    floor.name = 'floor';
    this.group.add(floor);
    this.colliderMeshes.push(floor);

    // Trilhas de grade metálica entre as células (só visual).
    const gridMat = this.mat(new THREE.MeshBasicMaterial({ color: PALETTE.ameixa }));
    const span = GRID * CELL;
    for (let i = 0; i <= GRID; i++) {
      const p = -span / 2 + i * CELL;
      const a = new THREE.Mesh(this.geo(new THREE.BoxGeometry(span, 0.02, 0.12)), gridMat);
      a.position.set(0, 0.01, p);
      const b = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.12, 0.02, span)), gridMat);
      b.position.set(p, 0.01, 0);
      this.group.add(a, b);
    }
  }

  private buildWalls(): void {
    const { size, wallHeight: h, wallThickness: t } = CONFIG.arena;
    const half = size / 2;
    // Parede de vidro: base sólida + caixilhos. Tudo colide (caixa única por lado).
    const tex = makePanelTexture({ base: GREEN.musgo, line: PALETTE.noite, divisions: 3, grime: 0.3, seed: 83 });
    this.textures.push(tex);
    tex.repeat.set(size / 6, 1);
    const glassMat = this.mat(toon({ map: tex, emissive: GREEN.turquesa, emissiveIntensity: 0.15 }));
    const frameMat = this.mat(toon({ color: PALETTE.lilas }));
    const walls: [number, number, number, number][] = [
      [0, -half - t / 2, size + 2 * t, t],
      [0, half + t / 2, size + 2 * t, t],
      [-half - t / 2, 0, t, size],
      [half + t / 2, 0, t, size],
    ];
    for (const [x, z, w, d] of walls) {
      const wall = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w, h, d)), glassMat);
      wall.position.set(x, h / 2, z);
      this.solid(wall);
      const alongX = w > d;
      const inward = alongX ? -Math.sign(z) : -Math.sign(x);
      // Montantes verticais a cada 4 m e travessa a 2,2 m.
      for (let p = -half; p <= half; p += 4) {
        const post = new THREE.Mesh(this.geo(new THREE.BoxGeometry(alongX ? 0.18 : 0.12, h, alongX ? 0.12 : 0.18)), frameMat);
        post.position.set(alongX ? p : x + inward * (t / 2 + 0.06), h / 2, alongX ? z + inward * (t / 2 + 0.06) : p);
        this.group.add(post);
      }
      const rail = new THREE.Mesh(this.geo(new THREE.BoxGeometry(alongX ? size : 0.12, 0.14, alongX ? 0.12 : size)), frameMat);
      rail.position.set(alongX ? 0 : x + inward * (t / 2 + 0.06), 2.2, alongX ? z + inward * (t / 2 + 0.06) : 0);
      this.group.add(rail);
    }
  }

  private buildRoof(): void {
    // Treliça do teto (aberta: dá para ver o céu) e barras de luz de cultivo penduradas.
    const { size, wallHeight: h } = CONFIG.arena;
    const beamMat = this.mat(toon({ color: PALETTE.ameixa }));
    const lampMat = this.mat(new THREE.MeshBasicMaterial({ color: GREEN.rosa }));
    for (let p = -size / 2; p <= size / 2; p += 5) {
      const b = new THREE.Mesh(this.geo(new THREE.BoxGeometry(size, 0.25, 0.25)), beamMat);
      b.position.set(0, h, p);
      this.group.add(b);
    }
    for (let p = -size / 2; p <= size / 2; p += 10) {
      const b = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.25, 0.25, size)), beamMat);
      b.position.set(p, h - 0.2, 0);
      this.group.add(b);
    }
    for (let row = 0; row < GRID; row++) {
      const [, z] = this.cellCenter(0, row);
      const lamp = new THREE.Mesh(this.geo(new THREE.BoxGeometry(size - 6, 0.12, 0.3)), lampMat);
      lamp.position.set(0, 5.6, z);
      this.group.add(lamp);
    }
  }

  private buildCells(): void {
    const bedTex = makePanelTexture({ base: PALETTE.vinho, line: PALETTE.noite, divisions: 2, grime: 0.5, seed: 91, rivets: true });
    this.textures.push(bedTex);
    const bedMat = this.mat(toon({ map: bedTex }));
    const soilMat = this.mat(toon({ color: PALETTE.berinjela }));
    const tankMat = this.mat(toon({ color: GREEN.turquesa, emissive: GREEN.turquesa, emissiveIntensity: 0.15 }));
    const bandMat = this.mat(toon({ color: PALETTE.lilas }));
    const padMat = this.mat(toon({ color: PALETTE.ameixa }));
    const glowMat = this.mat(new THREE.MeshBasicMaterial({ color: GREEN.magenta }));

    // Folhas: um InstancedMesh para lâminas altas e outro para brotos baixos.
    const blade = this.geo(new THREE.ConeGeometry(0.28, 1, 4).translate(0, 0.5, 0));
    const sprout = this.geo(new THREE.ConeGeometry(0.18, 1, 4).translate(0, 0.5, 0));
    const leafMat = this.mat(toon({ color: 0xffffff }));
    const blades: { m: THREE.Matrix4; c: number }[] = [];
    const sprouts: { m: THREE.Matrix4; c: number }[] = [];
    const leafColors = [GREEN.menta, GREEN.lima, GREEN.musgo, GREEN.menta];
    const flowerColors = [GREEN.rosa, GREEN.magenta, GREEN.pessego];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pushLeaf = (list: typeof blades, x: number, z: number, hgt: number, wid: number, color: number) => {
      e.set(range(this.rng, -0.25, 0.25), this.rng() * Math.PI * 2, range(this.rng, -0.25, 0.25));
      q.setFromEuler(e);
      list.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(wid, hgt, wid)), c: color });
    };

    for (let row = 0; row < GRID; row++) {
      for (let col = 0; col < GRID; col++) {
        const kind = this.cells[row * GRID + col];
        const [cx, cz] = this.cellCenter(col, row);
        const jx = range(this.rng, -0.4, 0.4);
        const jz = range(this.rng, -0.4, 0.4);
        switch (kind) {
          case 'bed': {
            // Canteiro 4,2 × 1,6 × 0,6 m: dá para pular (o pulo alcança ~0,75 m).
            const alongX = this.rng() < 0.5;
            const w = alongX ? 4.2 : 1.6;
            const d = alongX ? 1.6 : 4.2;
            const bed = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w, 0.6, d)), bedMat);
            bed.position.set(cx + jx * 0.5, 0.3, cz + jz * 0.5);
            this.solid(bed);
            const soil = new THREE.Mesh(this.geo(new THREE.BoxGeometry(w - 0.2, 0.04, d - 0.2)), soilMat);
            soil.position.set(bed.position.x, 0.61, bed.position.z);
            this.group.add(soil);
            const n = 8 + Math.floor(this.rng() * 6);
            for (let i = 0; i < n; i++) {
              const px = bed.position.x + range(this.rng, -(w - 0.4) / 2, (w - 0.4) / 2);
              const pz = bed.position.z + range(this.rng, -(d - 0.4) / 2, (d - 0.4) / 2);
              const flower = this.rng() < 0.25;
              pushLeaf(sprouts, px, pz, range(this.rng, 0.3, 0.6), 1, flower ? flowerColors[i % 3] : leafColors[i % 4]);
              sprouts.at(-1)!.m.elements[13] += 0.6; // em cima da terra
            }
            break;
          }
          case 'foliage': {
            // Moita alta: lâminas de 1,8 a 3,2 m num raio de ~2 m. Não colide e não para tiro.
            const n = 16 + Math.floor(this.rng() * 10);
            for (let i = 0; i < n; i++) {
              const a = this.rng() * Math.PI * 2;
              const r = Math.sqrt(this.rng()) * 2.1;
              pushLeaf(blades, cx + jx + Math.cos(a) * r, cz + jz + Math.sin(a) * r, range(this.rng, 1.8, 3.2), range(this.rng, 0.8, 1.5), leafColors[Math.floor(this.rng() * 4)]);
            }
            break;
          }
          case 'tank': {
            const tank = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(1.1, 1.1, 2.6, 8)), tankMat);
            tank.position.set(cx + jx, 1.3, cz + jz);
            this.solid(tank);
            for (const y of [0.5, 2.1]) {
              const band = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(1.16, 1.16, 0.14, 8)), bandMat);
              band.position.set(tank.position.x, y, tank.position.z);
              this.group.add(band);
            }
            break;
          }
          case 'hive': {
            // Base da colmeia: canteiro redondo baixo com brilho magenta; a colmeia (inimigo) nasce em cima.
            const pad = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(1.3, 1.5, 0.5, 6)), padMat);
            pad.position.set(cx, 0.25, cz);
            this.solid(pad);
            const ring = new THREE.Mesh(this.geo(new THREE.CylinderGeometry(1.32, 1.32, 0.06, 6)), glowMat);
            ring.position.set(cx, 0.5, cz);
            this.group.add(ring);
            // Raízes/folhas ao redor, para a colmeia parecer tomada pela praga.
            for (let i = 0; i < 10; i++) {
              const a = (i / 10) * Math.PI * 2 + this.rng() * 0.3;
              pushLeaf(sprouts, cx + Math.cos(a) * 1.8, cz + Math.sin(a) * 1.8, range(this.rng, 0.6, 1.4), 1.2, i % 3 === 0 ? GREEN.magenta : GREEN.musgo);
            }
            break;
          }
          case 'empty':
            if (this.rng() < 0.5) {
              // Tufos baixos, só enfeite.
              for (let i = 0; i < 5; i++) pushLeaf(sprouts, cx + range(this.rng, -2, 2), cz + range(this.rng, -2, 2), range(this.rng, 0.2, 0.5), 1, leafColors[i % 4]);
            }
            break;
        }
      }
    }

    for (const [list, g] of [[blades, blade], [sprouts, sprout]] as const) {
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(g, leafMat, list.length);
      const color = new THREE.Color();
      list.forEach((l, i) => {
        mesh.setMatrixAt(i, l.m);
        mesh.setColorAt(i, color.setHex(l.c));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      // Só as lâminas altas balançam (os brotos são muitos e baixos).
      if (list === blades) this.leaves.push({ mesh, base: list.map((l) => l.m), phase: list.map(() => this.rng() * Math.PI * 2) });
    }
  }

  private buildSpawns(): void {
    const h = this.halfSize - 2;
    for (const [x, z] of [[-h, -h], [0, -h], [h, -h], [-h, -4], [h, -4], [-h, 6], [h, 6]]) {
      this.droneSpawns.push(new THREE.Vector3(x, 2.5, z));
    }
  }
}
