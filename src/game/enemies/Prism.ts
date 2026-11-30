import * as THREE from 'three';
import { COLORS, PRISM } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

/**
 * Prisma: torre flutuante de cristal. Fechado, devolve os tiros contra o
 * jogador. De tempos em tempos as duas metades se abrem (aviso de 0,45 s),
 * o núcleo rosa fica exposto e ele dispara 3 projéteis. É a hora de atirar.
 */
export class Prism extends Enemy {
  readonly kind = 'prism' as const;
  readonly deathScale = 1.1;
  readonly debrisColors = [PALETTE.rosa, PALETTE.lavanda, PALETTE.creme] as const;

  private body = new THREE.Group();
  private top: THREE.Mesh;
  private bottom: THREE.Mesh;
  private shards = new THREE.Group();
  private shellMat: THREE.MeshToonMaterial;
  private coreMat: THREE.MeshToonMaterial;
  private bar: HealthBar;
  private closedFor: number;
  private shotsLeft = 0;
  private shotTimer = 0;
  /** 0 = fechado, 1 = aberto (em degraus). */
  private open = 0;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, PRISM.maxHp * hpMultiplier);
    this.position.y = Math.max(this.position.y, PRISM.hover);
    this.closedFor = rand(PRISM.closedTime[0], PRISM.closedTime[1]);

    const halfGeo = sharedGeo('prism.half', () => new THREE.ConeGeometry(0.55, 0.7, 4).translate(0, 0.35, 0));
    const coreGeo = sharedGeo('prism.core', () => new THREE.IcosahedronGeometry(0.26, 0));
    const shardGeo = sharedGeo('prism.shard', () => new THREE.OctahedronGeometry(0.1, 0));
    const hitGeo = sharedGeo('prism.hit', () => new THREE.SphereGeometry(PRISM.radius + 0.05, 8, 6));

    this.shellMat = toon({ color: PALETTE.rosa, emissive: PALETTE.lavanda, emissiveIntensity: 0.25 });
    this.coreMat = toon({ color: PALETTE.noite, emissive: PALETTE.rosa, emissiveIntensity: 2.4 });

    this.top = new THREE.Mesh(halfGeo, this.shellMat);
    this.bottom = new THREE.Mesh(halfGeo, this.shellMat);
    this.bottom.rotation.x = Math.PI;
    this.body.add(this.top, this.bottom);
    this.body.add(new THREE.Mesh(coreGeo, this.coreMat));
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(shardGeo, this.shellMat);
      const a = (i / 4) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9);
      this.shards.add(s);
    }
    this.body.add(this.shards);
    this.root.add(this.body);
    this.addHitbox(hitGeo);

    this.bar = new HealthBar(this.root, 1.1, 0.8);
    this.root.name = 'prism';
  }

  /** Fechado (ou ainda no começo da abertura / fechando): devolve tiros. */
  reflectsShots(): boolean {
    return this.open < 0.5;
  }

  protected onDamaged(): void {
    this.bar.show();
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    switch (this.state) {
      case 'windup':
        if (this.stateTime >= PRISM.opening) {
          this.shotsLeft = PRISM.shots;
          this.shotTimer = 0.2;
          this.setState('attack');
        }
        break;
      case 'attack':
        this.shotTimer -= dt;
        if (this.shotTimer <= 0 && this.shotsLeft > 0) {
          this.shotsLeft--;
          this.shotTimer = (PRISM.openTime - 0.3) / PRISM.shots;
          const dir = tmpA.copy(ctx.playerEye).sub(this.position).normalize();
          ctx.fireProjectile(tmpB.copy(this.position).addScaledVector(dir, 0.5), dir, PRISM.projectileDamage);
        }
        if (this.stateTime >= PRISM.openTime) this.setState('recover');
        break;
      case 'recover':
        if (this.stateTime >= PRISM.closing) {
          this.closedFor = rand(PRISM.closedTime[0], PRISM.closedTime[1]);
          this.setState('chase');
        }
        break;
      default:
        if (this.state !== 'chase') this.setState('chase');
        this.closedFor -= dt;
        if (this.closedFor <= 0 && this.canSee) this.setState('windup');
    }

    // Abertura em degraus: 0 → 1 no aviso, 1 → 0 ao fechar.
    let target = 0;
    if (this.state === 'windup') target = Math.floor((this.stateTime / PRISM.opening) * 4) / 4;
    else if (this.state === 'attack') target = 1;
    else if (this.state === 'recover') target = 1 - Math.floor((this.stateTime / PRISM.closing) * 3) / 3;
    this.open = target;

    // Flutua devagar mantendo distância; parado enquanto aberto.
    const to = tmpA.copy(ctx.playerEye).sub(this.position);
    to.y = 0;
    const dist = to.length();
    to.divideScalar(Math.max(dist, 1e-4));
    const desired = tmpB.copy(to).multiplyScalar((dist - PRISM.preferredRange) * 0.5);
    desired.clampLength(0, this.state === 'chase' ? PRISM.speed : 0);
    if (this.detourTime > 0 && this.state === 'chase') desired.copy(this.detourDir).multiplyScalar(PRISM.speed);
    this.separate(desired, ctx.others, 2, 1.5, true);
    this.velocity.lerp(desired, 1 - Math.exp(-3 * dt));
    this.velocity.y = 0;
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, PRISM.radius);
    this.position.y = PRISM.hover + Math.sin(this.time * 1.4) * 0.15;
    this.checkStuck(dt, desired.length(), tmpA.copy(desired).normalize());

    this.animate(ctx);
  }

  protected disposeMaterials(): void {
    this.shellMat.dispose();
    this.coreMat.dispose();
    this.bar.dispose();
  }

  private animate(ctx: EnemyContext): void {
    const t = Math.floor(this.time * 12) / 12;
    this.body.rotation.y = t * (this.open > 0 ? 0.3 : 0.9);
    this.shards.rotation.y = -t * 1.6;
    this.top.position.y = this.open * 0.45;
    this.bottom.position.y = -this.open * 0.45;
    this.shards.scale.setScalar(1 + this.open * 0.4);

    const f = this.hitFlash / 0.09;
    if (f > 0) {
      // Fechado: pisca creme (tiro devolvido); aberto: branco (dano).
      this.shellMat.emissive.setHex(this.reflectsShots() ? PALETTE.creme : 0xffffff);
      this.shellMat.emissiveIntensity = 1.2 * f;
    } else {
      this.shellMat.emissive.setHex(this.shielded ? PALETTE.turquesa : PALETTE.lavanda);
      this.shellMat.emissiveIntensity = this.shielded ? 0.6 : 0.25;
    }
    const warn = this.state === 'windup' && Math.floor(this.time * 12) % 2 === 0;
    this.coreMat.emissive.setHex(warn ? PALETTE.creme : PALETTE.rosa);
    this.coreMat.emissiveIntensity = 2 + this.open * 1.5;

    const frac = this.hp / this.maxHp;
    this.bar.update(ctx.camera, frac, frac > 0.35 ? COLORS.warning : COLORS.danger);
  }

  onShotReflected(): void {
    this.hitFlash = 0.09;
    this.bar.show();
  }
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}
