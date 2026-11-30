import type { GameState, MatchStats } from '../GameState';
import { pixelEl, setPixelText } from './pixelFont';

export interface HUDData {
  health: number;
  maxHealth: number;
  ammo: number;
  magazine: number;
  reserve: number;
  reloading: boolean;
  /** 0..1 progresso da recarga, quando reloading. */
  reloadProgress: number;
  wave: number;
  totalWaves: number;
  enemiesRemaining: number;
}

export interface ScreenActions {
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onMenu: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label: string, action: () => void, primary = false): HTMLButtonElement {
  const b = el('button', primary ? 'btn btn-primary' : 'btn');
  b.appendChild(pixelEl('span', 'btn-label', label, 2));
  b.setAttribute('aria-label', label);
  b.type = 'button';
  b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    action();
  });
  return b;
}

/** Mira em SVG: quatro traços e um ponto, mais um "X" de hit marker. */
function buildCrosshair(): { root: SVGSVGElement; hit: SVGGElement } {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '-20 -20 40 40');
  svg.classList.add('crosshair');
  svg.setAttribute('shape-rendering', 'crispEdges');
  const lines: [number, number, number, number][] = [
    [0, -12, 0, -5], [0, 5, 0, 12], [-12, 0, -5, 0], [5, 0, 12, 0],
  ];
  for (const [x1, y1, x2, y2] of lines) {
    const l = document.createElementNS(SVG_NS, 'line');
    l.setAttribute('x1', String(x1)); l.setAttribute('y1', String(y1));
    l.setAttribute('x2', String(x2)); l.setAttribute('y2', String(y2));
    svg.appendChild(l);
  }
  const dot = document.createElementNS(SVG_NS, 'rect');
  dot.setAttribute('x', '-1'); dot.setAttribute('y', '-1');
  dot.setAttribute('width', '2'); dot.setAttribute('height', '2');
  svg.appendChild(dot);
  const hit = document.createElementNS(SVG_NS, 'g');
  hit.classList.add('hitmarker');
  for (const [x1, y1, x2, y2] of [[-10, -10, -4, -4], [10, -10, 4, -4], [-10, 10, -4, 4], [10, 10, 4, 4]]) {
    const l = document.createElementNS(SVG_NS, 'line');
    l.setAttribute('x1', String(x1)); l.setAttribute('y1', String(y1));
    l.setAttribute('x2', String(x2)); l.setAttribute('y2', String(y2));
    hit.appendChild(l);
  }
  svg.appendChild(hit);
  return { root: svg, hit };
}

/**
 * HUD e telas de estado (menu, pausa, vitória, derrota) em HTML/CSS/SVG.
 * Não depende de Three.js. Todo o DOM fica dentro de `root` e é removido em dispose().
 */
export class HUD {
  private readonly root: HTMLDivElement;
  private readonly hud: HTMLDivElement;
  private readonly healthFill: HTMLDivElement;
  private readonly healthText: HTMLSpanElement;
  private readonly ammoText: HTMLSpanElement;
  private readonly reserveText: HTMLSpanElement;
  private readonly reloadBar: HTMLDivElement;
  private readonly reloadFill: HTMLDivElement;
  private readonly waveText: HTMLSpanElement;
  private readonly enemiesText: HTMLSpanElement;
  private readonly banner: HTMLDivElement;
  private readonly damage: HTMLDivElement;
  private readonly hitmarker: SVGGElement;
  private readonly menu: HTMLDivElement;
  private readonly pause: HTMLDivElement;
  private readonly result: HTMLDivElement;
  private readonly resultTitle: HTMLHeadingElement;
  private readonly resultStats: HTMLTableSectionElement;
  private readonly lockHint: HTMLDivElement;
  private bannerTimer = 0;
  private hitTimer = 0;
  private damageLevel = 0;
  private last: Partial<HUDData> = {};

