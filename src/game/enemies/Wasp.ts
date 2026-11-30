import * as THREE from 'three';
import { WASP } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const LIM = 19.3;

/**
 * Bando de vespas: guarda os membros e o ângulo da órbita em comum. Quem
 * avança o ângulo é o primeiro membro vivo, então gira uma vez por quadro.
 */
export class Swarm {
  readonly members: Wasp[] = [];
  angle = Math.random() * Math.PI * 2;

  /** Vespas do bando que estão tremendo ou mergulhando agora. */
  get diving(): number {
    let n = 0;
    for (const w of this.members) if (w.alive && (w.state === 'windup' || w.state === 'attack')) n++;
    return n;
  }

  advance(dt: number, who: Wasp): void {
    if (this.members.find((m) => m.alive) === who) this.angle += WASP.orbitSpin * dt;
  }

  /** Posição desta vespa no anel do bando. */
  slot(who: Wasp): number {
    const alive = this.members.filter((m) => m.alive);
    const i = Math.max(0, alive.indexOf(who));
    return (i / Math.max(1, alive.length)) * Math.PI * 2;
  }
}

/**
 * Vespa: pequena, rápida e frágil. Gira em bando em volta do jogador e, de
 * tempos em tempos, uma ou duas tremem (aviso) e mergulham em linha reta.
 * Encostar dá dano; depois do mergulho ela recua e volta ao anel.
 */
export class Wasp extends Enemy {
  readonly kind = 'wasp' as const;
  readonly deathScale = 0.35;
  readonly debrisColors = [PALETTE.violeta, PALETTE.lavanda, PALETTE.noite] as const;

