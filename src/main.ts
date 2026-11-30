import './styles/global.css';
import { Game } from './game/Game';
import { Overlay } from './game/ui/Overlay';
import { attachCombat, attachTestSpawner } from './game/combat/attach';

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function showFatal(container: HTMLElement, message: string): void {
  container.innerHTML = `
    <div class="fatal">
      <h1>Não foi possível iniciar o jogo</h1>
      <p>${message}</p>
      <p>Tente um navegador desktop atualizado (Chrome, Firefox, Edge ou Safari) com aceleração de hardware ativada.</p>
    </div>`;
}

const app = document.getElementById('app')!;

if (!hasWebGL()) {
  showFatal(app, 'Seu navegador não ofereceu WebGL, que é necessário para desenhar a cena 3D.');
} else {
  try {
    const game = new Game(app);
    const combat = attachCombat(game);
    attachTestSpawner(game, combat); // provisório até o WaveManager
    // Acesso pelo console para depuração: window.combat
    (window as unknown as { combat: typeof combat }).combat = combat;
    new Overlay(app, game);
    // Acesso pelo console para depuração: window.game
    (window as unknown as { game: Game }).game = game;
  } catch (err) {
    console.error(err);
    showFatal(app, err instanceof Error ? err.message : String(err));
  }
}
