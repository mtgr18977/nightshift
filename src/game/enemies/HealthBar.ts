import * as THREE from 'three';
import { COLORS } from '../combat/config';
import { PALETTE } from '../render/palette';

let barGeo: THREE.PlaneGeometry | null = null;

/** Barra de vida sobre o inimigo, virada para a câmera. Aparece no primeiro dano. */
export class HealthBar {
  readonly bg: THREE.Mesh;
  private readonly fg: THREE.Mesh;
  private readonly mats: THREE.MeshBasicMaterial[];

  constructor(parent: THREE.Object3D, private readonly height: number, private readonly width = 0.8) {
    if (!barGeo) {
      barGeo = new THREE.PlaneGeometry(1, 0.07);
      barGeo.translate(0.5, 0, 0); // pivô na esquerda, para escalar em X
    }
    this.mats = [
      new THREE.MeshBasicMaterial({ color: PALETTE.noite }),
      new THREE.MeshBasicMaterial({ color: COLORS.warning, toneMapped: false }),
    ];
    this.bg = new THREE.Mesh(barGeo, this.mats[0]);
    this.fg = new THREE.Mesh(barGeo, this.mats[1]);
    this.bg.scale.x = width;
    this.fg.position.z = 0.004;
    this.bg.add(this.fg);
    this.bg.visible = false;
    parent.add(this.bg);
  }

  show(): void {
    this.bg.visible = true;
  }

  update(camera: THREE.Camera, frac: number, color: number = frac > 0.35 ? COLORS.warning : COLORS.danger): void {
    if (!this.bg.visible) return;
    camera.getWorldQuaternion(this.bg.quaternion);
    // Desfaz a rotação do pai para a barra ficar sempre de frente.
    const parent = this.bg.parent;
    if (parent) {
      const q = parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      this.bg.quaternion.premultiply(q);
    }
    this.bg.position.set(0, this.height, 0);
    this.bg.translateX(-this.width / 2);
    this.fg.scale.x = Math.max(0.001, frac);
    this.mats[1].color.setHex(color);
  }

  dispose(): void {
    this.bg.removeFromParent();
    for (const m of this.mats) m.dispose();
  }
}

export function disposeHealthBarGeometry(): void {
  barGeo?.dispose();
  barGeo = null;
}
