import * as THREE from 'three';
import { VIEWMODEL_LAYER } from '../combat/config';
import { toon, type ToonParams } from '../render/materials';
import { PALETTE } from '../render/palette';
import { CONFIG } from '../config';
import { makeBevelTexture } from '../world/textures';
import { SETTINGS } from '../settings/settings';

/** Cor da caneca: o corpo das armas vira coral e creme (o brilho não muda). */
const MUG_SKIN: Record<number, number> = {
  [PALETTE.lilas]: PALETTE.creme,
  [PALETTE.lavanda]: PALETTE.creme,
  [PALETTE.pessego]: PALETTE.creme,
  [PALETTE.ameixa]: PALETTE.coral,
  [PALETTE.vinho]: PALETTE.coral,
  [PALETTE.violeta]: PALETTE.coral,
  [PALETTE.berinjela]: PALETTE.vinho,
};

function skinColor(hex: number): number {
  return SETTINGS.weaponSkin === 'caneca' ? (MUG_SKIN[hex] ?? hex) : hex;
}

/** Estado do gatilho neste quadro. */
export interface Trigger {
  held: boolean;
  /** Desceu neste quadro. */
  pressed: boolean;
  /** Subiu neste quadro. */
  released: boolean;
}

/** Raio instantâneo (um ou vários, como as bolinhas do espalhador). */
export interface HitscanShot {
  kind: 'hitscan';
  pellets: number;
  /** Dispersão máxima (rad) de cada raio. */
  spread: number;
  damage: number;
  range: number;
  /** Quantos inimigos o raio atravessa (1 = para no primeiro). */
  pierce: number;
  /** Queda do dano pela distância: cheio até start, falloffMin no end. */
  falloff?: { start: number; end: number; min: number };
  color: number;
  /** Feixe grosso e mais demorado (lança-arco). */
  beam?: boolean;
}

/** Projétil em arco que explode (morteiro). */
export interface GrenadeShot {
  kind: 'grenade';
  speed: number;
}

export type FireRequest = HitscanShot | GrenadeShot;

export interface WeaponStats {
  magSize: number;
  reserveMax: number;
  reserveRechargePerSec: number;
  fireRate: number;
  /** Recarga inteira (s). Ignorado se shellTime for dado. */
  reloadTime: number;
  /** Recarga cartucho a cartucho (s por cartucho). */
  shellTime?: number;
}

/**
 * Base das armas em primeira pessoa: munição, reserva que recarrega sozinha,
 * cadência, recarga, animação (balanço, coice, recarga, troca) e clarão do cano.
 * Cada arma monta o próprio modelo com primitivas e decide o que o tiro faz.
 */
export abstract class Weapon {
  abstract readonly id: string;
  /** Nome no HUD (maiúsculas, fonte pixel, no idioma atual). */
  abstract get label(): string;

  ammo: number;
  reserve: number;
  readonly magSize: number;
  reloading = false;
  /** 0..1 durante a recarga (ou do cartucho atual, na recarga por cartucho). */
  reloadProgress = 0;
  /** 0..1 carga do tiro, para armas que carregam. 0 nas outras. */
  charge = 0;

  readonly view = new THREE.Group();
  protected model = new THREE.Group();
  protected muzzle = new THREE.Object3D();
  protected flash = new THREE.Group();
  protected flashMat: THREE.MeshBasicMaterial;
  protected flashLight: THREE.PointLight;

  protected cooldown = 0;
  protected reloadTime = 0;
  protected recoil = 0;
  /** Força do coice desta arma (0..1+). */
  protected kick = 1;
  protected flashTime = 0;
  protected time = 0;
  /** 0 = guardada (abaixo da tela), 1 = em mãos. */
  draw = 0;

