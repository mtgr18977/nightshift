import * as THREE from 'three';
import { COLORS, SPECTER } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** Camada que nenhum raio enxerga: hitbox "desligada" enquanto o Espectro está sumido. */
const HIDDEN_LAYER = 31;

/**
 * Espectro: caçador que teleporta. Some no lugar onde está, um anel pêssego
 * pisca no chão atrás do jogador (o aviso), e ele reaparece ali e dá uma
 * rajada de 3 tiros. Frágil: quem vira a tempo derruba fácil.
 */
export class Specter extends Enemy {
  readonly kind = 'specter' as const;
  readonly deathScale = 0.7;
  readonly debrisColors = [PALETTE.pessego, PALETTE.noite, PALETTE.creme] as const;

  private body = new THREE.Group();
  private tails: THREE.Mesh[] = [];
  private hullMat: THREE.MeshToonMaterial;
  private glowMat: THREE.MeshToonMaterial;
  private markMat: THREE.MeshBasicMaterial;
  private marker: THREE.Mesh;
  private bar: HealthBar;
  private blinkTimer: number;
  private shotsLeft = 0;
  private shotTimer = 0;
  private readonly target = new THREE.Vector3();

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, SPECTER.maxHp * hpMultiplier);
    this.position.y = SPECTER.hover;
    this.blinkTimer = rand(SPECTER.blinkEvery[0], SPECTER.blinkEvery[1]);

    const bodyGeo = sharedGeo('specter.body', () => new THREE.OctahedronGeometry(0.4, 0));
    const bandGeo = sharedGeo('specter.band', () => new THREE.BoxGeometry(0.5, 0.08, 0.08));
    const hoodGeo = sharedGeo('specter.hood', () => new THREE.ConeGeometry(0.32, 0.5, 4));
    const tailGeo = sharedGeo('specter.tail', () => new THREE.BoxGeometry(0.08, 0.6, 0.04).translate(0, -0.3, 0));
    const markGeo = sharedGeo('specter.mark', () => new THREE.RingGeometry(0.5, 0.75, 8).rotateX(-Math.PI / 2));
    const hitGeo = sharedGeo('specter.hit', () => new THREE.CapsuleGeometry(0.35, 0.6, 2, 6));

    this.hullMat = toon({ color: PALETTE.berinjela });
    this.glowMat = toon({ color: PALETTE.noite, emissive: PALETTE.pessego, emissiveIntensity: 2.2 });
    this.markMat = new THREE.MeshBasicMaterial({ color: PALETTE.pessego, transparent: true, opacity: 0.9, depthWrite: false });

    const torso = new THREE.Mesh(bodyGeo, this.hullMat);
    torso.scale.set(0.8, 1.5, 0.6);
    this.body.add(torso);
    const hood = new THREE.Mesh(hoodGeo, this.hullMat);
    hood.position.y = 0.6;
    hood.rotation.y = Math.PI / 4;
    this.body.add(hood);
    const band = new THREE.Mesh(bandGeo, this.glowMat);
    band.position.set(0, 0.5, -0.2);
    this.body.add(band);
    // Fitas que balançam embaixo do corpo (o "manto").
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(tailGeo, i % 2 ? this.glowMat : this.hullMat);
      t.position.set((i - 1.5) * 0.14, -0.45, 0.05);
      this.body.add(t);
      this.tails.push(t);
    }
    this.root.add(this.body);
    this.addHitbox(hitGeo);

    // O anel de aviso fica no mundo (não acompanha o corpo).
    this.marker = new THREE.Mesh(markGeo, this.markMat);
    this.marker.visible = false;
    scene.add(this.marker);

    this.bar = new HealthBar(this.root, 1.2, 0.7);
    this.root.name = 'specter';
  }

  protected onDamaged(): void {
    this.bar.show();
  }

  dispose(): void {
    this.marker.removeFromParent();
    super.dispose();
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    const eye = ctx.playerEye;
    switch (this.state) {
      case 'windup': {
        // 0..fade: some no lugar. fade..fade+warn: escondido, anel pisca no destino.
        this.velocity.set(0, 0, 0);
        if (this.stateTime >= SPECTER.fade) this.setHidden(true);
        if (this.stateTime >= SPECTER.fade + SPECTER.warn) {
          this.position.copy(this.target);
          this.setHidden(false);
          this.marker.visible = false;
          this.shotsLeft = SPECTER.burst;
          this.shotTimer = SPECTER.aimDelay;
          ctx.emitSparks(this.position, PALETTE.pessego, 10);
          this.setState('attack');
        }
        break;
      }
      case 'attack':
        this.velocity.set(0, 0, 0);
        this.shotTimer -= dt;
        if (this.shotTimer <= 0 && this.shotsLeft > 0) {
          this.shotsLeft--;
          this.shotTimer = SPECTER.burstGap;
          const from = tmpA.set(0, 0.5, -0.3).applyAxisAngle(UP, this.body.rotation.y).add(this.position);
          const dir = tmpB.copy(eye).sub(from).normalize();
          dir.x += (Math.random() - 0.5) * 0.04;
          dir.y += (Math.random() - 0.5) * 0.04;
          ctx.fireProjectile(from, dir.normalize(), SPECTER.projectileDamage);
        }
        if (this.shotsLeft === 0 && this.shotTimer <= 0) this.setState('recover');
        break;
      case 'recover':
        this.drift(dt, ctx, 0.5);
        if (this.stateTime >= SPECTER.recover) {
          this.blinkTimer = rand(SPECTER.blinkEvery[0], SPECTER.blinkEvery[1]);
          this.setState('chase');
        }
        break;
      default:
        if (this.state !== 'chase') this.setState('chase');
        this.drift(dt, ctx, 1);
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0 && this.pickTarget(ctx)) this.setState('windup');
        else if (this.blinkTimer <= 0) this.blinkTimer = 0.5;
    }

    this.animate(dt, ctx);
  }

  protected disposeMaterials(): void {
    this.hullMat.dispose();
    this.glowMat.dispose();
    this.markMat.dispose();
    this.bar.dispose();
  }

  /** Flutua a uma distância média do jogador, andando de lado. */
  private drift(dt: number, ctx: EnemyContext, mult: number): void {
    const eye = ctx.playerEye;
    const to = tmpA.copy(eye).sub(this.position);
    to.y = 0;
    const dist = to.length();
    to.divideScalar(Math.max(dist, 1e-4));
    const desired = tmpB.set(-to.z, 0, to.x).multiplyScalar(SPECTER.speed * 0.6 * Math.sin(this.time * 0.7));
    desired.addScaledVector(to, (dist - SPECTER.preferredRange) * 0.8);
    if (this.detourTime > 0) desired.copy(this.detourDir).multiplyScalar(SPECTER.speed);
    desired.clampLength(0, SPECTER.speed * mult);
    this.separate(desired, ctx.others, 1.5, 2, true);
    this.velocity.lerp(desired, 1 - Math.exp(-4 * dt));
    this.velocity.y = 0;
    this.position.addScaledVector(this.velocity, dt);
    this.resolveCollisions(ctx.boxes, SPECTER.radius);
    this.position.y = SPECTER.hover + Math.sin(this.time * 2) * 0.12;
    this.checkStuck(dt, desired.length(), tmpA.copy(desired).normalize());
  }

  /**
   * Escolhe o ponto atrás do jogador (ou dos lados, se atrás tiver parede).
   * Devolve false se não achar lugar livre; tenta de novo depois.
   */
  private pickTarget(ctx: EnemyContext): boolean {
    const eye = ctx.playerEye;
    const fwd = ctx.camera.getWorldDirection(tmpA);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const options = [Math.PI, Math.PI * 0.75, -Math.PI * 0.75, Math.PI / 2, -Math.PI / 2];
    for (const a of options) {
      const dir = tmpB.copy(fwd).applyAxisAngle(UP, a);
      const free = ctx.castRay(eye, dir, SPECTER.behind + 1);
      const d = Math.min(SPECTER.behind, free - 1);
      if (d < 2) continue;
      this.target.copy(eye).addScaledVector(dir, d);
      this.target.y = SPECTER.hover;
      if (ctx.boxes.some((b) => inflatedContains(b, this.target, SPECTER.radius))) continue;
      this.marker.position.set(this.target.x, 0.03, this.target.z);
      return true;
    }
    return false;
  }

  private setHidden(hidden: boolean): void {
    this.root.visible = !hidden;
    for (const h of this.hitboxes) {
      if (hidden) h.layers.set(HIDDEN_LAYER);
      else h.layers.set(0);
    }
  }

  private animate(dt: number, ctx: EnemyContext): void {
    const step = Math.floor(this.time * 12);
    const look = tmpA.copy(ctx.playerEye).sub(this.position);
    look.y = 0;
    this.faceYaw(this.body, look, dt, this.state === 'attack' ? 20 : 6);
    this.tails.forEach((t, i) => {
      t.rotation.x = Math.sin(step / 12 * 6 + i) * 0.35 + Math.min(0.6, this.velocity.length() * 0.12);
    });

    if (this.state === 'windup') {
      // Sumindo em degraus: o corpo afina e pisca.
      const p = Math.min(1, this.stateTime / SPECTER.fade);
      this.body.scale.set(Math.max(0.1, 1 - Math.floor(p * 4) / 4), 1 + p * 0.3, 1);
      this.glowMat.emissive.setHex(step % 2 ? PALETTE.creme : PALETTE.pessego);
      if (this.stateTime >= SPECTER.fade) {
        this.marker.visible = step % 2 === 0;
        const w = (this.stateTime - SPECTER.fade) / SPECTER.warn;
        this.marker.scale.setScalar(1.4 - w * 0.6);
      }
    } else {
      this.body.scale.set(1, 1, 1);
      this.glowMat.emissive.setHex(this.shielded ? PALETTE.turquesa : PALETTE.pessego);
      this.glowMat.emissiveIntensity = this.state === 'attack' ? 3 : 2.2;
    }
    const f = this.hitFlash / 0.09;
    this.hullMat.emissive.setRGB(f, f, f);
    this.hullMat.emissiveIntensity = 1.2;

    const frac = this.hp / this.maxHp;
    this.bar.update(ctx.camera, frac, frac > 0.35 ? COLORS.warning : COLORS.danger);
  }
}

function inflatedContains(b: THREE.Box3, p: THREE.Vector3, r: number): boolean {
  return p.x > b.min.x - r && p.x < b.max.x + r && p.y > b.min.y - r && p.y < b.max.y + r && p.z > b.min.z - r && p.z < b.max.z + r;
}

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}
