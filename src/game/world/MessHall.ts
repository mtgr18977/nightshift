import * as THREE from 'three';
import { PALETTE } from '../render/palette';
import { range } from './random';
import { MapBase } from './MapBase';

const DECK = 3; // altura da galeria sul (m)
const ROOM = 3; // altura da câmara fria (m)

/**
 * Arena 1-2, Refeitório: salão de mesas compridas com bancos (cobertura baixa),
 * pilares, balcão de servir que separa a cozinha ao norte, máquinas de lanche
 * na parede leste e uma galeria a 3 m na parede sul, com escada no canto
 * sudeste. Câmara fria escondida no canto noroeste da cozinha: a entrada fica
 * atrás de um freezer baixo, ao lado de uma prateleira alta.
 */
export class MessHall extends MapBase {
  constructor(seed = 1202) {
    super(seed, 'MessHall');
    const h = this.halfSize;
    this.spawnPoint.set(0, 1.65, h - 7);

    const floorMat = this.toon({ map: this.panel({ base: PALETTE.lilas, line: PALETTE.ameixa, divisions: 4, grime: 0.5, seed: 121, pattern: 'tiles' }, h / 2, h / 2) });
    this.floor(floorMat);
    const wallMat = this.toon({ map: this.panel({ base: PALETTE.vinho, line: PALETTE.noite, divisions: 2, grime: 0.6, seed: 122 }, 10, 1) });
    this.outerWalls(wallMat, 7);
    this.stars(600);

    this.lights();
    this.tables();
    this.pillars();
    this.counter();
    this.kitchen();
    this.coldRoom();
    this.gallery();
    this.vending();
    this.bins();
    this.spawns();
    this.finish();
  }

  // ---------------------------------------------------------------- partes

