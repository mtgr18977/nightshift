import * as THREE from 'three';
import { COLORS, DRONE } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';

export type DroneState = 'chase' | 'windup' | 'recover';

/** O que o drone precisa do mundo a cada frame. O Combat monta isso. */
export interface DroneContext {
  playerEye: THREE.Vector3;
  camera: THREE.Camera;
  boxes: readonly THREE.Box3[];
  others: readonly Drone[];
  hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean;
  fireProjectile(from: THREE.Vector3, dir: THREE.Vector3): void;
  emitSparks(point: THREE.Vector3, color: number, count: number): void;
}

/** Geometrias compartilhadas por todos os drones (criadas uma vez). */
let shared: {
  hull: THREE.BufferGeometry;
  core: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
  fin: THREE.BufferGeometry;
  lens: THREE.BufferGeometry;
  hitbox: THREE.BufferGeometry;
  bar: THREE.BufferGeometry;
} | null = null;

function geometries() {
  if (!shared) {
    const bar = new THREE.PlaneGeometry(0.8, 0.07);
    bar.translate(0.4, 0, 0); // pivô na esquerda, para escalar em X
    shared = {
      hull: new THREE.IcosahedronGeometry(0.38, 0),
      core: new THREE.IcosahedronGeometry(0.17, 1),
      ring: new THREE.TorusGeometry(0.55, 0.035, 6, 24),
      fin: new THREE.BoxGeometry(0.42, 0.04, 0.16),
      lens: new THREE.CylinderGeometry(0.09, 0.12, 0.12, 10),
      hitbox: new THREE.SphereGeometry(DRONE.radius + 0.08, 10, 8),
      bar,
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
 * ataque, telegrafa o disparo (núcleo fica vermelho e cresce) e atira um
 * projétil lento e visível, que dá para desviar.
 */
export class Drone {
  readonly root = new THREE.Group();
  /** Esfera invisível usada pelo raycast do rifle. */
  readonly hitbox: THREE.Mesh;
  readonly position: THREE.Vector3;
  readonly velocity = new THREE.Vector3();

  alive = true;
  hp: number;
  readonly maxHp: number;
  state: DroneState = 'chase';

  private body = new THREE.Group();
  private ring: THREE.Mesh;
  private core: THREE.Mesh;
  private hullMat: THREE.MeshToonMaterial;
  private coreMat: THREE.MeshToonMaterial;
  private trimMat: THREE.MeshToonMaterial;
  private barBg: THREE.Mesh;
  private barFg: THREE.Mesh;
  private barMats: THREE.MeshBasicMaterial[];
  private hitMat = new THREE.MeshBasicMaterial({ visible: false });

  private stateTime = 0;
  private cooldown: number;
  private hitFlash = 0;
  private sightTimer = 0;
  private canSee = false;
  private strafeSign = Math.random() < 0.5 ? -1 : 1;
  private strafeTimer = 0;
  private stuckTimer = 0;
  private detourTime = 0;
  private detourDir = new THREE.Vector3();
  private lastPos = new THREE.Vector3();
  private phase = Math.random() * Math.PI * 2;
  private damagedSparkTimer = 0;
  private time = 0;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    const g = geometries();
    this.maxHp = this.hp = Math.round(DRONE.maxHp * hpMultiplier);
    this.cooldown = 0.8 + Math.random() * 1.2; // não atira no instante em que nasce

    this.hullMat = toon({
      color: COLORS.hull,
      metalness: 0.7,
      roughness: 0.35,
      flatShading: true,
      emissive: 0x000000,
    });
    this.trimMat = toon({ color: COLORS.deep, metalness: 0.5, roughness: 0.5, emissive: COLORS.warning, emissiveIntensity: 0.25 });
    this.coreMat = toon({ color: PALETTE.noite, emissive: COLORS.warning, emissiveIntensity: 2.2, roughness: 0.3 });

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

    this.hitbox = new THREE.Mesh(g.hitbox, this.hitMat);
    this.hitbox.userData.drone = this;
    this.root.add(this.hitbox);

    // Barra de vida (aparece só depois do primeiro dano).
    this.barMats = [
      new THREE.MeshBasicMaterial({ color: PALETTE.noite }),
      new THREE.MeshBasicMaterial({ color: COLORS.warning, toneMapped: false }),
    ];
    this.barBg = new THREE.Mesh(g.bar, this.barMats[0]);
    this.barFg = new THREE.Mesh(g.bar, this.barMats[1]);
    this.barFg.position.z = 0.004;
    this.barBg.add(this.barFg);
    this.barBg.position.y = 0.75;
    this.barBg.visible = false;
    this.root.add(this.barBg);

    this.root.position.copy(position);
    this.position = this.root.position;
    this.lastPos.copy(position);
    this.root.name = 'drone';
    scene.add(this.root);
  }

  /** Aplica dano. Devolve true se o drone morreu com este golpe. */
  takeDamage(amount: number): boolean {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = DRONE.hitFlash;
    this.barBg.visible = true;
    // Às vezes um acerto interrompe o ataque que estava carregando.
    if (this.state === 'windup' && Math.random() < 0.25) this.interruptAttack();
    if (this.hp <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  update(dt: number, ctx: DroneContext): void {
    if (!this.alive) return;
    this.time += dt;
    this.stateTime += dt;
    this.cooldown -= dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt);

    const toPlayer = tmpA.copy(ctx.playerEye).sub(this.position);
    const dist = toPlayer.length();
    const dir = toPlayer.divideScalar(Math.max(dist, 1e-4));

    // Linha de visão é cara; checa algumas vezes por segundo.
    this.sightTimer -= dt;
    if (this.sightTimer <= 0) {
      this.sightTimer = DRONE.sightInterval * (0.8 + Math.random() * 0.4);
      this.canSee = ctx.hasLineOfSight(this.position, ctx.playerEye);
    }

    this.think(dist, ctx);
    this.move(dt, dist, dir, ctx);
    this.animate(dt, dir, ctx);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.hullMat.dispose();
    this.trimMat.dispose();
    this.coreMat.dispose();
    this.hitMat.dispose();
    for (const m of this.barMats) m.dispose();
  }

  // ---------------------------------------------------------------------------

  private think(dist: number, ctx: DroneContext): void {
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
    }
  }

  private interruptAttack(): void {
    this.cooldown = 0.6;
    this.setState('chase');
  }

  private setState(s: DroneState): void {
    this.state = s;
    this.stateTime = 0;
  }

  private move(dt: number, dist: number, dir: THREE.Vector3, ctx: DroneContext): void {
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
      this.detourTime -= dt;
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

    // Separação entre drones.
    for (const o of ctx.others) {
      if (o === this || !o.alive) continue;
      const d = this.position.distanceTo(o.position);
      if (d < DRONE.separation && d > 1e-4) {
        const push = (DRONE.separation - d) / DRONE.separation;
        desired.addScaledVector(tmpC.copy(this.position).sub(o.position).normalize(), push * speed * 1.5);
      }
    }

    const k = 1 - Math.exp(-DRONE.accel * dt);
    this.velocity.lerp(desired, k);
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes);
    this.position.y = THREE.MathUtils.clamp(this.position.y, DRONE.minY, DRONE.maxY);

    // Detector de "preso": queria andar, mas quase não saiu do lugar.
    const moved = this.position.distanceTo(this.lastPos);
    this.lastPos.copy(this.position);
    const wanted = desired.length() * dt;
    if (this.detourTime <= 0 && wanted > 0.02 && moved < wanted * 0.3) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.6) {
        this.stuckTimer = 0;
        this.detourTime = 0.9 + Math.random() * 0.6;
        const s = Math.random() < 0.5 ? -1 : 1;
        this.detourDir.set(-dir.z * s, 0.55, dir.x * s).normalize();
      }
    } else if (moved > wanted * 0.6) {
      this.stuckTimer = 0;
    }
  }

  /** Empurra a esfera do drone para fora das caixas de colisão (desliza na parede). */
  private resolveCollisions(boxes: readonly THREE.Box3[]): void {
    const r = DRONE.radius;
    for (const b of boxes) {
      const p = this.position;
      if (p.x < b.min.x - r || p.x > b.max.x + r || p.y < b.min.y - r || p.y > b.max.y + r || p.z < b.min.z - r || p.z > b.max.z + r) continue;
      const closest = tmpC.copy(p).clamp(b.min, b.max);
      const delta = closest.subVectors(p, closest);
      const d2 = delta.lengthSq();
      if (d2 > r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.addScaledVector(delta, (r - d) / d);
        // Remove a componente da velocidade que entra na parede.
        delta.divideScalar(d);
        const vn = this.velocity.dot(delta);
        if (vn < 0) this.velocity.addScaledVector(delta, -vn);
      } else {
        // Centro dentro da caixa: sai pelo lado mais próximo.
        const opts = [
          [p.x - b.min.x + r, -1, 0, 0],
          [b.max.x - p.x + r, 1, 0, 0],
          [p.y - b.min.y + r, 0, -1, 0],
          [b.max.y - p.y + r, 0, 1, 0],
          [p.z - b.min.z + r, 0, 0, -1],
          [b.max.z - p.z + r, 0, 0, 1],
        ];
        opts.sort((a, c) => a[0] - c[0]);
        const [pen, x, y, z] = opts[0];
        p.x += x * pen;
        p.y += y * pen;
        p.z += z * pen;
      }
    }
  }

  private animate(dt: number, dir: THREE.Vector3, ctx: DroneContext): void {
    // Vira o corpo para o jogador (só em Y, com uma leve inclinação pela velocidade).
    const yaw = Math.atan2(-dir.x, -dir.z);
    const cur = this.body.rotation.y;
    let dy = yaw - cur;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.body.rotation.y = cur + dy * Math.min(1, dt * 6);
    const local = tmpC.copy(this.velocity).applyAxisAngle(UP, -this.body.rotation.y);
    this.body.rotation.x = THREE.MathUtils.lerp(this.body.rotation.x, local.z * 0.06, Math.min(1, dt * 5));
    this.body.rotation.z = THREE.MathUtils.lerp(this.body.rotation.z, -local.x * 0.06, Math.min(1, dt * 5));

    this.ring.rotation.z += dt * (this.state === 'windup' ? 14 : 3);

    // Núcleo: âmbar em perseguição, vermelho pulsante e crescendo ao mirar.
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
    this.trimMat.emissive.setHex(coreColor);
    this.trimMat.emissiveIntensity = this.state === 'windup' ? 0.9 : 0.25;

    // Flash branco ao receber dano.
    const f = this.hitFlash / DRONE.hitFlash;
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

    // Barra de vida virada para a câmera.
    if (this.barBg.visible) {
      ctx.camera.getWorldQuaternion(this.barBg.quaternion);
      this.barBg.position.set(0, 0.75, 0);
      this.barBg.translateX(-0.4);
      const frac = this.hp / this.maxHp;
      this.barFg.scale.x = Math.max(0.001, frac);
      this.barMats[1].color.setHex(frac > 0.35 ? COLORS.warning : COLORS.danger);
    }
  }
}
