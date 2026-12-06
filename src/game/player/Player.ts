import * as THREE from 'three';
import { CONFIG } from '../config';
import type { InputManager } from '../input/InputManager';
import { PACE } from '../pace';
import { SETTINGS } from '../settings/settings';
import { sfx } from '../audio/Sound';
import { B, pad, shapeStick } from '../input/Gamepad';
import { aimAssist, type AimTarget } from '../input/aimAssist';

/** Metros entre dois sons de passo. */
const STEP_LENGTH = 2.3;
/**
 * Maior deslocamento (m) por sub-passo de colisão. Menor que a parede mais
 * fina das arenas (0,15 m) e que a folga de pouso (0,3 m): assim o jogador não
 * atravessa paredes nem cai através de plataformas quando o quadro demora.
 */
const MAX_SUBSTEP = 0.1;
/** Teto de sub-passos por quadro (17,5 m/s a 20 FPS pede 9). */
const MAX_SUBSTEPS = 16;

const P = CONFIG.player;

/**
 * Jogador em primeira pessoa.
 *
 * `position` é a POSIÇÃO DOS OLHOS e é o mesmo objeto que `camera.position`:
 * mover um move o outro. Os pés ficam em `position.y - eyeHeight`.
 *
 * Colisão: cilindro vertical (raio P.radius) contra as Box3 da arena,
 * resolvida eixo a eixo (X, Z e depois Y), o que permite deslizar nas paredes
 * e subir em caixas com pulo. O movimento do quadro é dividido em sub-passos
 * de no máximo MAX_SUBSTEP metros, para o resultado não depender do FPS.
 */
export class Player {
  readonly camera: THREE.PerspectiveCamera;
  readonly position: THREE.Vector3;
  readonly velocity = new THREE.Vector3();

  maxHealth: number = P.maxHealth;
  health: number = P.maxHealth;
  dead = false;
  onGround = true;
  /** Distância andada desde o último passo (m). */
  private stepDistance = 0;
  isSprinting = false;
  /** Tempo (s) desde o último dano: útil para HUD/vinheta. */
  timeSinceDamage = Infinity;

  yaw = 0;
  private pitch = 0;
  private readonly colliders: THREE.Box3[];
  private arenaHalf: number;
  /** Multiplicador do dano recebido (dificuldade). */
  damageTakenMult = 1;
  /** Ritmo Rápido: embalo dos pulos encadeados (1 = nenhum). */
  hopBoost = 1;
  /** Poça do Faxineiro: o Combat baixa isto enquanto o jogador pisa numa. */
  slowMult = 1;
  /** Tempo (s) no chão desde o último pouso; pular logo depois mantém o embalo. */
  private groundTime = 0;
  private readonly damageListeners = new Set<(amount: number) => void>();
  /** Alvos da assistência de mira (quem tem a lista de inimigos preenche). */
  aimTargets: () => readonly AimTarget[] = () => [];
  /** Perto de algo para usar (válvula): o botão de recarregar do controle segura para usar. */
  nearUse = false;
  /** Corrida ligada pelo clique do analógico (vale até parar de andar para a frente). */
  private sprintLatched = false;
  /** Tempo com o analógico direito no fim do curso (giro rápido). */
  private turnHeld = 0;

  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpWish = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(camera: THREE.PerspectiveCamera, colliders: THREE.Box3[], arenaHalf: number) {
    this.camera = camera;
    this.position = camera.position;
    this.colliders = colliders;
    this.arenaHalf = arenaHalf;
  }

  get feetY(): number {
    return this.position.y - P.eyeHeight;
  }

  /** Direção (unitária) para onde a câmera olha. */
  getAimDirection(out = new THREE.Vector3()): THREE.Vector3 {
    return this.camera.getWorldDirection(out);
  }

  spawn(point: THREE.Vector3, yaw: number): void {
    this.position.copy(point);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.nearUse = false;
    this.sprintLatched = false;
    this.health = this.maxHealth;
    this.dead = false;
    this.onGround = true;
    this.timeSinceDamage = Infinity;
    this.hopBoost = 1;
    this.slowMult = 1;
    this.groundTime = 0;
    this.applyRotation();
  }

