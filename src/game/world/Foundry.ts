import * as THREE from 'three';
import { PALETTE } from '../render/palette';
import { range } from './random';
import { MapBase } from './MapBase';

/** Cores da Fundição: metal quente, ferrugem e carvão; turquesa e lima só nas válvulas. */
export const FORGE = {
  laranja: 0xff6b3d,
  pessego: 0xff9e7a,
  vinho: 0x6b2d5c,
  ferrugem: 0xa8452e,
  carvao: 0x2b2228,
  brasa: 0xff3d2e,
  magenta: 0xff3ea5,
  rosa: 0xff8fd1,
  turquesa: 0x1fc9b8,
  lima: 0xa6f04a,
} as const;

const CH = 1.6; // meia largura dos canais de metal líquido (m)
const P1 = 3; // altura das plataformas de canto
const P2 = 6; // altura da torre central

/**
 * Fase 3, Fundição: chão de metal cortado por dois canais de metal líquido em
 * cruz (pisar machuca; pontes de grade atravessam). Plataformas de canto a 3 m,
 * torre central a 6 m, cano estreito ligando os cantos do norte e uma sala
 * escondida debaixo da plataforma sudeste (entrada atrás de um forno).
 */
export class Foundry extends MapBase {
  readonly valveSpots: THREE.Vector3[] = [];
  private readonly lavaMats: THREE.MeshBasicMaterial[] = [];
  private readonly valveWheels: THREE.Mesh[] = [];
  private readonly valveMats: THREE.MeshBasicMaterial[] = [];

  constructor(seed = 3031) {
    super(seed, 'Foundry');
    const h = this.halfSize;
    this.spawnPoint.set(-8, 1.65, h - 2.5);

    const floorMat = this.toon({ map: this.panel({ base: FORGE.carvao, line: PALETTE.noite, divisions: 4, grime: 0.9, seed: 31, rivets: true }, h / 2, h / 2) });
    this.floor(floorMat);
    const wallMat = this.toon({ map: this.panel({ base: FORGE.ferrugem, line: PALETTE.noite, divisions: 2, grime: 0.7, seed: 32, hazardStripe: true, pattern: 'brick' }, 10, 1) });
    this.outerWalls(wallMat, 9);
    this.stars(700, FORGE.pessego);

    this.lights();
    this.channels();
    this.platforms();
    this.tower();
    this.furnaces();
    this.secretRoom();
    this.crates();
    this.valves();
    this.spawns();
    this.finish();
  }

  update(dt: number): void {
    super.update(dt);
    // Metal líquido pulsa em degraus (3 tons) e as válvulas abertas giram.
    const step = Math.floor(this.time * 3) % 3;
    const tones = [FORGE.laranja, FORGE.brasa, FORGE.pessego];
    this.lavaMats.forEach((m, i) => m.color.setHex(tones[(step + i) % 3]));
    this.valveWheels.forEach((w) => {
      if (w.userData.open) w.rotation.z += dt * 2;
    });
  }

  setMarker(kind: 'valve' | 'core' | 'exit', index: number, state: number): void {
    if (kind !== 'valve') return;
    const m = this.valveMats[index];
    const w = this.valveWheels[index];
    if (!m || !w) return;
    // 0 = fechada (turquesa), 1 = abrindo (pisca), 2 = aberta (lima, girando).
    m.color.setHex(state === 2 ? FORGE.lima : state === 1 && Math.floor(this.time * 8) % 2 ? PALETTE.creme : FORGE.turquesa);
    w.userData.open = state === 2;
  }

  // ---------------------------------------------------------------- partes

