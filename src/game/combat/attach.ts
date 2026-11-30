import type { Game } from '../Game';
import { Combat, type CombatEvents } from './Combat';
import { disposeDroneGeometries } from '../enemies/Drone';
import { disposeHealthBarGeometry } from '../enemies/HealthBar';
import { disposeEnemyGeometries } from '../enemies/shared';

/**
 * Liga o combate ao jogo: cria o Combat com a cena, a câmera e os colisores da
 * arena, lê o mouse e o R do InputManager e registra tudo como sistema do Game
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

  game.addSystem({
    update(dt) {
      combat.setFiring(game.input.isLocked && game.input.isMouseDown(0));
      if (game.input.wasPressed('KeyR')) combat.reload();
      combat.update(dt);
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
