import * as THREE from 'three';
import { PALETTE } from '../render/palette';
import { MapBase } from './MapBase';

const WALL_H = 3.5;
const WALL_T = 0.3;
/** Meia largura do corredor central (m). */
const HALL = 3;
/** Cor da saída: cinza até ter o cartão; depois pisca menta e creme. */
const EXIT_OFF = 0x5e5a78;
const EXIT_ON = 0x2fd67b;

/**
 * Arena 1-3, Dormitórios: corredor central norte-sul com 4 quartos de cada
 * lado (8 no total), separados por paredes de 3,5 m, sem teto. Cada quarto tem
 * dois beliches, armários, uma escrivaninha e um tapete de cor própria. O
 * cartão de acesso fica na escrivaninha de um quarto sorteado a cada partida;
 * com ele, a porta no fim do corredor (norte) libera a saída.
 *
 * Segredo: no quarto noroeste, um guarda-roupa afastado da parede esconde a
 * fresta de uma rouparia com estação de vida.
 */
export class Dormitory extends MapBase {
  readonly coreSpots: THREE.Vector3[] = [];
  readonly exitSpot: THREE.Vector3;
  private readonly cardMesh: THREE.Mesh;
  private readonly cardLight: THREE.PointLight;
  private readonly exitMat: THREE.MeshBasicMaterial;
  private exitState = 0;

  constructor(seed = 1303, cardRoom = Math.floor(Math.random() * 8)) {
    super(seed, 'Dormitory');
    const h = this.halfSize;
    this.spawnPoint.set(0, 1.65, h - 2.5);
    this.exitSpot = new THREE.Vector3(0, 0, -h + 1.5);

    const floorMat = this.toon({ map: this.panel({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.5, seed: 131, pattern: 'tiles' }, h / 2, h / 2) });
    this.floor(floorMat);
    const outer = this.toon({ map: this.panel({ base: PALETTE.vinho, line: PALETTE.noite, divisions: 2, grime: 0.6, seed: 132 }, 10, 1) });
    this.outerWalls(outer, 7);
    this.stars(500);

    this.lights();
    this.walls();
    for (let i = 0; i < 8; i++) this.room(i);
    this.closet();
    this.exitMat = this.basic(EXIT_OFF);
    this.exitDoor();

    // Cartão de acesso na escrivaninha do quarto sorteado.
    const [cx, cz] = Dormitory.deskSpot(cardRoom);
    this.coreSpots.push(new THREE.Vector3(cx, 0, cz));
    this.cardMesh = new THREE.Mesh(this.geo(new THREE.BoxGeometry(0.5, 0.32, 0.04)), this.basic(PALETTE.magenta));
    this.cardMesh.position.set(cx, 1.2, cz);
    this.group.add(this.cardMesh);
    this.cardLight = new THREE.PointLight(PALETTE.magenta, 6, 6, 2);
    this.cardLight.position.set(cx, 1.6, cz);
    this.group.add(this.cardLight);

    this.spawns();
    this.finish();
  }

  /** Quarto i (0-3 oeste, 4-7 leste, de norte para sul): lado e centro em z. */
  private static roomAt(i: number): [number, number] {
    return [i < 4 ? -1 : 1, -15 + (i % 4) * 10];
  }

  private static deskSpot(i: number): [number, number] {
    const [s, zc] = Dormitory.roomAt(i);
    return [s * 8.5, zc - 4.45];
  }

  update(dt: number): void {
    super.update(dt);
    const t = this.time;
    if (this.cardMesh.visible) {
      this.cardMesh.rotation.y = (Math.floor(t * 6) / 6) * 1.2;
      this.cardMesh.position.y = 1.2 + Math.round(Math.sin(t * 2) * 3) * 0.04;
    }
    if (this.exitState === 1) this.exitMat.color.setHex(Math.floor(t * 4) % 2 ? EXIT_ON : PALETTE.creme);
  }

  setMarker(kind: 'valve' | 'core' | 'exit', _index: number, state: number): void {
    if (kind === 'core') {
      this.cardMesh.visible = state === 0;
      this.cardLight.visible = state === 0;
    } else if (kind === 'exit') {
      this.exitState = state;
      if (state === 0) this.exitMat.color.setHex(EXIT_OFF);
    }
  }

  // ---------------------------------------------------------------- partes

