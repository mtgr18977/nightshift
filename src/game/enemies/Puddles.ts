import * as THREE from 'three';
import { SWEEPER } from '../combat/config';
import { PALETTE } from '../render/palette';

const MAX = 48;
/** Tempo para a poça se espalhar e para secar no fim (s). */
const GROW = 0.25;
const DRY = 1;

interface Puddle {
  mesh: THREE.Mesh;
  age: number;
}

/**
 * Poças que o Faxineiro deixa. Ficam no chão depois que ele morre e secam
 * sozinhas; quem pisa anda mais devagar.
 */
export class Puddles {
  private list: Puddle[] = [];
  private geo = new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2);
  private mat = new THREE.MeshBasicMaterial({ color: PALETTE.turquesa });

  constructor(private readonly scene: THREE.Scene) {}

  /** `at`: centro do Faxineiro (a poça vai no chão abaixo dele). */
  add(at: THREE.Vector3): void {
    if (this.list.length >= MAX) this.remove(0);
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.position.set(at.x, at.y - SWEEPER.height + 0.03 + this.list.length * 0.0004, at.z);
    mesh.scale.setScalar(0.01);
    this.scene.add(mesh);
    this.list.push({ mesh, age: 0 });
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.age += dt;
      if (p.age >= SWEEPER.puddleLife) {
        this.remove(i);
        continue;
      }
      p.mesh.scale.setScalar(SWEEPER.puddleRadius * this.size(p));
    }
  }

  /** Multiplicador de velocidade do jogador com os pés em `feet` (1 = normal). */
  slowAt(feet: THREE.Vector3): number {
    for (const p of this.list) {
      const r = SWEEPER.puddleRadius * this.size(p);
      const m = p.mesh.position;
      if (Math.abs(feet.y - m.y) < 0.4 && (feet.x - m.x) ** 2 + (feet.z - m.z) ** 2 < r * r) return SWEEPER.puddleSlow;
    }
    return 1;
  }

  clear(): void {
    while (this.list.length) this.remove(this.list.length - 1);
  }

  private size(p: Puddle): number {
    return Math.min(1, p.age / GROW) * Math.min(1, (SWEEPER.puddleLife - p.age) / DRY);
  }

  private remove(i: number): void {
    this.scene.remove(this.list[i].mesh);
    this.list.splice(i, 1);
  }
}
