import type { Game } from '../Game';
import { Combat, type CombatEvents } from './Combat';
import { disposeDroneGeometries } from '../enemies/Drone';
import { disposeHealthBarGeometry } from '../enemies/HealthBar';
import { disposeEnemyGeometries } from '../enemies/shared';
import { sfx } from '../audio/Sound';

/**
 * Liga o combate ao jogo: cria o Combat com a cena, a câmera e os colisores da
 * arena, lê mouse, R, 1-4, Q e a roda do InputManager e registra tudo como sistema do Game
 * (update só roda no estado 'playing', então pausa e menu não disparam nem causam dano).
 */
export function attachCombat(game: Game, events: CombatEvents = {}): Combat {
  const combat = new Combat({
    scene: game.scene,
    camera: game.camera,
    colliderMeshes: game.arena.colliderMeshes,
    colliderBoxes: game.arena.colliders,
    player: game.player,
    events,
    input: 'manual',
  });

  let wheelCooldown = 0;
  /** Carga do lança-arco no quadro anterior: o som de "pronto" toca ao chegar a 100%. */
  let lastCharge = 0;
  game.addSystem({
    update(dt) {
      combat.setFiring(game.input.isLocked && game.input.isMouseDown(0));
      if (game.input.wasPressed('KeyR')) combat.reload();
      for (let i = 0; i < combat.arsenal.weapons.length; i++) {
        if (game.input.wasPressed(`Digit${i + 1}`)) combat.selectWeapon(i);
      }
      if (game.input.wasPressed('KeyQ')) combat.swapWeapon();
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
