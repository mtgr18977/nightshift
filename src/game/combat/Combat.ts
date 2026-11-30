import * as THREE from 'three';
import { COLORS, DRONE, EFFECTS, RIFLE } from './config';
import { PALETTE } from '../render/palette';
import { EnergyRifle } from '../weapons/EnergyRifle';
import { Drone } from '../enemies/Drone';
import { Crawler } from '../enemies/Crawler';
import { Wasp, Swarm } from '../enemies/Wasp';
import { Sentinel } from '../enemies/Sentinel';
import { Guardian } from '../enemies/Guardian';
import { Hive } from '../enemies/Hive';
import type { Enemy, EnemyContext, EnemyKind } from '../enemies/Enemy';
import { Effects } from '../effects/Effects';

export interface CombatPlayer {
  /** Pés do jogador. Não é usado para mira; a câmera é a referência dos olhos. */
  position: THREE.Vector3;
  takeDamage(amount: number): void;
}

/** Callbacks para HUD, som e ondas. Todos opcionais. */
export interface CombatEvents {
  onShot?(): void;
  /** Acerto em inimigo (para o hit marker). `weak` = acertou o ponto fraco. */
  onHit?(damage: number, killed: boolean, weak?: boolean): void;
  /** Inimigo abatido pelo jogador (tiro ou explosão em cadeia). */
  onEnemyKilled?(enemy: Enemy): void;
  /** sourceDir: direção (normalizada) do jogador até a origem do tiro. */
  onPlayerDamaged?(amount: number, sourceDir: THREE.Vector3): void;
  onReloadStart?(): void;
  onReloadEnd?(): void;
}

export interface CombatOptions {
  scene: THREE.Scene;
  /** Câmera em primeira pessoa (cabeça do jogador). */
  camera: THREE.Camera;
  /** Meshes sólidos do cenário: raycast do rifle e linha de visão dos drones. */
  colliderMeshes: THREE.Object3D[];
  /** AABBs do cenário: colisão dos drones e dos projéteis. */
  colliderBoxes: THREE.Box3[];
  player: CombatPlayer;
  events?: CombatEvents;
  /**
   * 'auto' (padrão): o Combat escuta mouse esquerdo e R sozinho, só com Pointer Lock ativo.
   * 'manual': quem integra chama setFiring() e reload().
   */
  input?: 'auto' | 'manual';
}

interface Projectile {
  obj: THREE.Group;
  damage: number;
  vel: THREE.Vector3;
  origin: THREE.Vector3;
  life: number;
  active: boolean;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const PALETTE_TURQUESA = PALETTE.turquesa;
const FORWARD = new THREE.Vector3(0, 0, -1);
const EYE_TO_CHEST = 1.25; // comprimento da cápsula do jogador abaixo dos olhos
const PLAYER_RADIUS = 0.45;

/**
 * Sistema de combate: rifle de energia, inimigos, projéteis inimigos e efeitos.
 * Ligado ao jogo por attachCombat() (ver attach.ts).
 */
export class Combat {
  readonly rifle: EnergyRifle;
  readonly effects: Effects;
  /** Inimigos vivos. Os mortos saem desta lista e são liberados automaticamente. */
  readonly enemies: Enemy[] = [];

  private scene: THREE.Scene;
  private camera: THREE.Camera;
  private colliderMeshes: THREE.Object3D[];
  private colliderBoxes: THREE.Box3[];
  private player: CombatPlayer;
  private events: CombatEvents;

  private raycaster = new THREE.Raycaster();
  private losRay = new THREE.Raycaster();
  private hits: THREE.Intersection[] = [];
  private firing = false;
  private reloadQueued = false;

  private projectiles: Projectile[] = [];
  private projGeo: THREE.BufferGeometry[];
  private projMats: THREE.Material[];

  private ctx: EnemyContext;
  private hitboxes: THREE.Object3D[] = [];
  private cleanup: Array<() => void> = [];

