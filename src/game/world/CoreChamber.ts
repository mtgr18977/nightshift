import * as THREE from 'three';
import { PALETTE } from '../render/palette';
import { MapBase } from './MapBase';
import type { Hazard } from './LevelMap';

/** Cores do Núcleo: quase monocromático, vermelhos e cremes quentes. */
export const HEART_ROOM = {
  coral: 0xe8344e,
  laranja: 0xff6b3d,
  vinho: 0x6b2d5c,
  magenta: 0xff3ea5,
  rosa: 0xff8fd1,
  pessego: 0xff9e7a,
  carmim: 0xb3203f,
  sangue: 0x6e1028,
  quente: 0xffd6c2,
  violeta: 0x8b4dff,
} as const;

/** Raios dos anéis do chão (m): disco central, anel do meio, anel externo. */
const R = [8, 14, 20] as const;

interface Ring {
  mesh: THREE.Mesh;
  mat: THREE.MeshToonMaterial;
  hazard: Hazard;
  warn: boolean;
  falling: boolean;
}

/**
 * Fase 5, Núcleo: sala do Coração. Chão em três anéis concêntricos; os cantos
 * fora do círculo são vazio (machuca). A cada terço de vida do chefe o anel
 * de fora cai e vira vazio também. Ilhas altas (1,2 m) ficam de pé e servem
 * de refúgio. Uma viga escura, quase invisível, leva do anel externo a um
 * canto escondido com estação de vida.
 */
export class CoreChamber extends MapBase {
  readonly bossSpot = new THREE.Vector3(0, 4.2, 0);
  private readonly rings: Ring[] = [];

