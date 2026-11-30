import * as THREE from 'three';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';

/**
 * Estação de vida: base baixa com uma cruz girando em cima. O Match cura quem
 * encostar e desliga a estação por um tempo (setReady(false) apaga a cruz).
 * Ficam em lugares escondidos ou altos: é a recompensa por explorar.
 */
export class HealthStation {
  readonly group = new THREE.Group();
  readonly position: THREE.Vector3;
  private readonly cross = new THREE.Group();
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly baseMat: THREE.MeshToonMaterial;
  private readonly geos: THREE.BufferGeometry[] = [];
  private ready = true;
  private t = 0;

  constructor(position: THREE.Vector3, color: number = PALETTE.menta) {
    this.position = position.clone();
    this.group.position.copy(position);
    this.glowMat = new THREE.MeshBasicMaterial({ color });
    this.baseMat = toon({ color: PALETTE.ameixa });
    const base = new THREE.CylinderGeometry(0.55, 0.65, 0.18, 8);
    const ring = new THREE.CylinderGeometry(0.5, 0.5, 0.04, 8);
    const bar = new THREE.BoxGeometry(0.5, 0.16, 0.16);
    this.geos.push(base, ring, bar);
    const b = new THREE.Mesh(base, this.baseMat);
    b.position.y = 0.09;
    const r = new THREE.Mesh(ring, this.glowMat);
    r.position.y = 0.2;
    const h = new THREE.Mesh(bar, this.glowMat);
    const v = new THREE.Mesh(bar, this.glowMat);
    v.rotation.z = Math.PI / 2;
    this.cross.add(h, v);
    this.cross.position.y = 0.9;
    this.group.add(b, r, this.cross);
  }

  get isReady(): boolean {
    return this.ready;
  }

  setReady(on: boolean): void {
    this.ready = on;
    this.cross.visible = on;
  }

  update(dt: number): void {
    this.t += dt;
    // Gira em degraus (combina com o pixel art) e flutua.
    this.cross.rotation.y = Math.floor(this.t * 8) / 8 * 1.5;
    this.cross.position.y = 0.9 + Math.round(Math.sin(this.t * 2) * 3) * 0.03;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    this.glowMat.dispose();
    this.baseMat.dispose();
  }
}
