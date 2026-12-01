import * as THREE from 'three';
import { SCATTER } from '../combat/config';
import { PALETTE } from '../render/palette';
import { Weapon, type FireRequest } from './Weapon';
import { t } from '../i18n';

const PELLET_COLOR = PALETTE.pessego;

/**
 * Espalhador: espingarda de energia, 8 bolinhas por tiro, forte de perto.
 * Recarrega um cartucho por vez (e atirar interrompe a recarga).
 * Modelo: corpo largo, dois canos curtos lado a lado, telha deslizante e faixa coral.
 */
export class Scatter extends Weapon {
  readonly id = 'scatter';
  get label(): string {
    return t().weapons.scatter;
  }

  private pump = new THREE.Group();
  private stripeMat: THREE.MeshToonMaterial;
  private shells: THREE.Mesh[] = [];
  private pumpKick = 0;

  constructor(camera: THREE.Camera) {
    super(
      camera,
      { ...SCATTER, reloadTime: SCATTER.shellTime * SCATTER.magSize },
      PELLET_COLOR,
      new THREE.Vector3(0.16, -0.16, -0.3),
    );
    this.kick = 1.4;
    const body = this.mat({ color: PALETTE.ameixa });
    const dark = this.mat({ color: PALETTE.noite });
    const light = this.mat({ color: PALETTE.lilas });
    this.stripeMat = this.mat({ color: PALETTE.noite, emissive: PALETTE.coral, emissiveIntensity: 1.8 });
    const shellMat = this.mat({ color: PALETTE.coral, emissive: PALETTE.pessego, emissiveIntensity: 0.6 });

    // Corpo largo e baixo.
    this.mesh(new THREE.BoxGeometry(0.11, 0.08, 0.3), body, 0, 0, 0);
    this.mesh(new THREE.BoxGeometry(0.09, 0.02, 0.26), light, 0, 0.045, -0.01);
    // Faixas de energia nas laterais.
    for (const x of [-0.057, 0.057]) this.mesh(new THREE.BoxGeometry(0.004, 0.016, 0.22), this.stripeMat, x, 0.012, -0.02);
    // Coronha curta e grossa.
    this.mesh(new THREE.BoxGeometry(0.08, 0.09, 0.14), dark, 0, -0.02, 0.21);
    this.mesh(new THREE.BoxGeometry(0.035, 0.1, 0.05), dark, 0, -0.085, 0.07).rotation.x = 0.3;
    // Dois canos lado a lado.
    for (const x of [-0.028, 0.028]) {
      this.mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.24, 8), light, x, 0.01, -0.27).rotation.x = Math.PI / 2;
      this.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8), dark, x, 0.01, -0.39).rotation.x = Math.PI / 2;
      // Boca escura do cano.
      this.mesh(new THREE.CircleGeometry(0.017, 8), this.basic({ color: PALETTE.noite }), x, 0.01, -0.406).rotation.y = Math.PI;
    }
    // Telha (pump) embaixo dos canos.
    this.mesh(new THREE.BoxGeometry(0.1, 0.05, 0.12), dark, 0, 0, 0, this.pump);
    for (let i = 0; i < 3; i++) this.mesh(new THREE.BoxGeometry(0.104, 0.008, 0.012), light, 0, 0.0, -0.04 + i * 0.04, this.pump);
    this.pump.position.set(0, -0.045, -0.22);
    this.model.add(this.pump);
    // Cartuchos na lateral: mostram a munição.
    const shellGeo = this.track(new THREE.BoxGeometry(0.014, 0.03, 0.022));
    for (let i = 0; i < SCATTER.magSize; i++) {
      const s = new THREE.Mesh(shellGeo, shellMat);
      s.position.set(0.062, -0.028, -0.1 + i * 0.03);
      this.model.add(s);
      this.shells.push(s);
    }
    // Mira de ponto.
    this.mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02), this.stripeMat, 0, 0.06, -0.34);

    this.muzzle.position.set(0, 0.01, -0.42);
    this.model.add(this.muzzle);
    this.buildFlash(1.7);
    this.finish('scatter', 0.62);
  }

  protected shot(): FireRequest {
    this.pumpKick = 1;
    return {
      kind: 'hitscan',
      pellets: SCATTER.pellets,
      spread: SCATTER.spread,
      damage: SCATTER.damage,
      range: SCATTER.range,
      pierce: 1,
      falloff: { start: SCATTER.falloffStart, end: SCATTER.falloffEnd, min: SCATTER.falloffMin },
      color: PELLET_COLOR,
    };
  }

  /** Recarga por cartucho: só inclina de leve, para dar para atirar no meio. */
  protected reloadPose(): number {
    return this.reloading ? 0.45 : 0;
  }

  protected animateParts(dt: number): void {
    // Telha vai para trás e volta depois do tiro (e a cada cartucho na recarga).
    this.pumpKick = Math.max(0, this.pumpKick - dt * 2.6);
    const sinceShot = 1 - this.pumpKick; // 0 → 1
    let pull = sinceShot > 0.25 && sinceShot < 0.9 ? Math.sin(((sinceShot - 0.25) / 0.65) * Math.PI) : 0;
    if (this.reloading) pull = Math.max(pull, Math.sin(this.reloadProgress * Math.PI) * 0.6);
    this.pump.position.z = -0.22 + pull * 0.07;
    for (let i = 0; i < this.shells.length; i++) this.shells[i].visible = i < this.ammo;
    this.stripeMat.emissiveIntensity = 1.4 + this.recoil * 2;
  }
}