  private lights(): void {
    this.group.add(new THREE.HemisphereLight(PALETTE.lavanda, PALETTE.berinjela, 1.1));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 0.8));
    const key = new THREE.DirectionalLight(PALETTE.pessego, 0.8);
    key.position.set(-10, 30, 8);
    this.group.add(key);
    // Luminárias do corredor, uma na frente de cada par de portas.
    for (let r = 0; r < 4; r++) {
      const l = new THREE.PointLight(PALETTE.pessego, 6, 12, 1.6);
      l.position.set(0, 3, -15 + r * 10);
      this.group.add(l);
    }
  }

  /** Paredes do corredor (com uma porta por quarto) e divisórias entre quartos. */
  private walls(): void {
    const h = this.halfSize;
    const m = this.toon({ map: this.panel({ base: PALETTE.lilas, line: PALETTE.ameixa, divisions: 2, grime: 0.4, seed: 133 }, 4, 1) });
    const trim = this.basic(PALETTE.lima);
    const door = 1.8;
    for (const s of [-1, 1]) {
      // Corredor: segmentos entre as portas.
      let z0 = -h;
      for (let r = 0; r < 4; r++) {
        const zc = -15 + r * 10;
        const z1 = zc - door / 2;
        this.block(s * HALL, 0, (z0 + z1) / 2, WALL_T, WALL_H, z1 - z0, m);
        // Batentes acesos marcam as portas.
        for (const dz of [-door / 2, door / 2]) this.deco(s * HALL, WALL_H - 0.4, zc + dz, WALL_T + 0.06, 0.06, 0.12, trim);
        z0 = zc + door / 2;
      }
      this.block(s * HALL, 0, (z0 + h) / 2, WALL_T, WALL_H, h - z0, m);
      // Divisórias.
      for (const z of [-10, 0, 10]) this.block(s * (HALL + h) / 2, 0, z, h - HALL, WALL_H, WALL_T, m);
    }
    // Faixa no chão do corredor.
    this.deco(0, 0.01, 0, 1.2, 0.02, 2 * h - 2, this.basic(PALETTE.berinjela));
  }

  /** Dois beliches na parede de fora, armários, escrivaninha e tapete. */
  private room(i: number): void {
    const h = this.halfSize;
    const [s, zc] = Dormitory.roomAt(i);
    const frame = this.toon({ color: PALETTE.ameixa });
    const mattress = this.toon({ color: PALETTE.creme });
    const locker = this.toon({ color: PALETTE.turquesa });
    const desk = this.toon({ color: PALETTE.pessego });
    const rugs = [PALETTE.coral, PALETTE.lima, PALETTE.violeta, PALETTE.laranja, PALETTE.rosa, PALETTE.turquesa, PALETTE.magenta, PALETTE.lavanda];
    const bx = s * (h - 1.1);
    for (const dz of [1, 3.6]) {
      const z = zc + dz;
      this.block(bx, 0, z, 2, 0.45, 0.9, frame);
      this.deco(bx, 0.5, z, 1.9, 0.1, 0.85, mattress);
      this.block(bx, 1.35, z, 2, 0.15, 0.9, frame);
      this.deco(bx, 1.55, z, 1.9, 0.1, 0.85, mattress);
      for (const px of [-0.95, 0.95]) for (const pz of [-0.42, 0.42]) this.deco(bx + px, 0.9, z + pz, 0.08, 1.8, 0.08, frame);
    }
    for (const lx of [9, 10]) this.block(s * lx, 0, zc + 4.55, 0.9, 2, 0.6, locker);
    const [dx, dz] = Dormitory.deskSpot(i);
    this.block(dx, 0, dz - 0.25, 1.6, 0.75, 0.8, desk);
    this.block(dx, 0, dz + 0.45, 0.5, 0.45, 0.5, frame);
    this.deco(s * 13, 0.015, zc, 3, 0.02, 2, this.basic(rugs[i]));
  }

  /** Rouparia escondida no quarto noroeste (x -20..-17, z -20..-17). */
  private closet(): void {
    const h = this.halfSize;
    const m = this.toon({ color: PALETTE.lilas });
    const x1 = -h + 3;
    const z1 = -h + 3;
    const gap = 1.1;
    this.block(x1, 0, (-h + z1) / 2, WALL_T, WALL_H, 3, m);
    const wallW = x1 - gap - -h;
    this.block(-h + wallW / 2, 0, z1, wallW, WALL_H, WALL_T, m);
    // Guarda-roupa afastado da parede: a fresta fica atrás dele.
    this.block(-h + 1.8, 0, z1 + 1.3, 2, 2.4, 0.6, this.toon({ color: PALETTE.vinho }));
    const shelf = this.toon({ color: PALETTE.ameixa });
    this.block(-h + 0.4, 0, -h + 1.5, 0.6, 2.2, 2.6, shelf);
    const l = new THREE.PointLight(PALETTE.lima, 5, 5, 2);
    l.position.set(-h + 1.5, 2.6, -h + 1.5);
    this.group.add(l);
    this.station(new THREE.Vector3(-h + 1.6, 0, -h + 1.6), PALETTE.lima);
  }

  /** Porta trancada no fim do corredor e a placa de saída no chão. */
  private exitDoor(): void {
    const h = this.halfSize;
    this.deco(0, 1.5, -h + 0.1, 2.6, 3, 0.15, this.toon({ color: PALETTE.ameixa }));
    this.deco(0, 3.15, -h + 0.12, 2.8, 0.15, 0.17, this.exitMat);
    const pad = new THREE.Mesh(this.geo(new THREE.RingGeometry(0.9, 1.4, 8)), this.exitMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(this.exitSpot.x, 0.03, this.exitSpot.z);
    this.group.add(pad);
  }

  private spawns(): void {
    for (let i = 0; i < 8; i++) {
      const [s, zc] = Dormitory.roomAt(i);
      this.droneSpawns.push(new THREE.Vector3(s * 13, 2.5, zc));
    }
    this.droneSpawns.push(new THREE.Vector3(0, 3, -8), new THREE.Vector3(0, 3, 4));
  }
}
