import * as THREE from 'three';
import { PALETTE } from '../render/palette';
import { MapBase } from './MapBase';

/** Altura do topo dos telhados das barracas (m). */
const ROOF = 2.7;
const AWNINGS = [PALETTE.magenta, PALETTE.turquesa, PALETTE.laranja, PALETTE.lima, PALETTE.violeta, PALETTE.rosa];

/**
 * Arena 1-5, Mercado Noturno: barracas em duas colunas (oeste e leste), com
 * telhados ligados por tábuas que viram rota alta, e duas no sul. O elevador
 * de carga fica no norte: segurar a plataforma até ele chegar traz o
 * Carregador. Caixotes empilhados levam aos telhados; da coluna leste, uma
 * tábua leva ao jirau escondido no canto nordeste (estação de vida).
 */
export class NightMarket extends MapBase {
  readonly elevatorSpot = new THREE.Vector3(0, 0, -14);
  readonly bossSpot = new THREE.Vector3(0, 0, -9);
  private padMat!: THREE.MeshBasicMaterial;
  private padState = 0;
  private readonly lanterns: THREE.MeshBasicMaterial[] = [];

  constructor(seed = 1505) {
    super(seed, 'NightMarket');
    const h = this.halfSize;
    this.spawnPoint.set(0, 1.65, h - 3);

    const floorMat = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 3, grime: 0.6, seed: 151, pattern: 'tiles' }, h / 2, h / 2) });
    this.floor(floorMat);
    const wall = this.toon({ map: this.panel({ base: PALETTE.vinho, line: PALETTE.noite, divisions: 2, grime: 0.6, seed: 152 }, 10, 1) });
    this.outerWalls(wall, 8);
    this.stars(800);

    this.lights();
    let n = 0;
    for (const s of [-1, 1]) {
      for (const z of [-6, 1, 8]) this.stall(s * 14, z, n++);
      // Tábuas entre os telhados da coluna.
      const plank = this.toon({ color: PALETTE.pessego });
      for (const z of [-2.5, 4.5]) this.block(s * 14, ROOF - 0.12, z, 0.9, 0.12, 4.6, plank);
      // Caixotes para subir: 0,9 m, 1,8 m e o telhado.
      const crate = this.toon({ color: PALETTE.pessego });
      this.block(s * 11.5, 0, 10.3, 1, 0.9, 1, crate);
      this.block(s * 12.6, 0, 10.3, 1, 1.8, 1, crate);
    }
    for (const x of [-7, 7]) this.stall(x, 15, n++);
    this.loft();
    this.elevator();
    this.lanternStrings();
    for (const [x, z] of [[-8, -12], [8, -12], [-14, 13], [14, 13], [-6, 4], [6, 4], [0, 10], [-17, -16], [17, 17]]) {
      this.droneSpawns.push(new THREE.Vector3(x, 3.5, z));
    }
    this.finish();
  }

  update(dt: number): void {
    super.update(dt);
    const t = this.time;
    // Plataforma: cinza parada, pisca enquanto alguém segura o elevador.
    this.padMat.color.setHex(this.padState === 1 ? (Math.floor(t * 3) % 2 ? PALETTE.laranja : PALETTE.creme) : PALETTE.ameixa);
    // Lanternas piscam de leve, cada uma num ritmo.
    this.lanterns.forEach((m, i) => m.color.setHex(Math.floor(t * 1.5 + i * 0.7) % 5 === 0 ? PALETTE.creme : AWNINGS[i % AWNINGS.length]));
  }

  setMarker(kind: 'valve' | 'core' | 'exit', _index: number, state: number): void {
    if (kind === 'exit') this.padState = state;
  }

  // ---------------------------------------------------------------- partes

  private lights(): void {
    this.group.add(new THREE.HemisphereLight(PALETTE.lavanda, PALETTE.berinjela, 0.9));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 0.8));
    const key = new THREE.DirectionalLight(PALETTE.rosa, 0.7);
    key.position.set(-8, 30, 12);
    this.group.add(key);
    const lamps: [number, number, number][] = [[PALETTE.magenta, -10, -2], [PALETTE.turquesa, 10, -2], [PALETTE.laranja, -10, 10], [PALETTE.lima, 10, 10]];
    for (const [c, x, z] of lamps) {
      const l = new THREE.PointLight(c, 10, 14, 1.6);
      l.position.set(x, 4, z);
      this.group.add(l);
    }
    const e = new THREE.PointLight(PALETTE.laranja, 12, 12, 1.6);
    e.position.set(0, 4, -15);
    this.group.add(e);
  }

  /** Barraca: balcão, fundo, 4 postes e telhado de lona (andável). */
  private stall(x: number, z: number, i: number): void {
    const wood = this.toon({ color: PALETTE.vinho });
    const pole = this.toon({ color: PALETTE.noite });
    const awning = this.toon({ color: AWNINGS[i % AWNINGS.length] });
    const goods = this.basic(AWNINGS[(i + 3) % AWNINGS.length]);
    const side = Math.abs(x) > 10 ? Math.sign(x) : 0;
    // Balcão virado para o centro da arena.
    const fx = side !== 0 ? x - side * 1.1 : x;
    const fz = side !== 0 ? z : z - 1.0;
    this.block(fx, 0, fz, side !== 0 ? 1.0 : 3.2, 1.1, side !== 0 ? 3.2 : 1.0, wood);
    this.deco(fx, 1.2, fz, side !== 0 ? 0.6 : 2.6, 0.18, side !== 0 ? 2.6 : 0.6, goods);
    // Fundo.
    const bx = side !== 0 ? x + side * 1.5 : x;
    const bz = side !== 0 ? z : z + 1.2;
    this.block(bx, 0, bz, side !== 0 ? 0.2 : 3.4, ROOF - 0.15, side !== 0 ? 3.4 : 0.2, wood);
    for (const dx of [-1.6, 1.6]) for (const dz of [-1.2, 1.2]) this.deco(x + dx, (ROOF - 0.15) / 2, z + dz, 0.12, ROOF - 0.15, 0.12, pole);
    this.block(x, ROOF - 0.15, z, side !== 0 ? 3.4 : 3.4, 0.15, side !== 0 ? 3.4 : 2.6, awning);
  }

  /** Jirau no canto nordeste, na altura dos telhados, com estação de vida. */
  private loft(): void {
    const h = this.halfSize;
    const m = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 153, pattern: 'grate' }, 2, 2) });
    this.block(h - 2, ROOF - 0.15, -11, 4, 0.15, 5, m);
    this.block(14, ROOF - 0.12, -8.6, 0.9, 0.12, 2.2, this.toon({ color: PALETTE.pessego }));
    this.block(16.2, ROOF - 0.12, -9.4, 3.6, 0.12, 0.9, this.toon({ color: PALETTE.pessego }));
    this.station(new THREE.Vector3(h - 1.8, ROOF, -12), PALETTE.lima);
  }

  /** Elevador de carga no norte: poço, portas e a plataforma a segurar. */
  private elevator(): void {
    const h = this.halfSize;
    const frame = this.toon({ color: PALETTE.noite });
    for (const x of [-3, 3]) this.block(x, 0, -h + 1, 0.8, 7, 2, frame);
    this.deco(0, 7.2, -h + 1, 6.8, 0.6, 2, frame);
    const doors = this.toon({ color: PALETTE.ameixa });
    for (const x of [-1.3, 1.3]) this.deco(x, 3.2, -h + 0.3, 2.5, 6.4, 0.2, doors);
    this.deco(0, 6.8, -h + 0.45, 0.6, 0.3, 0.1, this.basic(PALETTE.laranja));
    // Plataforma listrada (laranja e noite) com o miolo que acende.
    const stripe = this.basic(PALETTE.laranja);
    const p = this.elevatorSpot;
    for (let i = 0; i < 6; i++) this.deco(p.x - 2.5 + i, 0.02, p.z, 0.5, 0.02, 5, i % 2 ? this.basic(PALETTE.noite) : stripe);
    this.padMat = this.basic(PALETTE.ameixa);
    const ring = new THREE.Mesh(this.geo(new THREE.RingGeometry(2.6, 3, 16)), this.padMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, 0.04, p.z);
    this.group.add(ring);
  }

  /** Varais de lanternas cruzando o corredor central. */
  private lanternStrings(): void {
    const wire = this.basic(PALETTE.noite);
    const geo = this.geo(new THREE.BoxGeometry(0.35, 0.45, 0.35));
    let k = 0;
    for (const z of [-4, 3, 10]) {
      this.deco(0, 4.6, z, 24, 0.04, 0.04, wire);
      for (let x = -10; x <= 10; x += 2.5) {
        const m = this.basic(AWNINGS[k % AWNINGS.length]);
        this.lanterns.push(m);
        const l = new THREE.Mesh(geo, m);
        l.position.set(x, 4.3 - (k % 2) * 0.15, z);
        this.group.add(l);
        k++;
      }
    }
  }
}
