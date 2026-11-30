import * as THREE from 'three';
import { COLORS, SENTINEL } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const NEG_Z = new THREE.Vector3(0, 0, -1);
const LIM = 18.8;
/** Onde sai o feixe, no espaço do corpo (frente = -z). */
const EMITTER = new THREE.Vector3(0, 0.15, -1.0);
/** O dano do feixe entra em pulsos, não a cada quadro (o HUD pisca menos). */
const BEAM_TICK = 0.25;

/**
 * Sentinela: tanque lento de quatro patas. A frente é blindada (dano ×0,25) e
 * o núcleo magenta nas costas leva dano dobrado. Gira devagar, então dá para
 * flanquear. Ataca com um laser fino de aviso (1,5 s) e depois um feixe
 * grosso que ainda segue o jogador, mas devagar.
 */
export class Sentinel extends Enemy {
  readonly kind = 'sentinel' as const;
  readonly deathScale = 1.8;
  readonly debrisColors = [PALETTE.berinjela, PALETTE.lilas, PALETTE.magenta] as const;

  private body = new THREE.Group();
  private legs: THREE.Mesh[] = [];
  private hullMat: THREE.MeshToonMaterial;
  private armorMat: THREE.MeshToonMaterial;
  private coreMat: THREE.MeshToonMaterial;
  private beamMat: THREE.MeshBasicMaterial;
  private core: THREE.Mesh;
  private beam: THREE.Mesh;
  private bar: HealthBar;
  private readonly aim = new THREE.Vector3(0, 0, -1);
  private cooldown = 1.5;
  private beamAcc = 0;
  private gait = 0;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, SENTINEL.maxHp * hpMultiplier);
    this.position.y = SENTINEL.height;

    const hullGeo = sharedGeo('sentinel.hull', () => new THREE.BoxGeometry(1.4, 0.9, 1.3));
    const topGeo = sharedGeo('sentinel.top', () => new THREE.BoxGeometry(0.9, 0.3, 0.8));
    const armorGeo = sharedGeo('sentinel.armor', () => new THREE.BoxGeometry(1.75, 1.25, 0.22));
    const slitGeo = sharedGeo('sentinel.slit', () => new THREE.BoxGeometry(0.5, 0.12, 0.08));
    const coreGeo = sharedGeo('sentinel.core', () => new THREE.OctahedronGeometry(0.3, 0));
    const cageGeo = sharedGeo('sentinel.cage', () => new THREE.BoxGeometry(0.75, 0.75, 0.12));
    const legGeo = sharedGeo('sentinel.leg', () => new THREE.BoxGeometry(0.3, 1.0, 0.3).translate(0, -0.5, 0));
    const beamGeo = sharedGeo('sentinel.beam', () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5));
    const hitArmor = sharedGeo('sentinel.hitArmor', () => new THREE.BoxGeometry(1.9, 1.45, 0.45));
    const hitBody = sharedGeo('sentinel.hitBody', () => new THREE.BoxGeometry(1.45, 1.1, 1.2));
    const hitCore = sharedGeo('sentinel.hitCore', () => new THREE.SphereGeometry(0.42, 8, 6));

    this.hullMat = toon({ color: PALETTE.berinjela });
    this.armorMat = toon({ color: PALETTE.lilas });
    this.coreMat = toon({ color: PALETTE.noite, emissive: PALETTE.magenta, emissiveIntensity: 2 });
    this.beamMat = new THREE.MeshBasicMaterial({ color: PALETTE.magenta, transparent: true, opacity: 0.9, depthWrite: false });

    this.body.add(new THREE.Mesh(hullGeo, this.hullMat));
    const top = new THREE.Mesh(topGeo, this.hullMat);
    top.position.y = 0.6;
    this.body.add(top);
    const armor = new THREE.Mesh(armorGeo, this.armorMat);
    armor.position.set(0, 0.05, -0.76);
    this.body.add(armor);
    const slit = new THREE.Mesh(slitGeo, this.coreMat);
    slit.position.copy(EMITTER).setZ(-0.9);
    this.body.add(slit);
    // Núcleo nas costas, dentro de uma moldura: o alvo de quem flanqueia.
    const cage = new THREE.Mesh(cageGeo, this.hullMat);
    cage.position.set(0, 0.1, 0.68);
    this.body.add(cage);
    this.core = new THREE.Mesh(coreGeo, this.coreMat);
    this.core.position.set(0, 0.1, 0.85);
    this.body.add(this.core);
    for (let i = 0; i < 4; i++) {
      const leg = new THREE.Mesh(legGeo, this.armorMat);
      leg.position.set(i % 2 ? 0.62 : -0.62, -0.25, i < 2 ? -0.45 : 0.45);
      this.body.add(leg);
      this.legs.push(leg);
    }
    this.root.add(this.body);

    this.addHitbox(hitArmor, SENTINEL.armorZone, this.body).position.set(0, 0.05, -0.8);
    this.addHitbox(hitBody, 1, this.body).position.y = 0.15;
    this.addHitbox(hitCore, SENTINEL.coreZone, this.body).position.set(0, 0.1, 0.88);

    this.beam = new THREE.Mesh(beamGeo, this.beamMat);
    this.beam.visible = false;
    this.root.add(this.beam);

    this.bar = new HealthBar(this.root, 1.4, 1.4);
    this.root.name = 'sentinel';
  }

  protected onDamaged(): void {
    this.bar.show();
  }

  protected sightOrigin(): THREE.Vector3 {
    return this.emitterWorld(tmpC);
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    const eye = ctx.playerEye;
    const flat = tmpA.copy(eye).sub(this.position);
    flat.y = 0;
    const dist = flat.length();
    flat.divideScalar(Math.max(dist, 1e-4));
    this.cooldown -= dt;

    // Mirar: no aviso segue bem, no feixe segue devagar, fora disso só o corpo gira.
    const emitter = this.emitterWorld(tmpB);
    const want = tmpC.copy(eye).sub(emitter).normalize();
    if (this.state === 'windup') turnToward(this.aim, want, 2.2 * dt);
    else if (this.state === 'attack') turnToward(this.aim, want, SENTINEL.beamTrack * dt);
    else this.aim.copy(want);

    switch (this.state) {
      case 'windup':
        if (this.stateTime >= SENTINEL.telegraph) {
          this.beamAcc = 0;
          this.setState('attack');
        }
        break;
      case 'attack':
        this.beamDamage(dt, ctx, emitter);
        if (this.stateTime >= SENTINEL.beamTime) {
          this.cooldown = SENTINEL.cooldown;
          this.setState('recover');
        }
        break;
      case 'recover':
        if (this.stateTime > 0.6) this.setState('chase');
        break;
      default:
        if (this.state !== 'chase') this.setState('chase');
        if (this.canSee && dist < SENTINEL.attackRange && this.cooldown <= 0) this.setState('windup');
    }

    // Anda só fora do ataque: aproxima até a distância preferida, recua se perto demais.
    const busy = this.state === 'windup' || this.state === 'attack';
    let speed = 0;
    if (!busy) {
      if (dist > SENTINEL.preferredRange) speed = SENTINEL.speed;
      else if (dist < SENTINEL.preferredRange - 3) speed = -SENTINEL.speed * 0.7;
    }
    const desired = tmpA.copy(flat).multiplyScalar(speed);
    if (this.detourTime > 0 && speed > 0) desired.copy(this.detourDir).multiplyScalar(SENTINEL.speed);
    this.separate(desired, ctx.others, 2.4, 2, true);
    desired.y = 0;
    this.velocity.lerp(desired, 1 - Math.exp(-SENTINEL.accel * dt));
    this.velocity.y = 0;
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, SENTINEL.radius, true);
    this.position.x = THREE.MathUtils.clamp(this.position.x, -LIM, LIM);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -LIM, LIM);
    this.position.y = SENTINEL.height;
    this.checkStuck(dt, Math.max(0, speed), flat);

    // O corpo gira devagar na direção da mira (é o que deixa flanquear).
    tmpB.copy(this.aim);
    tmpB.y = 0;
    if (tmpB.lengthSq() > 1e-6) this.faceYaw(this.body, tmpB, dt, SENTINEL.turnRate);

    this.animate(dt, ctx);
  }

  protected disposeMaterials(): void {
    this.hullMat.dispose();
    this.armorMat.dispose();
    this.coreMat.dispose();
    this.beamMat.dispose();
    this.bar.dispose();
  }

  private emitterWorld(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(EMITTER).applyAxisAngle(UP, this.body.rotation.y).add(this.position);
  }

  /** O feixe vai do emissor até a primeira parede; fere quem estiver nele. */
  private beamDamage(dt: number, ctx: EnemyContext, from: THREE.Vector3): void {
    const len = ctx.castRay(from, this.aim, 40);
    const t = THREE.MathUtils.clamp(tmpA.copy(ctx.playerEye).sub(from).dot(this.aim), 0, len);
    const closest = tmpA.copy(from).addScaledVector(this.aim, t);
    if (ctx.distanceToPlayer(closest) < SENTINEL.beamWidth) {
      this.beamAcc += dt;
      if (this.beamAcc >= BEAM_TICK) {
        this.beamAcc -= BEAM_TICK;
        ctx.damagePlayer(SENTINEL.beamDps * BEAM_TICK, from);
      }
    }
    if (Math.floor(this.time * 12) !== Math.floor((this.time - dt) * 12)) {
      ctx.emitSparks(tmpB.copy(from).addScaledVector(this.aim, len - 0.05), PALETTE.magenta, 3);
    }
  }

  private animate(dt: number, ctx: EnemyContext): void {
    // Passo pesado: patas em pares diagonais, corpo balança pouco.
    const moving = Math.hypot(this.velocity.x, this.velocity.z);
    this.gait += dt * moving * 2.4;
    this.legs.forEach((leg, i) => {
      const ph = this.gait + ((i === 0 || i === 3) ? 0 : Math.PI);
      leg.rotation.x = Math.sin(ph) * 0.35 * Math.min(1, moving);
    });
    this.body.position.y = Math.abs(Math.sin(this.gait)) * 0.05;

    // Núcleo pulsa; pisca branco ao levar dano.
    const pulse = 1.6 + Math.sin(this.time * 5) * 0.6;
    this.coreMat.emissive.setHex(this.shielded ? PALETTE.turquesa : PALETTE.magenta);
    this.coreMat.emissiveIntensity = pulse + (this.state === 'windup' ? 1.5 : 0);
    const f = this.hitFlash / 0.09;
    this.hullMat.emissive.setRGB(f, f, f);
    this.hullMat.emissiveIntensity = 1.2;
    this.armorMat.emissive.setHex(this.shielded ? PALETTE.turquesa : 0x000000);
    this.armorMat.emissiveIntensity = this.shielded ? 0.4 : 0;

    // Feixe: fino e piscando no aviso, grosso no ataque. Larguras em degraus (12 fps).
    if (this.state === 'windup' || this.state === 'attack') {
      const from = this.emitterWorld(tmpB);
      const len = ctx.castRay(from, this.aim, 40);
      this.beam.visible = true;
      this.beam.position.copy(from).sub(this.position);
      this.beam.quaternion.setFromUnitVectors(NEG_Z, this.aim);
      const step = Math.floor(this.time * 12);
      if (this.state === 'windup') {
        const w = 0.04;
        this.beam.scale.set(w, w, len);
        this.beamMat.color.setHex(step % 2 ? PALETTE.magenta : PALETTE.creme);
        this.beamMat.opacity = this.stateTime / SENTINEL.telegraph > 0.7 ? 1 : 0.7;
      } else {
        const w = step % 2 ? 0.26 : 0.2;
        this.beam.scale.set(w, w, len);
        this.beamMat.color.setHex(step % 3 === 0 ? PALETTE.creme : PALETTE.magenta);
        this.beamMat.opacity = 0.95;
      }
    } else {
      this.beam.visible = false;
    }

    const frac = this.hp / this.maxHp;
    this.bar.update(ctx.camera, frac, frac > 0.35 ? COLORS.warning : COLORS.danger);
  }
}

/** Gira `v` (unitário) em direção a `to` (unitário) no máximo `maxAngle` radianos. */
function turnToward(v: THREE.Vector3, to: THREE.Vector3, maxAngle: number): void {
  const angle = v.angleTo(to);
  if (angle < 1e-4) return;
  v.lerp(to, Math.min(1, maxAngle / angle)).normalize();
}