  /** Limite das paredes externas (muda com a fase). */
  setArenaHalf(half: number): void {
    this.arenaHalf = half;
  }

  takeDamage(amount: number): void {
    // NaN deixaria a vida em NaN, que nunca chega a 0 (jogador imortal).
    if (this.dead || !Number.isFinite(amount) || amount <= 0) return;
    amount *= this.damageTakenMult;
    this.health = Math.max(0, this.health - amount);
    this.timeSinceDamage = 0;
    if (this.health === 0) this.dead = true;
    for (const cb of this.damageListeners) cb(amount);
  }

  heal(amount: number): void {
    if (this.dead || !Number.isFinite(amount) || amount <= 0) return;
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  onDamage(cb: (amount: number) => void): () => void {
    this.damageListeners.add(cb);
    return () => this.damageListeners.delete(cb);
  }

  update(dt: number, input: InputManager): void {
    // dt inválido zeraria a integração; acima do teto do loop, os 16 sub-passos
    // de 0,1 m não cobririam o quadro e uma parede fina poderia ser atravessada.
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, CONFIG.loop.maxDelta);
    this.timeSinceDamage += dt;
    if (this.dead) return;

    // --- olhar
    const { dx, dy } = input.consumeMouseDelta();
    const sens = P.mouseSensitivity * SETTINGS.sensitivity;
    this.yaw -= dx * sens;
    this.pitch -= dy * sens * (SETTINGS.invertY ? -1 : 1);
    // Controle: analógico direito olha, com giro rápido no fim do curso e
    // assistência de mira.
    const move = shapeStick(pad.left.x, pad.left.y, 0.16, 1);
    if (pad.connected) {
      const look = shapeStick(pad.right.x, pad.right.y, 0.12, 1.8);
      const raw = Math.hypot(pad.right.x, pad.right.y);
      this.turnHeld = raw > 0.93 && Math.abs(look.x) > 0.6 ? this.turnHeld + dt : 0;
      const boost = 1 + 0.8 * THREE.MathUtils.clamp((this.turnHeld - 0.12) / 0.35, 0, 1);
      const effort = Math.max(Math.hypot(look.x, look.y), Math.hypot(move.x, move.y) * 0.6);
      const assist = pad.using
        ? aimAssist(this.position, this.yaw, this.pitch, this.aimTargets(), this.colliders, effort, dt)
        : { slow: 1, yaw: 0, pitch: 0 };
      const speed = P.stickLookSpeed * SETTINGS.padSensitivity * assist.slow;
      this.yaw -= look.x * speed * boost * dt;
      this.pitch -= look.y * speed * 0.7 * dt * (SETTINGS.invertY ? -1 : 1);
      this.yaw += assist.yaw;
      this.pitch += assist.pitch;
    }
    this.pitch = THREE.MathUtils.clamp(this.pitch, -P.maxPitch, P.maxPitch);
    this.applyRotation();

    // --- intenção de movimento (no plano XZ, relativa ao yaw)
    this.tmpForward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.tmpRight.set(-this.tmpForward.z, 0, this.tmpForward.x);
    let f = (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0) - (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0);
    let r = (input.isDown('KeyD') || input.isDown('ArrowRight') ? 1 : 0) - (input.isDown('KeyA') || input.isDown('ArrowLeft') ? 1 : 0);
    if (move.x !== 0 || move.y !== 0) {
      f = -move.y;
      r = move.x;
    }
    this.tmpWish.set(0, 0, 0).addScaledVector(this.tmpForward, f).addScaledVector(this.tmpRight, r);
    if (this.tmpWish.lengthSq() > 1) this.tmpWish.normalize();

    // Controle: segurar o gatilho esquerdo, ou clicar o analógico (fica ligado
    // até parar de andar para a frente).
    if (pad.wasPressed(B.l3)) this.sprintLatched = !this.sprintLatched;
    if (f < 0.25) this.sprintLatched = false;
    // Correr só para frente (evita strafe mais rápido que o normal).
    this.isSprinting = (input.isDown('ShiftLeft') || input.isDown('ShiftRight') || this.sprintLatched || pad.isDown(B.lt)) && f > 0;
    const speed = (this.isSprinting ? PACE.sprintSpeed : PACE.walkSpeed) * this.hopBoost * this.slowMult;
    this.tmpWish.multiplyScalar(speed);

    // Embalo do pulo encadeado: some se ficar parado no chão.
    if (this.onGround) {
      this.groundTime += dt;
      if (this.groundTime > 0.2) this.hopBoost = Math.max(1, this.hopBoost - dt * 2.5);
    }

    // Aproxima a velocidade horizontal da desejada com aceleração limitada.
    // No ar, sem tecla apertada, o embalo se mantém (não freia).
    const hasWish = this.tmpWish.lengthSq() > 0;
    const accel = this.onGround ? PACE.acceleration : PACE.airAcceleration;
    if (this.onGround || hasWish) {
      const maxDv = accel * dt;
      const dvx = this.tmpWish.x - this.velocity.x;
      const dvz = this.tmpWish.z - this.velocity.z;
      const dvLen = Math.hypot(dvx, dvz);
      const k = dvLen > maxDv ? maxDv / dvLen : 1;
      this.velocity.x += dvx * k;
      this.velocity.z += dvz * k;
    }

    // --- pulo e gravidade
    const jump = input.wasPressed('Space') || (PACE.autoHop && input.isDown('Space')) || pad.wasPressed(B.south) || (PACE.autoHop && pad.isDown(B.south));
    if (this.onGround && jump) {
      // Pulo logo ao pousar, já em movimento: ganha embalo (até hopMax).
      if (PACE.hopGain > 0 && this.groundTime < 0.12 && hasWish) {
        this.hopBoost = Math.min(PACE.hopMax, this.hopBoost + PACE.hopGain);
      }
      this.velocity.y = PACE.jumpSpeed;
      this.onGround = false;
      sfx.play('jump');
      this.groundTime = 0;
    }

    // --- integra e resolve colisões, um eixo por vez, em sub-passos curtos:
    // com FPS baixo o deslocamento do quadro inteiro passaria de uma parede fina.
    const travel = Math.max(Math.hypot(this.velocity.x, this.velocity.z), Math.abs(this.velocity.y)) * dt;
    const steps = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(travel / MAX_SUBSTEP)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.position.x += this.velocity.x * h;
      this.resolveHorizontal();
      this.position.z += this.velocity.z * h;
      this.resolveHorizontal();
      // Gravidade integrada exata (posição com o termo ½·g·h²): a altura do
      // pulo é a mesma em qualquer FPS.
      this.position.y += this.velocity.y * h - 0.5 * PACE.gravity * h * h;
      this.velocity.y -= PACE.gravity * h;
      this.resolveVertical();
    }