  constructor(opts: CombatOptions) {
    this.scene = opts.scene;
    this.camera = opts.camera;
    this.colliderMeshes = opts.colliderMeshes;
    this.colliderBoxes = opts.colliderBoxes;
    this.player = opts.player;
    this.events = opts.events ?? {};

    // A arma é filha da câmera; a câmera precisa estar na cena para ser desenhada.
    if (!this.camera.parent) this.scene.add(this.camera);
    this.rifle = new EnergyRifle(this.camera);
    this.rifle.onReloadStart = () => this.events.onReloadStart?.();
    this.rifle.onReloadEnd = () => this.events.onReloadEnd?.();
    this.effects = new Effects(this.scene);

    this.raycaster.far = RIFLE.range;

    // Projéteis inimigos: núcleo vermelho + halo âmbar alongado (aditivos, sem sprites).
    const coreGeo = new THREE.IcosahedronGeometry(0.09, 1);
    const glowGeo = new THREE.IcosahedronGeometry(0.17, 1);
    const tailGeo = new THREE.ConeGeometry(0.1, 0.6, 8, 1, true);
    tailGeo.rotateX(-Math.PI / 2);
    tailGeo.translate(0, 0, 0.3);
    this.projGeo = [coreGeo, glowGeo, tailGeo];
    const coreMat = new THREE.MeshBasicMaterial({ color: COLORS.light, toneMapped: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: COLORS.danger, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8, toneMapped: false });
    const tailMat = new THREE.MeshBasicMaterial({ color: COLORS.warning, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.45, toneMapped: false });
    this.projMats = [coreMat, glowMat, tailMat];
    for (let i = 0; i < EFFECTS.maxProjectiles; i++) {
      const obj = new THREE.Group();
      obj.add(new THREE.Mesh(coreGeo, coreMat), new THREE.Mesh(glowGeo, glowMat), new THREE.Mesh(tailGeo, tailMat));
      obj.visible = false;
      this.scene.add(obj);
      this.projectiles.push({ obj, damage: DRONE.projectileDamage, vel: new THREE.Vector3(), origin: new THREE.Vector3(), life: 0, active: false });
    }

    this.ctx = {
      playerEye: new THREE.Vector3(),
      camera: this.camera,
      boxes: this.colliderBoxes,
      others: this.enemies,
      hasLineOfSight: (from, to) => this.hasLineOfSight(from, to),
      castRay: (from, dir, max) => this.castRay(from, dir, max),
      fireProjectile: (from, dir, damage) => this.fireProjectile(from, dir, damage),
      emitSparks: (p, color, n) => this.effects.sparksAt(p, tmpC.set(0, 1, 0), color, n, 3),
      damagePlayer: (amount, from) => this.damagePlayer(amount, from),
      distanceToPlayer: (point) => this.distanceToPlayer(point),
      explode: (point, radius, damage, source) => this.explode(point, radius, damage, source),
    };

    if ((opts.input ?? 'auto') === 'auto') this.bindInput();
  }

  /** Cria um drone na posição dada. hpMultiplier escala a vida (ondas mais difíceis). */
  spawnDrone(position: THREE.Vector3, hpMultiplier = 1): Enemy {
    return this.spawnGroup('drone', position, 1, hpMultiplier)[0];
  }

  /**
   * Cria um grupo de inimigos de um tipo. Vespas nascem em bando (todas do
   * mesmo `Swarm`); os outros tipos ignoram `count` > 1 criando unidades soltas.
   * Inimigos de chão nascem no piso, abaixo do ponto dado.
   */
  spawnGroup(kind: EnemyKind, position: THREE.Vector3, count = 1, hpMultiplier = 1): Enemy[] {
    const out: Enemy[] = [];
    const swarm = kind === 'wasp' ? new Swarm() : null;
    for (let i = 0; i < count; i++) {
      const p = position.clone();
      if (count > 1) p.add(tmpA.set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 2));
      let e: Enemy;
      switch (kind) {
        case 'crawler':
          p.y = 0;
          e = new Crawler(this.scene, p, hpMultiplier);
          break;
        case 'wasp':
          e = new Wasp(this.scene, p, hpMultiplier, swarm!);
          break;
        case 'sentinel':
          p.y = 0;
          e = new Sentinel(this.scene, p, hpMultiplier);
          break;
        case 'guardian':
          e = new Guardian(this.scene, p, hpMultiplier);
          break;
        case 'hive':
          p.y = 0;
          e = new Hive(this.scene, p, hpMultiplier);
          break;
        case 'drone':
          e = new Drone(this.scene, p, hpMultiplier);
          break;
      }
      this.enemies.push(e);
      out.push(e);
    }
    this.effects.impactFlash(position, COLORS.warning, 0.5);
    return out;
  }

  setFiring(on: boolean): void {
    this.firing = on;
  }

  reload(): void {
    this.reloadQueued = true;
  }

  update(dt: number): void {
    this.camera.getWorldPosition(this.ctx.playerEye);

    const fired = this.rifle.update(dt, this.firing, this.reloadQueued);
    this.reloadQueued = false;
    if (fired) this.shoot();

    for (const e of this.enemies) {
      e.damageTakenMult = 1;
      e.shielded = false;
    }
    for (const e of this.enemies) if (e.alive) e.applyAura(this.enemies);
    // Cópia: um inimigo pode matar outro (explosão) durante o update.
    for (const e of [...this.enemies]) if (e.alive) e.update(dt, this.ctx);
    // Quem morreu sozinho (autodestruição) sai da lista sem contar abate.
    for (const e of [...this.enemies]) if (!e.alive) this.kill(e, false);
    this.updateProjectiles(dt);
    this.effects.update(dt);
  }

