import './styles/global.css';
import './styles/ui.css';
import { Game } from './game/Game';
import { Match } from './game/Match';
import { attachCombat } from './game/combat/attach';
import { sfx } from './game/audio/Sound';
import { music } from './game/audio/Music';
import { Scatter } from './game/weapons/Scatter';
import { ArcLance } from './game/weapons/ArcLance';
import { PlasmaMortar } from './game/weapons/PlasmaMortar';
import { Splash } from './game/ui/Splash';
import { Cutscene, introSeen } from './game/ui/Cutscene';
import { t } from './game/i18n';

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
      <h1>${t().fatal.heading}</h1>
      <p>${message}</p>
      <p>${t().fatal.tip}</p>
    </div>`;
}

const app = document.getElementById('app')!;

if (!hasWebGL()) {
  showFatal(app, t().fatal.noWebGL);
} else {
  try {
    const game = new Game(app);
    // Áudio: o navegador só libera depois de um gesto (clique ou tecla).
    sfx.setListener(game.camera);
    const unlock = () => {
      sfx.unlock();
      music.resumePending();
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    // Clique em qualquer botão das telas.
    document.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('.ui-root .btn')) sfx.play('ui');
    });
    // Os eventos do combate alimentam estatísticas e feedback do HUD.
    let match: Match | null = null;
    const combat = attachCombat(game, {
      onShot: () => {
        match?.recordShot();
        const w = combat.weapon;
        sfx.play(w instanceof Scatter ? 'scatter' : w instanceof ArcLance ? 'arcRelease' : w instanceof PlasmaMortar ? 'mortarLaunch' : 'rifle');
      },
      onHit: (_damage, killed, weak) => {
        match?.recordHit(killed, weak);
        sfx.play(killed ? 'kill' : 'hit');
      },
      onEnemyKilled: (enemy) => match?.recordKill(enemy),
      onPlayerDamaged: (amount) => sfx.play('hurt', { gain: Math.min(1, 0.5 + amount / 40) }),
      onReloadStart: () => sfx.play('reloadStart'),
      onReloadEnd: () => sfx.play('reloadEnd'),
      onWeaponSwitch: () => sfx.play('switch'),
    });
    match = new Match(app, game);
    match.setCombat(combat);
    // Tela de título; na primeira visita, a abertura vem logo depois. Depois disso, só pelo menu.
    const playIntro = () => new Cutscene(app, () => match?.hud.focusMenu());
    new Splash(app, () => (introSeen() ? match?.hud.focusMenu() : playIntro()));
    window.addEventListener('play-intro', playIntro);
    // Acesso pelo console para depuração: window.game, window.combat, window.match, window.progress
    Object.assign(window, { game, combat, match, progress: match.progress, sfx, music });
  } catch (err) {
    console.error(err);
    showFatal(app, err instanceof Error ? err.message : String(err));
  }
}
