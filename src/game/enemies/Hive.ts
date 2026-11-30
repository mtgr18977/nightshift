import * as THREE from 'three';
import { COLORS, HIVE } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

/**
 * Colmeia (Fase 2, Estufa): parada no lugar, solta vespas de tempos em tempos
 * (quem solta é o Match, que conhece o Combat). Favos hexagonais empilhados;
 * o miolo brilhante no topo é ponto fraco (dano ×2).
 */
export class Hive extends Enemy {
  readonly kind = 'hive' as const;
  readonly deathScale = 2.2;
  readonly debrisColors = [PALETTE.coral, PALETTE.magenta, PALETTE.creme] as const;

  private readonly body = new THREE.Group();
  private readonly shellMat: THREE.MeshToonMaterial;
  private readonly coreMat: THREE.MeshToonMaterial;
  private readonly rings: THREE.Mesh[] = [];
  private readonly bar: HealthBar;
  /** 0..1: sobe até soltar o próximo bando (o miolo pulsa mais rápido perto de 1). */
  charge = 0;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, HIVE.maxHp * hpMultiplier);
    this.position.y = 0;

    const ringGeo = sharedGeo('hive.ring', () => new THREE.CylinderGeometry(1, 1, 0.42, 6));
    const coreGeo = sharedGeo('hive.core', () => new THREE.IcosahedronGeometry(0.42, 0));
    const stalkGeo = sharedGeo('hive.stalk', () => new THREE.CylinderGeometry(0.14, 0.22, 1, 6).translate(0, 0.5, 0));
    const hitBody = sharedGeo('hive.hitBody', () => new THREE.CylinderGeometry(0.95, 0.75, 2.0, 8).translate(0, 1.25, 0));
    const hitCore = sharedGeo('hive.hitCore', () => new THREE.SphereGeometry(0.5, 8, 6));

    this.shellMat = toon({ color: PALETTE.coral });
    this.coreMat = toon({ color: PALETTE.noite, emissive: PALETTE.magenta, emissiveIntensity: 2 });
    const stalkMat = this.shellMat;

    const stalk = new THREE.Mesh(stalkGeo, stalkMat);
    stalk.scale.set(1, 0.4, 1);
    this.body.add(stalk);
    // Favos: anéis hexagonais que afinam para cima, girados alternadamente.
    const radii = [0.6, 0.85, 0.9, 0.8, 0.6];
    radii.forEach((r, i) => {
      const m = new THREE.Mesh(ringGeo, i % 2 ? this.coreMat : this.shellMat);
      m.scale.set(r, i % 2 ? 0.35 : 1, r);
      m.position.y = 0.55 + i * 0.36;
      m.rotation.y = (i % 2) * (Math.PI / 6);
      this.body.add(m);
      this.rings.push(m);
    });
    const core = new THREE.Mesh(coreGeo, this.coreMat);
    core.position.y = 2.45;
    this.body.add(core);
    this.root.add(this.body);

    this.addHitbox(hitBody, 1);
    const hc = this.addHitbox(hitCore, 2);
    hc.position.y = 2.45;

    this.bar = new HealthBar(this.root, 3.2, 1.6);
    this.bar.show();
  }

  protected sightOrigin(): THREE.Vector3 {
    return this.position;
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    // Respira: escala vertical leve; pulsa mais rápido quando vai soltar vespas.
    const rate = 2 + this.charge * 8;
    const s = 1 + Math.sin(this.time * rate) * 0.04 * (0.5 + this.charge);
    this.body.scale.set(1, s, 1);
    this.rings.forEach((r, i) => (r.rotation.y += dt * (i % 2 ? 0.6 : -0.3)));

    const f = this.hitFlash / 0.09;
    this.shellMat.emissive.setRGB(f, f, f);
    this.shellMat.emissiveIntensity = 1.2;
    this.coreMat.emissive.setHex(this.charge > 0.8 && Math.floor(this.time * 10) % 2 ? PALETTE.creme : PALETTE.magenta);
    this.coreMat.emissiveIntensity = 1.6 + this.charge * 1.5;

    const frac = this.hp / this.maxHp;
    this.bar.update(ctx.camera, frac, frac > 0.35 ? COLORS.warning : COLORS.danger);
  }

  protected disposeMaterials(): void {
    this.shellMat.dispose();
    this.coreMat.dispose();
    this.bar.dispose();
  }
}