  /** Volta ao estado inicial: sem inimigos, sem projéteis, munição cheia. */
  reset(): void {
    for (const e of this.enemies) e.dispose();
    this.enemies.length = 0;
    for (const p of this.projectiles) {
      p.active = false;
      p.obj.visible = false;
    }
    this.effects.clear();
    this.rifle.reset();
    this.firing = false;
    this.reloadQueued = false;
  }

  dispose(): void {
    this.reset();
    for (const fn of this.cleanup) fn();
    this.cleanup = [];
    for (const p of this.projectiles) p.obj.removeFromParent();
    for (const g of this.projGeo) g.dispose();
    for (const m of this.projMats) m.dispose();
    this.rifle.dispose();
    this.effects.dispose();
  }

  // ---------------------------------------------------------------------------

  private bindInput(): void {
    const locked = () => document.pointerLockElement !== null;
    const down = (e: MouseEvent) => {
      if (e.button === 0 && locked()) this.firing = true;
    };
    const up = (e: MouseEvent) => {
      if (e.button === 0) this.firing = false;
    };
    const key = (e: KeyboardEvent) => {
      if (e.code === 'KeyR' && !e.repeat && locked()) this.reloadQueued = true;
    };
    const stop = () => {
      this.firing = false;
    };
    const lockChange = () => {
      if (!locked()) this.firing = false;
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('mouseup', up);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', stop);
    document.addEventListener('pointerlockchange', lockChange);
    this.cleanup.push(() => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', stop);
      document.removeEventListener('pointerlockchange', lockChange);
    });
  }

  private shoot(): void {
    this.events.onShot?.();

    // Raio do centro da tela, com uma dispersão mínima.
    const origin = this.camera.getWorldPosition(tmpA);
    const dir = tmpB.copy(FORWARD).applyQuaternion(this.camera.getWorldQuaternion(tmpQ));
    dir.x += (Math.random() - 0.5) * 2 * RIFLE.spread;
    dir.y += (Math.random() - 0.5) * 2 * RIFLE.spread;
    dir.z += (Math.random() - 0.5) * 2 * RIFLE.spread;
    dir.normalize();
    this.raycaster.set(origin, dir);

    let best: THREE.Intersection | null = null;
    this.hits.length = 0;
    this.raycaster.intersectObjects(this.colliderMeshes, true, this.hits);
    if (this.hits.length) best = this.hits[0];
    this.hits.length = 0;
    this.hitboxes.length = 0;
    for (const e of this.enemies) for (const h of e.hitboxes) this.hitboxes.push(h);
    this.raycaster.intersectObjects(this.hitboxes, false, this.hits);
    if (this.hits.length && (!best || this.hits[0].distance < best.distance)) best = this.hits[0];

    const end = best ? best.point.clone() : origin.clone().addScaledVector(dir, RIFLE.range);
    const muzzle = this.rifle.muzzleWorldPosition(new THREE.Vector3());
    this.effects.tracer(muzzle, end, COLORS.player);
    if (!best) return;

    const normal = best.face
      ? best.face.normal.clone().transformDirection(best.object.matrixWorld)
      : dir.clone().negate();

    const enemy = best.object.userData.enemy as Enemy | undefined;
    if (enemy) {
      const zone = (best.object.userData.zone as number | undefined) ?? 1;
      const killed = enemy.takeDamage(RIFLE.damage, zone);
      const armored = zone < 1 || enemy.damageTakenMult < 1;
      this.effects.sparksAt(end, normal, armored ? COLORS.light : zone > 1 ? COLORS.danger : COLORS.warning, armored ? 6 : 12, 7);
      this.effects.impactFlash(end, armored ? PALETTE_TURQUESA : COLORS.light, zone > 1 ? 0.2 : 0.12);
      this.events.onHit?.(RIFLE.damage * zone, killed, zone > 1);
      if (killed) this.kill(enemy, true);
    } else {
      this.effects.sparksAt(end, normal, COLORS.player, 8, 5);
      this.effects.impactFlash(end.addScaledVector(normal, 0.02), COLORS.player, 0.1);
    }
  }

  /** Tira o inimigo do jogo: explosão, efeito de morte próprio e evento de abate. */
  private kill(enemy: Enemy, byPlayer: boolean): void {
    const i = this.enemies.indexOf(enemy);
    if (i < 0) return;
    this.enemies.splice(i, 1);
    enemy.alive = false;
    this.effects.explosion(enemy.position, enemy.deathScale, enemy.debrisColors);
    if (byPlayer) this.events.onEnemyKilled?.(enemy);
    enemy.onDeath(this.ctx, byPlayer);
    enemy.dispose();
  }

