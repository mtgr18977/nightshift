import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Player } from '../src/game/player/Player';
import { setPace } from '../src/game/pace';
import { CONFIG } from '../src/game/config';
import type { InputManager } from '../src/game/input/InputManager';

/** Entrada falsa: teclas presas e um pulo no primeiro quadro, se pedido. */
function fakeInput(keys: string[] = [], jumpOnce = false): InputManager {
  let jump = jumpOnce;
  return {
    isDown: (c: string) => keys.includes(c),
    wasPressed: (c: string) => {
      if (c === 'Space' && jump) {
        jump = false;
        return true;
      }
      return false;
    },
    consumeMouseDelta: () => ({ dx: 0, dy: 0 }),
  } as unknown as InputManager;
}

function makePlayer(colliders: THREE.Box3[] = []): Player {
  const cam = new THREE.PerspectiveCamera();
  return new Player(cam, colliders, 40);
}

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
  new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));

const FPS = [144, 60, 30, 20];

// Um teste que falhe no meio não deixa o ritmo Rápido ligado para os outros.
afterEach(() => setPace('padrao'));

describe('colisão do jogador em qualquer FPS', () => {
  it.each(FPS)('não atravessa uma parede de 15 cm correndo no ritmo Rápido a %i FPS', (fps) => {
    setPace('rapido');
    const wall = box(0, 0, -5, 0.15, 3, 5);
    const p = makePlayer([wall]);
    p.spawn(new THREE.Vector3(-1.2, 1.65, 0), -Math.PI / 2); // olha para +x
    const input = fakeInput(['KeyW', 'ShiftLeft']);
    p.velocity.set(17.5, 0, 0);
    for (let t = 0; t < 0.5; t += 1 / fps) {
      p.hopBoost = 1.4;
      p.update(1 / fps, input);
    }
    expect(p.position.x).toBeLessThan(wall.min.x);
    // Parou encostado na face da parede, não muito antes nem do outro lado.
    expect(p.position.x).toBeGreaterThan(wall.min.x - CONFIG.player.radius - 0.05);
  });

  it('não atravessa a parede num quadro muito longo (1 s)', () => {
    setPace('rapido');
    const wall = box(0, 0, -5, 0.15, 3, 5);
    const p = makePlayer([wall]);
    p.spawn(new THREE.Vector3(-0.6, 1.65, 0), -Math.PI / 2);
    p.velocity.set(17.5, 0, 0);
    p.update(1, fakeInput(['KeyW', 'ShiftLeft']));
    expect(p.position.x).toBeLessThan(wall.min.x);
  });

  it.each(FPS)('pousa numa plataforma de 20 cm caindo de 4 m a %i FPS', (fps) => {
    const slab = box(-2, 2.8, -2, 2, 3, 2);
    const p = makePlayer([slab]);
    p.spawn(new THREE.Vector3(0, 3 + 4 + 1.65, 0), 0);
    p.onGround = false;
    for (let t = 0; t < 1.5; t += 1 / fps) p.update(1 / fps, fakeInput());
    expect(p.feetY).toBeCloseTo(3, 2);
    expect(p.onGround).toBe(true);
  });

  it.each(FPS)('o pulo alcança a mesma altura a %i FPS', (fps) => {
    const p = makePlayer();
    p.spawn(new THREE.Vector3(0, 1.65, 0), 0);
    const input = fakeInput([], true);
    let apex = 0;
    for (let t = 0; t < 1.5; t += 1 / fps) {
      p.update(1 / fps, input);
      apex = Math.max(apex, p.feetY);
    }
    // v² / 2g com o ritmo Padrão (6,2 m/s e 18 m/s²) = 1,068 m.
    expect(apex).toBeCloseTo((6.2 * 6.2) / (2 * 18), 2);
  });

  it('sobe um degrau baixo sem pular', () => {
    const step = box(0, 0, -2, 4, 0.4, 2);
    const p = makePlayer([step]);
    p.spawn(new THREE.Vector3(-1, 1.65, 0), -Math.PI / 2);
    for (let t = 0; t < 0.5; t += 1 / 60) p.update(1 / 60, fakeInput(['KeyW']));
    expect(p.feetY).toBeCloseTo(0.4, 2);
  });

  it('não sobe o degrau se a cabeça bateria num teto baixo em cima dele', () => {
    const step = box(0, 0, -2, 4, 0.4, 2);
    const ceiling = box(0, 2, -2, 4, 2.5, 2);
    const p = makePlayer([step, ceiling]);
    p.spawn(new THREE.Vector3(-1, 1.65, 0), -Math.PI / 2);
    for (let t = 0; t < 0.5; t += 1 / 60) p.update(1 / 60, fakeInput(['KeyW']));
    expect(p.feetY).toBeCloseTo(0, 2);
    expect(p.position.x).toBeLessThan(step.min.x);
  });

  it('ignora dt inválido sem estragar a posição', () => {
    const p = makePlayer();
    p.spawn(new THREE.Vector3(0, 1.65, 0), 0);
    for (const dt of [NaN, Infinity, -1, 0]) p.update(dt, fakeInput(['KeyW']));
    expect(p.position.toArray()).toEqual([0, 1.65, 0]);
    p.update(1 / 60, fakeInput(['KeyW']));
    expect(Number.isFinite(p.position.z)).toBe(true);
  });
});

describe('vida do jogador', () => {
  it('aplica o multiplicador de dano da dificuldade e morre em 0', () => {
    const p = makePlayer();
    p.spawn(new THREE.Vector3(0, 1.65, 0), 0);
    p.damageTakenMult = 1.5;
    p.takeDamage(20);
    expect(p.health).toBe(70);
    p.takeDamage(1000);
    expect(p.health).toBe(0);
    expect(p.dead).toBe(true);
  });

  it('cura sem passar do máximo e não cura morto', () => {
    const p = makePlayer();
    p.spawn(new THREE.Vector3(0, 1.65, 0), 0);
    p.takeDamage(30);
    p.heal(100);
    expect(p.health).toBe(p.maxHealth);
    p.takeDamage(1000);
    p.heal(50);
    expect(p.health).toBe(0);
  });

  it('avisa os ouvintes com o dano já multiplicado', () => {
    const p = makePlayer();
    p.spawn(new THREE.Vector3(0, 1.65, 0), 0);
    p.damageTakenMult = 2;
    const got: number[] = [];
    p.onDamage((a) => got.push(a));
    p.takeDamage(10);
    p.takeDamage(0);
    expect(got).toEqual([20]);
  });

  it('ignora dano e cura que não são números finitos', () => {
    const p = makePlayer();
    p.spawn(new THREE.Vector3(0, 1.65, 0), 0);
    p.takeDamage(NaN);
    p.takeDamage(Infinity);
    expect(p.health).toBe(p.maxHealth);
    p.takeDamage(30);
    p.heal(NaN);
    expect(p.health).toBe(p.maxHealth - 30);
    p.takeDamage(1000);
    expect(p.dead).toBe(true);
  });
});