  constructor(parent: HTMLElement, actions: ScreenActions) {
    this.root = el('div', 'ui-root');

    // ---------- HUD em jogo ----------
    this.hud = el('div', 'hud');
    const cross = buildCrosshair();
    this.hitmarker = cross.hit;
    this.hud.appendChild(cross.root);

    const health = el('div', 'hud-health');
    health.appendChild(pixelEl('span', 'hud-label', 'VIDA', 2));
    const bar = el('div', 'bar');
    this.healthFill = el('div', 'bar-fill');
    bar.appendChild(this.healthFill);
    health.appendChild(bar);
    this.healthText = el('span', 'hud-value');
    health.appendChild(this.healthText);
    this.hud.appendChild(health);

    const ammo = el('div', 'hud-ammo');
    ammo.appendChild(pixelEl('span', 'hud-label', 'RIFLE DE ENERGIA', 2));
    const ammoRow = el('div', 'ammo-row');
    this.ammoText = el('span', 'ammo-mag');
    this.reserveText = el('span', 'ammo-reserve');
    ammoRow.append(this.ammoText, this.reserveText);
    ammo.appendChild(ammoRow);
    this.reloadBar = el('div', 'reload');
    this.reloadBar.appendChild(pixelEl('span', 'hud-label', 'RECARREGANDO', 2));
    const rb = el('div', 'bar bar-thin');
    this.reloadFill = el('div', 'bar-fill');
    rb.appendChild(this.reloadFill);
    this.reloadBar.appendChild(rb);
    ammo.appendChild(this.reloadBar);
    this.hud.appendChild(ammo);

    const wave = el('div', 'hud-wave');
    this.waveText = el('span', 'wave-num');
    this.enemiesText = el('span', 'wave-enemies');
    wave.append(this.waveText, this.enemiesText);
    this.hud.appendChild(wave);

    this.banner = el('div', 'banner');
    this.hud.appendChild(this.banner);
    this.damage = el('div', 'damage-vignette');
    this.hud.appendChild(this.damage);
    this.root.appendChild(this.hud);

    // ---------- Menu inicial ----------
    this.menu = el('div', 'screen');
    const mPanel = el('div', 'panel');
    mPanel.append(pixelEl('h1', 'title', 'ORBITA', 9), pixelEl('p', 'subtitle', 'Última Vigília', 2));
    mPanel.appendChild(el('p', 'lead', 'Sobreviva a 5 ondas de máquinas corrompidas. Flanqueie a Sentinela e derrube o Guardião primeiro.'));
    mPanel.appendChild(this.controlsTable());
    mPanel.appendChild(button('Iniciar', () => actions.onStart(), true));
    mPanel.appendChild(el('p', 'hint', 'Clique em Iniciar para capturar o mouse. Esc libera o cursor e pausa.'));
    this.menu.appendChild(mPanel);
    this.root.appendChild(this.menu);

    // ---------- Pausa ----------
    this.pause = el('div', 'screen screen-dim');
    const pPanel = el('div', 'panel');
    pPanel.append(pixelEl('h2', 'screen-title', 'PAUSADO', 4));
    pPanel.appendChild(button('Retomar', () => actions.onResume(), true));
    pPanel.appendChild(button('Reiniciar', () => actions.onRestart()));
    pPanel.appendChild(button('Voltar ao menu', () => actions.onMenu()));
    pPanel.appendChild(el('p', 'hint', 'Enter ou clique em Retomar para voltar ao jogo e prender o cursor.'));
    this.pause.appendChild(pPanel);
    this.root.appendChild(this.pause);

    // ---------- Resultado ----------
    this.result = el('div', 'screen screen-dim');
    const rPanel = el('div', 'panel');
    this.resultTitle = el('h2', 'screen-title');
    rPanel.appendChild(this.resultTitle);
    const table = el('table', 'stats');
    this.resultStats = el('tbody');
    table.appendChild(this.resultStats);
    rPanel.appendChild(table);
    rPanel.appendChild(button('Jogar novamente', () => actions.onRestart(), true));
    rPanel.appendChild(button('Voltar ao menu', () => actions.onMenu()));
    this.result.appendChild(rPanel);
    this.root.appendChild(this.result);

    this.lockHint = el('div', 'lock-hint', 'Clique na tela para recapturar o mouse');
    this.root.appendChild(this.lockHint);

    parent.appendChild(this.root);
    this.setState('menu');
  }

  private controlsTable(): HTMLTableElement {
    const t = el('table', 'controls');
    const rows: [string, string][] = [
      ['W A S D', 'Mover'], ['Mouse', 'Olhar'], ['Clique esquerdo', 'Atirar (segure para rajada)'],
      ['R', 'Recarregar'], ['Shift', 'Correr'], ['Espaço', 'Pular'], ['Esc', 'Pausar'],
    ];
    for (const [k, v] of rows) {
      const tr = el('tr');
      const td1 = el('td');
      td1.appendChild(el('kbd', undefined, k));
      tr.append(td1, el('td', undefined, v));
      t.appendChild(tr);
    }
    return t;
  }