  private damagePlayer(amount: number, from: THREE.Vector3): void {
    if (amount <= 0) return;
    this.player.takeDamage(amount);
    const eye = this.ctx.playerEye;
    const src = tmpA.copy(from).sub(eye);
    src.y = 0;
    this.events.onPlayerDamaged?.(amount, src.lengthSq() > 0 ? src.normalize() : src.set(0, 0, -1));
  }

  private distanceToPlayer(point: THREE.Vector3): number {
    const eye = this.ctx.playerEye;
    return distToSegment(point, tmpD.set(eye.x, eye.y - EYE_TO_CHEST, eye.z), eye);
  }

  /**
   * Explosão de área (rastejador). Fere o jogador com queda pela distância e
   * fere outros inimigos no raio; quem morrer assim conta como abate do jogador.
   */
  private explode(point: THREE.Vector3, radius: number, damage: number, source: Enemy): void {
    const center = point.clone();
    this.effects.explosion(center, radius * 0.5, [COLORS.danger, COLORS.warning, COLORS.light]);
    const dp = this.distanceToPlayer(center);
    if (dp < radius) this.damagePlayer(Math.round(damage * (1 - (dp / radius) * 0.5)), center);
    for (const e of [...this.enemies]) {
      if (e === source || !e.alive) continue;
      const d = e.position.distanceTo(center);
      if (d < radius && e.takeDamage(damage * 2 * (1 - (d / radius) * 0.5))) this.kill(e, true);
    }
  }

  private hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const dir = tmpC.copy(to).sub(from);
    const dist = dir.length();
    if (dist < 1e-3) return true;
    this.losRay.set(from, dir.divideScalar(dist));
    this.losRay.far = dist - 0.2;
    this.hits.length = 0;
    this.losRay.intersectObjects(this.colliderMeshes, true, this.hits);
    return this.hits.length === 0;
  }

  private castRay(from: THREE.Vector3, dir: THREE.Vector3, max: number): number {
    this.losRay.set(from, dir);
    this.losRay.far = max;
    this.hits.length = 0;
    this.losRay.intersectObjects(this.colliderMeshes, true, this.hits);
    const d = this.hits.length ? this.hits[0].distance : max;
    this.hits.length = 0;
    return d;
  }

  private fireProjectile(from: THREE.Vector3, dir: THREE.Vector3, damage: number = DRONE.projectileDamage): void {
    let p = this.projectiles.find((q) => !q.active);
    if (!p) p = this.projectiles.reduce((a, b) => (a.life < b.life ? a : b));
    p.active = true;
    p.life = 3;
    p.damage = damage;
    p.origin.copy(from);
    p.vel.copy(dir).multiplyScalar(DRONE.projectileSpeed);
    p.obj.position.copy(from);
    p.obj.lookAt(tmpA.copy(from).sub(dir)); // cauda (+Z local) aponta para trás
    p.obj.visible = true;
    this.effects.impactFlash(from, COLORS.danger, 0.2);
  }

  private updateProjectiles(dt: number): void {
    const eye = this.ctx.playerEye;
    const chest = tmpB.copy(eye);
    chest.y -= EYE_TO_CHEST;
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        this.killProjectile(p);
        continue;
      }
      // Sub-passos curtos para não atravessar paredes finas.
      const steps = Math.max(1, Math.ceil((p.vel.length() * dt) / 0.25));
      const h = dt / steps;
      for (let s = 0; s < steps && p.active; s++) {
        p.obj.position.addScaledVector(p.vel, h);
        const pos = p.obj.position;
        // Jogador: cápsula vertical entre o peito e os olhos.
        if (distToSegment(pos, chest, eye) < PLAYER_RADIUS) {
          this.damagePlayer(p.damage, p.origin);
          this.effects.impactFlash(pos, COLORS.danger, 0.25);
          this.killProjectile(p);
          break;
        }
        for (const b of this.colliderBoxes) {
          if (b.containsPoint(pos)) {
            const n = tmpC.copy(p.vel).normalize().negate();
            this.effects.sparksAt(pos, n, COLORS.danger, 8, 4);
            this.effects.impactFlash(pos, COLORS.warning, 0.2);
            this.killProjectile(p);
            break;
          }
        }
      }
    }
  }

  private killProjectile(p: Projectile): void {
    p.active = false;
    p.obj.visible = false;
  }
}

function distToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / len2)) : 0;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
