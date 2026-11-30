import * as THREE from 'three';
import type { Game } from '../Game';
import { Combat, type CombatEvents } from './Combat';
import { disposeDroneGeometries } from '../enemies/Drone';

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
    },
  });
  return combat;
}

/**
 * PROVISÓRIO, até o WaveManager existir: mantém alguns drones na arena para
 * testar o combate. Quando todos morrem, um grupo novo aparece depois de uma pausa.
 */
export function attachTestSpawner(game: Game, combat: Combat, count = 3): void {
  let timer = 1.5;
  const spawnGroup = () => {
    const spots = [...game.arena.droneSpawns].sort(() => Math.random() - 0.5);
    for (let i = 0; i < Math.min(count, spots.length); i++) {
      combat.spawnDrone(new THREE.Vector3().copy(spots[i]));
    }
  };
  game.addSystem({
    update(dt) {
      if (combat.drones.length > 0) return;
      timer -= dt;
      if (timer <= 0) {
        timer = 3;
        spawnGroup();
      }
    },
    reset() {
      timer = 1.5;
    },
  });
}
