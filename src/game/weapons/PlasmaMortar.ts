import * as THREE from 'three';
import { MORTAR } from '../combat/config';
import { PALETTE } from '../render/palette';
import { Weapon, type FireRequest } from './Weapon';
import { t } from '../i18n';

export const GRENADE_COLOR = PALETTE.rosa;

/**
 * Morteiro de plasma: dispara uma granada em arco que explode no impacto
 * (área com queda de dano). Modelo: tubo grosso, tambor e uma granada
 * octaedro rosa visível na câmara.
 */
export class PlasmaMortar extends Weapon {
  readonly id = 'mortar';
  get label(): string {
    return t().weapons.mortar;
  }

  private drum = new THREE.Group();
  private loaded: THREE.Mesh;
  private glowMat: THREE.MeshToonMaterial;
  private drumTurn = 0;

  constructor(camera: THREE.Camera) {
    super(camera, { ...MORTAR }, GRENADE_COLOR, new THREE.Vector3(0.17, -0.17, -0.3));
    this.kick = 1.5;
    const body = this.mat({ color: PALETTE.vinho });
    const dark = this.mat({ color: PALETTE.noite });
    const light = this.mat({ color: PALETTE.pessego });
    this.glowMat = this.mat({ color: PALETTE.magenta, emissive: GRENADE_COLOR, emissiveIntensity: 1.6 });

    // Corpo e coronha.
    this.mesh(new THREE.BoxGeometry(0.08, 0.08, 0.22), body, 0, -0.01, 0.06);
    this.mesh(new THREE.BoxGeometry(0.06, 0.08, 0.14), dark, 0, -0.02, 0.24);
    this.mesh(new THREE.BoxGeometry(0.04, 0.11, 0.05), dark, 0, -0.1, 0.1).rotation.x = 0.3;
    // Tubo grosso, com bocal largo e faixas.
    this.mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.36, 10), body, 0, 0.02, -0.22).rotation.x = Math.PI / 2;
    this.mesh(new THREE.CylinderGeometry(0.066, 0.06, 0.05, 10), dark, 0, 0.02, -0.4).rotation.x = Math.PI / 2;
    this.mesh(new THREE.CircleGeometry(0.045, 10), this.basic({ color: PALETTE.noite }), 0, 0.02, -0.426).rotation.y = Math.PI;
    for (const z of [-0.12, -0.3]) {
      this.mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 10), light, 0, 0.02, z).rotation.x = Math.PI / 2;
    }
    // Tambor giratório com as granadas.
    this.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 6), dark, 0, 0, 0, this.drum).rotation.x = Math.PI / 2;
    const nadeGeo = this.track(new THREE.OctahedronGeometry(0.022, 0));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const n = new THREE.Mesh(nadeGeo, this.glowMat);
      n.position.set(Math.sin(a) * 0.045, Math.cos(a) * 0.045, 0);
      this.drum.add(n);
    }
    this.drum.position.set(0, -0.035, 0.0);
    this.model.add(this.drum);
    // Granada pronta, visível por cima do tubo.
    this.loaded = this.mesh(new THREE.OctahedronGeometry(0.03, 0), this.glowMat, 0, 0.08, -0.06);
    this.mesh(new THREE.BoxGeometry(0.07, 0.012, 0.09), dark, 0, 0.06, -0.06);
    // Alça de mira dobrada.
    this.mesh(new THREE.BoxGeometry(0.04, 0.035, 0.008), light, 0, 0.09, -0.3);

    this.muzzle.position.set(0, 0.02, -0.44);
    this.model.add(this.muzzle);
    this.buildFlash(2);
    this.finish('plasma-mortar', 0.6);
  }

  protected shot(): FireRequest {
    this.drumTurn += (Math.PI * 2) / 3;
    return { kind: 'grenade', speed: MORTAR.speed };
  }

  protected animateParts(dt: number): void {
    // Tambor gira um terço a cada tiro (em degraus, como um quadro de animação).
    const target = this.drumTurn + (this.reloading ? this.reloadProgress * Math.PI * 2 : 0);
    this.drum.rotation.z += (target - this.drum.rotation.z) * Math.min(1, dt * 14);
    this.loaded.visible = this.ammo > 0 && !this.reloading;
    this.loaded.rotation.y += dt * 3;
    this.glowMat.emissiveIntensity = 1.3 + Math.sin(this.time * 5) * 0.3 + this.recoil;
  }
}
