import * as THREE from 'three';
import { COLORS, DRONE, EFFECTS, MORTAR, PRISM } from './config';
import { PALETTE } from '../render/palette';
import { Arsenal } from '../weapons/Arsenal';
import { PACE } from '../pace';
import { Grenades } from '../weapons/Grenades';
import { GRENADE_COLOR } from '../weapons/PlasmaMortar';
import type { HitscanShot, Weapon } from '../weapons/Weapon';
import { Drone } from '../enemies/Drone';
import { Crawler } from '../enemies/Crawler';
import { Sweeper } from '../enemies/Sweeper';
import { Puddles } from '../enemies/Puddles';
import { CONFIG } from '../config';
import { Wasp, Swarm } from '../enemies/Wasp';
import { Sentinel } from '../enemies/Sentinel';
import { Guardian } from '../enemies/Guardian';
import { Specter } from '../enemies/Specter';
import { Prism } from '../enemies/Prism';
import { Hive } from '../enemies/Hive';
import { Heart } from '../enemies/Heart';
import { Loader } from '../enemies/Loader';
import type { Enemy, EnemyContext, EnemyKind } from '../enemies/Enemy';
import { Effects } from '../effects/Effects';
import { sfx } from '../audio/Sound';
import { pad } from '../input/Gamepad';

export interface CombatPlayer {
  /** Pés do jogador. Não é usado para mira; a câmera é a referência dos olhos. */
  position: THREE.Vector3;
  takeDamage(amount: number): void;
  /** Multiplicador de velocidade (poça do Faxineiro). O Combat escreve a cada quadro. */
  slowMult?: number;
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
  /** Trocou de arma (já em mãos). */
  onWeaponSwitch?(weapon: Weapon): void;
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
   * 'auto' (padrão): o Combat escuta mouse, R, 1-4, Q e a roda sozinho, só com Pointer Lock ativo.
   * 'manual': quem integra chama setFiring(), reload(), selectWeapon() etc.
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
 * Sistema de combate: armas do jogador, inimigos, projéteis e efeitos.
 * Ligado ao jogo por attachCombat() (ver attach.ts).
 */
/** Explosão perto do jogador: tremor mais forte quanto mais perto (some aos 14 m). */
function blastRumble(dist: number, size: number): void {
  const k = THREE.MathUtils.clamp(1 - dist / 14, 0, 1) * size;
  if (k > 0.05) pad.rumble(0.8 * k, 0.4 * k, 0.15 + 0.2 * k);
}

export class Combat {
  readonly arsenal: Arsenal;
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
  /**
   * Acertos em inimigos de um disparo. Lista própria: uma morte no meio do
   * laço (onDeath) pode fazer outro raycast, que zeraria `hits`.
   */
  private shotHits: THREE.Intersection[] = [];
  private firing = false;
  private wasFiring = false;
  private reloadQueued = false;
  private grenades: Grenades;
  private trailTimer = 0;

  private projectiles: Projectile[] = [];
  private projGeo: THREE.BufferGeometry[];
  private projMats: THREE.Material[];

  private ctx: EnemyContext;
  private puddles: Puddles;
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
    this.arsenal = new Arsenal(this.camera);
    this.arsenal.onReloadStart = () => this.events.onReloadStart?.();
    this.arsenal.onReloadEnd = () => this.events.onReloadEnd?.();
    this.arsenal.onSwitch = (w) => this.events.onWeaponSwitch?.(w);
    this.effects = new Effects(this.scene);
    this.grenades = new Grenades(this.scene);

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

