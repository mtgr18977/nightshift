import * as THREE from 'three';
import { COLORS, CRAWLER } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

/**
 * Rastejador: kamikaze de chão com seis pernas. Corre até o jogador, para,
 * pisca e apita por 0,6 s e explode. Se morrer antes, explode do mesmo jeito,
 * ferindo outros inimigos por perto (dá para usar a favor).
 */
export class Crawler extends Enemy {
  readonly kind = 'crawler' as const;
  readonly deathScale = 0.6;
  readonly debrisColors = [PALETTE.vinho, PALETTE.noite, PALETTE.coral] as const;

  private body = new THREE.Group();
  private legs: THREE.Group[] = [];
  private hullMat: THREE.MeshToonMaterial;
  private eyeMat: THREE.MeshToonMaterial;
  private legMat: THREE.MeshToonMaterial;
  private bar: HealthBar;
  private detonated = false;
  private gait = Math.random() * Math.PI * 2;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, CRAWLER.maxHp * hpMultiplier);
    this.position.y = CRAWLER.height;

    const hullGeo = sharedGeo('crawler.hull', () => new THREE.OctahedronGeometry(0.4, 0));
    const plateGeo = sharedGeo('crawler.plate', () => new THREE.BoxGeometry(0.34, 0.08, 0.5));
    const eyeGeo = sharedGeo('crawler.eye', () => new THREE.BoxGeometry(0.16, 0.08, 0.06));
    const upperGeo = sharedGeo('crawler.upper', () => new THREE.BoxGeometry(0.34, 0.06, 0.06).translate(0.17, 0, 0));
    const lowerGeo = sharedGeo('crawler.lower', () => new THREE.BoxGeometry(0.06, 0.4, 0.06).translate(0, -0.2, 0));
    const hitGeo = sharedGeo('crawler.hit', () => new THREE.SphereGeometry(0.55, 8, 6));

    this.hullMat = toon({ color: PALETTE.vinho, emissive: 0x000000 });
    this.legMat = toon({ color: PALETTE.noite });
    this.eyeMat = toon({ color: PALETTE.noite, emissive: PALETTE.coral, emissiveIntensity: 2.5 });

    const hull = new THREE.Mesh(hullGeo, this.hullMat);
    hull.scale.set(1.2, 0.55, 1.4);
    this.body.add(hull);
    const plate = new THREE.Mesh(plateGeo, this.legMat);
    plate.position.y = 0.2;
    this.body.add(plate);
    const eye = new THREE.Mesh(eyeGeo, this.eyeMat);
    eye.position.set(0, 0.06, -0.5);
    this.body.add(eye);

    // Seis pernas: três de cada lado, cada uma com coxa (sai do corpo) e canela (desce ao chão).
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1;
      const z = ((i % 3) - 1) * 0.28;
      const hip = new THREE.Group();
      hip.position.set(side * 0.3, 0, z);
      hip.rotation.y = side < 0 ? Math.PI : 0;
      const upper = new THREE.Mesh(upperGeo, this.legMat);
      upper.rotation.z = 0.5;
      hip.add(upper);
      const knee = new THREE.Group();
      knee.position.set(0.3, 0.16, 0);
      knee.add(new THREE.Mesh(lowerGeo, this.legMat));
      knee.rotation.z = 0.35;
      hip.add(knee);
      this.body.add(hip);
      this.legs.push(hip);
    }
    this.root.add(this.body);

    this.addHitbox(hitGeo);
    this.bar = new HealthBar(this.root, 0.7, 0.6);
    this.root.name = 'crawler';
  }

  protected onDamaged(): void {
    this.bar.show();
  }

  onDeath(ctx: EnemyContext): void {
    this.detonate(ctx);
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    const toPlayer = tmpA.copy(ctx.playerEye).sub(this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const dir = toPlayer.divideScalar(Math.max(dist, 1e-4));

    if (this.state === 'chase' && dist < CRAWLER.armRange && this.canSee) this.setState('windup');
    if (this.state === 'windup' && this.stateTime >= CRAWLER.armTime) {
      this.alive = false; // o Combat recolhe no fim do quadro, sem contar como abate
      this.detonate(ctx);
      return;
    }
    if (this.state !== 'chase' && this.state !== 'windup') this.setState('chase');

    // Movimento no chão.
    const arming = this.state === 'windup';
    const speed = CRAWLER.speed * (arming ? 0.15 : 1);
    const desired = tmpB.set(0, 0, 0);
    if (this.detourTime > 0) desired.copy(this.detourDir).multiplyScalar(speed);
    else desired.copy(dir).multiplyScalar(speed);
    this.separate(desired, ctx.others, CRAWLER.separation, speed, true);
    desired.y = 0;
    const k = 1 - Math.exp(-CRAWLER.accel * dt);
    this.velocity.lerp(desired, k);
    this.velocity.y = 0;
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, CRAWLER.radius, true);
    const lim = 19.3;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -lim, lim);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -lim, lim);
    this.checkStuck(dt, desired.length(), dir);

    this.animate(dt, dir, ctx, arming);
  }

  protected disposeMaterials(): void {
    this.hullMat.dispose();
    this.legMat.dispose();
    this.eyeMat.dispose();
    this.bar.dispose();
  }

  private detonate(ctx: EnemyContext): void {
    if (this.detonated) return;
    this.detonated = true;
    ctx.explode(this.position, CRAWLER.blastRadius, CRAWLER.blastDamage, this);
  }

  private animate(dt: number, dir: THREE.Vector3, ctx: EnemyContext, arming: boolean): void {
    const moveDir = this.velocity.lengthSq() > 0.5 ? tmpA.copy(this.velocity).normalize() : dir;
    this.faceYaw(this.body, moveDir, dt, 10);

    // Passo: pernas alternadas (tripé), amplitude pela velocidade.
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.gait += dt * speed * 3.2;
    const amp = Math.min(1, speed / CRAWLER.speed) * 0.45;
    this.legs.forEach((leg, i) => {
      const phase = this.gait + (i % 2 === 0 ? 0 : Math.PI) + (i < 3 ? 0 : Math.PI);
      const base = i < 3 ? Math.PI : 0;
      leg.rotation.y = base + Math.sin(phase) * amp;
      leg.rotation.z = Math.max(0, Math.cos(phase)) * amp * 0.5;
    });
    this.body.position.y = Math.abs(Math.sin(this.gait)) * 0.04 * (amp > 0.1 ? 1 : 0);

    // Olho: coral parado; ao armar, pisca entre coral e creme cada vez mais rápido e o corpo incha.
    if (arming) {
      const p = this.stateTime / CRAWLER.armTime;
      const on = Math.sin(this.stateTime * (12 + p * 40)) > 0;
      this.eyeMat.emissive.setHex(on ? PALETTE.creme : PALETTE.coral);
      this.hullMat.emissive.setHex(on ? PALETTE.coral : 0x000000);
      this.hullMat.emissiveIntensity = on ? 0.8 : 0;
      this.body.scale.setScalar(1 + p * 0.25);
    } else {
      this.eyeMat.emissive.setHex(this.shielded ? PALETTE.turquesa : PALETTE.coral);
      const f = this.hitFlash / 0.09;
      this.hullMat.emissive.setRGB(f, f, f);
      this.hullMat.emissiveIntensity = 1.5;
    }
    this.bar.update(ctx.camera, this.hp / this.maxHp, this.hp / this.maxHp > 0.35 ? COLORS.warning : COLORS.danger);
  }
}