  private lights(): void {
    this.group.add(new THREE.HemisphereLight(PALETTE.creme, PALETTE.berinjela, 1.0));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 0.9));
    const key = new THREE.DirectionalLight(PALETTE.pessego, 1.0);
    key.position.set(8, 30, 10);
    this.group.add(key);
    // Luminárias sobre as mesas.
    for (const [x, z] of [[-10, -2], [10, -2], [-10, 6], [10, 6]]) {
      const l = new THREE.PointLight(PALETTE.pessego, 12, 14, 1.6);
      l.position.set(x, 5, z);
      this.group.add(l);
    }
    // Cozinha: luz quente dos fogões.
    const k = new THREE.PointLight(PALETTE.laranja, 20, 14, 1.6);
    k.position.set(0, 2, -16);
    this.group.add(k);
  }

  /** 3 fileiras de 3 mesas com bancos dos dois lados; a do meio caiu de lado. */
  private tables(): void {
    const top = this.toon({ color: PALETTE.pessego });
    const bench = this.toon({ color: PALETTE.vinho });
    const tray = this.toon({ color: PALETTE.turquesa });
    for (const z of [-5, 1, 7]) {
      for (const x of [-10, 0, 10]) {
        if (x === 0 && z === 1) {
          // Mesa tombada: o tampo vira uma parede de 1,2 m (boa cobertura).
          this.block(x, 0, z, 5, 1.2, 0.15, top);
          for (const lx of [-2, 2]) this.deco(x + lx, 0.6, z + 0.4, 0.12, 0.12, 0.7, bench);
          this.block(x, 0, z - 1.0, 5, 0.45, 0.5, bench);
          continue;
        }
        this.block(x, 0, z, 5, 0.8, 1.2, top);
        this.block(x, 0, z - 1.0, 5, 0.45, 0.5, bench);
        this.block(x, 0, z + 1.0, 5, 0.45, 0.5, bench);
        // Bandejas esquecidas.
        const n = 1 + Math.floor(this.rng() * 3);
        for (let i = 0; i < n; i++) this.deco(x + range(this.rng, -2, 2), 0.83, z + range(this.rng, -0.3, 0.3), 0.5, 0.05, 0.35, tray);
      }
    }
  }

  private pillars(): void {
    const m = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 123, rivets: true }, 1, 4) });
    const band = this.basic(PALETTE.lima);
    for (const x of [-5, 5]) {
      for (const z of [-2, 4]) {
        this.block(x, 0, z, 1, 7, 1, m);
        this.deco(x, 2.2, z, 1.04, 0.1, 1.04, band);
      }
    }
  }

  /** Balcão de servir em z = -11, com passagem de 3 m no meio. */
  private counter(): void {
    const body = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.5, seed: 124 }, 7, 1) });
    const top = this.toon({ color: PALETTE.creme });
    for (const side of [-1, 1]) {
      const cx = side * 9.25;
      this.block(cx, 0, -11, 14.5, 1.1, 1.2, body);
      this.deco(cx, 1.13, -11, 14.5, 0.06, 1.24, top);
    }
  }

  /** Fogões encostados na parede norte e uma bancada no meio. */
  private kitchen(): void {
    const stove = this.toon({ color: PALETTE.ameixa });
    const burner = this.basic(PALETTE.coral);
    const hood = this.toon({ color: PALETTE.vinho });
    for (const x of [-10, -5, 5, 10]) {
      this.block(x, 0, -18, 3, 1, 2, stove);
      for (const bx of [-0.7, 0.7]) this.deco(x + bx, 1.02, -18, 0.6, 0.03, 0.6, burner);
      this.deco(x, 3.6, -18.4, 3.2, 0.6, 2.2, hood);
    }
    const island = this.toon({ color: PALETTE.lilas });
    this.block(0, 0, -15.5, 5, 1, 1.5, island);
  }

  /**
   * Câmara fria no canto noroeste (x -20..-14, z -20..-14), com teto a 3 m.
   * A abertura fica no lado sul, junto à parede oeste, atrás de um freezer
   * baixo (1 m): sobe-se nele e passa-se para dentro.
   */
  private coldRoom(): void {
    const h = this.halfSize;
    const wall = this.toon({ map: this.panel({ base: PALETTE.lavanda, line: PALETTE.ameixa, divisions: 2, grime: 0.3, seed: 125, rivets: true }, 2, 1) });
    const x0 = -h;
    const x1 = -h + 6;
    const z0 = -h;
    const z1 = -h + 6;
    // Lado leste inteiro e lado sul com abertura de 1,5 m junto à parede oeste.
    this.block(x1, 0, (z0 + z1) / 2, 0.3, ROOM + 0.3, 6, wall);
    this.block((x0 + 1.5 + x1) / 2, 0, z1, x1 - x0 - 1.5, ROOM + 0.3, 0.3, wall);
    this.block((x0 + x1) / 2, ROOM, (z0 + z1) / 2, 6.3, 0.3, 6.3, wall);
    // Freezer baixo na frente da abertura e prateleira alta ao lado (esconde a fresta).
    const freezer = this.toon({ color: PALETTE.creme });
    this.block(x0 + 0.75, 0, z1 + 0.8, 1.3, 1, 1, freezer);
    this.deco(x0 + 0.75, 1.02, z1 + 0.8, 1.1, 0.04, 0.8, this.basic(PALETTE.turquesa));
    const shelf = this.toon({ color: PALETTE.vinho });
    this.block(x0 + 2.6, 0, z1 + 0.55, 2, 2.6, 0.6, shelf);
    // Dentro: frio e uma estação de vida.
    const cold = new THREE.PointLight(PALETTE.turquesa, 8, 7, 2);
    cold.position.set(x0 + 3, 2.2, z0 + 3);
    this.group.add(cold);
    const box = this.toon({ color: PALETTE.lilas });
    for (const [x, z] of [[x0 + 0.6, z0 + 1], [x0 + 0.6, z0 + 2.4], [x0 + 2, z0 + 0.6]]) this.block(x, 0, z, 0.9, 0.9, 0.9, box);
    this.station(new THREE.Vector3(x0 + 3.5, 0, z0 + 3.5), PALETTE.lima);
  }

  /** Galeria a 3 m ao longo da parede sul, com escada no canto sudeste. */
  private gallery(): void {
    const h = this.halfSize;
    const deck = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 126, pattern: 'grate' }, 10, 1) });
    const pillar = this.toon({ color: PALETTE.vinho });
    const edge = this.basic(PALETTE.lima);
    const step = this.toon({ color: PALETTE.vinho });
    const zFront = h - 4;
    this.block(0, DECK - 0.3, (zFront + h) / 2, 2 * h, 0.3, h - zFront, deck);
    this.deco(0, DECK + 0.03, zFront, 2 * h, 0.06, 0.08, edge);
    for (const x of [-16, -8, 8, 16]) this.block(x, 0, zFront + 0.3, 0.5, DECK - 0.3, 0.5, pillar);
    // Escada encostada na parede leste, subindo para o sul até a galeria.
    const run = 0.8 * Math.ceil(DECK / 0.45);
    this.stairs(h - 1, zFront - run, 'z+', DECK, 2, step, edge);
    this.station(new THREE.Vector3(-h + 2, DECK, h - 2), PALETTE.lima);
  }

  /** Máquinas de lanche na parede leste, com telas acesas. */
  private vending(): void {
    const h = this.halfSize;
    const body = this.toon({ color: PALETTE.berinjela });
    const screens = [PALETTE.magenta, PALETTE.turquesa, PALETTE.lima, PALETTE.laranja];
    [-7, -4, -1, 2].forEach((z, i) => {
      this.block(h - 0.5, 0, z, 0.9, 2.2, 1.2, body);
      this.deco(h - 0.96, 1.4, z, 0.04, 0.9, 0.9, this.basic(screens[i]));
    });
  }

  /** Lixeiras e caixas soltas pelo salão. */
  private bins(): void {
    const m = this.toon({ color: PALETTE.violeta });
    for (const [x, z] of [[-15, -6], [15, 9], [-15, 10], [3, -8], [-3, 12]]) {
      const s = range(this.rng, 0.6, 0.9);
      this.block(x, 0, z, s, s * 1.2, s, m);
    }
  }

  private spawns(): void {
    for (const [x, y, z] of [[-8, 2.5, -16], [8, 2.5, -16], [-17, 2.5, 0], [-17, 2.5, 8], [16, 2.5, -10], [-10, 4.5, 18], [10, 4.5, 18], [0, 4, -8]]) {
      this.droneSpawns.push(new THREE.Vector3(x, y, z));
    }
  }
}
