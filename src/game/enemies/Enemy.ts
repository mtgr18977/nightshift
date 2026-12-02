import * as THREE from 'three';
import { CONFIG } from '../config';

/** Tipos de inimigo. A ordem é a de apresentação nas ondas. */
export type EnemyKind = 'drone' | 'crawler' | 'sweeper' | 'wasp' | 'sentinel' | 'guardian' | 'hive' | 'specter' | 'prism' | 'heart' | 'loader';

/** O que um inimigo pode ver e fazer no mundo. O Combat monta isto. */
export interface EnemyContext {
  /** Olhos do jogador (posição da câmera). */
  playerEye: THREE.Vector3;
  camera: THREE.Camera;
  boxes: readonly THREE.Box3[];
  /** Todos os inimigos vivos (inclui o próprio). */
  others: readonly Enemy[];
  hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean;
  /** Distância até a primeira parede na direção `dir` (normalizada), no máximo `max`. */
  castRay(from: THREE.Vector3, dir: THREE.Vector3, max: number): number;
  /** Projétil lento e visível. */
  fireProjectile(from: THREE.Vector3, dir: THREE.Vector3, damage?: number): void;
  emitSparks(point: THREE.Vector3, color: number, count: number): void;
  /** Dano direto no jogador (contato, feixe). `from` dá a direção do indicador de dano. */
  damagePlayer(amount: number, from: THREE.Vector3): void;
  /** Distância de um ponto até o corpo do jogador (cápsula do peito aos olhos). */
  distanceToPlayer(point: THREE.Vector3): number;
  /** Explosão de área: fere o jogador e outros inimigos dentro do raio. */
  explode(point: THREE.Vector3, radius: number, damage: number, source: Enemy): void;
  /** Poça no chão (Faxineiro): deixa o jogador lento enquanto pisa nela. */
  leavePuddle(point: THREE.Vector3): void;
}

export type EnemyState = 'idle' | 'chase' | 'windup' | 'attack' | 'recover' | 'flee';

const tmpA = new THREE.Vector3();

/**
 * Base dos inimigos: vida, estado, hitboxes com zona de dano, colisão com o
 * cenário e detecção de "preso". Cada tipo implementa think/move/animate.
 *
 * Hitboxes: meshes invisíveis com `userData.enemy = this` e
 * `userData.zone` = multiplicador de dano (1 normal, 2 ponto fraco, 0.25 blindagem).
 */
export abstract class Enemy {
  abstract readonly kind: EnemyKind;
  readonly root = new THREE.Group();
  readonly position: THREE.Vector3;
  readonly velocity = new THREE.Vector3();
  readonly hitboxes: THREE.Mesh[] = [];

  alive = true;
  hp: number;
  readonly maxHp: number;
  state: EnemyState = 'chase';
  /** Multiplicador de dano recebido. O Guardião baixa isto para os protegidos a cada quadro. */
  damageTakenMult = 1;
  /** Marcado pelo Guardião neste quadro (para o efeito visual do escudo). */
  shielded = false;
  /** Tamanho da explosão e cores dos destroços quando morre. */
  abstract readonly deathScale: number;
  abstract readonly debrisColors: readonly number[];

  protected stateTime = 0;
  protected time = 0;
  protected hitFlash = 0;
  protected canSee = false;
  private sightTimer = Math.random() * 0.2;
  private stuckTimer = 0;
  protected detourTime = 0;
  protected readonly detourDir = new THREE.Vector3();
  private readonly lastPos = new THREE.Vector3();
  protected readonly hitMat = new THREE.MeshBasicMaterial({ visible: false });

  constructor(scene: THREE.Scene, position: THREE.Vector3, maxHp: number) {
    this.maxHp = this.hp = Math.round(maxHp);
    this.root.position.copy(position);
    this.position = this.root.position;
    this.lastPos.copy(position);
    scene.add(this.root);
  }

  /** Cria uma hitbox invisível. `zone` multiplica o dano que entra por ela. */
  protected addHitbox(geo: THREE.BufferGeometry, zone = 1, parent: THREE.Object3D = this.root): THREE.Mesh {
    const h = new THREE.Mesh(geo, this.hitMat);
    h.userData.enemy = this;
    h.userData.zone = zone;
    parent.add(h);
    this.hitboxes.push(h);
    return h;
  }

