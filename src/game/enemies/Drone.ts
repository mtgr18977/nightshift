import * as THREE from 'three';
import { COLORS, DRONE } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';

/** Mantido para quem ainda importa o nome antigo. */
export type DroneContext = EnemyContext;

/** Geometrias compartilhadas por todos os drones (criadas uma vez). */
let shared: {
  hull: THREE.BufferGeometry;
  core: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
  fin: THREE.BufferGeometry;
  lens: THREE.BufferGeometry;
  hitbox: THREE.BufferGeometry;
} | null = null;

function geometries() {
  if (!shared) {
    shared = {
      hull: new THREE.IcosahedronGeometry(0.38, 0),
      core: new THREE.IcosahedronGeometry(0.17, 1),
      ring: new THREE.TorusGeometry(0.55, 0.035, 6, 24),
      fin: new THREE.BoxGeometry(0.42, 0.04, 0.16),
      lens: new THREE.CylinderGeometry(0.09, 0.12, 0.12, 10),
      hitbox: new THREE.SphereGeometry(DRONE.radius + 0.08, 10, 8),
    };
    shared.lens.rotateX(Math.PI / 2);
  }
  return shared;
}

/** Libera as geometrias compartilhadas (só quando o jogo inteiro for encerrado). */
export function disposeDroneGeometries(): void {
  if (!shared) return;
  for (const g of Object.values(shared)) g.dispose();
  shared = null;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Drone de segurança corrompido. Persegue o jogador, mantém distância de
 * ataque, telegrafa o disparo (núcleo fica magenta e cresce) e atira um
 * projétil lento e visível, que dá para desviar.
 */
export class Drone extends Enemy {
  readonly kind = 'drone' as const;
  readonly deathScale = 1;
  readonly debrisColors = [COLORS.hull, COLORS.deep, COLORS.warning] as const;

  private body = new THREE.Group();
  private ring: THREE.Mesh;
  private core: THREE.Mesh;
  private hullMat: THREE.MeshToonMaterial;
  private coreMat: THREE.MeshToonMaterial;
  private trimMat: THREE.MeshToonMaterial;
  private bar: HealthBar;

  private cooldown: number;
  private strafeSign = Math.random() < 0.5 ? -1 : 1;
  private strafeTimer = 0;
  private phase = Math.random() * Math.PI * 2;
  private damagedSparkTimer = 0;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, DRONE.maxHp * hpMultiplier);
    const g = geometries();
    this.cooldown = 0.8 + Math.random() * 1.2; // não atira no instante em que nasce

    this.hullMat = toon({ color: COLORS.hull, emissive: 0x000000 });
    this.trimMat = toon({ color: COLORS.deep, emissive: COLORS.warning, emissiveIntensity: 0.25 });
    this.coreMat = toon({ color: PALETTE.noite, emissive: COLORS.warning, emissiveIntensity: 2.2 });

    // Casco facetado, com o núcleo exposto na frente.
    const hull = new THREE.Mesh(g.hull, this.hullMat);
    hull.scale.set(1, 0.72, 1);
    this.body.add(hull);
    this.core = new THREE.Mesh(g.core, this.coreMat);
    this.core.position.set(0, 0, -0.27);
    this.body.add(this.core);
    const lens = new THREE.Mesh(g.lens, this.trimMat);
    lens.position.set(0, 0, -0.3);
    this.body.add(lens);
    // Aletas laterais.
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(g.fin, this.trimMat);
      fin.position.set(side * 0.42, 0, 0.04);
      fin.rotation.z = side * -0.25;
      this.body.add(fin);
    }
    // Anel estabilizador que gira.
    this.ring = new THREE.Mesh(g.ring, this.trimMat);
    this.ring.rotation.x = Math.PI / 2;
    this.body.add(this.ring);
    this.root.add(this.body);

    this.addHitbox(g.hitbox);
    this.bar = new HealthBar(this.root, 0.75);
    this.root.name = 'drone';
  }

  protected onDamaged(): void {
    this.bar.show();
    // Às vezes um acerto interrompe o ataque que estava carregando.
    if (this.state === 'windup' && Math.random() < 0.25) this.interruptAttack();
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    this.cooldown -= dt;
    const toPlayer = tmpA.copy(ctx.playerEye).sub(this.position);
    const dist = toPlayer.length();
    const dir = toPlayer.divideScalar(Math.max(dist, 1e-4));
    this.think(dist, ctx);
    this.move(dt, dist, dir, ctx);
    this.animate(dt, dir, ctx);
  }

  protected disposeMaterials(): void {
    this.hullMat.dispose();
    this.trimMat.dispose();
    this.coreMat.dispose();
    this.bar.dispose();
  }

  // ---------------------------------------------------------------------------

  private think(dist: number, ctx: EnemyContext): void {
    switch (this.state) {
      case 'chase':
        if (this.canSee && dist < DRONE.attackRange && this.cooldown <= 0) this.setState('windup');
        break;
      case 'windup':
        if (!this.canSee) {
          this.interruptAttack();
        } else if (this.stateTime >= DRONE.attackWindup) {
          const from = this.core.getWorldPosition(tmpB);
          ctx.fireProjectile(from, tmpC.copy(ctx.playerEye).sub(from).normalize());
          this.setState('recover');
        }
        break;
      case 'recover':
        if (this.stateTime > 0.35) {
          this.cooldown = DRONE.attackCooldown * (0.8 + Math.random() * 0.4);
          this.setState('chase');
        }
        break;
      default:
        this.setState('chase');
    }
  }

  private interruptAttack(): void {
    this.cooldown = 0.6;
    this.setState('chase');
  }

  private move(dt: number, dist: number, dir: THREE.Vector3, ctx: EnemyContext): void {
    const desired = tmpB.set(0, 0, 0);
    const speed = DRONE.speed * (this.state === 'windup' ? 0.25 : 1);

    // Direção lateral (perpendicular no plano horizontal).
    const side = tmpC.set(-dir.z, 0, dir.x).normalize();
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = 1.5 + Math.random() * 2;
      if (Math.random() < 0.5) this.strafeSign *= -1;
    }

    if (this.detourTime > 0) {
      // Saindo de um obstáculo: anda de lado e sobe um pouco.
      desired.copy(this.detourDir).multiplyScalar(speed);
    } else if (!this.canSee || dist > DRONE.preferredRange) {
      desired.copy(dir).multiplyScalar(speed);
    } else if (dist < DRONE.minRange) {
      desired.copy(dir).multiplyScalar(-speed * 0.7);
    } else {
      desired.copy(side).multiplyScalar(speed * 0.55 * this.strafeSign);
    }

    // Altura: paira um pouco acima dos olhos do jogador, oscilando.
    const targetY = ctx.playerEye.y + DRONE.hoverOffset + Math.sin(this.time * 1.3 + this.phase) * 0.35;
    if (this.detourTime <= 0) desired.y = (targetY - this.position.y) * 2;

    this.separate(desired, ctx.others, DRONE.separation, speed * 1.5);

    const k = 1 - Math.exp(-DRONE.accel * dt);
    this.velocity.lerp(desired, k);
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, DRONE.radius);
    this.position.y = THREE.MathUtils.clamp(this.position.y, DRONE.minY, DRONE.maxY);
    this.checkStuck(dt, desired.length(), dir, 0.55);
  }

  private animate(dt: number, dir: THREE.Vector3, ctx: EnemyContext): void {
    // Vira o corpo para o jogador (só em Y, com uma leve inclinação pela velocidade).
    this.faceYaw(this.body, dir, dt);
    const local = tmpC.copy(this.velocity).applyAxisAngle(UP, -this.body.rotation.y);
    this.body.rotation.x = THREE.MathUtils.lerp(this.body.rotation.x, local.z * 0.06, Math.min(1, dt * 5));
    this.body.rotation.z = THREE.MathUtils.lerp(this.body.rotation.z, -local.x * 0.06, Math.min(1, dt * 5));

    this.ring.rotation.z += dt * (this.state === 'windup' ? 14 : 3);

    // Núcleo: laranja em perseguição, magenta pulsante e crescendo ao mirar.
    let coreColor: number = COLORS.warning;
    let intensity = 2.2;
    let coreScale = 1;
    if (this.state === 'windup') {
      const p = Math.min(1, this.stateTime / DRONE.attackWindup);
      coreColor = COLORS.danger;
      intensity = 3 + p * 6 + Math.sin(this.stateTime * 40) * 1.5;
      coreScale = 1 + p * 0.6;
    } else if (this.state === 'recover') {
      coreColor = COLORS.danger;
      intensity = 1.2;
    }
    const lowHp = this.hp / this.maxHp < 0.35;
    if (lowHp && this.state === 'chase' && Math.sin(this.time * 23) > 0.6) intensity *= 0.3;
    this.coreMat.emissive.setHex(coreColor);
    this.coreMat.emissiveIntensity = intensity;
    this.core.scale.setScalar(coreScale);
    this.trimMat.emissive.setHex(this.shielded ? PALETTE.turquesa : coreColor);
    this.trimMat.emissiveIntensity = this.state === 'windup' || this.shielded ? 0.9 : 0.25;

    // Flash claro ao receber dano.
    const f = this.hitFlash / 0.09;
    this.hullMat.emissive.setRGB(f, f, f);
    this.hullMat.emissiveIntensity = 1.5;
    this.body.position.set(0, 0, 0).addScaledVector(dir, -0.06 * f);

    // Drone danificado solta faíscas.
    if (lowHp) {
      this.damagedSparkTimer -= dt;
      if (this.damagedSparkTimer <= 0) {
        this.damagedSparkTimer = 0.15 + Math.random() * 0.3;
        ctx.emitSparks(this.position, COLORS.warning, 3);
      }
    }

    this.bar.update(ctx.camera, this.hp / this.maxHp);
  }
}
