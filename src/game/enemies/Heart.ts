import * as THREE from 'three';
import { COLORS, HEART } from '../combat/config';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import { Enemy, type EnemyContext } from './Enemy';
import { HealthBar } from './HealthBar';
import { sharedGeo } from './shared';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

/**
 * Coração da estação (chefe da Fase 5). Fica parado no centro, flutuando.
 * Ciclo: casca fechada (4 s, quase imune, dispara anéis de projéteis) e casca
 * aberta (3 s, núcleo exposto, leva dano ×1,5 e não dispara). A cada terço de
 * vida perdido fica mais agressivo; o Match derruba os anéis do chão.
 */
export class Heart extends Enemy {
  readonly kind = 'heart' as const;
  readonly deathScale = 3.2;
  readonly debrisColors = [PALETTE.coral, PALETTE.magenta, PALETTE.creme] as const;

  private readonly body = new THREE.Group();
  private readonly plates: THREE.Mesh[] = [];
  private readonly shellMat: THREE.MeshToonMaterial;
  private readonly coreMat: THREE.MeshToonMaterial;
  private readonly core: THREE.Mesh;
  private readonly shellHit: THREE.Mesh;
  private readonly bar: HealthBar;
  private open = 0; // 0 fechado … 1 aberto (animação)
  private cycle = 0;
  private ringTimer = 2;
  private burstTimer = 3;
  private burstLeft = 0;
  private burstGap = 0;
  private spin = 0;

  constructor(scene: THREE.Scene, position: THREE.Vector3, hpMultiplier = 1) {
    super(scene, position, HEART.maxHp * hpMultiplier);
    this.position.y = HEART.hover;

    const coreGeo = sharedGeo('heart.core', () => new THREE.IcosahedronGeometry(1.1, 0));
    const plateGeo = sharedGeo('heart.plate', () => new THREE.BoxGeometry(1.5, 1.5, 0.35));
    const hitShell = sharedGeo('heart.hitShell', () => new THREE.SphereGeometry(1.95, 10, 8));
    const hitCore = sharedGeo('heart.hitCore', () => new THREE.SphereGeometry(1.2, 10, 8));

    this.shellMat = toon({ color: PALETTE.ameixa });
    this.coreMat = toon({ color: PALETTE.noite, emissive: PALETTE.magenta, emissiveIntensity: 2 });
    this.core = new THREE.Mesh(coreGeo, this.coreMat);
    this.body.add(this.core);
    // Seis placas em volta (±x, ±y, ±z), viradas para fora.
    const dirs = [
      [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    ] as const;
    for (const [x, y, z] of dirs) {
      const p = new THREE.Mesh(plateGeo, this.shellMat);
      p.userData.dir = new THREE.Vector3(x, y, z);
      p.lookAt(x, y, z);
      p.position.set(x, y, z).multiplyScalar(1.45);
      this.body.add(p);
      this.plates.push(p);
    }
    this.root.add(this.body);

    this.addHitbox(hitCore, HEART.coreZone);
    this.shellHit = this.addHitbox(hitShell, HEART.shellZone);

    this.bar = new HealthBar(this.root, 2.8, 3);
    this.bar.show();
  }

  /** Fase do chefe pela vida: 1 (cheio) … 3 (último terço). */
  get phase(): 1 | 2 | 3 {
    const f = this.hp / this.maxHp;
    return f > 2 / 3 ? 1 : f > 1 / 3 ? 2 : 3;
  }

  get isOpen(): boolean {
    return this.open > 0.5;
  }

  protected tick(dt: number, ctx: EnemyContext): void {
    const ph = this.phase;
    this.cycle += dt;
    const period = HEART.closedTime + HEART.openTime;
    if (this.cycle >= period) this.cycle -= period;
    const wantOpen = this.cycle >= HEART.closedTime;
    this.open = THREE.MathUtils.clamp(this.open + (wantOpen ? dt : -dt) * 3, 0, 1);
    // Casca aberta: a esfera de blindagem some (encolhe) e o núcleo fica exposto.
    this.shellHit.scale.setScalar(this.open > 0.5 ? 0.01 : 1);

    this.position.y = HEART.hover + Math.round(Math.sin(this.time * 1.2) * 3) * 0.08;
    this.spin += dt * (0.4 + ph * 0.25);
    this.body.rotation.y = this.spin;

    if (!wantOpen) {
      this.ringTimer -= dt;
      if (this.ringTimer <= 0) {
        this.ringTimer = HEART.ringEvery[ph - 1];
        this.fireRing(ctx, HEART.ringCount[ph - 1]);
      }
    }
    if (ph >= 2) {
      this.burstTimer -= dt;
      if (this.burstTimer <= 0 && this.burstLeft === 0) {
        this.burstTimer = HEART.burstEvery * (ph === 3 ? 0.7 : 1);
        this.burstLeft = HEART.burst;
        this.burstGap = 0;
      }
      if (this.burstLeft > 0) {
        this.burstGap -= dt;
        if (this.burstGap <= 0) {
          this.burstGap = 0.18;
          this.burstLeft--;
          tmpA.copy(ctx.playerEye);
          tmpA.y -= 0.5;
          tmpB.copy(tmpA).sub(this.position).normalize();
          ctx.fireProjectile(tmpA.copy(this.position).addScaledVector(tmpB, 2), tmpB, HEART.projectileDamage);
        }
      }
    }
    this.animate(dt, ctx);
  }

  /** Anel horizontal de projéteis, inclinado para chegar na altura do peito do jogador. */
  private fireRing(ctx: EnemyContext, n: number): void {
    const dx = ctx.playerEye.x - this.position.x;
    const dz = ctx.playerEye.z - this.position.z;
    const dist = Math.max(4, Math.hypot(dx, dz));
    const dy = (ctx.playerEye.y - 0.6 - this.position.y) / dist;
    const offset = this.spin;
    for (let i = 0; i < n; i++) {
      const a = offset + (i / n) * Math.PI * 2;
      tmpB.set(Math.cos(a), dy, Math.sin(a)).normalize();
      tmpA.copy(this.position).addScaledVector(tmpB, 2.1);
      ctx.fireProjectile(tmpA, tmpB, HEART.projectileDamage);
    }
  }

  private animate(_dt: number, ctx: EnemyContext): void {
    // Placas se afastam do núcleo quando abre (em degraus de 1/4).
    const o = Math.round(this.open * 4) / 4;
    for (const p of this.plates) {
      const d = p.userData.dir as THREE.Vector3;
      p.position.copy(d).multiplyScalar(1.45 + o * 1.1);
    }
    const f = this.hitFlash / 0.09;
    this.shellMat.emissive.setRGB(f, f, f);
    this.shellMat.emissiveIntensity = 1.2;
    // Núcleo: magenta fechado, creme piscando quando exposto.
    const exposed = this.open > 0.5;
    this.coreMat.emissive.setHex(exposed ? (Math.floor(this.time * 6) % 2 ? PALETTE.creme : PALETTE.coral) : PALETTE.magenta);
    this.coreMat.emissiveIntensity = exposed ? 2.6 : 1.6;
    this.core.scale.setScalar(exposed ? 1.1 : 1);
    const frac = this.hp / this.maxHp;
    this.bar.update(ctx.camera, frac, frac > 0.35 ? COLORS.warning : COLORS.danger);
  }

  protected disposeMaterials(): void {
    this.shellMat.dispose();
    this.coreMat.dispose();
    this.bar.dispose();
  }
}