    // Passos: um a cada STEP_LENGTH metros andados no chão.
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.onGround && hSpeed > 1.5) {
      this.stepDistance += hSpeed * dt;
      if (this.stepDistance >= STEP_LENGTH) {
        this.stepDistance -= STEP_LENGTH;
        sfx.play('step', { gain: this.isSprinting ? 1.2 : 0.9 });
      }
    } else if (this.onGround) {
      this.stepDistance = STEP_LENGTH * 0.6;
    }
  }

  private applyRotation(): void {
    this.euler.set(this.pitch, this.yaw, 0);
    this.camera.quaternion.setFromEuler(this.euler);
  }

  /** Empurra o cilindro para fora de cada caixa que ele sobrepõe no plano XZ. */
  private resolveHorizontal(): void {
    const rad = P.radius;
    const feet = this.feetY;
    const head = this.position.y + 0.1;
    const stepTolerance = 0.05;

    for (const b of this.colliders) {
      // Ignora caixas inteiramente abaixo dos pés ou acima da cabeça.
      if (b.max.y <= feet + stepTolerance || b.min.y >= head) continue;
      // Degrau: borda baixa o bastante (contando o pulo) sobe sozinho, em vez de bloquear.
      const rise = b.max.y - this.feetY;
      // Sem espaço para a cabeça em cima do degrau: ele bloqueia como parede.
      if (rise <= P.stepHeight && b.min.y <= this.feetY + 0.1 && this.headroomAt(b.max.y)) {
        const cxs = THREE.MathUtils.clamp(this.position.x, b.min.x, b.max.x);
        const czs = THREE.MathUtils.clamp(this.position.z, b.min.z, b.max.z);
        const ddx = this.position.x - cxs;
        const ddz = this.position.z - czs;
        if (ddx * ddx + ddz * ddz < rad * rad * 0.8) {
          this.position.y = b.max.y + P.eyeHeight;
          if (this.velocity.y < 0) this.velocity.y = 0;
          continue;
        }
        if (ddx * ddx + ddz * ddz < rad * rad) continue;
      }

      const cx = THREE.MathUtils.clamp(this.position.x, b.min.x, b.max.x);
      const cz = THREE.MathUtils.clamp(this.position.z, b.min.z, b.max.z);
      let dx = this.position.x - cx;
      let dz = this.position.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rad * rad) continue;

      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = rad - d;
        dx /= d;
        dz /= d;
        this.position.x += dx * push;
        this.position.z += dz * push;
        // Remove a componente da velocidade que aponta para dentro da caixa.
        const vn = this.velocity.x * dx + this.velocity.z * dz;
        if (vn < 0) {
          this.velocity.x -= vn * dx;
          this.velocity.z -= vn * dz;
        }
      } else {
        // Centro dentro da caixa (raro, ex.: dt grande): sai pela face mais próxima.
        const exits = [
          { d: this.position.x - b.min.x, x: -1, z: 0 },
          { d: b.max.x - this.position.x, x: 1, z: 0 },
          { d: this.position.z - b.min.z, x: 0, z: -1 },
          { d: b.max.z - this.position.z, x: 0, z: 1 },
        ].sort((a, c) => a.d - c.d)[0];
        this.position.x += exits.x * (exits.d + rad);
        this.position.z += exits.z * (exits.d + rad);
      }
    }

    // Limite final da arena (redundante com as paredes, mas impede escapar por qualquer fresta).
    const lim = this.arenaHalf - rad;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -lim, lim);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -lim, lim);
  }

  /** Cabe o jogador em pé com os pés em `feet` (nenhuma caixa entre os pés e a cabeça)? */
  private headroomAt(feet: number): boolean {
    const r2 = P.radius * P.radius * 0.8;
    const head = feet + P.eyeHeight + 0.1;
    for (const b of this.colliders) {
      if (b.min.y >= head || b.max.y <= feet + 0.05) continue;
      const cx = THREE.MathUtils.clamp(this.position.x, b.min.x, b.max.x);
      const cz = THREE.MathUtils.clamp(this.position.z, b.min.z, b.max.z);
      const dx = this.position.x - cx;
      const dz = this.position.z - cz;
      if (dx * dx + dz * dz < r2) return false;
    }
    return true;
  }

  /** Piso (y = 0), topo de caixas ao cair e teto de caixas ao subir. */
  private resolveVertical(): void {
    const rad = P.radius;
    let groundY = 0;
    let ceilingY = Infinity;
    const feet = this.feetY;
    const head = this.position.y + 0.1;

    for (const b of this.colliders) {
      const cx = THREE.MathUtils.clamp(this.position.x, b.min.x, b.max.x);
      const cz = THREE.MathUtils.clamp(this.position.z, b.min.z, b.max.z);
      const dx = this.position.x - cx;
      const dz = this.position.z - cz;
      // Usa um raio um pouco menor para não "grudar" no topo ao roçar a lateral.
      if (dx * dx + dz * dz >= rad * rad * 0.8) continue;

      // Topo abaixo dos pés (com folga de meio passo): candidato a chão.
      if (b.max.y <= feet + 0.3 && b.max.y > groundY) groundY = b.max.y;
      // Base acima da cabeça: candidato a teto.
      if (b.min.y >= head - 0.3 && b.min.y < ceilingY) ceilingY = b.min.y;
    }

    if (this.velocity.y > 0 && head > ceilingY) {
      this.position.y = ceilingY - 0.1;
      this.velocity.y = 0;
    }

    if (this.feetY <= groundY) {
      // Pouso de uma queda de verdade (não de um degrau).
      if (!this.onGround && this.velocity.y < -5) sfx.play('land', { gain: Math.min(1.2, -this.velocity.y / 12) });
      this.position.y = groundY + P.eyeHeight;
      this.velocity.y = 0;
      if (!this.onGround) this.groundTime = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }
  }
}
