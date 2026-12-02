/**
 * Assistência de mira para quem joga de controle: a mira freia perto de um
 * inimigo (fricção) e é puxada de leve na direção dele, só enquanto o jogador
 * mexe os analógicos. Parado, a mira não anda sozinha.
 */
import * as THREE from 'three';
import { SETTINGS } from '../settings/settings';

export interface AimTarget {
  center: THREE.Vector3;
  radius: number;
}

export interface Assist {
  /** Multiplica a velocidade do giro (1 = sem freio). */
  slow: number;
  yaw: number;
  pitch: number;
}

/** (fricção máxima, puxão por segundo) para Leve e Padrão. */
const LEVELS: Record<number, [number, number]> = { 1: [0.35, 2.2], 2: [0.55, 4] };

const wrap = (a: number) => {
  const tau = Math.PI * 2;
  return ((((a + Math.PI) % tau) + tau) % tau) - Math.PI;
};

const ray = new THREE.Ray();
const dir = new THREE.Vector3();
const hit = new THREE.Vector3();

function blocked(eye: THREE.Vector3, d: THREE.Vector3, far: number, walls: readonly THREE.Box3[]): boolean {
  ray.set(eye, d);
  for (const b of walls) {
    if (ray.intersectBox(b, hit) && hit.distanceTo(eye) < far) return true;
  }
  return false;
}

/**
 * `effort`: quanto o jogador mexe os analógicos (0 a 1).
 * `walls`: caixas do cenário (alvo atrás de parede não conta).
 */
export function aimAssist(
  eye: THREE.Vector3,
  yaw: number,
  pitch: number,
  targets: readonly AimTarget[],
  walls: readonly THREE.Box3[],
  effort: number,
  dt: number,
): Assist {
  const none = { slow: 1, yaw: 0, pitch: 0 };
  const level = LEVELS[SETTINGS.aimAssist];
  if (!level) return none;
  const [friction, pull] = level;
  let best: { ratio: number; dyaw: number; dpitch: number; cone: number } | null = null;
  for (const t of targets) {
    dir.subVectors(t.center, eye);
    const dist = dir.length();
    if (dist < 0.5 || dist > 38) continue;
    dir.divideScalar(dist);
    const dyaw = wrap(Math.atan2(-dir.x, -dir.z) - yaw);
    const dpitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)) - pitch;
    const ang = Math.hypot(dyaw, dpitch);
    const cone = Math.atan(t.radius / dist) + 0.03;
    const outer = cone * 2.2 + 0.04;
    if (ang > outer) continue;
    const ratio = ang / outer;
    if (best && best.ratio <= ratio) continue;
    if (blocked(eye, dir, dist - t.radius, walls)) continue;
    best = { ratio, dyaw, dpitch, cone };
  }
  if (!best) return none;
  const slow = 1 - friction * (1 - best.ratio);
  const k = Math.min(1, pull * effort * dt);
  const ang = Math.max(1e-5, Math.hypot(best.dyaw, best.dpitch));
  const step = Math.max(0, ang - best.cone * 0.35) * k;
  return { slow, yaw: (best.dyaw / ang) * step, pitch: (best.dpitch / ang) * step };
}
