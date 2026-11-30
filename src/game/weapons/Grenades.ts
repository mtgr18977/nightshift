import * as THREE from 'three';
import { MORTAR } from '../combat/config';
import { PALETTE } from '../render/palette';
import { GRENADE_COLOR } from './PlasmaMortar';

interface Grenade {
  obj: THREE.Group;
  vel: THREE.Vector3;
  life: number;
  active: boolean;
  spin: THREE.Vector3;
}

/** Devolve o ponto de impacto entre `from` e `from + dir * dist`, ou null. */
export type SweepFn = (from: THREE.Vector3, dir: THREE.Vector3, dist: number) => THREE.Vector3 | null;

const tmpDir = new THREE.Vector3();
const tmpPrev = new THREE.Vector3();

/**
 * Granadas do morteiro: pool fixo, gravidade, rastro em degraus.
 * Quem decide o que é colisão é o Combat (via `sweep`), que também aplica a explosão.
 */
export class Grenades {
  private list: Grenade[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];

  constructor(scene: THREE.Scene) {
    const coreGeo = new THREE.OctahedronGeometry(0.11, 0);
    const glowGeo = new THREE.OctahedronGeometry(0.2, 0);
    const coreMat = new THREE.MeshBasicMaterial({ color: PALETTE.creme, toneMapped: false });
    const glowMat = new THREE.MeshBasicMaterial({
      color: GRENADE_COLOR,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.geos.push(coreGeo, glowGeo);
    this.mats.push(coreMat, glowMat);
    for (let i = 0; i < MORTAR.maxGrenades; i++) {
      const obj = new THREE.Group();
      obj.add(new THREE.Mesh(coreGeo, coreMat), new THREE.Mesh(glowGeo, glowMat));
      obj.visible = false;
      scene.add(obj);
      this.list.push({ obj, vel: new THREE.Vector3(), life: 0, active: false, spin: new THREE.Vector3() });
    }
  }

  launch(from: THREE.Vector3, dir: THREE.Vector3, speed: number, inherit?: THREE.Vector3): void {
    let g = this.list.find((q) => !q.active);
    if (!g) g = this.list.reduce((a, b) => (a.life < b.life ? a : b));
    g.active = true;
    g.life = MORTAR.fuse;
    g.obj.position.copy(from);
    g.vel.copy(dir).multiplyScalar(speed);
    if (inherit) g.vel.addScaledVector(inherit, 0.5);
    g.spin.set(Math.random() * 8 + 4, Math.random() * 8 + 4, 0);
    g.obj.visible = true;
  }

  /**
   * Move as granadas. `sweep` testa cada sub-passo contra cenário e inimigos;
   * `onDetonate` recebe o ponto quando bate em algo ou o pavio acaba.
   * `trail` é chamado a cada sub-passo para o rastro.
   */
  update(dt: number, sweep: SweepFn, onDetonate: (p: THREE.Vector3) => void, trail?: (p: THREE.Vector3) => void): void {
    for (const g of this.list) {
      if (!g.active) continue;
      g.life -= dt;
      const pos = g.obj.position;
      if (g.life <= 0) {
        this.detonate(g, pos, onDetonate);
        continue;
      }
      g.vel.y -= MORTAR.gravity * dt;
      const steps = Math.max(1, Math.ceil((g.vel.length() * dt) / 0.3));
      const h = dt / steps;
      for (let s = 0; s < steps && g.active; s++) {
        tmpPrev.copy(pos);
        const dist = g.vel.length() * h;
        tmpDir.copy(g.vel).normalize();
        const hit = sweep(tmpPrev, tmpDir, dist);
        if (hit) {
          this.detonate(g, hit, onDetonate);
          break;
        }
        pos.addScaledVector(g.vel, h);
        if (pos.y <= 0.05) {
          pos.y = 0.05;
          this.detonate(g, pos, onDetonate);
          break;
        }
      }
      if (!g.active) continue;
      g.obj.rotation.x += g.spin.x * dt;
      g.obj.rotation.y += g.spin.y * dt;
      trail?.(pos);
    }
  }

  clear(): void {
    for (const g of this.list) {
      g.active = false;
      g.obj.visible = false;
    }
  }

  dispose(): void {
    for (const g of this.list) g.obj.removeFromParent();
    for (const x of this.geos) x.dispose();
    for (const m of this.mats) m.dispose();
  }

  private detonate(g: Grenade, at: THREE.Vector3, onDetonate: (p: THREE.Vector3) => void): void {
    g.active = false;
    g.obj.visible = false;
    onDetonate(at.clone());
  }
}
