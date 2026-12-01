import * as THREE from 'three';
import { ARC } from '../combat/config';
import { PALETTE } from '../render/palette';
import { Weapon, type FireRequest, type Trigger } from './Weapon';
import { t } from '../i18n';

const BEAM_COLOR = PALETTE.turquesa;

/**
 * Lança-arco: segure o gatilho para carregar e solte para disparar um raio que
 * atravessa até ARC.pierce inimigos. Soltar antes da carga completa cancela.
 * Modelo: cano longo com três aletas e um núcleo turquesa que pulsa com a carga.
 */
export class ArcLance extends Weapon {
  readonly id = 'arc';
  get label(): string {
    return t().weapons.lance;
  }

  private coreMat: THREE.MeshToonMaterial;
  private finMat: THREE.MeshToonMaterial;
  private core: THREE.Mesh;
  private fins: THREE.Mesh[] = [];
  private rings: THREE.Mesh[] = [];

  constructor(camera: THREE.Camera) {
    super(camera, { ...ARC }, BEAM_COLOR, new THREE.Vector3(0.14, -0.15, -0.32));
    this.kick = 1.6;
    const body = this.mat({ color: PALETTE.berinjela });
    const plate = this.mat({ color: PALETTE.violeta });
    const light = this.mat({ color: PALETTE.lavanda });
    this.coreMat = this.mat({ color: PALETTE.noite, emissive: BEAM_COLOR, emissiveIntensity: 0.6 });
    this.finMat = this.mat({ color: PALETTE.noite, emissive: BEAM_COLOR, emissiveIntensity: 0.3 });

    // Corpo estreito e alto, coronha vazada.
    this.mesh(new THREE.BoxGeometry(0.06, 0.1, 0.34), body, 0, 0, 0.02);
    this.mesh(new THREE.BoxGeometry(0.065, 0.03, 0.28), plate, 0, 0.06, 0.0);
    this.mesh(new THREE.BoxGeometry(0.04, 0.03, 0.16), body, 0, 0.02, 0.26);
    this.mesh(new THREE.BoxGeometry(0.04, 0.03, 0.16), body, 0, -0.05, 0.26);
    this.mesh(new THREE.BoxGeometry(0.045, 0.11, 0.03), plate, 0, -0.015, 0.34);
    this.mesh(new THREE.BoxGeometry(0.035, 0.1, 0.045), body, 0, -0.09, 0.1).rotation.x = 0.3;
    // Núcleo de carga, visível pela janela.
    this.core = this.mesh(new THREE.OctahedronGeometry(0.03, 0), this.coreMat, 0, 0.01, 0.06);
    this.mesh(new THREE.BoxGeometry(0.066, 0.05, 0.08), this.basic({ color: PALETTE.noite, transparent: true, opacity: 0.35 }), 0, 0.01, 0.06);
    // Cano longo, quadrado, com trilhos.
    this.mesh(new THREE.BoxGeometry(0.03, 0.03, 0.46), light, 0, 0.01, -0.36);
    this.mesh(new THREE.BoxGeometry(0.008, 0.05, 0.42), plate, 0.022, 0.01, -0.34);
    this.mesh(new THREE.BoxGeometry(0.008, 0.05, 0.42), plate, -0.022, 0.01, -0.34);
    // Três aletas em volta do cano.
    const finGeo = this.track(new THREE.BoxGeometry(0.012, 0.09, 0.05));
    for (let i = 0; i < 3; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.01, -0.22 - i * 0.12);
      pivot.rotation.z = i * 0.4;
      for (let k = 0; k < 3; k++) {
        const f = new THREE.Mesh(finGeo, this.finMat);
        const a = (k / 3) * Math.PI * 2;
        f.position.set(Math.sin(a) * 0.05, Math.cos(a) * 0.05, 0);
        f.rotation.z = -a;
        pivot.add(f);
        this.fins.push(f);
      }
      this.model.add(pivot);
    }
    // Anéis turquesa na ponta.
    const ringGeo = this.track(new THREE.TorusGeometry(0.03, 0.006, 4, 12));
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(ringGeo, this.coreMat);
      r.position.set(0, 0.01, -0.56 - i * 0.03);
      this.model.add(r);
      this.rings.push(r);
    }
    // Luneta curta.
    this.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8), body, 0, 0.1, -0.02).rotation.x = Math.PI / 2;
    this.mesh(new THREE.CircleGeometry(0.016, 8), this.coreMat, 0, 0.1, 0.031);

    this.muzzle.position.set(0, 0.01, -0.62);
    this.model.add(this.muzzle);
    this.buildFlash(1.4);
    this.finish('arc-lance', 0.6);
  }

  protected handleTrigger(dt: number, trigger: Trigger): FireRequest | null {
    if (this.reloading || this.cooldown > 0) {
      this.charge = 0;
      return null;
    }
    if (this.ammo <= 0) {
      this.charge = 0;
      if (trigger.pressed || trigger.held) this.startReload();
      return null;
    }
    if (trigger.held) {
      this.charge = Math.min(1, this.charge + dt / ARC.chargeTime);
      return null;
    }
    if (trigger.released && this.charge >= 1) {
      this.charge = 0;
      return this.fire();
    }
    // Soltou cedo: a carga escoa.
    this.charge = Math.max(0, this.charge - dt * 3);
    return null;
  }

  protected shot(): FireRequest {
    return { kind: 'hitscan', pellets: 1, spread: 0, damage: ARC.damage, range: ARC.range, pierce: ARC.pierce, color: BEAM_COLOR, beam: true };
  }

  protected animateParts(dt: number): void {
    const c = this.charge;
    const full = c >= 1;
    // Núcleo gira mais rápido e cresce com a carga; tremido quando cheio.
    this.core.rotation.y += dt * (2 + c * 18);
    this.core.rotation.x += dt * (1 + c * 6);
    this.core.scale.setScalar(0.8 + c * 0.8);
    const pulse = full ? 0.5 + 0.5 * Math.sin(this.time * 30) : 0;
    this.coreMat.emissiveIntensity = 0.5 + c * 2.2 + pulse + this.recoil * 2;
    // Aletas acendem em sequência (0-33-66%).
    this.finMat.emissiveIntensity = 0.2 + c * 2 + this.recoil * 2;
    for (let i = 0; i < this.fins.length; i++) {
      const lit = c > Math.floor(i / 3) / 3;
      this.fins[i].scale.y = lit ? 1.25 : 1;
    }
    for (const r of this.rings) r.rotation.z += dt * (1 + c * 12);
    if (full) {
      this.model.position.x = (Math.random() - 0.5) * 0.004;
      this.model.position.y = (Math.random() - 0.5) * 0.004;
    } else {
      this.model.position.set(0, 0, 0);
    }
  }
}
