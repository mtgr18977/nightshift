import * as THREE from 'three';
import { COLORS, RIFLE } from '../combat/config';
import { PALETTE } from '../render/palette';
import { Weapon, type FireRequest } from './Weapon';
import { t } from '../i18n';

/**
 * Rifle de energia hitscan, automático. Arma 1.
 * Modelo só com primitivas: corpo, coronha, cano com bobinas e célula de energia.
 */
export class EnergyRifle extends Weapon {
  readonly id = 'rifle';
  get label(): string {
    return t().weapons.rifle;
  }

  private mag = new THREE.Group();
  private coilMat: THREE.MeshToonMaterial;
  private cellMat: THREE.MeshToonMaterial;

  constructor(camera: THREE.Camera) {
    super(camera, { ...RIFLE }, COLORS.player);
    const metal = this.mat({ color: PALETTE.lilas });
    const dark = this.mat({ color: PALETTE.berinjela });
    const navy = this.mat({ color: PALETTE.vinho });
    this.coilMat = this.mat({ color: PALETTE.noite, emissive: COLORS.player, emissiveIntensity: 2 });
    this.cellMat = this.mat({ color: PALETTE.noite, emissive: COLORS.player, emissiveIntensity: 1.6 });

    // Corpo (receiver) e cobertura superior.
    this.mesh(new THREE.BoxGeometry(0.07, 0.085, 0.36), metal, 0, 0, 0);
    this.mesh(new THREE.BoxGeometry(0.055, 0.025, 0.3), navy, 0, 0.055, -0.01);
    // Coronha.
    this.mesh(new THREE.BoxGeometry(0.05, 0.07, 0.16), dark, 0, -0.01, 0.24);
    this.mesh(new THREE.BoxGeometry(0.055, 0.1, 0.03), dark, 0, -0.02, 0.32);
    // Empunhadura inclinada.
    this.mesh(new THREE.BoxGeometry(0.04, 0.11, 0.05), dark, 0, -0.09, 0.08).rotation.x = 0.35;
    // Cano com bobinas emissivas.
    this.mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.3, 10), metal, 0, 0.005, -0.32).rotation.x = Math.PI / 2;
    const coilGeo = this.track(new THREE.TorusGeometry(0.028, 0.008, 6, 16));
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(coilGeo, this.coilMat);
      c.position.set(0, 0.005, -0.24 - i * 0.06);
      this.model.add(c);
    }
    // Bocal.
    this.mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.04, 8), navy, 0, 0.005, -0.48).rotation.x = Math.PI / 2;
    // Faixa lateral de energia e mira.
    this.mesh(new THREE.BoxGeometry(0.004, 0.018, 0.2), this.coilMat, 0.037, 0.01, -0.03);
    this.mesh(new THREE.BoxGeometry(0.03, 0.03, 0.06), navy, 0, 0.085, -0.02);
    this.mesh(new THREE.SphereGeometry(0.007, 8, 6), this.coilMat, 0, 0.085, -0.052);

    // Célula de energia (carregador) com janela emissiva.
    this.mesh(new THREE.BoxGeometry(0.045, 0.1, 0.06), dark, 0, 0, 0, this.mag);
    this.mesh(new THREE.BoxGeometry(0.047, 0.065, 0.03), this.cellMat, 0, -0.005, 0, this.mag);
    this.mag.position.set(0, -0.09, -0.08);
    this.model.add(this.mag);

    this.muzzle.position.set(0, 0.005, -0.51);
    this.model.add(this.muzzle);
    this.buildFlash();
    this.finish('energy-rifle', 0.62);
  }

  protected shot(): FireRequest {
    return { kind: 'hitscan', pellets: 1, spread: RIFLE.spread, damage: RIFLE.damage, range: RIFLE.range, pierce: 1, color: COLORS.player };
  }

  protected animateParts(): void {
    // Célula cai e volta no meio da recarga.
    const magPos = this.mag.position.set(0, -0.09, -0.08);
    if (this.reloading && this.reloadProgress > 0.2 && this.reloadProgress < 0.75) {
      const q = (this.reloadProgress - 0.2) / 0.55;
      const out = q < 0.5 ? q / 0.5 : (1 - q) / 0.5;
      magPos.y -= 0.18 * out;
      magPos.z += 0.03 * out;
    }
    // A cor da célula mostra a munição: lima → laranja → magenta.
    const frac = this.ammo / this.magSize;
    this.cellMat.emissive.setHex(frac > 0.35 ? COLORS.player : frac > 0.12 ? COLORS.warning : COLORS.danger);
    this.cellMat.emissiveIntensity = this.reloading ? 0.4 + 1.2 * this.reloadProgress : 1.6;
    this.coilMat.emissiveIntensity = 1.4 + this.recoil * this.recoil * 3;
  }
}
