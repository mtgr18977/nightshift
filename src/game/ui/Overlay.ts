import type { Game, GameStateName } from '../Game';

/**
 * Telas mínimas desta etapa: menu inicial, pausa e mira.
 * Provisório: a thread de ondas/HUD substitui por HUD.ts.
 */
export class Overlay {
  private readonly root: HTMLDivElement;
  private readonly menu: HTMLDivElement;
  private readonly paused: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private readonly debug: HTMLDivElement;
  private readonly unsubscribe: () => void;
  private debugTimer = 0;

  constructor(container: HTMLElement, private readonly game: Game) {
    this.root = document.createElement('div');
    this.root.className = 'overlay-root';
    this.root.innerHTML = `
      <div class="crosshair" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="32" height="32">
          <circle cx="16" cy="16" r="1.6" />
          <line x1="16" y1="4" x2="16" y2="11" /><line x1="16" y1="21" x2="16" y2="28" />
          <line x1="4" y1="16" x2="11" y2="16" /><line x1="21" y1="16" x2="28" y2="16" />
        </svg>
      </div>
      <div class="screen screen-menu" role="dialog" aria-labelledby="title">
        <div class="panel">
          <p class="kicker">Estação orbital K-7 · setor de carga</p>
          <h1 id="title">ORBITA<span>Última Vigília</span></h1>
          <table class="controls">
            <tr><td><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></td><td>mover</td></tr>
            <tr><td><kbd>Mouse</kbd></td><td>olhar</td></tr>
            <tr><td><kbd>Shift</kbd></td><td>correr</td></tr>
            <tr><td><kbd>Espaço</kbd></td><td>pular</td></tr>
            <tr><td><kbd>Clique</kbd></td><td>atirar (segure para rajada)</td></tr>
            <tr><td><kbd>R</kbd></td><td>recarregar</td></tr>
            <tr><td><kbd>Esc</kbd></td><td>pausar e soltar o cursor</td></tr>
          </table>
          <button class="btn" data-action="start" autofocus>Iniciar</button>
          <p class="hint">O cursor fica preso na tela durante o jogo. Pressione Esc para soltá-lo.</p>
        </div>
      </div>
      <div class="screen screen-paused" role="dialog" aria-label="Pausado" hidden>
        <div class="panel">
          <h2>Pausado</h2>
          <button class="btn" data-action="resume">Continuar</button>
          <button class="btn btn-ghost" data-action="menu">Voltar ao menu</button>
          <p class="hint">Clique em Continuar para prender o cursor de novo.</p>
        </div>
      </div>
      <div class="debug" aria-hidden="true"></div>
    `;
    container.appendChild(this.root);

    this.menu = this.root.querySelector('.screen-menu')!;
    this.paused = this.root.querySelector('.screen-paused')!;
    this.crosshair = this.root.querySelector('.crosshair')!;
    this.debug = this.root.querySelector('.debug')!;

    this.root.addEventListener('click', this.onClick);
    this.unsubscribe = game.onStateChange((s) => this.render(s));
    this.render(game.state);
    requestAnimationFrame(this.tickDebug);
  }

  dispose(): void {
    this.root.removeEventListener('click', this.onClick);
    this.unsubscribe();
    cancelAnimationFrame(this.debugTimer);
    this.root.remove();
  }

  private onClick = (e: MouseEvent): void => {
    const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
    if (action === 'start') this.game.start();
    else if (action === 'resume') this.game.resume();
    else if (action === 'menu') this.game.toMenu();
  };

  private render(state: GameStateName): void {
    this.menu.hidden = state !== 'menu';
    this.paused.hidden = state !== 'paused';
    this.crosshair.hidden = state !== 'playing';
    this.debug.hidden = state !== 'playing';
    const btn = (state === 'menu' ? this.menu : this.paused).querySelector<HTMLButtonElement>('.btn');
    if (state !== 'playing') btn?.focus();
  }

  /** Linha discreta de depuração: posição e FPS. Remover quando o HUD real entrar. */
  private frames = 0;
  private last = performance.now();
  private fps = 0;
  private tickDebug = (): void => {
    this.debugTimer = requestAnimationFrame(this.tickDebug);
    this.frames++;
    const now = performance.now();
    if (now - this.last >= 500) {
      this.fps = Math.round((this.frames * 1000) / (now - this.last));
      this.frames = 0;
      this.last = now;
      const p = this.game.player.position;
      this.debug.textContent = `${this.fps} fps · x ${p.x.toFixed(1)} z ${p.z.toFixed(1)} y ${p.y.toFixed(2)}${this.game.player.isSprinting ? ' · correndo' : ''}`;
    }
  };
}
