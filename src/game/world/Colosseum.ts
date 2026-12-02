import * as THREE from 'three';
import { PALETTE } from '../render/palette';
import { MapBase } from './MapBase';

/** Uma troca de desenho do piso a cada tantos segundos; aviso nos últimos. */
export const LIFT_CYCLE = 20;
export const LIFT_WARN = 2.5;
export const LIFT_SPEED = 1.2;
/** Alturas de cada nível do piso (m). */
export const LIFT_LEVELS = [0.02, 1.5, 3];
/**
 * Desenhos do piso central, 5 × 5 blocos de 4 m (linhas de norte a sul,
 * colunas de oeste a leste). 0 = no chão, 1 = 1,5 m, 2 = 3 m.
 */
export const LIFT_PATTERNS = [
  '10001 00000 00000 00000 10001',
  '01010 10101 01010 10101 01010',
  '22022 20002 00000 20002 22022',
  '00200 01210 22222 01210 00200',
  '12021 20002 00100 20002 12021',
  '21012 10001 00000 10001 21012',
].map((p) => p.replace(/ /g, '').split('').map(Number));

/** Desenho ativo e o próximo, no tempo `t` (s) da fase. */
export function liftPattern(t: number): { now: number; next: number; warn: boolean } {
  const i = Math.floor(t / LIFT_CYCLE);
  return { now: i % LIFT_PATTERNS.length, next: (i + 1) % LIFT_PATTERNS.length, warn: t - i * LIFT_CYCLE >= LIFT_CYCLE - LIFT_WARN };
}

interface Lift {
  mesh: THREE.Mesh;
  box: THREE.Box3;
  edge: THREE.MeshBasicMaterial;
  cell: number;
  x: number;
  z: number;
  /** Altura atual do topo (m). */
  y: number;
}

const LIFT_H = 4;
const CELL = 4;

/**
 * Arena 1-4, Coliseu: piso central de 5 × 5 blocos que sobem e descem em
 * desenhos diferentes a cada 20 s (as bordas piscam antes de mudar).
 * Arquibancadas de 4 degraus a leste e a oeste servem de rota alta. Um telão
 * na parede norte esconde, atrás dele, a passarela da sala do placar, com
 * estação de vida: sobe-se pela arquibancada leste e por uma caixa de câmera.
 */
export class Colosseum extends MapBase {
  private readonly lifts: Lift[] = [];

