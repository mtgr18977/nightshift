import * as THREE from 'three';
import { COLORS, LOADER } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

/**
 * Carregador (chefe do Mercado Noturno): empilhadeira de carga com garfos na
 * frente e o motor exposto atrás. A frente é blindada (dano ×0,3) e o motor
 * leva dano dobrado; o corpo, normal.
 *
 * Fase 1: dirige até o jogador e joga rajadas de caixotes.
 * Fase 2 (2/3 da vida): também investe em linha reta; depois da investida
 * para por um tempo, de costas expostas para quem contornou.
 * Fase 3 (1/3): mais rápido; o objetivo chama Faxineiros de tempos em tempos.
 *
 * Estados: chase = dirigindo, windup = preparando a investida,
 * attack = investindo, recover = parado depois da investida.
 */
export class Loader extends Enemy {
  readonly kind = 'loader' as const;
  readonly deathScale = 2.6;
  readonly debrisColors = [PALETTE.laranja, PALETTE.ameixa, PALETTE.magenta] as const;

  private readonly body = new THREE.Group();
  private readonly forks = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private readonly hullMat: THREE.MeshToonMaterial;
  private readonly engineMat: THREE.MeshToonMaterial;
  private readonly beaconMat: THREE.MeshToonMaterial;
  private readonly crate: THREE.Mesh;
  private readonly bar: HealthBar;
  private readonly mats: THREE.Material[] = [];
  private heading = 0;
  private volleyTimer = 2;
  private chargeTimer: number = LOADER.chargeEvery;
  private chargeLeft = 0;
  private contactTimer = 0;
  private roll = 0;
  private readonly before = new THREE.Vector3();

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, LOADER.maxHp * hpMultiplier);
    this.position.y = LOADER.height;

    const box = (key: string, w: number, h: number, d: number) => sharedGeo(`loader.${key}`, () => new THREE.BoxGeometry(w, h, d));
    const wheelGeo = sharedGeo('loader.wheel', () => new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10).rotateZ(Math.PI / 2));

    this.hullMat = toon({ color: PALETTE.laranja, emissive: 0x000000 });
    this.engineMat = toon({ color: PALETTE.noite, emissive: PALETTE.magenta, emissiveIntensity: 1.6 });
    this.beaconMat = toon({ color: PALETTE.noite, emissive: PALETTE.coral, emissiveIntensity: 0.4 });
    const dark = toon({ color: PALETTE.ameixa });
    const black = toon({ color: PALETTE.noite });
    const crateMat = toon({ color: PALETTE.pessego });
    this.mats.push(dark, black, crateMat);

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.body) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    // Chassi, contrapeso atrás e a cabine (4 colunas e teto).
    add(box('chassis', 2.2, 0.9, 3), this.hullMat, 0, -0.1, 0);
    add(box('counter', 2.2, 0.7, 0.6), dark, 0, 0.55, 1.1);
    for (const [x, z] of [[-0.95, -0.9], [0.95, -0.9], [-0.95, 0.6], [0.95, 0.6]]) add(box('post', 0.1, 1.5, 0.1), black, x, 1.1, z);
    add(box('roof', 2.1, 0.12, 1.7), this.hullMat, 0, 1.85, -0.15);
    add(box('beacon', 0.3, 0.2, 0.3), this.beaconMat, 0, 2.02, -0.15);
    // Motor nas costas: a grade brilha (o ponto fraco).
    add(box('engine', 1.3, 0.7, 0.4), dark, 0, 0.05, 1.7);
    add(box('grill', 1.0, 0.45, 0.06), this.engineMat, 0, 0.05, 1.92);
    // Mastro e garfos na frente; os garfos sobem para jogar o caixote.
    for (const x of [-0.7, 0.7]) add(box('mast', 0.15, 2.6, 0.15), black, x, 0.75, -1.6);
    this.forks.position.set(0, -0.55, -1.75);
    this.body.add(this.forks);
    for (const x of [-0.5, 0.5]) add(box('fork', 0.15, 0.08, 1.4), dark, x, 0, -0.65, this.forks);
    this.crate = add(box('crate', 1.0, 0.8, 1.0), crateMat, 0, 0.45, -0.7, this.forks);
    for (const [x, z] of [[-1.15, -1.0], [1.15, -1.0], [-1.15, 1.0], [1.15, 1.0]]) this.wheels.push(add(wheelGeo, black, x, -0.5, z));
    this.root.add(this.body);

    // Hitboxes: frente blindada (mastro e garfos), corpo e motor.
    this.addHitbox(box('hitFront', 2.2, 2.4, 1.0), LOADER.frontZone, this.body).position.set(0, 0.5, -1.9);
    this.addHitbox(box('hitBody', 2.3, 2.4, 2.8), 1, this.body).position.set(0, 0.5, 0);
    this.addHitbox(box('hitEngine', 1.4, 0.9, 0.5), LOADER.engineZone, this.body).position.set(0, 0.05, 1.72);
    this.bar = new HealthBar(this.root, 2.6, 2.2);
    this.bar.show();
    this.root.name = 'loader';
  }

  /** Fase (0, 1 ou 2) pela vida que sobra. */
  get stage(): number {
    const f = this.hp / this.maxHp;
    return f <= 1 / 3 ? 2 : f <= 2 / 3 ? 1 : 0;
  }

  protected onDamaged(): void {
    this.bar.show();
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    const toPlayer = tmpA.copy(ctx.playerEye).sub(this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const want = Math.atan2(-toPlayer.x, -toPlayer.z);
    const stage = this.stage;
    this.contactTimer -= dt;

    let speed = 0;
    let turn = LOADER.turnRate * (stage === 2 ? 1.3 : 1);
    switch (this.state) {
      case 'windup':
        turn *= 1.5;
        if (this.stateTime >= LOADER.chargeWindup) {
          this.chargeLeft = LOADER.chargeMax;
          this.setState('attack');
        }
        break;
      case 'attack':
        speed = LOADER.chargeSpeed;
        turn = LOADER.chargeTurnRate;
        break;
      case 'recover':
        turn = 0;
        if (this.stateTime >= LOADER.chargeRecover) this.setState('chase');
        break;
      default: {
        if (this.state !== 'chase') this.setState('chase');
        speed = dist > 6 ? LOADER.driveSpeed * (stage === 2 ? 1.35 : 1) : 0;
        this.volleyTimer -= dt;
        if (this.volleyTimer <= 0 && this.canSee) {
          this.volleyTimer = LOADER.volleyEvery * (stage === 2 ? 0.75 : 1);
          this.throwVolley(ctx, toPlayer.normalize());
        }
        if (stage >= 1) {
          this.chargeTimer -= dt;
          if (this.chargeTimer <= 0 && this.canSee && dist > 5) {
            this.chargeTimer = LOADER.chargeEvery * (stage === 2 ? 0.75 : 1);
            this.setState('windup');
          }
        }
      }
    }

    // Direção: gira devagar para o jogador (na investida, quase nada).
    let dh = want - this.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.heading += THREE.MathUtils.clamp(dh, -turn * dt, turn * dt);
    const fwd = tmpB.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    this.velocity.lerp(tmpC.copy(fwd).multiplyScalar(speed), 1 - Math.exp(-(this.state === 'attack' ? 4 : 3) * dt));
    this.velocity.y = 0;
    this.before.copy(this.position);
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, LOADER.radius, true);
    const lim = 20 - LOADER.radius;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -lim, lim);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -lim, lim);
    const moved = Math.hypot(this.position.x - this.before.x, this.position.z - this.before.z);

    // Investida: acaba ao bater, ao atropelar ou ao percorrer a distância.
    const near = ctx.distanceToPlayer(this.position) < LOADER.radius + 0.5;
    if (this.state === 'attack') {
      this.chargeLeft -= moved;
      const bumped = this.stateTime > 0.4 && moved < LOADER.chargeSpeed * dt * 0.25;
      if (near) {
        ctx.damagePlayer(LOADER.chargeDamage, this.position);
        ctx.emitSparks(this.position, PALETTE.laranja, 14);
        this.setState('recover');
      } else if (bumped || this.chargeLeft <= 0) {
        if (bumped) ctx.emitSparks(tmpC.copy(this.position).addScaledVector(fwd, 2), PALETTE.creme, 10);
        this.setState('recover');
      }
    } else if (near && this.contactTimer <= 0) {
      this.contactTimer = LOADER.contactCooldown;
      ctx.damagePlayer(LOADER.contactDamage, this.position);
    }

    this.animate(dt, ctx, fwd, moved / Math.max(dt, 1e-4));
  }

  /** Levanta os garfos e solta uma rajada de caixotes (projéteis) para o jogador. */
  private throwVolley(ctx: EnemyContext, dir: THREE.Vector3): void {
    const from = tmpC.copy(this.position).addScaledVector(dir, 2.4);
    from.y += 1.2;
    const aim = new THREE.Vector3();
    for (let i = 0; i < LOADER.volley; i++) {
      const a = (i - (LOADER.volley - 1) / 2) * LOADER.volleySpread;
      aim.copy(ctx.playerEye).sub(from).normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, a);
      ctx.fireProjectile(from, aim, LOADER.volleyDamage);
    }
    this.forks.userData.lift = 0.5;
  }

  protected disposeMaterials(): void {
    this.hullMat.dispose();
    this.engineMat.dispose();
    this.beaconMat.dispose();
    for (const m of this.mats) m.dispose();
    this.bar.dispose();
  }

  private animate(dt: number, ctx: EnemyContext, fwd: THREE.Vector3, speed: number): void {
    this.faceYaw(this.body, fwd, dt, 20);
    this.roll += dt * speed * 2.4;
    for (const w of this.wheels) w.rotation.x = -this.roll;
    // Garfos: sobem ao jogar e descem devagar; o caixote some enquanto está "no ar".
    const lift: number = this.forks.userData.lift ?? 0;
    this.forks.userData.lift = Math.max(0, lift - dt);
    this.forks.position.y = -0.55 + (lift > 0 ? 1.2 : Math.min(1.2, this.volleyTimer < 0.6 ? (0.6 - this.volleyTimer) * 2 : 0));
    this.crate.visible = lift <= 0;
    // Giroflex: pisca rápido preparando a investida, devagar no resto.
    const fast = this.state === 'windup' || this.state === 'attack';
    const on = Math.floor(this.time * (fast ? 10 : 2)) % 2 === 0;
    this.beaconMat.emissiveIntensity = on ? 2.5 : 0.3;
    // Motor: pulsa mais forte parado depois da investida (a hora de atirar nas costas).
    this.engineMat.emissiveIntensity = this.state === 'recover' ? 2.6 + Math.sin(this.time * 12) * 0.6 : 1.6;
    const f = this.hitFlash / 0.09;
    this.hullMat.emissive.setRGB(f, f, f);
    this.hullMat.emissiveIntensity = 1.2;
    this.bar.update(ctx.camera, this.hp / this.maxHp, this.hp / this.maxHp > 0.35 ? COLORS.warning : COLORS.danger);
  }
}