  constructor(seed = 5051) {
    super(seed, 'CoreChamber');
    this.spawnPoint.set(0, 1.65, 17);

    // Piso só para raycast (o visual são os anéis); fica bem abaixo, sob o vazio.
    const voidMat = this.basic(PALETTE.noite);
    this.floor(voidMat);
    const grid = this.basic(HEART_ROOM.sangue);
    for (let p = -20; p <= 20; p += 2.5) {
      this.deco(p, 0.005, 0, 0.06, 0.01, 40, grid);
      this.deco(0, 0.005, p, 40, 0.01, 0.06, grid);
    }
    this.hazards.push({ dps: 30, active: true, contains: (x, z) => x * x + z * z > R[2] * R[2] });

    const wallMat = this.toon({ map: this.panel({ base: HEART_ROOM.vinho, line: PALETTE.noite, divisions: 2, grime: 0.5, seed: 51, pattern: 'pipes' }, 10, 2) });
    this.outerWalls(wallMat, 10);
    this.stars(900, HEART_ROOM.rosa);

    this.group.add(new THREE.HemisphereLight(HEART_ROOM.rosa, HEART_ROOM.sangue, 1.0));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 0.8));
    const key = new THREE.PointLight(HEART_ROOM.magenta, 60, 30, 1.4);
    key.position.set(0, 8, 0);
    this.group.add(key);

    this.buildRings();
    this.islands();
    this.hiddenBeam();
    this.spawns();
    this.finish();
  }

  update(dt: number): void {
    super.update(dt);
    const blink = Math.floor(this.time * 6) % 2 === 0;
    for (const r of this.rings) {
      if (r.warn && !r.falling) r.mat.emissive.setHex(blink ? HEART_ROOM.coral : 0x000000);
      if (r.falling && r.mesh.position.y > -6) {
        r.mesh.position.y -= dt * 4;
        if (r.mesh.position.y < -6) r.mesh.visible = false;
      }
    }
  }

  /** stage 1 = anel externo, 2 = anel do meio. `warn` só pisca (3 s antes de cair). */
  dropRing(stage: number, warn: boolean): void {
    const r = this.rings[3 - stage];
    if (!r) return;
    if (warn) {
      r.warn = true;
      r.mat.emissiveIntensity = 0.8;
      return;
    }
    r.falling = true;
    r.mat.emissive.setHex(0x000000);
    r.hazard.active = true;
  }

  // ---------------------------------------------------------------- partes

  private buildRings(): void {
    const colors = [HEART_ROOM.vinho, PALETTE.ameixa, HEART_ROOM.vinho];
    let inner = 0;
    R.forEach((outer, i) => {
      const tex = this.panel({ base: colors[i], line: PALETTE.noite, divisions: 4, grime: 0.6, seed: 52 + i }, 8, 8);
      const mat = this.toon({ map: tex, emissive: 0x000000, emissiveIntensity: 0 });
      const g = inner === 0 ? new THREE.CircleGeometry(outer, 32) : new THREE.RingGeometry(inner, outer, 32, 1);
      const mesh = new THREE.Mesh(this.geo(g), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.02;
      this.group.add(mesh);
      // Faixa de brilho na borda de cada anel.
      const edge = new THREE.Mesh(this.geo(new THREE.RingGeometry(outer - 0.15, outer, 32, 1)), this.basic(HEART_ROOM.coral));
      edge.position.z = 0.01; // filho do anel (já deitado): z local = para cima
      mesh.add(edge);
      const rMin = inner;
      const hazard: Hazard = { dps: 30, active: false, contains: (x, z) => { const d = Math.hypot(x, z); return d >= rMin && d <= outer; } };
      this.hazards.push(hazard);
      this.rings.push({ mesh, mat, hazard, warn: false, falling: false });
      inner = outer;
    });
    // Pedestal do Coração e quatro pilares baixos no disco central.
    const ped = this.toon({ color: PALETTE.ameixa });
    this.block(0, 0, 0, 2.4, 0.6, 2.4, ped);
    for (const [x, z] of [[4.5, 4.5], [-4.5, 4.5], [4.5, -4.5], [-4.5, -4.5]]) this.block(x, 0, z, 1.2, 1.6, 1.2, ped);
  }

  /** Ilhas de 3×3 m e 1,2 m de altura nos quatro eixos, no anel do meio; colunas de cobertura no externo. */
  private islands(): void {
    const top = this.toon({ map: this.panel({ base: HEART_ROOM.carmim, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 55, rivets: true }) });
    const edge = this.basic(HEART_ROOM.quente);
    for (const [x, z] of [[0, -11], [0, 11], [-11, 0], [11, 0]]) {
      this.block(x, 0, z, 3, 1.2, 3, top);
      this.deco(x, 1.22, z, 3.02, 0.04, 3.02, edge);
    }
    this.station(new THREE.Vector3(0, 1.2, -11), HEART_ROOM.quente);
    const col = this.toon({ color: HEART_ROOM.vinho });
    for (const [x, z] of [[12, 12], [-12, -12], [12, -12], [-12, 12]].map(([a, b]) => [a * 0.95, b * 0.95])) {
      this.block(x, 0, z, 1.6, 3.2, 1.6, col);
    }
  }

  /** Viga de 0,6 m a 0,4 m do chão: do anel externo (oeste) até o canto sudoeste. */
  private hiddenBeam(): void {
    const beam = this.toon({ color: PALETTE.noite });
    // Trecho 1: ao longo de x, de x = -15 até -18,5, em z = 13.
    this.block(-16.9, 0, 13, 3.8, 0.4, 0.6, beam);
    // Trecho 2: ao longo de z, de 13 até o canto.
    this.block(-18.5, 0, 15.6, 0.6, 0.4, 5.2, beam);
    // Plataforma do canto com estação de vida.
    this.block(-18.6, 0, 18.6, 2.4, 0.4, 2.4, beam);
    this.station(new THREE.Vector3(-18.6, 0.4, 18.6), HEART_ROOM.quente);
  }

  private spawns(): void {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      this.droneSpawns.push(new THREE.Vector3(Math.cos(a) * 15, 3.5, Math.sin(a) * 15));
    }
  }
}
