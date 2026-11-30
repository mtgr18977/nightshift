import * as THREE from 'three';
import { COLORS, RIFLE, VIEWMODEL_LAYER } from '../combat/config';

/**
 * Rifle de energia hitscan. Guarda o estado da arma (munição, recarga, cadência)
 * e anima o modelo em primeira pessoa, feito só de primitivas presas à câmera.
 * O raycast e os efeitos de impacto ficam no Combat.
 */
export class EnergyRifle {
  ammo: number = RIFLE.magSize;
  reserve: number = RIFLE.reserveMax;
  readonly magSize = RIFLE.magSize;
  reloading = false;
  /** 0..1 durante a recarga, 0 fora dela. */
  reloadProgress = 0;

  readonly view = new THREE.Group();
  private model = new THREE.Group();
  private mag = new THREE.Group();
  private muzzle = new THREE.Object3D();
  private flash = new THREE.Group();
  private flashMat: THREE.MeshBasicMaterial;
  private flashLight = new THREE.PointLight(COLORS.cyan, 0, 6, 2);

  private coilMat: THREE.MeshStandardMaterial;
  private cellMat: THREE.MeshStandardMaterial;
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];

  private cooldown = 0;
  private reloadTime = 0;
  private recoil = 0;
  private flashTime = 0;
  private time = 0;
  private lastCamPos = new THREE.Vector3();
  private bob = 0;
  private moveAmount = 0;

  private static readonly REST = new THREE.Vector3(0.15, -0.15, -0.3);

  constructor(private camera: THREE.Camera) {
    // Metal pouco metálico: sem mapa de ambiente, metal puro fica preto.
    const metal = this.std({ color: 0x5a6478, metalness: 0.35, roughness: 0.45 });
    const dark = this.std({ color: 0x353a45, metalness: 0.2, roughness: 0.7 });
    const navy = this.std({ color: 0x24345a, metalness: 0.3, roughness: 0.5 });
    this.coilMat = this.std({ color: 0x0b2a30, emissive: COLORS.cyan, emissiveIntensity: 2, metalness: 0.2, roughness: 0.3 });
    this.cellMat = this.std({ color: 0x0b2a30, emissive: COLORS.cyan, emissiveIntensity: 1.6, roughness: 0.25 });

    const m = this.model;
    // Corpo (receiver) e cobertura superior.
    m.add(this.mesh(new THREE.BoxGeometry(0.07, 0.085, 0.36), metal, 0, 0, 0));
    m.add(this.mesh(new THREE.BoxGeometry(0.055, 0.025, 0.3), navy, 0, 0.055, -0.01));
    // Coronha.
    const stock = this.mesh(new THREE.BoxGeometry(0.05, 0.07, 0.16), dark, 0, -0.01, 0.24);
    m.add(stock);
    m.add(this.mesh(new THREE.BoxGeometry(0.055, 0.1, 0.03), dark, 0, -0.02, 0.32));
    // Empunhadura inclinada.
    const grip = this.mesh(new THREE.BoxGeometry(0.04, 0.11, 0.05), dark, 0, -0.09, 0.08);
    grip.rotation.x = 0.35;
    m.add(grip);
    // Cano com bobinas emissivas.
    const barrel = this.mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.3, 10), metal, 0, 0.005, -0.32);
    barrel.rotation.x = Math.PI / 2;
    m.add(barrel);
    const coilGeo = this.track(new THREE.TorusGeometry(0.028, 0.008, 6, 16));
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(coilGeo, this.coilMat);
      c.position.set(0, 0.005, -0.24 - i * 0.06);
      m.add(c);
    }
    // Bocal.
    const tip = this.mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.04, 8), navy, 0, 0.005, -0.48);
    tip.rotation.x = Math.PI / 2;
    m.add(tip);
    // Faixa lateral de energia e mira.
    m.add(this.mesh(new THREE.BoxGeometry(0.004, 0.018, 0.2), this.coilMat, 0.037, 0.01, -0.03));
    m.add(this.mesh(new THREE.BoxGeometry(0.03, 0.03, 0.06), navy, 0, 0.085, -0.02));
    m.add(this.mesh(new THREE.SphereGeometry(0.007, 8, 6), this.coilMat, 0, 0.085, -0.052));

    // Célula de energia (carregador) com janela emissiva.
    this.mag.add(this.mesh(new THREE.BoxGeometry(0.045, 0.1, 0.06), dark, 0, 0, 0));
    this.mag.add(this.mesh(new THREE.BoxGeometry(0.047, 0.065, 0.03), this.cellMat, 0, -0.005, 0));
    this.mag.position.set(0, -0.09, -0.08);
    m.add(this.mag);

    // Muzzle flash: estrela de losangos aditivos + luz no cano.
    this.muzzle.position.set(0, 0.005, -0.51);
    m.add(this.muzzle);
    this.flashMat = new THREE.MeshBasicMaterial({
      color: COLORS.cyan,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.mats.push(this.flashMat);
    const petal = this.track(new THREE.OctahedronGeometry(1, 0));
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(petal, this.flashMat);
      const a = (i / 4) * Math.PI;
      p.scale.set(0.012, 0.05, 0.012);
      p.rotation.z = a;
      this.flash.add(p);
    }
    const cone = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.03, 0.14, 8, 1, true)), this.flashMat);
    cone.rotation.x = -Math.PI / 2;
    cone.position.z = -0.06;
    this.flash.add(cone);
    this.flash.visible = false;
    this.muzzle.add(this.flash);
    this.muzzle.add(this.flashLight);

    this.model.scale.setScalar(0.62);
    this.view.add(this.model);
    this.view.position.copy(EnergyRifle.REST);
    this.view.name = 'energy-rifle';
    // A arma vive num layer próprio. O Game desenha o cenário, limpa a
    // profundidade e desenha este layer por cima, então a arma nunca atravessa
    // paredes. Ela tem luzes próprias (também nesse layer), para ter a mesma
    // leitura em qualquer canto da arena.
    const hemi = new THREE.HemisphereLight(0x9fb8e0, 0x1a1d24, 1.6);
    const key = new THREE.DirectionalLight(0xdfe8ff, 1.8);
    key.position.set(0.6, 1, 0.4);
    key.target.position.set(0, 0, -1);
    this.view.add(hemi, key, key.target);
    this.view.traverse((o) => {
      o.frustumCulled = false;
      o.layers.set(VIEWMODEL_LAYER);
    });
    // O clarão do cano ilumina o cenário e a própria arma.
    this.flashLight.layers.set(0);
    this.flashLight.layers.enable(VIEWMODEL_LAYER);
    camera.add(this.view);
    camera.getWorldPosition(this.lastCamPos);
  }

  get canFire(): boolean {
    return !this.reloading && this.cooldown <= 0 && this.ammo > 0;
  }

  /** Avança cadência, recarga e animações. Devolve true se um tiro saiu neste frame. */
  update(dt: number, wantFire: boolean, wantReload: boolean): boolean {
    this.time += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);

    // Reserva de energia recarrega devagar.
    if (this.reserve < RIFLE.reserveMax) {
      this.reserve = Math.min(RIFLE.reserveMax, this.reserve + RIFLE.reserveRechargePerSec * dt);
    }

    if (this.reloading) {
      this.reloadTime += dt;
      this.reloadProgress = Math.min(1, this.reloadTime / RIFLE.reloadTime);
      if (this.reloadTime >= RIFLE.reloadTime) this.finishReload();
    }

    if (wantReload) this.startReload();

    let fired = false;
    if (wantFire && !this.reloading && this.cooldown <= 0) {
      if (this.ammo > 0) {
        this.ammo--;
        this.cooldown = 1 / RIFLE.fireRate;
        this.recoil = 1;
        this.flashTime = 0.05;
        this.flash.rotation.z = Math.random() * Math.PI;
        this.flash.scale.setScalar(0.8 + Math.random() * 0.5);
        fired = true;
        if (this.ammo === 0) this.startReload();
      } else {
        this.startReload();
      }
    }

    this.animate(dt);
    return fired;
  }

  /** Começa a recarga se fizer sentido. Não reinicia uma recarga em andamento. */
  startReload(): boolean {
    if (this.reloading || this.ammo >= this.magSize || Math.floor(this.reserve) <= 0) return false;
    this.reloading = true;
    this.reloadTime = 0;
    this.reloadProgress = 0;
    this.onReloadStart?.();
    return true;
  }

  onReloadStart?: () => void;
  onReloadEnd?: () => void;

  /** Soma munição à reserva (por exemplo, ao fim de uma onda). */
  addAmmo(n: number): void {
    this.reserve = Math.min(RIFLE.reserveMax, this.reserve + n);
  }

  muzzleWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    return this.muzzle.getWorldPosition(target);
  }

  reset(): void {
    this.ammo = this.magSize;
    this.reserve = RIFLE.reserveMax;
    this.reloading = false;
    this.reloadProgress = 0;
    this.cooldown = 0;
    this.recoil = 0;
    this.flashTime = 0;
    this.flash.visible = false;
    this.flashLight.intensity = 0;
    this.mag.position.set(0, -0.09, -0.08);
  }

  dispose(): void {
    this.view.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }

  // ---------------------------------------------------------------------------

  private finishReload(): void {
    const take = Math.min(this.magSize - this.ammo, Math.floor(this.reserve));
    this.ammo += take;
    this.reserve -= take;
    this.reloading = false;
    this.reloadProgress = 0;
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

    this.recoil = Math.max(0, this.recoil - dt * 9);
    const r = this.recoil * this.recoil;

    // Recarga: abaixa e inclina, célula cai e volta, arma sobe.
    let lower = 0;
    let tilt = 0;
    const magPos = new THREE.Vector3(0, -0.09, -0.08);
    if (this.reloading) {
      const p = this.reloadProgress;
      const env = p < 0.2 ? p / 0.2 : p > 0.8 ? (1 - p) / 0.2 : 1;
      const ease = env * env * (3 - 2 * env);
      lower = 0.06 * ease;
      tilt = 0.55 * ease;
      if (p > 0.2 && p < 0.75) {
        const q = (p - 0.2) / 0.55; // 0..1
        const out = q < 0.5 ? q / 0.5 : (1 - q) / 0.5;
        magPos.y -= 0.18 * out;
        magPos.z += 0.03 * out;
      }
    }
    this.mag.position.copy(magPos);

    const idle = Math.sin(this.time * 1.6) * 0.004;
    const bobX = Math.sin(this.bob) * 0.012 * this.moveAmount;
    const bobY = Math.abs(Math.cos(this.bob)) * 0.012 * this.moveAmount;

    this.view.position.set(
      EnergyRifle.REST.x + bobX,
      EnergyRifle.REST.y + idle - bobY - lower,
      EnergyRifle.REST.z + r * 0.04,
    );
    this.view.rotation.set(r * 0.09 + tilt * 0.4, 0, tilt);

    // Muzzle flash.
    this.flashTime = Math.max(0, this.flashTime - dt);
    this.flash.visible = this.flashTime > 0;
    this.flashMat.opacity = this.flashTime / 0.05;
    this.flashLight.intensity = this.flash.visible ? 6 : 0;

    // A cor da célula mostra a munição: ciano → âmbar → vermelho.
    const frac = this.ammo / this.magSize;
    const cell = frac > 0.35 ? COLORS.cyan : frac > 0.12 ? COLORS.amber : COLORS.red;
    this.cellMat.emissive.setHex(cell);
    this.cellMat.emissiveIntensity = this.reloading ? 0.4 + 1.2 * this.reloadProgress : 1.6;
    this.coilMat.emissiveIntensity = 1.4 + r * 3;
  }

  private std(params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial(params);
    this.mats.push(m);
    return m;
  }

  private track<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(this.track(geo), mat);
    mesh.position.set(x, y, z);
    return mesh;
  }
}