    this.puddles = new Puddles(this.scene);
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
      leavePuddle: (point) => this.puddles.add(point),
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
        case 'sweeper':
          p.y = 0;
          e = new Sweeper(this.scene, p, hpMultiplier);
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
        case 'loader':
          p.y = 0;
          e = new Loader(this.scene, p, hpMultiplier);
          break;
        case 'heart':
          e = new Heart(this.scene, p, hpMultiplier);
          break;
        case 'hive':
          p.y = 0;
          e = new Hive(this.scene, p, hpMultiplier);
          break;
        case 'prism':
          e = new Prism(this.scene, p, hpMultiplier);
          break;
        case 'specter':
          e = new Specter(this.scene, p, hpMultiplier);
          break;
        case 'drone':
          e = new Drone(this.scene, p, hpMultiplier);
          break;
      }
      this.enemies.push(e);
      out.push(e);
    }
    this.effects.impactFlash(position, COLORS.warning, 0.5);
    sfx.play('spawn', { at: position });
    return out;
  }

  setFiring(on: boolean): void {
    this.firing = on;
  }

  reload(): void {
    this.reloadQueued = true;
  }

  /** Arma em mãos. */
  get weapon(): Weapon {
    return this.arsenal.current;
  }

  /** Escolhe a arma pela posição (0 = rifle). */
  selectWeapon(i: number): void {
    this.arsenal.select(i);
  }

  /** Próxima (+1) ou anterior (-1). */
  cycleWeapon(dir: number): void {
    this.arsenal.cycle(dir);
  }

  /** Volta para a última arma usada. */
  swapWeapon(): void {
    this.arsenal.swapLast();
  }

  /** Reabastece a reserva de todas as armas (ex.: 0.3 = 30% do máximo de cada). */
  refillAmmo(fraction: number): void {
    this.arsenal.refill(fraction);
  }

  update(dt: number): void {
    this.camera.getWorldPosition(this.ctx.playerEye);

    const trigger = { held: this.firing, pressed: this.firing && !this.wasFiring, released: !this.firing && this.wasFiring };
    this.wasFiring = this.firing;
    const shot = this.arsenal.update(dt, trigger, this.reloadQueued);
    this.reloadQueued = false;
    if (shot) {
      this.events.onShot?.();
      if (shot.kind === 'hitscan') this.shoot(shot);
      else this.launchGrenade(shot.speed);
    }
    this.updateGrenades(dt);

    for (const e of this.enemies) {
      e.damageTakenMult = 1;
      e.shielded = false;
    }
    for (const e of this.enemies) if (e.alive) e.applyAura(this.enemies);
    // Cópia: um inimigo pode matar outro (explosão) durante o update.
    // Ritmo Rápido: inimigos e projéteis deles vivem num relógio mais rápido.
    const enemyDt = dt * PACE.enemyTime;
    for (const e of [...this.enemies]) if (e.alive) e.update(enemyDt, this.ctx);
    // Quem morreu sozinho (autodestruição) sai da lista sem contar abate.
    for (const e of [...this.enemies]) if (!e.alive) this.kill(e, false);
    this.updateProjectiles(enemyDt);
    this.puddles.update(enemyDt);
    tmpC.copy(this.ctx.playerEye);
    tmpC.y -= CONFIG.player.eyeHeight;
    this.player.slowMult = this.puddles.slowAt(tmpC);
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
    this.puddles.clear();
    this.player.slowMult = 1;
    this.grenades.clear();
    this.arsenal.reset();
    this.firing = false;
    this.wasFiring = false;
    this.reloadQueued = false;
  }

  dispose(): void {
    this.reset();
    for (const fn of this.cleanup) fn();
    this.cleanup = [];
    for (const p of this.projectiles) p.obj.removeFromParent();
    for (const g of this.projGeo) g.dispose();
    for (const m of this.projMats) m.dispose();
    this.arsenal.dispose();
    this.grenades.dispose();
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
      if (e.repeat || !locked()) return;
      if (e.code === 'KeyR') this.reloadQueued = true;
      else if (e.code === 'KeyQ') this.swapWeapon();
      else if (/^Digit[1-9]$/.test(e.code)) this.selectWeapon(Number(e.code.slice(5)) - 1);
    };
    const wheel = (e: WheelEvent) => {
      if (locked() && e.deltaY !== 0) this.cycleWeapon(e.deltaY);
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
    window.addEventListener('wheel', wheel, { passive: true });
    window.addEventListener('blur', stop);
    document.addEventListener('pointerlockchange', lockChange);
    this.cleanup.push(() => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('keydown', key);
      window.removeEventListener('wheel', wheel);
      window.removeEventListener('blur', stop);
      document.removeEventListener('pointerlockchange', lockChange);
    });
  }

  /**
   * Tiro instantâneo: um raio por bolinha, do centro da tela. Cada raio para na
   * primeira parede e atravessa até `pierce` inimigos. Um tiro (mesmo com várias
   * bolinhas) gera um único onHit, para a precisão não passar de 100%.
   */
  private shoot(shot: HitscanShot): void {
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const aim = new THREE.Vector3().copy(FORWARD).applyQuaternion(this.camera.getWorldQuaternion(tmpQ));
    const muzzle = this.weapon.muzzleWorldPosition(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(aim, Math.abs(aim.y) > 0.99 ? tmpC.set(1, 0, 0) : tmpC.set(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, aim);
    this.hitboxes.length = 0;
    for (const e of this.enemies) for (const h of e.hitboxes) this.hitboxes.push(h);

    let total = 0;
    let anyKill = false;
    let anyWeak = false;
    let reflected = false;
    const dir = new THREE.Vector3();
    for (let p = 0; p < shot.pellets; p++) {
      // Ponto aleatório num disco: espalha por igual no cone.
      const r = shot.spread * Math.sqrt(Math.random());
      const a = Math.random() * Math.PI * 2;
      dir.copy(aim).addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      this.raycaster.set(origin, dir);
      this.raycaster.far = shot.range;

      this.hits.length = 0;
      this.raycaster.intersectObjects(this.colliderMeshes, true, this.hits);
      const wall = this.hits.length ? this.hits[0] : null;
      const wallDist = wall ? wall.distance : shot.range;

      this.shotHits.length = 0;
      this.raycaster.intersectObjects(this.hitboxes, false, this.shotHits);
      const struck = new Set<Enemy>();
      let endDist = wallDist;
      let endNormal: THREE.Vector3 | null = wall?.face ? wall.face.normal.clone().transformDirection(wall.object.matrixWorld) : null;
      let stoppedByEnemy = false;
      for (const h of this.shotHits) {
        if (h.distance >= wallDist) break;
        const enemy = h.object.userData.enemy as Enemy | undefined;
        if (!enemy || !enemy.alive || struck.has(enemy)) continue;
        struck.add(enemy);
        if (enemy.reflectsShots()) {
          // Prisma fechado: sem dano; um projétil volta (só um por disparo, mesmo com chumbo).
          if (!reflected) this.reflectShot(enemy, h.point);
          reflected = true;
          endDist = h.distance;
          stoppedByEnemy = true;
          break;
        }
        const zone = (h.object.userData.zone as number | undefined) ?? 1;
        const dmg = shot.damage * falloff(shot, h.distance);
        const killed = enemy.takeDamage(dmg, zone);
        total += dmg * zone;
        anyKill ||= killed;
        anyWeak ||= zone > 1;
        const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : dir.clone().negate();
        const armored = zone < 1 || enemy.damageTakenMult < 1;
        const few = shot.pellets > 1;
        this.effects.sparksAt(h.point, n, armored ? COLORS.light : zone > 1 ? COLORS.danger : COLORS.warning, few ? 4 : armored ? 6 : 12, 7);
        this.effects.impactFlash(h.point, armored ? PALETTE_TURQUESA : shot.beam ? shot.color : COLORS.light, shot.beam ? 0.35 : zone > 1 ? 0.2 : 0.12);
        if (killed) this.kill(enemy, true);
        if (struck.size >= shot.pierce) {
          endDist = h.distance;
          endNormal = n;
          stoppedByEnemy = true;
          break;
        }
      }

      const end = origin.clone().addScaledVector(dir, endDist);
      if (shot.beam) this.effects.tracer(muzzle, end, shot.color, 4, 0.22);
      else this.effects.tracer(muzzle, end, shot.color, shot.pellets > 1 ? 0.8 : 1);
      if (!stoppedByEnemy && wall) {
        const n = endNormal ?? dir.clone().negate();
        this.effects.sparksAt(end, n, shot.color, shot.pellets > 1 ? 3 : 8, 5);
        this.effects.impactFlash(end.addScaledVector(n, 0.02), shot.color, shot.beam ? 0.4 : 0.1);
      }
    }
    if (total > 0) this.events.onHit?.(total, anyKill, anyWeak);
  }

  /** Granada sai do cano, mirando um pouco acima do centro da tela. */
  private launchGrenade(speed: number): void {
    const dir = new THREE.Vector3().copy(FORWARD).applyQuaternion(this.camera.getWorldQuaternion(tmpQ));
    dir.y += 0.12;
    dir.normalize();
    const from = this.weapon.muzzleWorldPosition(new THREE.Vector3());
    // Se o cano estiver dentro de uma caixa (encostado na parede), sai dos olhos.
    if (this.colliderBoxes.some((b) => b.containsPoint(from))) this.camera.getWorldPosition(from);
    this.grenades.launch(from, dir, speed);
  }

  private updateGrenades(dt: number): void {
    this.trailTimer -= dt;
    const emit = this.trailTimer <= 0;
    if (emit) this.trailTimer = 1 / 24;
    this.grenades.update(
      dt,
      (from, dir, dist) => {
        this.raycaster.set(from, dir);
        this.raycaster.far = dist;
        this.hits.length = 0;
        this.raycaster.intersectObjects(this.colliderMeshes, true, this.hits);
        let best = this.hits.length ? this.hits[0] : null;
        this.hitboxes.length = 0;
        for (const e of this.enemies) for (const h of e.hitboxes) this.hitboxes.push(h);
        this.hits.length = 0;
        this.raycaster.intersectObjects(this.hitboxes, false, this.hits);
        if (this.hits.length && (!best || this.hits[0].distance < best.distance)) best = this.hits[0];
        this.hits.length = 0;
        // Recua um pouco do ponto de impacto, para a explosão não nascer dentro da parede.
        return best ? best.point.clone().addScaledVector(dir, -0.15) : null;
      },
      (p) => this.grenadeBlast(p),
      emit ? (p) => this.effects.sparksAt(p, tmpC.set(0, 1, 0), GRENADE_COLOR, 1, 0.6) : undefined,
    );
  }

  /** Explosão do morteiro: dano em área com queda linear; o jogador leva uma fração. */
  private grenadeBlast(point: THREE.Vector3): void {
    const R = MORTAR.radius;
    this.effects.explosion(point, 1.4, [GRENADE_COLOR, PALETTE.magenta, PALETTE.creme]);
    sfx.play('explosion', { at: point, size: 1.2 });
    blastRumble(this.distanceToPlayer(point), 1);
    const dmgAt = (d: number) => MORTAR.damage + (MORTAR.minDamage - MORTAR.damage) * (d / R);
    const dp = this.distanceToPlayer(point);
    if (dp < R) this.damagePlayer(Math.round(dmgAt(dp) * MORTAR.selfDamage), point);
    let total = 0;
    let anyKill = false;
    for (const e of [...this.enemies]) {
      if (!e.alive) continue;
      const d = e.position.distanceTo(point);
      if (d >= R) continue;
      const dmg = dmgAt(d);
      total += dmg;
      const killed = e.takeDamage(dmg);
      anyKill ||= killed;
      if (killed) this.kill(e, true);
    }
    if (total > 0) this.events.onHit?.(total, anyKill, false);
  }

  /** Tiro em inimigo que reflete (Prisma fechado): sem dano, volta um projétil contra o jogador. */
  private reflectShot(enemy: Enemy, point: THREE.Vector3): void {
    enemy.onShotReflected();
    sfx.play('reflect', { at: point });
    const back = tmpC.copy(this.ctx.playerEye).sub(point).normalize();
    this.effects.sparksAt(point, back, PALETTE.rosa, 6, 5);
    this.effects.impactFlash(point, PALETTE.creme, 0.14);
    this.fireProjectile(point.clone().addScaledVector(back, 0.4), back.clone(), PRISM.reflectDamage);
  }

  /** Tira o inimigo do jogo: explosão, efeito de morte próprio e evento de abate. */
  private kill(enemy: Enemy, byPlayer: boolean): void {
    const i = this.enemies.indexOf(enemy);
    if (i < 0) return;
    this.enemies.splice(i, 1);
    enemy.alive = false;
    this.effects.explosion(enemy.position, enemy.deathScale, enemy.debrisColors);
    sfx.play('enemyDeath', { at: enemy.position, size: enemy.deathScale });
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
    sfx.play('explosion', { at: center, size: radius / 4 });
    const dp = this.distanceToPlayer(center);
    blastRumble(dp, THREE.MathUtils.clamp(radius / 4, 0.5, 1.5));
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
    sfx.play('enemyShot', { at: from });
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
      const steps = Math.max(1, Math.ceil((p.vel.length() * dt) / 0.1));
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

/** Multiplicador de dano pela distância (1 sem queda). */
function falloff(shot: HitscanShot, dist: number): number {
  const f = shot.falloff;
  if (!f || dist <= f.start) return 1;
  if (dist >= f.end) return f.min;
  return 1 + (f.min - 1) * ((dist - f.start) / (f.end - f.start));
}

function distToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / len2)) : 0;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
