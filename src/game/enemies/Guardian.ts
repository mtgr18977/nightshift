import * as THREE from 'three';
import { COLORS, GUARDIAN } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const LIM = 18.5;

/**
 * Guardião: suporte voador que não ataca. Aliados a até 8 m recebem metade do
 * dano, e um fio turquesa liga o Guardião a cada um deles (dá para ver quem
 * está protegido). Fica atrás do grupo e foge do jogador: é a prioridade.
 */
export class Guardian extends Enemy {
  readonly kind = 'guardian' as const;
  readonly deathScale = 1.2;
  readonly debrisColors = [PALETTE.turquesa, PALETTE.noite, PALETTE.creme] as const;

  private body = new THREE.Group();
  private ring: THREE.Mesh;
  private fins: THREE.Group;
  private hullMat: THREE.MeshToonMaterial;
  private coreMat: THREE.MeshToonMaterial;
  private linkMat: THREE.LineBasicMaterial;
  private links: THREE.LineSegments;
  private linkPos: Float32Array;
  private protectedNow: Enemy[] = [];
  private bar: HealthBar;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, GUARDIAN.maxHp * hpMultiplier);
    this.position.y = Math.max(this.position.y, GUARDIAN.hover);

    const coreGeo = sharedGeo('guardian.core', () => new THREE.IcosahedronGeometry(0.32, 0));
    const shellGeo = sharedGeo('guardian.shell', () => new THREE.OctahedronGeometry(0.5, 0));
    const ringGeo = sharedGeo('guardian.ring', () => new THREE.TorusGeometry(0.85, 0.05, 4, 16));
    const finGeo = sharedGeo('guardian.fin', () => new THREE.BoxGeometry(0.12, 0.7, 0.3).translate(0, -0.35, 0));
    const hitGeo = sharedGeo('guardian.hit', () => new THREE.SphereGeometry(GUARDIAN.radius + 0.1, 8, 6));

    this.hullMat = toon({ color: PALETTE.ameixa });
    this.coreMat = toon({ color: PALETTE.noite, emissive: PALETTE.turquesa, emissiveIntensity: 2.2 });
    this.linkMat = new THREE.LineBasicMaterial({ color: PALETTE.turquesa });

    const shell = new THREE.Mesh(shellGeo, this.hullMat);
    shell.scale.set(1, 0.6, 1);
    this.body.add(shell);
    const core = new THREE.Mesh(coreGeo, this.coreMat);
    core.position.y = 0.25;
    this.body.add(core);
    this.ring = new THREE.Mesh(ringGeo, this.coreMat);
    this.ring.rotation.x = Math.PI / 2;
    this.body.add(this.ring);
    this.fins = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(finGeo, this.hullMat);
      const a = (i / 3) * Math.PI * 2;
      fin.position.set(Math.cos(a) * 0.35, -0.1, Math.sin(a) * 0.35);
      fin.rotation.y = -a;
      fin.rotation.z = 0.35;
      this.fins.add(fin);
    }
    this.body.add(this.fins);
    this.root.add(this.body);
    this.addHitbox(hitGeo);

    // Fios do escudo: um segmento por aliado protegido, em coordenadas do próprio Guardião.
    this.linkPos = new Float32Array(GUARDIAN.maxLinks * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.linkPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.links = new THREE.LineSegments(g, this.linkMat);
    this.links.frustumCulled = false;
    this.root.add(this.links);

    this.bar = new HealthBar(this.root, 1.1, 1);
    this.root.name = 'guardian';
  }

  applyAura(others: readonly Enemy[]): void {
    this.protectedNow.length = 0;
    const r2 = GUARDIAN.shieldRadius * GUARDIAN.shieldRadius;
    for (const o of others) {
      if (o === this || !o.alive || o.kind === 'guardian') continue;
      if (o.position.distanceToSquared(this.position) > r2) continue;
      o.damageTakenMult = Math.min(o.damageTakenMult, GUARDIAN.shieldMult);
      o.shielded = true;
      this.protectedNow.push(o);
    }
  }

  protected onDamaged(): void {
    this.bar.show();
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    const eye = ctx.playerEye;
    const away = tmpA.copy(this.position).sub(eye);
    away.y = 0;
    const dist = away.length();
    away.divideScalar(Math.max(dist, 1e-4));

    // Ponto ideal: atrás do centro do grupo (do lado oposto ao jogador).
    const goal = tmpB.set(0, 0, 0);
    let n = 0;
    for (const o of ctx.others) {
      if (o === this || !o.alive || o.kind === 'guardian') continue;
      goal.add(o.position);
      n++;
    }
    if (n > 0) {
      goal.divideScalar(n);
      const back = tmpA.copy(goal).sub(eye);
      back.y = 0;
      back.normalize();
      goal.addScaledVector(back, 3);
    } else {
      goal.copy(this.position).addScaledVector(away, 4);
    }
    goal.y = GUARDIAN.hover + Math.sin(this.time * 1.3) * 0.4;

    const fleeing = dist < GUARDIAN.keepAway * 0.6;
    if (fleeing !== (this.state === 'flee')) this.setState(fleeing ? 'flee' : 'chase');

    const desired = goal.sub(this.position);
    const d = desired.length();
    const speed = GUARDIAN.speed * (fleeing ? 1.3 : 1);
    desired.multiplyScalar(Math.min(speed, d * 1.5) / Math.max(d, 1e-4));
    // Perto demais do jogador: soma uma fuga direta.
    if (dist < GUARDIAN.keepAway) {
      const ax = this.position.x - eye.x;
      const az = this.position.z - eye.z;
      const l = Math.max(Math.hypot(ax, az), 1e-4);
      const k = ((GUARDIAN.keepAway - dist) / GUARDIAN.keepAway) * speed * 1.5;
      desired.x += (ax / l) * k;
      desired.z += (az / l) * k;
    }
    if (this.detourTime > 0) desired.copy(this.detourDir).multiplyScalar(speed);
    this.separate(desired, ctx.others, 2, 2);
    this.velocity.lerp(desired, 1 - Math.exp(-GUARDIAN.accel * dt));
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, GUARDIAN.radius);
    this.position.x = THREE.MathUtils.clamp(this.position.x, -LIM, LIM);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -LIM, LIM);
    this.position.y = THREE.MathUtils.clamp(this.position.y, 1.5, 6);
    this.checkStuck(dt, desired.length(), tmpA.copy(desired).normalize(), 0.5);

    this.animate(ctx);
  }

  protected disposeMaterials(): void {
    this.hullMat.dispose();
    this.coreMat.dispose();
    this.linkMat.dispose();
    this.links.geometry.dispose();
    this.bar.dispose();
  }

  private animate(ctx: EnemyContext): void {
    // Giros em degraus de 1/12 s, como os outros efeitos.
    const t = Math.floor(this.time * 12) / 12;
    this.ring.rotation.z = t * 1.6;
    this.ring.rotation.x = Math.PI / 2 + Math.sin(t * 1.1) * 0.25;
    this.fins.rotation.y = -t * 0.8;
    this.body.position.y = Math.sin(t * 2) * 0.08;

    const f = this.hitFlash / 0.09;
    this.hullMat.emissive.setRGB(f, f, f);
    this.hullMat.emissiveIntensity = 1.2;
    this.coreMat.emissiveIntensity = 1.8 + Math.sin(t * 4) * 0.5;

    // Fios até os protegidos. Piscam junto com o anel.
    let k = 0;
    const max = Math.min(this.protectedNow.length, GUARDIAN.maxLinks);
    for (let i = 0; i < max; i++) {
      const o = this.protectedNow[i];
      this.linkPos[k++] = 0;
      this.linkPos[k++] = 0.25;
      this.linkPos[k++] = 0;
      this.linkPos[k++] = o.position.x - this.position.x;
      this.linkPos[k++] = o.position.y - this.position.y;
      this.linkPos[k++] = o.position.z - this.position.z;
    }
    this.links.geometry.setDrawRange(0, max * 2);
    (this.links.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.links.visible = max > 0 && Math.floor(this.time * 6) % 4 !== 0;

    const frac = this.hp / this.maxHp;
    this.bar.update(ctx.camera, frac, frac > 0.35 ? COLORS.warning : COLORS.danger);
  }
}