  setState(state: GameState, stats?: MatchStats): void {
    const show = (e: HTMLElement, on: boolean) => e.classList.toggle('visible', on);
    show(this.menu, state === 'menu');
    show(this.pause, state === 'paused');
    show(this.result, state === 'victory' || state === 'defeat');
    show(this.hud, state !== 'menu');
    this.root.dataset.state = state;
    // Foco no botão principal: Enter/Espaço acionam a tela sem precisar do mouse.
    const screen = state === 'menu' ? this.menu : state === 'paused' ? this.pause : state === 'victory' || state === 'defeat' ? this.result : null;
    screen?.querySelector<HTMLButtonElement>('.btn-primary')?.focus();
    if (state !== 'playing' && state !== 'waveBreak') this.showLockHint(false);
    if ((state === 'victory' || state === 'defeat') && stats) {
      setPixelText(this.resultTitle, state === 'victory' ? 'ESTAÇÃO DEFENDIDA' : 'VOCÊ CAIU', 4);
      this.resultTitle.classList.toggle('danger', state === 'defeat');
      this.fillStats(stats);
    }
    if (state === 'menu' || state === 'victory' || state === 'defeat') {
      this.damageLevel = 0;
      this.damage.style.opacity = '0';
      this.banner.classList.remove('visible');
    }
  }

  private fillStats(s: MatchStats): void {
    const acc = s.shotsFired > 0 ? Math.round((s.shotsHit / s.shotsFired) * 100) : 0;
    const min = Math.floor(s.timeSeconds / 60);
    const sec = Math.floor(s.timeSeconds % 60).toString().padStart(2, '0');
    const rows: [string, string][] = [
      ['Ondas concluídas', `${s.wavesCleared} / 5`],
      ['Inimigos abatidos', String(s.kills)],
      ['Precisão', `${acc}% (${s.shotsHit}/${s.shotsFired})`],
      ['Dano recebido', String(Math.round(s.damageTaken))],
      ['Tempo', `${min}:${sec}`],
    ];
    this.resultStats.replaceChildren();
    for (const [k, v] of rows) {
      const tr = el('tr');
      const th = el('th');
      th.appendChild(pixelEl('span', 'stat-k', k, 2));
      const td = el('td');
      td.appendChild(pixelEl('span', 'stat-v', v, 2));
      tr.append(th, td);
      this.resultStats.appendChild(tr);
    }
  }

  update(d: HUDData, dt: number): void {
    const l = this.last;
    if (l.health !== d.health || l.maxHealth !== d.maxHealth) {
      const pct = Math.max(0, Math.min(1, d.health / d.maxHealth));
      this.healthFill.style.width = `${pct * 100}%`;
      this.healthFill.classList.toggle('low', pct <= 0.3);
      setPixelText(this.healthText, String(Math.ceil(Math.max(0, d.health))), 3);
    }
    if (l.ammo !== d.ammo || l.magazine !== d.magazine) {
      setPixelText(this.ammoText, String(d.ammo), 5);
      this.ammoText.classList.toggle('low', d.ammo <= Math.ceil(d.magazine * 0.25));
    }
    if (l.reserve !== d.reserve) setPixelText(this.reserveText, `/ ${d.reserve}`, 2);
    this.reloadBar.classList.toggle('visible', d.reloading);
    if (d.reloading) this.reloadFill.style.width = `${Math.min(1, d.reloadProgress) * 100}%`;
    if (l.wave !== d.wave || l.totalWaves !== d.totalWaves) setPixelText(this.waveText, `ONDA ${d.wave}/${d.totalWaves}`, 3);
    if (l.enemiesRemaining !== d.enemiesRemaining) setPixelText(this.enemiesText, `${d.enemiesRemaining} inimigos restantes`, 2);
    this.last = { ...d };

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('visible');
    }
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.hitmarker.classList.remove('visible');
    }
    if (this.damageLevel > 0) {
      this.damageLevel = Math.max(0, this.damageLevel - dt * 1.5);
      this.damage.style.opacity = String(this.damageLevel);
    }
  }

  /** Aviso central temporário ("ONDA 2", "Onda concluída" etc.). */
  showBanner(text: string, seconds = 2.5, sub?: string): void {
    this.banner.replaceChildren(pixelEl('span', 'banner-main', text, 6));
    if (sub) this.banner.appendChild(pixelEl('span', 'banner-sub', sub, 2));
    this.banner.classList.add('visible');
    this.bannerTimer = seconds;
  }

  /** Hit marker na mira. `kill` deixa o marcador vermelho. */
  flashHit(kill = false): void {
    this.hitmarker.classList.add('visible');
    this.hitmarker.classList.toggle('kill', kill);
    this.hitTimer = kill ? 0.3 : 0.15;
  }

  /** Vinheta vermelha proporcional ao dano recebido. */
  flashDamage(amount: number): void {
    this.damageLevel = Math.min(0.85, this.damageLevel + 0.25 + amount / 60);
    this.damage.style.opacity = String(this.damageLevel);
  }

  /** Mostra o aviso de "clique para recapturar" quando o Pointer Lock cai durante o jogo. */
  showLockHint(on: boolean): void {
    this.lockHint.classList.toggle('visible', on);
  }

  dispose(): void {
    this.root.remove();
  }
}