  constructor(seed = 1404) {
    super(seed, 'Colosseum');
    const h = this.halfSize;
    this.spawnPoint.set(0, 1.65, h - 3);

    const floorMat = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 4, grime: 0.5, seed: 141, pattern: 'tiles' }, h / 2, h / 2) });
    this.floor(floorMat);
    const wall = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.6, seed: 142 }, 10, 1) });
    this.outerWalls(wall, 9);
    this.stars(700);

    this.lights();
    this.stands();
    this.screen();
    this.gate();
    for (const [x, z] of [[-17, -17], [17, -17], [-17, 17], [17, 17], [-12, 0], [12, 0], [0, -14], [-6, 14], [6, 14], [0, 0]]) {
      this.droneSpawns.push(new THREE.Vector3(x, x === 0 && z === 0 ? 6 : 3, z));
    }
    this.finish();
    this.buildLifts();
  }

  update(dt: number): void {
    super.update(dt);
    const { now, next, warn } = liftPattern(this.time);
    const blink = Math.floor(this.time * 6) % 2 === 0;
    for (const l of this.lifts) {
      const target = LIFT_LEVELS[LIFT_PATTERNS[now][l.cell]];
      const d = target - l.y;
      l.y += Math.sign(d) * Math.min(Math.abs(d), LIFT_SPEED * dt);
      l.mesh.position.y = l.y - LIFT_H / 2;
      l.box.min.y = l.y - LIFT_H;
      l.box.max.y = l.y;
      const changing = warn && LIFT_PATTERNS[next][l.cell] !== LIFT_PATTERNS[now][l.cell];
      l.edge.color.setHex(changing ? (blink ? PALETTE.coral : PALETTE.creme) : l.y > 0.1 ? PALETTE.lima : PALETTE.ameixa);
    }
  }

  // ---------------------------------------------------------------- partes

  private lights(): void {
    this.group.add(new THREE.HemisphereLight(PALETTE.creme, PALETTE.berinjela, 1.0));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 0.8));
    const key = new THREE.DirectionalLight(PALETTE.pessego, 1.0);
    key.position.set(10, 30, 6);
    this.group.add(key);
    // Refletores nos cantos.
    for (const [x, z] of [[-17, -17], [17, -17], [-17, 17], [17, 17]]) {
      const l = new THREE.PointLight(PALETTE.pessego, 14, 22, 1.4);
      l.position.set(x, 8, z);
      this.group.add(l);
    }
  }

  /** Piso central: 25 blocos de 4 m que sobem e descem (fora do finish, porque se movem). */
  private buildLifts(): void {
    const top = this.toon({ map: this.panel({ base: PALETTE.lilas, line: PALETTE.ameixa, divisions: 2, grime: 0.4, seed: 143, rivets: true }, 1, 1) });
    const geo = this.geo(new THREE.BoxGeometry(CELL - 0.1, LIFT_H, CELL - 0.1));
    const edgeGeo = this.geo(new THREE.BoxGeometry(CELL - 0.06, 0.06, CELL - 0.06));
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const x = (c - 2) * CELL;
        const z = (r - 2) * CELL;
        const y = LIFT_LEVELS[LIFT_PATTERNS[0][r * 5 + c]];
        const mesh = new THREE.Mesh(geo, top);
        mesh.position.set(x, y - LIFT_H / 2, z);
        const edge = this.basic(PALETTE.ameixa);
        const rim = new THREE.Mesh(edgeGeo, edge);
        rim.position.y = LIFT_H / 2 - 0.02;
        rim.scale.set(1, 1, 1);
        mesh.add(rim);
        this.group.add(mesh);
        this.colliderMeshes.push(mesh);
        const box = new THREE.Box3(new THREE.Vector3(x - (CELL - 0.1) / 2, y - LIFT_H, z - (CELL - 0.1) / 2), new THREE.Vector3(x + (CELL - 0.1) / 2, y, z + (CELL - 0.1) / 2));
        this.colliders.push(box);
        this.lifts.push({ mesh, box, edge, cell: r * 5 + c, x, z, y });
      }
    }
  }

  /** Arquibancadas de 4 degraus a leste e a oeste. A leste, vai até a parede norte. */
  private stands(): void {
    const h = this.halfSize;
    const seat = this.toon({ map: this.panel({ base: PALETTE.vinho, line: PALETTE.noite, divisions: 2, grime: 0.5, seed: 144 }, 6, 1) });
    const trim = this.basic(PALETTE.turquesa);
    for (const s of [-1, 1]) {
      const z0 = s > 0 ? -h : -12;
      const z1 = 12;
      for (let i = 0; i < 4; i++) {
        const inner = 14.5 + i * 1.4;
        const w = h - inner;
        const top = 0.45 * (i + 1);
        this.block(s * (inner + w / 2), 0, (z0 + z1) / 2, w, top, z1 - z0, seat);
        this.deco(s * (inner + 0.03), top + 0.02, (z0 + z1) / 2, 0.08, 0.04, z1 - z0, trim);
      }
    }
  }

  /** Telão na parede norte; atrás dele, a passarela da sala do placar. */
  private screen(): void {
    const h = this.halfSize;
    const frame = this.toon({ color: PALETTE.vinho });
    this.deco(0, 6, -h + 1.5, 12.4, 4.4, 0.2, frame);
    const bars = [PALETTE.magenta, PALETTE.turquesa, PALETTE.lima, PALETTE.laranja];
    bars.forEach((c, i) => this.deco(-4.5 + i * 3, 6, -h + 1.62, 2.4, 3.6, 0.04, this.basic(c)));
    // Passarela atrás do telão (topo a 3,6 m), da esquerda até a caixa de câmera.
    const walk = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 145, pattern: 'grate' }, 6, 1) });
    const x0 = -6;
    const x1 = 17;
    this.block((x0 + x1) / 2, 3.3, -h + 0.65, x1 - x0, 0.3, 1.3, walk);
    // Caixa de câmera: o degrau entre a arquibancada (1,8 m) e a passarela.
    this.block(17.6, 0, -h + 1.7, 1.2, 2.7, 1.2, this.toon({ color: PALETTE.violeta }));
    const l = new THREE.PointLight(PALETTE.turquesa, 5, 6, 2);
    l.position.set(0, 5, -h + 0.6);
    this.group.add(l);
    this.station(new THREE.Vector3(0, 3.6, -h + 0.65), PALETTE.lima);
  }

  /** Portão de entrada no sul, atrás do ponto de partida. */
  private gate(): void {
    const h = this.halfSize;
    const m = this.toon({ color: PALETTE.ameixa });
    for (const x of [-2.2, 2.2]) this.deco(x, 2.2, h - 0.2, 0.6, 4.4, 0.4, m);
    this.deco(0, 4.6, h - 0.2, 5, 0.5, 0.4, this.basic(PALETTE.laranja));
  }
}
