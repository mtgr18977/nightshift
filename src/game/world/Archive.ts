import * as THREE from 'three';
import { PALETTE } from '../render/palette';
import { MapBase } from './MapBase';
import type { MazeInfo } from './LevelMap';

/** Cores do Arquivo: violetas e cinzas frios, LEDs turquesa/menta/rosa. */
export const ARCHIVE = {
  violeta: 0x8b4dff,
  lavanda: 0xc59bff,
  rosa: 0xff8fd1,
  magenta: 0xff3ea5,
  turquesa: 0x1fc9b8,
  menta: 0x2fd67b,
  cinza: 0x5e5a78,
  grafite: 0x2a2838,
  malva: 0x9b6b9e,
  pessego: 0xff9e7a,
} as const;

const COLS = 9;
const ROWS = 9;
const CELL = 4;
const WALL_H = 3.2;
const WALL_T = 0.4;

type Walls = [boolean, boolean, boolean, boolean]; // N, L, S, O

/**
 * Fase 4, Arquivo: labirinto 9×9 de racks de servidor (células de 4 m),
 * gerado por busca em profundidade com semente; depois 15% das paredes
 * internas caem para criar laços. Escuro: só a lanterna e os LEDs iluminam.
 * Entre o labirinto e a parede da sala sobra um corredor de 2 m: duas paredes
 * da borda são falsas (dá para atravessar) e levam até ele.
 */
export class Archive extends MapBase {
  readonly coreSpots: THREE.Vector3[] = [];
  readonly exitSpot: THREE.Vector3;
  readonly maze: MazeInfo;
  readonly playerBound = 20;
  private readonly walls: Walls[] = [];
  private readonly coreMeshes: THREE.Mesh[] = [];
  private readonly coreLights: THREE.PointLight[] = [];
  private readonly exitMat: THREE.MeshBasicMaterial;
  private exitState = 0;
  private readonly fakeMats: THREE.MeshToonMaterial[] = [];