  private body = new THREE.Group();
  private wings: THREE.Mesh[] = [];
  private hullMat: THREE.MeshToonMaterial;
  private wingMat: THREE.MeshToonMaterial;
  private stingMat: THREE.MeshToonMaterial;
  private diveTimer: number;
  private readonly diveDir = new THREE.Vector3();
  private hitPlayer = false;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier: number, private readonly swarm: Swarm) {
    super(scene, position, WASP.maxHp * hpMultiplier);
    swarm.members.push(this);
    this.diveTimer = rand(WASP.diveEvery[0], WASP.diveEvery[1]) + Math.random() * 1.5;

    const bodyGeo = sharedGeo('wasp.body', () => new THREE.TetrahedronGeometry(0.22, 0));
    const tailGeo = sharedGeo('wasp.tail', () => new THREE.OctahedronGeometry(0.14, 0));
    const stingGeo = sharedGeo('wasp.sting', () => new THREE.ConeGeometry(0.05, 0.22, 4).rotateX(Math.PI / 2));
    const wingGeo = sharedGeo('wasp.wing', () => new THREE.BoxGeometry(0.34, 0.015, 0.14).translate(0.17, 0, 0));
    const hitGeo = sharedGeo('wasp.hit', () => new THREE.SphereGeometry(0.38, 8, 6));

    this.hullMat = toon({ color: PALETTE.violeta });
    this.wingMat = toon({ color: PALETTE.lavanda, emissive: PALETTE.lavanda, emissiveIntensity: 0.35 });
    this.stingMat = toon({ color: PALETTE.creme, emissive: PALETTE.creme, emissiveIntensity: 0.4 });

    const head = new THREE.Mesh(bodyGeo, this.hullMat);
    head.rotation.set(0.6, 0.8, 0);
    this.body.add(head);
    const tail = new THREE.Mesh(tailGeo, this.hullMat);
    tail.scale.set(1, 0.9, 1.6);
    tail.position.z = 0.24;
    this.body.add(tail);
    const sting = new THREE.Mesh(stingGeo, this.stingMat);
    sting.position.z = 0.5;
    sting.rotation.y = Math.PI;
    this.body.add(sting);
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(wingGeo, this.wingMat);
      w.position.set(side * 0.06, 0.12, 0.05);
      w.rotation.y = side < 0 ? Math.PI : 0;
      this.body.add(w);
      this.wings.push(w);
    }
    this.root.add(this.body);
    this.addHitbox(hitGeo);
    this.root.name = 'wasp';
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    this.swarm.advance(dt, this);
    const eye = ctx.playerEye;

    switch (this.state) {
      case 'chase': {
        // Ponto no anel em volta do jogador, com uma ondulação vertical própria.
        const a = this.swarm.angle + this.swarm.slot(this);
        const target = tmpA.set(
          eye.x + Math.cos(a) * WASP.orbitRadius,
          WASP.orbitHeight + Math.sin(this.time * 2.3 + a * 3) * 0.6 + 0.6,
          eye.z + Math.sin(a) * WASP.orbitRadius,
        );
        const desired = tmpB.copy(target).sub(this.position);
        const d = desired.length();
        desired.multiplyScalar(Math.min(WASP.speed, d * 3) / Math.max(d, 1e-4));
        if (this.detourTime > 0) desired.copy(this.detourDir).multiplyScalar(WASP.speed * 0.7);
        this.separate(desired, ctx.others, WASP.separation, 4);
        this.velocity.lerp(desired, 1 - Math.exp(-5 * dt));
        this.diveTimer -= dt;
        if (this.diveTimer <= 0 && this.canSee && this.swarm.diving < WASP.maxDiving) this.setState('windup');
        else if (this.diveTimer <= 0) this.diveTimer = 0.4;
        this.checkStuck(dt, this.velocity.length(), tmpA.copy(this.velocity).normalize());
        break;
      }
      case 'windup':
        // Freia e treme: o aviso do mergulho.
        this.velocity.multiplyScalar(Math.exp(-8 * dt));
        if (this.stateTime >= WASP.windup) {
          this.diveDir.copy(eye).sub(this.position);
          this.diveDir.y -= 0.3;
          this.diveDir.normalize();
          this.hitPlayer = false;
          this.setState('attack');
        }
        break;
      case 'attack':
        this.velocity.copy(this.diveDir).multiplyScalar(WASP.diveSpeed);
        if (!this.hitPlayer && ctx.distanceToPlayer(this.position) < 0.5) {
          this.hitPlayer = true;
          ctx.damagePlayer(WASP.contactDamage, this.position);
          this.setState('recover');
        } else if (this.stateTime > 1.2) {
          this.setState('recover');
        }
        break;
      case 'recover':
      default: {
        // Recua para cima e para longe do jogador, depois volta ao anel.
        const away = tmpA.copy(this.position).sub(eye);
        away.y = 0;
        away.normalize().multiplyScalar(WASP.speed * 0.7);
        away.y = 3;
        this.velocity.lerp(away, 1 - Math.exp(-6 * dt));
        if (this.stateTime >= WASP.retreat) {
          this.diveTimer = rand(WASP.diveEvery[0], WASP.diveEvery[1]);
          this.setState('chase');
        }
      }
    }

    const before = tmpB.copy(this.velocity);
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, WASP.radius);
    this.position.x = THREE.MathUtils.clamp(this.position.x, -LIM, LIM);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -LIM, LIM);
    this.position.y = THREE.MathUtils.clamp(this.position.y, 0.4, 6);
    // Mergulho que bate em parede termina ali.
    if (this.state === 'attack' && this.velocity.distanceToSquared(before) > 1) this.setState('recover');

    this.animate(dt, eye);
  }

  protected disposeMaterials(): void {
    const i = this.swarm.members.indexOf(this);
    if (i >= 0) this.swarm.members.splice(i, 1);
    this.hullMat.dispose();
    this.wingMat.dispose();
    this.stingMat.dispose();
  }

  private animate(dt: number, eye: THREE.Vector3): void {
    const look = this.state === 'attack' ? this.diveDir : this.velocity.lengthSq() > 0.5 ? this.velocity : tmpA.copy(eye).sub(this.position);
    // O ferrão fica atrás (+z local), então a cabeça aponta para onde vai.
    this.faceYaw(this.body, look, dt, 12);
    this.body.rotation.x = this.state === 'attack' ? -0.5 : 0;

    // Asas batendo; em quadros para combinar com o resto (degraus de 1/24 s).
    const t = Math.floor(this.time * 24) / 24;
    const flap = Math.sin(t * 60) * 0.9;
    this.wings[0].rotation.z = -flap;
    this.wings[1].rotation.z = flap;

    // Tremida do aviso e cor: lavanda → creme ao armar o mergulho.
    if (this.state === 'windup') {
      const s = 0.05;
      this.body.position.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
      this.hullMat.emissive.setHex(PALETTE.magenta);
      this.hullMat.emissiveIntensity = 0.6 + (this.stateTime / WASP.windup) * 1.2;
    } else {
      this.body.position.set(0, 0, 0);
      const f = this.hitFlash / 0.09;
      if (f > 0) {
        this.hullMat.emissive.setRGB(1, 1, 1);
        this.hullMat.emissiveIntensity = f * 1.5;
      } else {
        this.hullMat.emissive.setHex(this.shielded ? PALETTE.turquesa : 0x000000);
        this.hullMat.emissiveIntensity = this.shielded ? 0.6 : 0;
      }
    }
  }
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}
