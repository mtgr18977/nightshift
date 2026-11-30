import * as THREE from 'three';
import { COLORS, EFFECTS } from '../combat/config';

/**
 * Efeitos temporários procedurais: faíscas, traçantes, clarões e explosões.
 * Tudo é geometria gerada em código e reaproveitada em pools de tamanho fixo,
 * então o número de objetos nunca cresce durante a partida.
 */

interface Spark {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
}

interface Timed {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  fromScale: number;
  toScale: number;
  baseOpacity: number;
}

const Z = new THREE.Vector3(0, 0, 1);
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const tmpC = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);

export class Effects {
  readonly group = new THREE.Group();

  private sparks: Spark[] = [];
  private sparkMesh: THREE.InstancedMesh;
  private sparkCursor = 0;

  private tracers: Timed[] = [];
  private flashes: Timed[] = [];
  private rings: Timed[] = [];

  /** Uma única luz reaproveitada; trocar o número de luzes recompila shaders. */
  private blastLight = new THREE.PointLight(COLORS.warning, 0, 9, 2);
  private blastLife = 0;

  private geos: THREE.BufferGeometry[] = [];

  constructor(scene: THREE.Scene) {
    this.group.name = 'effects';
    scene.add(this.group);

    // Faíscas: uma InstancedMesh com uma caixinha alongada por partícula.
    const sparkGeo = this.track(new THREE.BoxGeometry(0.025, 0.025, 0.14));
    const sparkMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, EFFECTS.maxSparks);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < EFFECTS.maxSparks; i++) {
      this.sparks.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, maxLife: 1, size: 1 });
      this.sparkMesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
      this.sparkMesh.setColorAt(i, tmpC.set(COLORS.light));
    }
    this.group.add(this.sparkMesh);

    // Traçantes: cilindro fino com o comprimento no eixo Z (escala = distância).
    const tracerGeo = this.track(new THREE.CylinderGeometry(0.012, 0.012, 1, 6, 1, true));
    tracerGeo.rotateX(Math.PI / 2);
    tracerGeo.translate(0, 0, 0.5);
    for (let i = 0; i < EFFECTS.maxTracers; i++) this.tracers.push(this.makeTimed(tracerGeo));

    // Clarões de impacto: octaedro aditivo que cresce e some.
    const flashGeo = this.track(new THREE.OctahedronGeometry(1, 0));
    for (let i = 0; i < EFFECTS.maxFlashes; i++) this.flashes.push(this.makeTimed(flashGeo));

    // Anéis de choque das explosões.
    const ringGeo = this.track(new THREE.TorusGeometry(1, 0.04, 6, 32));
    for (let i = 0; i < 6; i++) this.rings.push(this.makeTimed(ringGeo));

    this.group.add(this.blastLight);
  }

  /** Faíscas saindo de um ponto, espalhadas ao redor de uma normal. */
  sparksAt(point: THREE.Vector3, normal: THREE.Vector3, color: number, count = 10, speed = 6): void {
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this.sparkCursor];
      this.sparkMesh.setColorAt(this.sparkCursor, tmpC.set(color).lerp(WHITE, Math.random() * 0.35));
      this.sparkCursor = (this.sparkCursor + 1) % this.sparks.length;
      s.active = true;
      s.pos.copy(point);
      s.vel
        .set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1)
        .multiplyScalar(0.75)
        .add(normal)
        .normalize()
        .multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      s.maxLife = s.life = 0.18 + Math.random() * 0.3;
      s.size = 0.6 + Math.random() * 0.8;
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  /** Feixe do rifle, do cano até o ponto atingido. */
  tracer(from: THREE.Vector3, to: THREE.Vector3, color: number = COLORS.player): void {
    const t = this.take(this.tracers);
    const len = from.distanceTo(to);
    t.mesh.position.copy(from);
    t.mesh.lookAt(to);
    t.mesh.scale.set(1, 1, len);
    t.fromScale = 1.6;
    t.toScale = 0.2;
    this.start(t, color, 0.07, 0.9);
  }

  /** Clarão curto no ponto de impacto. */
  impactFlash(point: THREE.Vector3, color: number, size = 0.18): void {
    const f = this.take(this.flashes);
    f.mesh.position.copy(point);
    f.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    f.fromScale = size;
    f.toScale = size * 2.2;
    this.start(f, color, 0.1, 1);
  }

  /** Explosão de drone: núcleo brilhante, anel de choque, faíscas e luz. */
  explosion(point: THREE.Vector3, scale = 1): void {
    const core = this.take(this.flashes);
    core.mesh.position.copy(point);
    core.fromScale = 0.3 * scale;
    core.toScale = 1.6 * scale;
    this.start(core, COLORS.warning, 0.35, 1);

    const hot = this.take(this.flashes);
    hot.mesh.position.copy(point);
    hot.mesh.rotation.set(0.7, 0.3, 0);
    hot.fromScale = 0.2 * scale;
    hot.toScale = 0.9 * scale;
    this.start(hot, COLORS.light, 0.18, 1);

    const ring = this.take(this.rings);
    ring.mesh.position.copy(point);
    ring.mesh.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.6, 0, Math.random() * 3);
    ring.fromScale = 0.2 * scale;
    ring.toScale = 2.4 * scale;
    this.start(ring, COLORS.danger, 0.45, 0.9);

    this.sparksAt(point, tmpV.set(0, 0.6, 0), COLORS.warning, 40, 9);
    this.blastLight.position.copy(point);
    this.blastLife = 0.4;
  }

  update(dt: number): void {
    // Faíscas com gravidade e arrasto.
    let any = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      any = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        this.sparkMesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
        continue;
      }
      s.vel.y -= 14 * dt;
      s.vel.multiplyScalar(Math.exp(-2.5 * dt));
      s.pos.addScaledVector(s.vel, dt);
      const k = s.life / s.maxLife;
      const speed = s.vel.length();
      tmpQ.setFromUnitVectors(Z, speed > 1e-4 ? tmpV.copy(s.vel).divideScalar(speed) : Z);
      tmpS.set(k * s.size, k * s.size, Math.max(0.3, Math.min(2.5, speed * 0.25)) * s.size);
      this.sparkMesh.setMatrixAt(i, tmpM.compose(s.pos, tmpQ, tmpS));
    }
    if (any) this.sparkMesh.instanceMatrix.needsUpdate = true;

    this.updateTimed(this.tracers, dt);
    this.updateTimed(this.flashes, dt);
    this.updateTimed(this.rings, dt);

    if (this.blastLife > 0) {
      this.blastLife = Math.max(0, this.blastLife - dt);
      this.blastLight.intensity = (this.blastLife / 0.4) * 40;
    } else {
      this.blastLight.intensity = 0;
    }
  }

  /** Esconde todos os efeitos ativos (reinício de partida). */
  clear(): void {
    for (let i = 0; i < this.sparks.length; i++) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    for (const list of [this.tracers, this.flashes, this.rings]) {
      for (const t of list) {
        t.active = false;
        t.mesh.visible = false;
      }
    }
    this.blastLife = 0;
    this.blastLight.intensity = 0;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geos) g.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.sparkMesh.dispose();
    for (const list of [this.tracers, this.flashes, this.rings]) for (const t of list) t.mat.dispose();
  }

  // ---------------------------------------------------------------------------

  private track<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private makeTimed(geo: THREE.BufferGeometry): Timed {
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, mat, active: false, life: 0, maxLife: 1, fromScale: 1, toScale: 1, baseOpacity: 1 };
  }

  /** Pega o próximo livre ou, se todos estiverem ativos, o mais velho. */
  private take(list: Timed[]): Timed {
    let oldest = list[0];
    for (const t of list) {
      if (!t.active) return t;
      if (t.life < oldest.life) oldest = t;
    }
    return oldest;
  }

  private start(t: Timed, color: number, life: number, opacity: number): void {
    t.active = true;
    t.mesh.visible = true;
    t.mat.color.set(color);
    t.maxLife = t.life = life;
    t.baseOpacity = opacity;
    t.mat.opacity = opacity;
  }

  private updateTimed(list: Timed[], dt: number): void {
    for (const t of list) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.mesh.visible = false;
        continue;
      }
      const p = 1 - t.life / t.maxLife; // 0 → 1
      const s = t.fromScale + (t.toScale - t.fromScale) * (1 - (1 - p) * (1 - p));
      if (list === this.tracers) {
        t.mesh.scale.x = t.mesh.scale.y = s;
      } else {
        t.mesh.scale.setScalar(s);
      }
      t.mat.opacity = t.baseOpacity * (1 - p);
    }
  }
}
