import * as THREE from 'three';
import { COLORS, SWEEPER } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const CONTACT = SWEEPER.radius + 0.45;

/**
 * Faxineiro: robô de limpeza redondo e baixo. Para, mira (o olho pisca), corre
 * em linha reta até bater em algo ou andar `runMax`, e vai deixando poças que
 * deixam o jogador lento. Fere quem atropela.
 *
 * Estados: windup = mirando, attack = correndo, recover = parado depois da batida.
 */
export class Sweeper extends Enemy {
  readonly kind = 'sweeper' as const;
  readonly deathScale = 0.7;
  readonly debrisColors = [PALETTE.creme, PALETTE.turquesa, PALETTE.noite] as const;

  private body = new THREE.Group();
  private brushes: THREE.Group[] = [];
  private hullMat: THREE.MeshToonMaterial;
  private eyeMat: THREE.MeshToonMaterial;
  private bar: HealthBar;
  private readonly runDir = new THREE.Vector3(0, 0, -1);
  private readonly aimDir = new THREE.Vector3(0, 0, -1);
  private runLeft = 0;
  private puddleAcc = 0;
  private spin = 0;
  private readonly before = new THREE.Vector3();
  private extraMats: THREE.Material[] = [];
  /** Acabou de começar a mirar (escolhe a direção inicial). */
  private freshAim = true;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, SWEEPER.maxHp * hpMultiplier);
    this.position.y = SWEEPER.height;

    const hullGeo = sharedGeo('sweeper.hull', () => new THREE.CylinderGeometry(0.42, 0.5, 0.26, 12));
    const capGeo = sharedGeo('sweeper.cap', () => new THREE.CylinderGeometry(0.26, 0.3, 0.1, 10));
    const bumperGeo = sharedGeo('sweeper.bumper', () => new THREE.TorusGeometry(0.5, 0.05, 4, 16).rotateX(Math.PI / 2));
    const eyeGeo = sharedGeo('sweeper.eye', () => new THREE.BoxGeometry(0.3, 0.07, 0.06));
    const bristleGeo = sharedGeo('sweeper.bristle', () => new THREE.BoxGeometry(0.36, 0.02, 0.05));
    const hitGeo = sharedGeo('sweeper.hit', () => new THREE.SphereGeometry(0.6, 8, 6));

    this.hullMat = toon({ color: PALETTE.creme, emissive: 0x000000 });
    const trim = toon({ color: PALETTE.turquesa });
    const dark = toon({ color: PALETTE.noite });
    const bristle = toon({ color: PALETTE.lima });
    this.eyeMat = toon({ color: PALETTE.noite, emissive: PALETTE.coral, emissiveIntensity: 2.5 });
    this.extraMats.push(trim, dark, bristle);

    const hull = new THREE.Mesh(hullGeo, this.hullMat);
    hull.position.y = -0.1;
    this.body.add(hull);
    const cap = new THREE.Mesh(capGeo, trim);
    cap.position.y = 0.08;
    this.body.add(cap);
    const bumper = new THREE.Mesh(bumperGeo, dark);
    bumper.position.y = -0.18;
    this.body.add(bumper);
    const eye = new THREE.Mesh(eyeGeo, this.eyeMat);
    eye.position.set(0, -0.06, -0.47);
    this.body.add(eye);

    // Duas escovas giratórias na frente, rentes ao chão.
    for (const side of [-1, 1]) {
      const brush = new THREE.Group();
      brush.position.set(side * 0.32, -0.27, -0.36);
      for (const a of [0, Math.PI / 2]) {
        const b = new THREE.Mesh(bristleGeo, bristle);
        b.rotation.y = a;
        brush.add(b);
      }
      this.body.add(brush);
      this.brushes.push(brush);
    }
    this.root.add(this.body);

    this.addHitbox(hitGeo);
    this.bar = new HealthBar(this.root, 0.6, 0.7);
    this.root.name = 'sweeper';
  }

  protected onDamaged(): void {
    this.bar.show();
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    const toPlayer = tmpA.copy(ctx.playerEye).sub(this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const dir = toPlayer.divideScalar(Math.max(dist, 1e-4));

    if (this.state !== 'windup' && this.state !== 'attack' && this.state !== 'recover') this.aim();

    // Mirando: segue o jogador; sem linha de visão, mira de lado para contornar.
    if (this.state === 'windup') {
      if (this.freshAim) {
        this.freshAim = false;
        this.aimDir.copy(dir);
        if (!this.canSee) this.aimDir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.6));
      } else if (this.canSee) this.aimDir.lerp(dir, 1 - Math.exp(-4 * dt)).normalize();
      if (this.stateTime >= SWEEPER.aimTime) {
        this.runDir.copy(this.aimDir);
        this.runLeft = SWEEPER.runMax;
        this.setState('attack');
      }
    }
    if (this.state === 'recover' && this.stateTime >= SWEEPER.recoverTime) this.aim();

    const running = this.state === 'attack';
    const desired = tmpB.set(0, 0, 0);
    if (running) desired.copy(this.runDir).multiplyScalar(SWEEPER.runSpeed);
    else this.separate(desired, ctx.others, SWEEPER.separation, 2, true);
    desired.y = 0;
    const k = 1 - Math.exp(-(running ? SWEEPER.accel : 8) * dt);
    this.velocity.lerp(desired, k);
    this.velocity.y = 0;
    this.before.copy(this.position);
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, SWEEPER.radius, true);
    const lim = 19.3;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -lim, lim);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -lim, lim);

    if (running) {
      const moved = Math.hypot(this.position.x - this.before.x, this.position.z - this.before.z);
      this.runLeft -= moved;
      this.puddleAcc += moved;
      if (this.puddleAcc >= SWEEPER.puddleEvery) {
        this.puddleAcc = 0;
        ctx.leavePuddle(this.position);
      }
      const expected = Math.hypot(this.velocity.x, this.velocity.z) * dt;
      const bumped = this.stateTime > 0.35 && moved < Math.max(expected, SWEEPER.runSpeed * 0.3 * dt) * 0.3;
      if (ctx.distanceToPlayer(this.position) < CONTACT) {
        ctx.damagePlayer(SWEEPER.contactDamage, this.position);
        ctx.emitSparks(this.position, PALETTE.turquesa, 8);
        this.velocity.multiplyScalar(-0.3);
        this.setState('recover');
      } else if (bumped || this.runLeft <= 0) {
        if (bumped) ctx.emitSparks(this.position, PALETTE.creme, 5);
        this.setState('recover');
      }
    }

    this.animate(dt, ctx, running);
  }

  private aim(): void {
    this.setState('windup');
    this.freshAim = true;
  }

  protected disposeMaterials(): void {
    this.hullMat.dispose();
    this.eyeMat.dispose();
    for (const m of this.extraMats) m.dispose();
    this.bar.dispose();
  }

  private animate(dt: number, ctx: EnemyContext, running: boolean): void {
    this.faceYaw(this.body, running ? this.runDir : this.aimDir, dt, running ? 12 : 8);

    // Escovas: giram devagar parado e rápido correndo.
    this.spin += dt * (running ? 26 : this.state === 'windup' ? 10 + this.stateTime * 20 : 4);
    this.brushes.forEach((b, i) => (b.rotation.y = i === 0 ? this.spin : -this.spin));
    this.body.position.y = running ? Math.sin(this.time * 40) * 0.012 : 0;

    // Olho: coral; mirando, pisca lima cada vez mais rápido.
    if (this.state === 'windup') {
      const p = this.stateTime / SWEEPER.aimTime;
      const on = Math.sin(this.stateTime * (10 + p * 30)) > 0;
      this.eyeMat.emissive.setHex(on ? PALETTE.lima : PALETTE.coral);
    } else {
      this.eyeMat.emissive.setHex(this.shielded ? PALETTE.turquesa : PALETTE.coral);
    }
    const f = this.hitFlash / 0.09;
    this.hullMat.emissive.setRGB(f, f, f);
    this.hullMat.emissiveIntensity = 1.5;
    this.bar.update(ctx.camera, this.hp / this.maxHp, this.hp / this.maxHp > 0.35 ? COLORS.warning : COLORS.danger);
  }
}
