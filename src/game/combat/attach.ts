import type { Game } from '../Game';
import { Combat, type CombatEvents } from './Combat';
import { disposeDroneGeometries } from '../enemies/Drone';
import { disposeHealthBarGeometry } from '../enemies/HealthBar';
import { disposeEnemyGeometries } from '../enemies/shared';
import { sfx } from '../audio/Sound';
import { B, pad } from '../input/Gamepad';
import type { AimTarget } from '../input/aimAssist';
import * as THREE from 'three';

/** Vibração de cada arma ao atirar: motor forte, motor fraco, duração (s). */
const SHOT_RUMBLE: Record<string, [number, number, number]> = {
  rifle: [0, 0.28, 0.06],
  scatter: [0.45, 0.35, 0.12],
  arc: [0.7, 0.5, 0.22],
  mortar: [0.4, 0.2, 0.12],
};

/**
 * Liga o combate ao jogo: cria o Combat com a cena, a câmera e os colisores da
 * arena, lê mouse, R, 1-4, Q e a roda do InputManager e registra tudo como sistema do Game
 * (update só roda no estado 'playing', então pausa e menu não disparam nem causam dano).
 */
export function attachCombat(game: Game, events: CombatEvents = {}): Combat {
  const combat: Combat = new Combat({
    scene: game.scene,
    camera: game.camera,
    colliderMeshes: game.arena.colliderMeshes,
    colliderBoxes: game.arena.colliders,
    player: game.player,
    events: {
      ...events,
      onShot() {
        const r = SHOT_RUMBLE[combat.weapon.id];
        if (r) pad.rumble(...r);
        events.onShot?.();
      },
    },
    input: 'manual',
  });

  // Assistência de mira: o centro e o raio de cada hitbox dos inimigos vivos.
  // Prisma fechado fica de fora (o tiro voltaria).
  const targets: AimTarget[] = [];
  const sphere = new THREE.Sphere();
  game.player.aimTargets = () => {
    let n = 0;
    for (const e of combat.enemies) {
      if (!e.alive || !e.root.visible || e.reflectsShots()) continue;
      for (const h of e.hitboxes) {
        const geo = h.geometry;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        sphere.copy(geo.boundingSphere!).applyMatrix4(h.matrixWorld);
        const t = targets[n] ?? (targets[n] = { center: new THREE.Vector3(), radius: 0 });
        t.center.copy(sphere.center);
        t.radius = sphere.radius * 0.8;
        n++;
      }
    }
    targets.length = n;
    return targets;
  };

  let wheelCooldown = 0;
  /** Carga do lança-arco no quadro anterior: o som de "pronto" toca ao chegar a 100%. */
  let lastCharge = 0;
  game.addSystem({
    update(dt) {
      combat.setFiring((game.input.isLocked && game.input.isMouseDown(0)) || pad.isDown(B.rt));
      if (game.input.wasPressed('KeyR')) combat.reload();
      // Perto de uma válvula, o mesmo botão segura para abrir (sem recarregar).
      if (pad.wasPressed(B.west) && !game.player.nearUse) combat.reload();
      for (let i = 0; i < combat.arsenal.weapons.length; i++) {
        if (game.input.wasPressed(`Digit${i + 1}`)) combat.selectWeapon(i);
      }
      // Direcional: cada direção é uma arma (como as teclas 1 a 4).
      [B.up, B.right, B.down, B.left].forEach((b, i) => {
        if (pad.wasPressed(b) && i < combat.arsenal.weapons.length) combat.selectWeapon(i);
      });
      if (game.input.wasPressed('KeyQ') || pad.wasPressed(B.north)) combat.swapWeapon();
      if (pad.wasPressed(B.rb)) combat.cycleWeapon(1);
      if (pad.wasPressed(B.lb)) combat.cycleWeapon(-1);
      // Roda: no máximo uma troca a cada 0,15 s (touchpads mandam rajadas de eventos).
      wheelCooldown = Math.max(0, wheelCooldown - dt);
      const wheel = game.input.consumeWheel();
      if (wheel !== 0 && wheelCooldown <= 0) {
        combat.cycleWeapon(wheel);
        wheelCooldown = 0.15;
      }
      combat.update(dt);
      const charge = combat.weapon.charge;
      if (charge >= 1 && lastCharge < 1) sfx.play('arcReady');
      lastCharge = charge;
    },
    reset() {
      combat.reset();
    },
    dispose() {
      combat.dispose();
      disposeDroneGeometries();
      disposeEnemyGeometries();
      disposeHealthBarGeometry();
    },
  });
  return combat;
}
