import * as THREE from 'three';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';

/**
 * Caneca escondida de uma arena: a mesma caneca coral do posto de guarda da
 * abertura. Gira em degraus e solta um fio de vapor. Some quando é pega.
 */
export class Mug {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly steam: THREE.Mesh[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private time = 0;

  constructor(readonly spot: THREE.Vector3) {
    const coral = this.keep(toon({ color: PALETTE.coral, emissive: PALETTE.coral, emissiveIntensity: 0.25 }));
    const dark = this.keep(toon({ color: PALETTE.vinho }));
    const puff = this.keep(new THREE.MeshBasicMaterial({ color: PALETTE.lilas, toneMapped: false }));
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.body) => {
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    add(new THREE.CylinderGeometry(0.13, 0.12, 0.28, 10), coral, 0, 0.14, 0);
    add(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 10), dark, 0, 0.28, 0);
    const handle = add(new THREE.TorusGeometry(0.075, 0.025, 4, 10), coral, 0.15, 0.14, 0);
    handle.rotation.y = 0;
    for (let i = 0; i < 4; i++) this.steam.push(add(new THREE.BoxGeometry(0.035, 0.035, 0.035), puff, 0, 0.35, 0, this.group));
    this.group.add(this.body);
    this.group.position.copy(spot);
    this.group.name = 'mug';
  }

  private keep<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    this.body.rotation.y = (Math.floor(t * 4) / 4) * 0.8;
    this.steam.forEach((s, k) => {
      const age = (t * 0.6 + k * 0.25) % 1;
      s.position.set(Math.sin(age * 6 + k) * 0.04, 0.32 + age * 0.4, 0);
      s.visible = age < 0.8;
    });
  }

  /** O ponto (pés do jogador) está perto o bastante para pegar? */
  reach(feet: THREE.Vector3): boolean {
    const d = Math.hypot(feet.x - this.spot.x, feet.z - this.spot.z);
    const dy = this.spot.y - feet.y;
    return d < 1.1 && dy > -0.5 && dy < 2.4;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