  constructor(seed = 4041) {
    super(seed, 'Archive');
    const ox = -(COLS * CELL) / 2;
    const oz = -(ROWS * CELL) / 2;
    const start = { col: 4, row: ROWS - 1 };
    const [sx, sz] = this.center(start.col, start.row);
    this.spawnPoint.set(sx, 1.65, sz);
    this.exitSpot = new THREE.Vector3(sx, 0, sz);

    this.carve();
    this.maze = { cols: COLS, rows: ROWS, cell: CELL, originX: ox, originZ: oz, walls: this.walls };

    const floorMat = this.toon({ map: this.panel({ base: ARCHIVE.grafite, line: PALETTE.noite, divisions: 2, grime: 0.6, seed: 41, pattern: 'tiles' }, 20, 20) });
    this.floor(floorMat);
    const roomMat = this.toon({ color: ARCHIVE.grafite });
    this.outerWalls(roomMat, 5);
    this.stars(400, ARCHIVE.lavanda);

    this.group.add(new THREE.HemisphereLight(ARCHIVE.lavanda, PALETTE.noite, 0.6));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 0.5));

    this.buildWalls();
    this.placeCores(start);
    this.exitMat = this.basic(ARCHIVE.cinza);
    const pad = new THREE.Mesh(this.geo(new THREE.RingGeometry(0.9, 1.4, 8)), this.exitMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(sx, 0.03, sz);
    this.group.add(pad);
    this.secretRing();
    this.spawns(start);
    this.finish();
  }

  update(dt: number): void {
    super.update(dt);
    const t = this.time;
    this.coreMeshes.forEach((m, i) => {
      if (!m.visible) return;
      m.rotation.y = Math.floor(t * 6) / 6 * 1.2 + i;
      m.position.y = 1.2 + Math.round(Math.sin(t * 2 + i) * 3) * 0.04;
    });
    // Saída: cinza até ativar; depois pisca menta.
    if (this.exitState === 1) this.exitMat.color.setHex(Math.floor(t * 4) % 2 ? ARCHIVE.menta : PALETTE.creme);
    // Paredes falsas: um LED rosa que pisca devagar (a pista para quem repara).
    for (const m of this.fakeMats) m.emissiveIntensity = Math.floor(t * 1.5) % 2 ? 0.35 : 0.05;
  }

  setMarker(kind: 'valve' | 'core' | 'exit', index: number, state: number): void {
    if (kind === 'core') {
      const m = this.coreMeshes[index];
      if (m) m.visible = state === 0;
      const l = this.coreLights[index];
      if (l) l.visible = state === 0;
    } else if (kind === 'exit') {
      this.exitState = state;
      if (state === 0) this.exitMat.color.setHex(ARCHIVE.cinza);
    }
  }

  // ---------------------------------------------------------------- labirinto

  private center(col: number, row: number): [number, number] {
    return [-(COLS * CELL) / 2 + CELL / 2 + col * CELL, -(ROWS * CELL) / 2 + CELL / 2 + row * CELL];
  }

  private carve(): void {
    for (let i = 0; i < COLS * ROWS; i++) this.walls.push([true, true, true, true]);
    const seen = new Array(COLS * ROWS).fill(false);
    const stack = [0];
    seen[0] = true;
    const dirs: [number, number, number, number][] = [
      [0, -1, 0, 2], // norte: parede 0 aqui, 2 no vizinho
      [1, 0, 1, 3],
      [0, 1, 2, 0],
      [-1, 0, 3, 1],
    ];
    while (stack.length) {
      const cur = stack[stack.length - 1];
      const c = cur % COLS;
      const r = Math.floor(cur / COLS);
      const opts = dirs.filter(([dc, dr]) => {
        const nc = c + dc;
        const nr = r + dr;
        return nc >= 0 && nc < COLS && nr >= 0 && nr < ROWS && !seen[nr * COLS + nc];
      });
      if (!opts.length) {
        stack.pop();
        continue;
      }
      const [dc, dr, w, nw] = opts[Math.floor(this.rng() * opts.length)];
      const next = (r + dr) * COLS + (c + dc);
      this.walls[cur][w] = false;
      this.walls[next][nw] = false;
      seen[next] = true;
      stack.push(next);
    }
    // Laços: derruba 15% das paredes internas restantes (leste e sul de cada célula).
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        if (c < COLS - 1 && this.walls[i][1] && this.rng() < 0.15) {
          this.walls[i][1] = false;
          this.walls[i + 1][3] = false;
        }
        if (r < ROWS - 1 && this.walls[i][2] && this.rng() < 0.15) {
          this.walls[i][2] = false;
          this.walls[i + COLS][0] = false;
        }
      }
    }
  }

  /** Distância em passos (busca em largura) de `from` até cada célula. */
  private distances(from: number): number[] {
    const d = new Array(COLS * ROWS).fill(-1);
    d[from] = 0;
    const q = [from];
    while (q.length) {
      const cur = q.shift()!;
      const c = cur % COLS;
      const r = Math.floor(cur / COLS);
      const w = this.walls[cur];
      const nbs: [boolean, number][] = [
        [!w[0] && r > 0, cur - COLS],
        [!w[1] && c < COLS - 1, cur + 1],
        [!w[2] && r < ROWS - 1, cur + COLS],
        [!w[3] && c > 0, cur - 1],
      ];
      for (const [ok, n] of nbs) {
        if (ok && d[n] < 0) {
          d[n] = d[cur] + 1;
          q.push(n);
        }
      }
    }
    return d;
  }

  private ledTexture(seed: number): THREE.Texture {
    // Frente de rack: fundo grafite, linhas de baias e LEDs de 1 px.
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
    ctx.fillStyle = hex(ARCHIVE.grafite);
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = hex(PALETTE.noite);
    for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1);
    ctx.fillRect(0, 0, 1, size);
    ctx.fillRect(16, 0, 1, size);
    let s = seed;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const leds = [ARCHIVE.turquesa, ARCHIVE.menta, ARCHIVE.rosa, ARCHIVE.lavanda];
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = hex(leds[Math.floor(rnd() * leds.length)]);
      ctx.fillRect(2 + Math.floor(rnd() * 28), 2 + Math.floor(rnd() * 7) * 4, 1, 1);
    }
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    this.trackTexture(t);
    return t;
  }

  private buildWalls(): void {
    const ox = -(COLS * CELL) / 2;
    const oz = -(ROWS * CELL) / 2;
    const rackMats = [0, 1, 2].map((i) => this.toon({ map: this.ledTexture(97 + i * 13), emissive: 0xffffff, emissiveIntensity: 0.0 }));
    const topMat = this.toon({ color: ARCHIVE.cinza });
    // Paredes falsas: duas na borda (oeste da célula (0,3) e leste da (8,6)).
    const fake = new Set(['W:0:3', 'E:8:6']);
    let k = 0;
    const seg = (x: number, z: number, alongX: boolean, key: string) => {
      const w = alongX ? CELL + WALL_T : WALL_T;
      const d = alongX ? WALL_T : CELL + WALL_T;
      const m = rackMats[k++ % rackMats.length];
      if (fake.has(key)) {
        const fm = this.toon({ map: (m.map as THREE.Texture), emissive: ARCHIVE.rosa, emissiveIntensity: 0.05 });
        this.fakeMats.push(fm);
        this.deco(x, WALL_H / 2, z, w, WALL_H, d, fm);
      } else {
        this.block(x, 0, z, w, WALL_H, d, m);
      }
      this.deco(x, WALL_H + 0.04, z, w, 0.08, d, topMat);
    };
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const w = this.walls[r * COLS + c];
        const x0 = ox + c * CELL;
        const z0 = oz + r * CELL;
        if (w[0]) seg(x0 + CELL / 2, z0, true, `N:${c}:${r}`);
        if (w[3]) seg(x0, z0 + CELL / 2, false, `W:${c}:${r}`);
        if (c === COLS - 1 && w[1]) seg(x0 + CELL, z0 + CELL / 2, false, `E:${c}:${r}`);
        if (r === ROWS - 1 && w[2]) seg(x0 + CELL / 2, z0 + CELL, true, `S:${c}:${r}`);
      }
    }
  }

  /** Três núcleos nas células mais distantes da entrada (e longe um do outro). */
  private placeCores(start: { col: number; row: number }): void {
    const d = this.distances(start.row * COLS + start.col);
    const cells = d.map((v, i) => ({ i, v })).sort((a, b) => b.v - a.v);
    const chosen: number[] = [];
    for (const { i } of cells) {
      if (chosen.length >= 3) break;
      const c = i % COLS;
      const r = Math.floor(i / COLS);
      if (chosen.every((j) => Math.abs((j % COLS) - c) + Math.abs(Math.floor(j / COLS) - r) >= 4)) chosen.push(i);
    }
    const coreMat = this.basic(ARCHIVE.turquesa);
    const geo = this.geo(new THREE.OctahedronGeometry(0.4, 0));
    for (const i of chosen) {
      const [x, z] = this.center(i % COLS, Math.floor(i / COLS));
      this.coreSpots.push(new THREE.Vector3(x, 0, z));
      const m = new THREE.Mesh(geo, coreMat);
      m.position.set(x, 1.2, z);
      this.group.add(m);
      this.coreMeshes.push(m);
      const l = new THREE.PointLight(ARCHIVE.turquesa, 8, 7, 2);
      l.position.set(x, 1.6, z);
      this.group.add(l);
      this.coreLights.push(l);
    }
  }

  /** Corredor de 2 m em volta do labirinto, com estações de vida em dois cantos. */
  private secretRing(): void {
    const h = this.halfSize;
    const lamp = this.basic(ARCHIVE.magenta);
    for (const [x, z] of [[-h + 1, -h + 1], [h - 1, h - 1], [-h + 1, h - 1], [h - 1, -h + 1]]) {
      this.deco(x, 3.5, z, 0.4, 0.1, 0.4, lamp);
      const l = new THREE.PointLight(ARCHIVE.magenta, 5, 7, 2);
      l.position.set(x, 3, z);
      this.group.add(l);
    }
    this.station(new THREE.Vector3(-h + 1, 0, -h + 1), ARCHIVE.menta);
    this.station(new THREE.Vector3(h - 1, 0, h - 1), ARCHIVE.menta);
  }

  /** Inimigos surgem no centro das células (os de chão descem ao piso). */
  private spawns(start: { col: number; row: number }): void {
    for (let r = 0; r < ROWS; r += 2) {
      for (let c = 0; c < COLS; c += 2) {
        if (Math.abs(c - start.col) + Math.abs(r - start.row) < 3) continue;
        const [x, z] = this.center(c, r);
        this.droneSpawns.push(new THREE.Vector3(x, 2.2, z));
      }
    }
  }
}
