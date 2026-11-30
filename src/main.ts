import './styles/global.css';
import './styles/ui.css';
import { Game } from './game/Game';
import { Match } from './game/Match';
import { attachCombat } from './game/combat/attach';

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
    // Os eventos do combate alimentam estatísticas e feedback do HUD.
    let match: Match | null = null;
    const combat = attachCombat(game, {
      onShot: () => match?.recordShot(),
      onHit: (_damage, killed, weak) => match?.recordHit(killed, weak),
      onEnemyKilled: (enemy) => match?.recordKill(enemy),
    });
    match = new Match(app, game);
    match.setCombat(combat);
    // Acesso pelo console para depuração: window.game, window.combat, window.match, window.progress
    Object.assign(window, { game, combat, match, progress: match.progress });
  } catch (err) {
    console.error(err);
    showFatal(app, err instanceof Error ? err.message : String(err));
  }
}