  private lights(): void {
    this.group.add(new THREE.HemisphereLight(FORGE.pessego, FORGE.vinho, 1.1));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 0.9));
    const key = new THREE.DirectionalLight(FORGE.pessego, 1.2);
    key.position.set(10, 30, 14);
    this.group.add(key);
    for (const [x, z] of [[0, -12], [0, 12], [-12, 0], [12, 0]]) {
      const l = new THREE.PointLight(FORGE.laranja, 30, 18, 1.6);
      l.position.set(x, 1.2, z);
      this.group.add(l);
    }
  }

  /** Canais em cruz (largura 3,2 m) com quatro pontes de grade em cada braço. */
  private channels(): void {
    const h = this.halfSize;
    const curb = this.toon({ color: FORGE.vinho });
    const arms: [number, number, number, number][] = [
      [-h, -CH, -CH, CH],
      [CH, h, -CH, CH],
      [-CH, CH, -h, -CH],
      [-CH, CH, CH, h],
    ];
    // Centro do cruzamento também é líquido.
    arms.push([-CH, CH, -CH, CH]);
    arms.forEach(([x0, x1, z0, z1], i) => {
      const m = this.mat(new THREE.MeshBasicMaterial({ color: FORGE.laranja }));
      this.lavaMats.push(m);
      const lava = new THREE.Mesh(this.geo(new THREE.PlaneGeometry(x1 - x0, z1 - z0)), m);
      lava.rotation.x = -Math.PI / 2;
      lava.position.set((x0 + x1) / 2, 0.02, (z0 + z1) / 2);
      this.group.add(lava);
      this.rectHazard(x0, x1, z0, z1, 15);
      if (i < 4) {
        // Mureta baixa na borda (só visual, 0,2 m: o jogador passa por cima ao pular).
        const alongX = x1 - x0 > z1 - z0;
        for (const side of [-1, 1]) {
          const w = alongX ? x1 - x0 : 0.2;
          const d = alongX ? 0.2 : z1 - z0;
          const cx = alongX ? (x0 + x1) / 2 : side * (CH + 0.1);
          const cz = alongX ? side * (CH + 0.1) : (z0 + z1) / 2;
          this.deco(cx, 0.1, cz, w, 0.2, d, curb);
        }
      }
    });
    // Pontes: grade 1,6 m de largura, 0,3 m de altura (dá para subir andando).
    const grate = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 4, grime: 0.2, seed: 33, pattern: 'grate' }, 2, 1) });
    for (const p of [-10, 10]) {
      this.block(p, 0, 0, 1.6, 0.3, CH * 2 + 1, grate);
      this.block(0, 0, p, CH * 2 + 1, 0.3, 1.6, grate);
    }
  }

  /** Plataformas de canto a 3 m: sobre pilares (NO, NE, SO) e maciça por fora (SE, esconde a sala). */
  private platforms(): void {
    const h = this.halfSize;
    const deck = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 34, rivets: true }, 4, 4) });
    const pillar = this.toon({ color: FORGE.vinho });
    const edge = this.basic(FORGE.laranja);
    const step = this.toon({ color: FORGE.ferrugem });
    const corners: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const [sx, sz] of corners) {
      const cx = sx * (h - 4);
      const cz = sz * (h - 4);
      this.block(cx, P1 - 0.3, cz, 8, 0.3, 8, deck);
      this.deco(cx - sx * 4, P1 + 0.03, cz, 0.08, 0.06, 8, edge);
      this.deco(cx, P1 + 0.03, cz - sz * 4, 8, 0.06, 0.08, edge);
      if (!(sx === 1 && sz === 1)) {
        for (const [px, pz] of [[-3.5, -3.5], [3.5, -3.5], [-3.5, 3.5], [3.5, 3.5]]) this.block(cx + px, 0, cz + pz, 0.6, P1 - 0.3, 0.6, pillar);
      }
    }
    // Escadas: subindo ao longo das paredes leste/oeste até as plataformas do sul,
    // e ao longo da parede norte até as do norte.
    // 7 degraus de 0,8 m = 5,6 m de escada, encostada nas paredes leste/oeste.
    const run = 0.8 * Math.ceil(P1 / 0.45);
    this.stairs(-h + 1, h - 8 - run, 'z+', P1, 2, step, edge); // SO
    this.stairs(-h + 1, -(h - 8 - run), 'z-', P1, 2, step, edge); // NO
    this.stairs(h - 1, -(h - 8 - run), 'z-', P1, 2, step, edge); // NE
    this.stairs(h - 1, h - 8 - run, 'z+', P1, 2, step, edge); // SE (teto da sala escondida)
    // Cano estreito (0,6 m) ligando NO e NE pela parede norte, a 3 m: atalho arriscado.
    const pipe = this.toon({ color: FORGE.ferrugem });
    this.block(0, P1 - 0.3, -h + 0.5, 2 * (h - 8), 0.3, 0.6, pipe);
    this.deco(0, P1 + 0.05, -h + 0.85, 2 * (h - 8), 0.04, 0.04, edge);
  }

  /** Torre central a 6 m sobre o cruzamento, com passarela desde a plataforma NE. */
  private tower(): void {
    const deck = this.toon({ map: this.panel({ base: FORGE.vinho, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 35, rivets: true }, 3, 3) });
    const pillar = this.toon({ color: FORGE.carvao });
    const edge = this.basic(FORGE.laranja);
    this.block(0, P2 - 0.3, 0, 8, 0.3, 8, deck);
    for (const [x, z] of [[-3.3, -3.3], [3.3, -3.3], [-3.3, 3.3], [3.3, 3.3]]) this.block(x, 0, z, 0.8, P2 - 0.3, 0.8, pillar);
    this.deco(0, P2 + 0.03, 4, 8, 0.06, 0.08, edge);
    this.deco(0, P2 + 0.03, -4, 8, 0.06, 0.08, edge);
    // Escada sobe da plataforma NE (3 m) para oeste até 6 m, depois passarela até a torre.
    const step = this.toon({ color: FORGE.ferrugem });
    const h = this.halfSize;
    const z = -13;
    this.stairs(h - 8, z, 'x-', P2, 1.6, step, edge, P1);
    const endX = h - 8 - 0.8 * Math.ceil((P2 - P1) / 0.45);
    // Passarela a 6 m: do topo da escada até encostar na lateral leste da torre.
    this.block((4 + endX) / 2, P2 - 0.3, (z - 0.8 - 2) / 2, endX - 4, 0.3, -(z - 0.8) - 2, deck);
  }

  /** Fornos: blocos grandes com boca acesa. Cobertura no chão. */
  private furnaces(): void {
    const body = this.toon({ map: this.panel({ base: FORGE.vinho, line: PALETTE.noite, divisions: 2, grime: 0.8, seed: 36, pattern: 'pipes' }, 2, 2) });
    const mouth = this.basic(FORGE.brasa);
    const spots: [number, number][] = [[-9, -8], [9, 8], [13.5, 7.5], [-8, 9]];
    for (const [x, z] of spots) {
      this.block(x, 0, z, 3.2, 3.6, 3.2, body);
      this.deco(x, 1.0, z + (z < 0 ? 1.62 : -1.62), 1.6, 0.9, 0.04, mouth);
      this.block(x, 3.6, z, 1, 2.4, 1, body); // chaminé
    }
  }

  /**
   * Sala debaixo da plataforma SE: paredes nos 4 lados, com uma fresta de
   * 1,1 m no lado oeste, junto à parede sul, escondida atrás de caixas.
   */
  private secretRoom(): void {
    const h = this.halfSize;
    const wall = this.toon({ color: FORGE.ferrugem });
    const x0 = h - 8;
    const z0 = h - 8;
    const hh = P1 - 0.3;
    // Lado norte (z = z0) inteiro; lado oeste (x = x0) com fresta de 1,1 m junto à parede sul.
    this.block(x0 + 4, 0, z0, 8, hh, 0.3, wall);
    this.block(x0, 0, z0 + 3.45, 0.3, hh, 6.9, wall);
    const crate = this.toon({ color: FORGE.vinho });
    this.block(x0 - 1.4, 0, h - 1.0, 1.2, 1.2, 1.2, crate);
    // A caixa de cima fica no lado norte: pulando na de baixo, dá para passar pelo sul.
    this.block(x0 - 1.4, 1.2, h - 1.2, 0.8, 0.8, 0.8, crate);
    const lamp = new THREE.PointLight(FORGE.laranja, 6, 6, 2);
    lamp.position.set(x0 + 4, 2, z0 + 4);
    this.group.add(lamp);
    this.station(new THREE.Vector3(x0 + 4.5, 0, z0 + 4.5), FORGE.lima);
    // E outra no alto da torre (risco e recompensa).
    this.station(new THREE.Vector3(-2.5, P2, 2.5), FORGE.lima);
  }

  private crates(): void {
    const mat = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.6, seed: 37, rivets: true }) });
    const spots: [number, number][] = [[-5, -14], [6, -6], [-14, 5], [5, 14], [-5, 5.5], [12, -5], [-6, -10], [3, 9]];
    for (const [x, z] of spots) {
      const s = range(this.rng, 0.9, 1.3);
      this.block(x, 0, z, s, s, s, mat);
      if (this.rng() < 0.4) this.block(x + 0.1, s, z - 0.1, s * 0.7, s * 0.7, s * 0.7, mat);
    }
  }

  /** Três válvulas: no chão (NO), na plataforma SO (3 m) e no alto da torre (6 m). */
  private valves(): void {
    const h = this.halfSize;
    const pipe = this.toon({ color: PALETTE.lilas });
    const spots = [new THREE.Vector3(-13, 0, -4.5), new THREE.Vector3(-(h - 4), P1, h - 4), new THREE.Vector3(2.5, P2, -2.5)];
    for (const p of spots) {
      this.valveSpots.push(p);
      this.deco(p.x, p.y + 0.6, p.z, 0.3, 1.2, 0.3, pipe);
      const m = this.mat(new THREE.MeshBasicMaterial({ color: FORGE.turquesa }));
      this.valveMats.push(m);
      const wheel = new THREE.Mesh(this.geo(new THREE.TorusGeometry(0.45, 0.08, 4, 8)), m);
      wheel.position.set(p.x, p.y + 1.3, p.z);
      wheel.rotation.y = Math.PI / 4;
      this.group.add(wheel);
      this.valveWheels.push(wheel);
    }
  }

  private spawns(): void {
    const h = this.halfSize - 3;
    for (const [x, z, y] of [[-h, -6, 2.5], [h, 6, 2.5], [-6, -h, 2.5], [6, h - 2, 2.5], [-h, h - 6, 4.5], [h - 6, -h, 4.5], [-10, -5, 2.5], [10, 5, 2.5]]) {
      this.droneSpawns.push(new THREE.Vector3(x, y, z));
    }
  }
}