  private mats: THREE.Material[] = [];
  private textures: THREE.Texture[] = [];
  /** Peças pintadas que trocam de cor com a opção "Cor das armas". */
  private skinned: { m: THREE.MeshToonMaterial; base: number; seed: number; bevel: boolean }[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private lastCamPos = new THREE.Vector3();
  private bob = 0;
  private swayClock = 0;
  private readonly sway = new THREE.Vector2();
  private moveAmount = 0;

  onReloadStart?: () => void;
  onReloadEnd?: () => void;

  protected constructor(
    protected camera: THREE.Camera,
    protected stats: WeaponStats,
    flashColor: number,
    protected rest = new THREE.Vector3(0.15, -0.15, -0.3),
  ) {
    this.ammo = stats.magSize;
    this.reserve = stats.reserveMax;
    this.magSize = stats.magSize;
    this.flashMat = new THREE.MeshBasicMaterial({
      color: flashColor,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.mats.push(this.flashMat);
    this.flashLight = new THREE.PointLight(flashColor, 0, 6, 2);
  }

  get canFire(): boolean {
    return this.cooldown <= 0 && this.ammo > 0 && (!this.reloading || !!this.stats.shellTime);
  }

  /** Avança cadência, recarga e animações. Devolve o tiro que saiu neste quadro, se saiu. */
  update(dt: number, trigger: Trigger, wantReload: boolean, ready: boolean): FireRequest | null {
    this.time += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.tickReserve(dt);

    if (this.reloading) this.tickReload(dt);
    if (wantReload && ready) this.startReload();

    let shot: FireRequest | null = null;
    if (ready) shot = this.handleTrigger(dt, trigger);
    else this.charge = 0;

    this.animate(dt);
    return shot;
  }

  /** Enquanto guardada: só a reserva recarrega. */
  tickReserve(dt: number): void {
    if (this.reserve < this.stats.reserveMax) {
      this.reserve = Math.min(this.stats.reserveMax, this.reserve + this.stats.reserveRechargePerSec * dt);
    }
  }

  /** Começa a recarga se fizer sentido. Não reinicia uma recarga em andamento. */
  startReload(): boolean {
    if (this.reloading || this.ammo >= this.magSize || Math.floor(this.reserve) <= 0) return false;
    this.reloading = true;
    this.reloadTime = 0;
    this.reloadProgress = 0;
    this.charge = 0;
    this.onReloadStart?.();
    return true;
  }

  /** Cancela a recarga (ao trocar de arma). Munição já colocada fica. */
  cancelReload(): void {
    this.reloading = false;
    this.reloadTime = 0;
    this.reloadProgress = 0;
    this.charge = 0;
  }

  /** Soma munição à reserva (por exemplo, ao fim de uma onda). */
  addAmmo(n: number): void {
    this.reserve = Math.min(this.stats.reserveMax, this.reserve + n);
  }

  /** Fração da reserva máxima, para reabastecer todas as armas por igual. */
  refill(fraction: number): void {
    this.addAmmo(Math.ceil(this.stats.reserveMax * fraction));
  }

  muzzleWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    return this.muzzle.getWorldPosition(target);
  }

  reset(): void {
    this.ammo = this.magSize;
    this.reserve = this.stats.reserveMax;
    this.cancelReload();
    this.cooldown = 0;
    this.recoil = 0;
    this.flashTime = 0;
    this.flash.visible = false;
    this.flashLight.intensity = 0;
  }

  dispose(): void {
    this.view.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const t of this.textures) t.dispose();
  }

  // ---------------------------------------------------------------------------
  // Para as subclasses

  /** Decide o tiro a partir do gatilho. O padrão é automático/semiautomático por cadência. */
  protected handleTrigger(_dt: number, trigger: Trigger): FireRequest | null {
    if (!trigger.held) return null;
    if (this.ammo <= 0) {
      if (trigger.pressed || !this.reloading) this.startReload();
      return null;
    }
    if (!this.canFire) return null;
    return this.fire();
  }

  /** Gasta a munição, aplica coice/clarão e devolve o tiro. */
  protected fire(): FireRequest {
    if (this.reloading && this.stats.shellTime) this.cancelReload();
    this.ammo--;
    this.cooldown = 1 / this.stats.fireRate;
    this.recoil = this.kick;
    this.flashTime = 0.05;
    this.flash.rotation.z = Math.random() * Math.PI;
    this.flash.scale.setScalar(0.8 + Math.random() * 0.5);
    const shot = this.shot();
    if (this.ammo === 0) this.startReload();
    return shot;
  }

  /** O tiro desta arma. */
  protected abstract shot(): FireRequest;

  /** Animação própria (peças que mexem, brilho). Chamada no fim de animate(). */
  protected abstract animateParts(dt: number): void;

  /** Monta luzes da arma, põe tudo no layer da arma e prende na câmera. Chamar no fim do construtor. */
  protected finish(name: string, scale: number): void {
    this.model.scale.setScalar(scale);
    this.view.add(this.model);
    this.view.position.copy(this.rest);
    this.view.name = name;
    // A arma vive num layer próprio (ver PixelPipeline) com luzes próprias,
    // para ter a mesma leitura em qualquer canto da arena.
    const hemi = new THREE.HemisphereLight(PALETTE.lavanda, PALETTE.berinjela, CONFIG.render.weaponBevel ? 1.3 : 1.6);
    const key = new THREE.DirectionalLight(PALETTE.creme, CONFIG.render.weaponBevel ? 2.2 : 1.8);
    key.position.set(0.6, 1, 0.4);
    key.target.position.set(0, 0, -1);
    this.view.add(hemi, key, key.target);
    this.flash.visible = false;
    this.muzzle.add(this.flash);
    this.muzzle.add(this.flashLight);
    this.view.traverse((o) => {
      o.frustumCulled = false;
      o.layers.set(VIEWMODEL_LAYER);
    });
    // O clarão do cano ilumina o cenário e a própria arma.
    this.flashLight.layers.set(0);
    this.flashLight.layers.enable(VIEWMODEL_LAYER);
    this.view.visible = false;
    this.camera.add(this.view);
    this.camera.getWorldPosition(this.lastCamPos);
  }

  /** Estrela de losangos aditivos + cone, na cor do clarão. */
  protected buildFlash(size = 1): void {
    const petal = this.track(new THREE.OctahedronGeometry(1, 0));
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(petal, this.flashMat);
      p.scale.set(0.012 * size, 0.05 * size, 0.012 * size);
      p.rotation.z = (i / 4) * Math.PI;
      this.flash.add(p);
    }
    const cone = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.03 * size, 0.14 * size, 8, 1, true)), this.flashMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.z = -0.06 * size;
    this.flash.add(cone);
  }

  /** Quanto abaixar/inclinar durante a recarga (0..1, suavizado). */
  protected reloadPose(): number {
    if (!this.reloading) return 0;
    if (this.stats.shellTime) return 1;
    const p = this.reloadProgress;
    const env = p < 0.2 ? p / 0.2 : p > 0.8 ? (1 - p) / 0.2 : 1;
    return env * env * (3 - 2 * env);
  }

  protected mat(params: ToonParams): THREE.MeshToonMaterial {
    const plain = !params.map && !params.emissive && params.color !== undefined;
    const base = plain ? new THREE.Color(params.color).getHex() : 0;
    const seed = this.mats.length + 3;
    const bevel = plain && CONFIG.render.weaponBevel;
    if (plain) params = { ...params, color: skinColor(base) };
    // Peças sem brilho próprio ganham a textura de bisel (relevo de 1 pixel).
    if (bevel) {
      const t = makeBevelTexture(skinColor(base), seed);
      this.textures.push(t);
      params = { ...params, map: t };
    }
    const m = toon(params);
    this.mats.push(m);
    if (plain) this.skinned.push({ m, base, seed, bevel });
    return m;
  }

  /** Repinta o corpo da arma com a cor escolhida nos ajustes. */
  applySkin(): void {
    for (const p of this.skinned) {
      const c = skinColor(p.base);
      p.m.color.setHex(c);
      if (p.bevel) {
        const old = p.m.map;
        const t = makeBevelTexture(c, p.seed);
        this.textures.push(t);
        p.m.map = t;
        if (old) {
          old.dispose();
          this.textures = this.textures.filter((x) => x !== old);
        }
        p.m.needsUpdate = true;
      }
    }
  }

  protected basic(params: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ toneMapped: false, ...params });
    this.mats.push(m);
    return m;
  }

  protected track<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  protected mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.model): THREE.Mesh {
    const mesh = new THREE.Mesh(this.track(geo), mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------------------

  private tickReload(dt: number): void {
    this.reloadTime += dt;
    const shell = this.stats.shellTime;
    if (shell) {
      // Um cartucho por vez, até encher ou acabar a reserva.
      this.reloadProgress = Math.min(1, this.reloadTime / shell);
      if (this.reloadTime >= shell) {
        this.reloadTime -= shell;
        if (Math.floor(this.reserve) > 0) {
          this.ammo++;
          this.reserve -= 1;
        }
        if (this.ammo >= this.magSize || Math.floor(this.reserve) <= 0) this.endReload();
      }
      return;
    }
    this.reloadProgress = Math.min(1, this.reloadTime / this.stats.reloadTime);
    if (this.reloadTime >= this.stats.reloadTime) {
      const take = Math.min(this.magSize - this.ammo, Math.floor(this.reserve));
      this.ammo += take;
      this.reserve -= take;
      this.endReload();
    }
  }

  private endReload(): void {
    this.reloading = false;
    this.reloadProgress = 0;
    this.reloadTime = 0;
    this.onReloadEnd?.();
  }

  private animate(dt: number): void {
    // Balanço ao andar, estimado pelo deslocamento da câmera.
    const camPos = this.camera.getWorldPosition(new THREE.Vector3());
    const dx = camPos.x - this.lastCamPos.x;
    const dz = camPos.z - this.lastCamPos.z;
    this.lastCamPos.copy(camPos);
    const speed = dt > 0 ? Math.min(10, Math.hypot(dx, dz) / dt) : 0;
    this.moveAmount += (Math.min(1, speed / 5) - this.moveAmount) * Math.min(1, dt * 8);
    this.bob += dt * (4 + speed * 1.4);

    this.recoil = Math.max(0, this.recoil - dt * 7);
    const r = Math.min(1.5, this.recoil) ** 2;

    const pose = this.reloadPose();
    const lower = 0.06 * pose;
    const tilt = 0.55 * pose;

    // Troca de arma: some por baixo da tela, girando um pouco.
    const hidden = 1 - this.draw * this.draw * (3 - 2 * this.draw);

    // Balanço em degraus (CONFIG.render.swayFps quadros/s), como sprite de arma.
    // Recuo e troca de arma continuam suaves, para o tiro responder na hora.
    const swayFps = CONFIG.render.swayFps;
    this.swayClock += dt;
    if (swayFps <= 0 || this.swayClock >= 1 / swayFps) {
      this.swayClock = swayFps > 0 ? this.swayClock % (1 / swayFps) : 0;
      this.sway.set(
        Math.sin(this.bob) * 0.012 * this.moveAmount,
        Math.sin(this.time * 1.6) * 0.004 - Math.abs(Math.cos(this.bob)) * 0.012 * this.moveAmount,
      );
    }
    const bobX = this.sway.x;
    const idle = this.sway.y;
    const bobY = 0;

    this.view.position.set(
      this.rest.x + bobX,
      this.rest.y + idle - bobY - lower - hidden * 0.32,
      this.rest.z + r * 0.04,
    );
    this.view.rotation.set(r * 0.09 + tilt * 0.4 - hidden * 0.6, 0, tilt);

    this.flashTime = Math.max(0, this.flashTime - dt);
    this.flash.visible = this.flashTime > 0;
    this.flashMat.opacity = this.flashTime / 0.05;
    this.flashLight.intensity = this.flash.visible ? 6 : 0;

    this.animateParts(dt);
  }
}