  /** Aplica dano. Devolve true se morreu com este golpe. */
  takeDamage(amount: number, zone = 1): boolean {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - amount * zone * this.damageTakenMult);
    this.hitFlash = 0.09;
    this.onDamaged(zone);
    if (this.hp <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  /** Atualiza o inimigo. Chamado só enquanto vivo. */
  update(dt: number, ctx: EnemyContext): void {
    if (!this.alive) return;
    this.time += dt;
    this.stateTime += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.sightTimer -= dt;
    if (this.sightTimer <= 0) {
      this.sightTimer = 0.2 * (0.8 + Math.random() * 0.4);
      this.canSee = ctx.hasLineOfSight(this.sightOrigin(), ctx.playerEye);
    }
    this.tick(dt, ctx);
  }

  /**
   * Efeitos de área sobre os outros (o escudo do Guardião). O Combat chama isto
   * para todos antes dos updates do quadro, para ninguém ver o efeito atrasado.
   */
  applyAura(_others: readonly Enemy[]): void {}

  /**
   * Se true, o tiro que acertar não causa dano e volta contra o jogador
   * (o Prisma fechado). O Combat chama isto antes de aplicar o dano.
   */
  reflectsShots(): boolean {
    return false;
  }

  /** Avisado quando um tiro foi devolvido (só visual; o Combat cuida do tiro de volta). */
  onShotReflected(): void {}

  /** Chamado uma vez quando morre (antes do dispose). */
  onDeath(_ctx: EnemyContext, _byPlayer: boolean): void {}

  dispose(): void {
    this.root.removeFromParent();
    this.hitMat.dispose();
    this.disposeMaterials();
  }

  // ------------------------------------------------------------------ para os tipos

  protected abstract tick(dt: number, ctx: EnemyContext): void;
  protected abstract disposeMaterials(): void;
  protected onDamaged(_zone: number): void {}

  /** De onde o inimigo "olha" (para a linha de visão). */
  protected sightOrigin(): THREE.Vector3 {
    return this.position;
  }

  protected setState(s: EnemyState): void {
    this.state = s;
    this.stateTime = 0;
  }

  /** Empurra a esfera para fora das caixas. `ground` = só no plano XZ (quem anda no chão). */
  protected resolveCollisions(boxes: readonly THREE.Box3[], r: number, ground = false): void {
    const p = this.position;
    for (const b of boxes) {
      if (p.x < b.min.x - r || p.x > b.max.x + r || p.z < b.min.z - r || p.z > b.max.z + r) continue;
      if (ground) {
        // Obstáculo abaixo da metade da altura do corpo não bloqueia (o corpo passa por cima).
        if (b.max.y < p.y * 0.5 || b.min.y > p.y + r) continue;
        const cx = THREE.MathUtils.clamp(p.x, b.min.x, b.max.x);
        const cz = THREE.MathUtils.clamp(p.z, b.min.z, b.max.z);
        let dx = p.x - cx;
        let dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 > r * r) continue;
        if (d2 < 1e-8) {
          // Centro dentro da caixa: sai pelo lado mais próximo.
          const opts: [number, number, number][] = [
            [p.x - b.min.x, -1, 0], [b.max.x - p.x, 1, 0], [p.z - b.min.z, 0, -1], [b.max.z - p.z, 0, 1],
          ];
          opts.sort((a, c) => a[0] - c[0]);
          dx = opts[0][1];
          dz = opts[0][2];
          p.x += dx * (opts[0][0] + r);
          p.z += dz * (opts[0][0] + r);
          continue;
        }
        const d = Math.sqrt(d2);
        dx /= d;
        dz /= d;
        p.x += dx * (r - d);
        p.z += dz * (r - d);
        const vn = this.velocity.x * dx + this.velocity.z * dz;
        if (vn < 0) {
          this.velocity.x -= vn * dx;
          this.velocity.z -= vn * dz;
        }
        continue;
      }
      if (p.y < b.min.y - r || p.y > b.max.y + r) continue;
      const closest = tmpA.copy(p).clamp(b.min, b.max);
      const delta = closest.subVectors(p, closest);
      const d2 = delta.lengthSq();
      if (d2 > r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.addScaledVector(delta, (r - d) / d);
        delta.divideScalar(d);
        const vn = this.velocity.dot(delta);
        if (vn < 0) this.velocity.addScaledVector(delta, -vn);
      } else {
        p.y = b.max.y + r;
      }
    }
  }

  /**
   * Detector de "preso": queria andar, mas quase não saiu do lugar. Quando
   * dispara, escolhe um desvio lateral por ~1 s. `dir` = direção desejada.
   */
  protected checkStuck(dt: number, wantedSpeed: number, dir: THREE.Vector3, climb = 0): void {
    const moved = this.position.distanceTo(this.lastPos);
    this.lastPos.copy(this.position);
    if (this.detourTime > 0) {
      this.detourTime -= dt;
      return;
    }
    const wanted = wantedSpeed * dt;
    if (wanted > 0.02 && moved < wanted * 0.3) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.5) {
        this.stuckTimer = 0;
        this.detourTime = 0.8 + Math.random() * 0.6;
        const s = Math.random() < 0.5 ? -1 : 1;
        this.detourDir.set(-dir.z * s, climb, dir.x * s).normalize();
      }
    } else if (moved > wanted * 0.6) {
      this.stuckTimer = 0;
    }
  }

  /** Separação simples entre inimigos próximos (soma em `desired`). */
  protected separate(desired: THREE.Vector3, others: readonly Enemy[], radius: number, strength: number, flat = false): void {
    for (const o of others) {
      if (o === this || !o.alive) continue;
      const d = this.position.distanceTo(o.position);
      if (d < radius && d > 1e-4) {
        const push = ((radius - d) / radius) * strength;
        tmpA.copy(this.position).sub(o.position);
        if (flat) tmpA.y = 0;
        if (tmpA.lengthSq() > 1e-8) desired.addScaledVector(tmpA.normalize(), push);
      }
    }
  }

  /** Vira `obj` em Y suavemente para olhar na direção `dir`. */
  protected faceYaw(obj: THREE.Object3D, dir: THREE.Vector3, dt: number, rate = 6): void {
    const yaw = Math.atan2(-dir.x, -dir.z);
    // O giro contínuo fica guardado; o que aparece é o giro em degraus
    // (CONFIG.render.enemyYawSteps), para o inimigo ler como um sprite de 8 lados.
    const cur: number = obj.userData.yaw ?? obj.rotation.y;
    let dy = yaw - cur;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const next = cur + dy * Math.min(1, dt * rate);
    obj.userData.yaw = next;
    const steps = CONFIG.render.enemyYawSteps;
    if (steps > 0) {
      const step = (Math.PI * 2) / steps;
      obj.rotation.y = Math.round(next / step) * step;
    } else {
      obj.rotation.y = next;
    }
  }
}
