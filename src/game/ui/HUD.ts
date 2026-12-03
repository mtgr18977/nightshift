import type { MazeInfo } from '../world/LevelMap';
import type { GameState } from '../GameState';
import { pixelEl, setPixelText } from './pixelFont';
import { SettingsScreen } from './SettingsScreen';
import { MainMenu, type MenuModel } from './MainMenu';

export type { MenuModel } from './MainMenu';
import { SETTINGS, onSettingsChange } from '../settings/settings';
import { Relabel, t, type Strings } from '../i18n';

export interface HUDData {
  health: number;
  maxHealth: number;
  /** Nome da arma em mãos. */
  weaponName: string;
  /** Posição da arma escolhida (0..weaponCount-1). */
  weaponSlot: number;
  weaponCount: number;
  /** 0..1 carga do lança-arco (0 nas outras armas). */
  charge: number;
  ammo: number;
  magazine: number;
  reserve: number;
  reloading: boolean;
  /** 0..1 progresso da recarga, quando reloading. */
  reloadProgress: number;
  /** Linha principal do topo ("ONDA 2/5", "COLMEIAS 1/3"). */
  objective: string;
  /** Linha menor embaixo ("6 inimigos restantes"). */
  detail: string;
  /** Segundos até a próxima onda, ou null fora da pausa entre ondas. */
  countdown: number | null;
  /** Aviso de interação ("SEGURE E PARA ABRIR") com barra 0..1, ou null. */
  prompt?: { text: string; progress: number } | null;
  /** Minimapa do Arquivo, ou null nas outras fases. */
  minimap?: MinimapData | null;
  /** Para onde o jogador olha (rad), para as marcas de dano direcional. */
  yaw?: number;
}

/** Marcas de dano direcional ao mesmo tempo e quanto cada uma dura (s). */
const HIT_MARKS = 4;
const HIT_MARK_LIFE = 1.2;

/** O que o minimapa desenha: labirinto, células visitadas, jogador, núcleos e saída. */
export interface MinimapData {
  maze: MazeInfo;
  visited: ReadonlySet<number>;
  player: { x: number; z: number; yaw: number };
  cores: { x: number; z: number; taken: boolean }[];
  exit: { x: number; z: number; active: boolean } | null;
}

export interface ScreenActions {
  onStart: () => void;
  onContinue: () => void;
  onResume: () => void;
  onRestart: () => void;
  onMenu: () => void;
  onSaveAndQuit: () => void;
  onNext: () => void;
  onSelectChapter: (id: string) => void;
  onSelectLevel: (id: string) => void;
  onSelectDifficulty: (id: string) => void;
  onSelectPace: (id: string) => void;
  onSelectSlot: (slot: number) => void;
  onEraseSlot: (slot: number) => void;
  onRenameSlot: (slot: number, name: string) => void;
}

/** O que a tela de resultado mostra. */
export interface ResultModel {
  victory: boolean;
  title: string;
  rows: [string, string][];
  hasNext: boolean;
  /** Há jogo salvo para tentar de novo dali (na derrota). */
  canContinue?: boolean;
  /** Aviso extra (ex.: "Pesadelo desbloqueado"). */
  note?: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Botão cujo texto acompanha o idioma (`rl`). */
function button(rl: Relabel, label: (s: Strings) => string, action: () => void, primary = false): HTMLButtonElement {
  const b = el('button', primary ? 'btn btn-primary' : 'btn');
  const span = el('span', 'btn-label');
  b.appendChild(span);
  rl.add(() => {
    setPixelText(span, label(t()), 2);
    b.setAttribute('aria-label', label(t()));
  });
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
  private readonly weaponLabel: HTMLSpanElement;
  private readonly slots: HTMLDivElement;
  private readonly chargeBar: HTMLDivElement;
  private readonly chargeFill: HTMLDivElement;
  private readonly waveText: HTMLSpanElement;
  private readonly enemiesText: HTMLSpanElement;
  private readonly banner: HTMLDivElement;
  private readonly damage: HTMLDivElement;
  private readonly hitmarker: SVGGElement;
  private readonly menu: HTMLDivElement;
  private readonly mainMenu: MainMenu;
  private readonly pause: HTMLDivElement;
  private readonly settings: SettingsScreen;
  private readonly offSettings: () => void;
  private readonly result: HTMLDivElement;
  private readonly resultTitle: HTMLHeadingElement;
  private readonly resultStats: HTMLTableSectionElement;
  private readonly resultNote: HTMLParagraphElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly continueBtn: HTMLButtonElement;
  private readonly countdown: HTMLDivElement;
  private readonly countdownNum: HTMLSpanElement;
  private lastCountdown = -1;
  private readonly lockHint: HTMLDivElement;
  private readonly promptBox: HTMLDivElement;
  private readonly promptText: HTMLSpanElement;
  private readonly promptFill: HTMLDivElement;
  private readonly minimap: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D | null;
  private minimapTime = 0;
  private bannerTimer = 0;
  private titleCard!: HTMLDivElement;
  private titleTimer = 0;
  private hitTimer = 0;
  private damageLevel = 0;
  /** Marcas de dano: de onde veio (x, z no mundo, a partir dos olhos) e vida (s). */
  private hits: { x: number; z: number; life: number }[] = [];
  private readonly hitMarks: HTMLDivElement[] = [];
  private last: Partial<HUDData> = {};
  private readonly rl = new Relabel();

  /** Texto pixel fixo da tela, que acompanha o idioma. */
  private ptext<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, get: (s: Strings) => string, scale: number): HTMLElementTagNameMap[K] {
    const e = el(tag, cls);
    this.rl.add(() => setPixelText(e, get(t()), scale));
    return e;
  }

  constructor(parent: HTMLElement, actions: ScreenActions) {
    this.root = el('div', 'ui-root');

    // ---------- HUD em jogo ----------
    this.hud = el('div', 'hud');
    const cross = buildCrosshair();
    this.hitmarker = cross.hit;
    this.hud.appendChild(cross.root);

    const health = el('div', 'hud-health');
    health.appendChild(this.ptext('span', 'hud-label', (s) => s.hud.health, 2));
    const bar = el('div', 'bar');
    this.healthFill = el('div', 'bar-fill');
    bar.appendChild(this.healthFill);
    health.appendChild(bar);
    this.healthText = el('span', 'hud-value');
    health.appendChild(this.healthText);
    this.hud.appendChild(health);

    const ammo = el('div', 'hud-ammo');
    this.slots = el('div', 'weapon-slots');
    ammo.appendChild(this.slots);
    this.weaponLabel = pixelEl('span', 'hud-label', t().weapons.rifle, 2);
    ammo.appendChild(this.weaponLabel);
    const ammoRow = el('div', 'ammo-row');
    this.ammoText = el('span', 'ammo-mag');
    this.reserveText = el('span', 'ammo-reserve');
    ammoRow.append(this.ammoText, this.reserveText);
    ammo.appendChild(ammoRow);
    this.reloadBar = el('div', 'reload');
    this.reloadBar.appendChild(this.ptext('span', 'hud-label', (s) => s.hud.reloading, 2));
    const rb = el('div', 'bar bar-thin');
    this.reloadFill = el('div', 'bar-fill');
    rb.appendChild(this.reloadFill);
    this.reloadBar.appendChild(rb);
    ammo.appendChild(this.reloadBar);
    this.chargeBar = el('div', 'charge');
    this.chargeBar.appendChild(this.ptext('span', 'hud-label', (s) => s.hud.charge, 2));
    const cb = el('div', 'bar bar-thin');
    this.chargeFill = el('div', 'bar-fill');
    cb.appendChild(this.chargeFill);
    this.chargeBar.appendChild(cb);
    ammo.appendChild(this.chargeBar);
    this.hud.appendChild(ammo);

    const wave = el('div', 'hud-wave');
    this.waveText = el('span', 'wave-num');
    this.enemiesText = el('span', 'wave-enemies');
    wave.append(this.waveText, this.enemiesText);
    this.hud.appendChild(wave);

    this.banner = el('div', 'banner');
    this.hud.appendChild(this.banner);
    this.titleCard = el('div', 'title-card');
    this.hud.appendChild(this.titleCard);
    this.countdown = el('div', 'countdown');
    this.countdown.appendChild(this.ptext('span', 'countdown-label', (s) => s.hud.nextWaveIn, 2));
    this.countdownNum = el('span', 'countdown-num');
    this.countdown.appendChild(this.countdownNum);
    this.hud.appendChild(this.countdown);
    this.promptBox = el('div', 'hud-prompt');
    this.promptText = el('span', 'prompt-text');
    const pb = el('div', 'bar bar-thin');
    this.promptFill = el('div', 'bar-fill');
    pb.appendChild(this.promptFill);
    this.promptBox.append(this.promptText, pb);
    this.hud.appendChild(this.promptBox);
    this.minimap = el('canvas', 'hud-minimap');
    this.minimap.width = 120;
    this.minimap.height = 120;
    this.minimapCtx = this.minimap.getContext('2d');
    this.hud.appendChild(this.minimap);
    this.damage = el('div', 'damage-vignette');
    this.hud.appendChild(this.damage);
    for (let i = 0; i < HIT_MARKS; i++) {
      const m = el('div', 'hit-dir');
      this.hitMarks.push(m);
      this.hud.appendChild(m);
    }
    this.root.appendChild(this.hud);

    // ---------- Menu inicial (em etapas, ver MainMenu) ----------
    this.mainMenu = new MainMenu({
      onStart: () => actions.onStart(),
      onContinue: () => actions.onContinue(),
      onSelectChapter: (id) => actions.onSelectChapter(id),
      onSelectLevel: (id) => actions.onSelectLevel(id),
      onSelectDifficulty: (id) => actions.onSelectDifficulty(id),
      onSelectPace: (id) => actions.onSelectPace(id),
      onSelectSlot: (slot) => actions.onSelectSlot(slot),
      onEraseSlot: (slot) => actions.onEraseSlot(slot),
      onRenameSlot: (slot, name) => actions.onRenameSlot(slot, name),
      onSettings: () => this.openSettings(this.menu),
    });
    this.menu = this.mainMenu.root;
    this.root.appendChild(this.menu);
    window.addEventListener('keydown', this.onMenuKey);

    // ---------- Pausa ----------
    this.pause = el('div', 'screen screen-dim');
    const pPanel = el('div', 'panel');
    const rl = this.rl;
    pPanel.append(this.ptext('h2', 'screen-title', (s) => s.pause.title, 4));
    pPanel.appendChild(button(rl, (s) => s.pause.resume, () => actions.onResume(), true));
    pPanel.appendChild(button(rl, (s) => s.menu.settings, () => this.openSettings(this.pause)));
    pPanel.appendChild(button(rl, (s) => s.pause.restart, () => actions.onRestart()));
    pPanel.appendChild(button(rl, (s) => s.pause.saveQuit, () => actions.onSaveAndQuit()));
    const pHint = el('p', 'hint');
    rl.add(() => (pHint.textContent = t().pause.hint));
    pPanel.appendChild(pHint);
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
    this.resultNote = el('p', 'result-note');
    rPanel.appendChild(this.resultNote);
    this.nextBtn = button(rl, (s) => s.result.nextLevel, () => actions.onNext(), true);
    rPanel.appendChild(this.nextBtn);
    this.continueBtn = button(rl, (s) => s.result.toCheckpoint, () => actions.onContinue(), true);
    rPanel.appendChild(this.continueBtn);
    rPanel.appendChild(button(rl, (s) => s.result.playAgain, () => actions.onRestart()));
    rPanel.appendChild(button(rl, (s) => s.result.toMenu, () => actions.onMenu()));
    this.result.appendChild(rPanel);
    this.root.appendChild(this.result);

    this.lockHint = el('div', 'lock-hint');
    rl.add(() => (this.lockHint.textContent = t().hud.lockHint));
    this.root.appendChild(this.lockHint);

    // ---------- Ajustes (por cima do menu ou da pausa) ----------
    this.settings = new SettingsScreen();
    this.root.appendChild(this.settings.root);
    this.offSettings = onSettingsChange((st) => (this.root.dataset.crosshair = st.crosshair));
    this.root.dataset.crosshair = SETTINGS.crosshair;

    parent.appendChild(this.root);
    this.setState('menu');
  }

  /** Esc no menu sobe uma etapa (os ajustes cuidam do próprio Esc). */
  private onMenuKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape' || this.root.dataset.state !== 'menu' || this.settings.isOpen) return;
    if (this.mainMenu.back()) e.preventDefault();
  };

  /** Redesenha o menu (fases, dificuldades, ritmo, perfis, jogo salvo). */
  setMenu(m: MenuModel): void {
    this.mainMenu.setModel(m);
  }

  /** Foco no botão principal do menu (depois da splash). */
  /** Foco no primeiro botão visível da tela de resultado. */
  focusResult(): void {
    const b = [...this.result.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.style.display !== 'none');
    b?.focus();
  }

  focusMenu(): void {
    this.mainMenu.focusPrimary();
  }

  /** Preenche a tela de resultado (chamar antes de setState('victory'|'defeat')). */
  setResult(r: ResultModel): void {
    setPixelText(this.resultTitle, r.title, 4);
    this.resultTitle.classList.toggle('danger', !r.victory);
    this.nextBtn.style.display = r.hasNext ? '' : 'none';
    this.continueBtn.style.display = !r.victory && r.canContinue ? '' : 'none';
    this.resultNote.textContent = r.note ?? '';
    this.resultNote.style.display = r.note ? '' : 'none';
    this.resultStats.replaceChildren();
    for (const [k, v] of r.rows) {
      const tr = el('tr');
      const th = el('th');
      th.appendChild(pixelEl('span', 'stat-k', k, 2));
      const td = el('td');
      td.appendChild(pixelEl('span', 'stat-v', v, 2));
      tr.append(th, td);
      this.resultStats.appendChild(tr);
    }
  }

  /** Abre os ajustes; ao fechar, devolve o foco ao botão principal da tela de baixo. */
  private openSettings(from: HTMLElement): void {
    from.classList.add('behind');
    this.settings.open(() => {
      from.classList.remove('behind');
      from.querySelector<HTMLButtonElement>('.btn-primary')?.focus();
    });
  }

  setState(state: GameState): void {
    if (state !== 'menu' && state !== 'paused') this.settings.close();
    if (state === 'menu' && this.root.dataset.state !== 'menu') this.mainMenu.reset();
    const show = (e: HTMLElement, on: boolean) => e.classList.toggle('visible', on);
    show(this.menu, state === 'menu');
    show(this.pause, state === 'paused');
    show(this.result, state === 'victory' || state === 'defeat');
    show(this.hud, state !== 'menu');
    this.root.dataset.state = state;
    // Foco no botão principal: Enter/Espaço acionam a tela sem precisar do mouse.
    const screen = state === 'menu' ? this.menu : state === 'paused' ? this.pause : state === 'victory' || state === 'defeat' ? this.result : null;
    const primary = [...(screen?.querySelectorAll<HTMLButtonElement>('.btn-primary') ?? [])].find((b) => b.style.display !== 'none');
    primary?.focus();
    if (state !== 'playing' && state !== 'waveBreak') this.showLockHint(false);
    if (state !== 'waveBreak') this.setCountdown(null);
    if (state === 'menu' || state === 'victory' || state === 'defeat') {
      this.damageLevel = 0;
      this.damage.style.opacity = '0';
      this.banner.classList.remove('visible');
    }
  }

  private setPrompt(p: { text: string; progress: number } | null): void {
    this.promptBox.classList.toggle('visible', !!p);
    if (!p) return;
    if (this.last.prompt?.text !== p.text) setPixelText(this.promptText, p.text, 2);
    this.promptFill.style.width = `${Math.min(1, Math.max(0, p.progress)) * 100}%`;
  }

  /** Minimapa em pixel: só as células já visitadas aparecem (névoa de guerra). */
  private drawMinimap(m: MinimapData | null): void {
    this.minimap.classList.toggle('visible', !!m);
    const g = this.minimapCtx;
    if (!m || !g) return;
    const { maze } = m;
    const W = this.minimap.width;
    const span = maze.cols * maze.cell + 4; // 2 m de corredor em volta
    const k = W / span;
    const px = (x: number) => Math.round((x - maze.originX + 2) * k);
    const pz = (z: number) => Math.round((z - maze.originZ + 2) * k);
    g.fillStyle = '#1b1029';
    g.fillRect(0, 0, W, W);
    const cs = maze.cell * k;
    g.fillStyle = '#5a4a6b';
    for (const i of m.visited) {
      const c = i % maze.cols;
      const r = Math.floor(i / maze.cols);
      g.fillRect(px(maze.originX + c * maze.cell), pz(maze.originZ + r * maze.cell), Math.ceil(cs), Math.ceil(cs));
    }
    g.fillStyle = '#c59bff';
    for (const i of m.visited) {
      const c = i % maze.cols;
      const r = Math.floor(i / maze.cols);
      const w = maze.walls[i];
      if (!w) continue;
      const x0 = px(maze.originX + c * maze.cell);
      const z0 = pz(maze.originZ + r * maze.cell);
      const s = Math.ceil(cs);
      if (w[0]) g.fillRect(x0, z0, s, 1);
      if (w[1]) g.fillRect(x0 + s - 1, z0, 1, s);
      if (w[2]) g.fillRect(x0, z0 + s - 1, s, 1);
      if (w[3]) g.fillRect(x0, z0, 1, s);
    }
    const blink = Math.floor(this.minimapTime * 4) % 2 === 0;
    for (const c of m.cores) {
      if (c.taken) continue;
      g.fillStyle = '#1fc9b8';
      g.fillRect(px(c.x) - 2, pz(c.z) - 2, 4, 4);
    }
    if (m.exit && m.exit.active && blink) {
      g.fillStyle = '#a6f04a';
      g.fillRect(px(m.exit.x) - 3, pz(m.exit.z) - 3, 6, 6);
    }
    // Jogador: ponto com um pixel de direção.
    const x = px(m.player.x);
    const z = pz(m.player.z);
    g.fillStyle = '#ff6b3d';
    g.fillRect(x - 2, z - 2, 4, 4);
    g.fillStyle = '#f4ead5';
    g.fillRect(Math.round(x - Math.sin(m.player.yaw) * 5) - 1, Math.round(z - Math.cos(m.player.yaw) * 5) - 1, 2, 2);
  }

  update(d: HUDData, dt: number): void {
    const l = this.last;
    if (l.health !== d.health || l.maxHealth !== d.maxHealth) {
      const pct = Math.max(0, Math.min(1, d.health / d.maxHealth));
      this.healthFill.style.width = `${pct * 100}%`;
      this.healthFill.classList.toggle('low', pct <= 0.3);
      setPixelText(this.healthText, String(Math.ceil(Math.max(0, d.health))), 3);
    }
    if (l.weaponName !== d.weaponName) setPixelText(this.weaponLabel, d.weaponName, 2);
    if (l.weaponSlot !== d.weaponSlot || l.weaponCount !== d.weaponCount) {
      if (this.slots.childElementCount !== d.weaponCount) {
        this.slots.replaceChildren();
        for (let i = 0; i < d.weaponCount; i++) {
          const slot = el('span', 'slot');
          slot.appendChild(pixelEl('span', 'slot-num', String(i + 1), 2));
          this.slots.appendChild(slot);
        }
      }
      for (let i = 0; i < this.slots.children.length; i++) this.slots.children[i].classList.toggle('active', i === d.weaponSlot);
    }
    this.chargeBar.classList.toggle('visible', d.charge > 0);
    if (d.charge > 0) {
      this.chargeFill.style.width = `${Math.min(1, d.charge) * 100}%`;
      this.chargeFill.classList.toggle('full', d.charge >= 1);
    }
    if (l.ammo !== d.ammo || l.magazine !== d.magazine) {
      setPixelText(this.ammoText, String(d.ammo), 5);
      this.ammoText.classList.toggle('low', d.ammo <= Math.ceil(d.magazine * 0.25));
    }
    if (l.reserve !== d.reserve) setPixelText(this.reserveText, `/ ${d.reserve}`, 2);
    this.reloadBar.classList.toggle('visible', d.reloading);
    if (d.reloading) this.reloadFill.style.width = `${Math.min(1, d.reloadProgress) * 100}%`;
    if (l.objective !== d.objective) setPixelText(this.waveText, d.objective, 3);
    if (l.detail !== d.detail) setPixelText(this.enemiesText, d.detail, 2);
    this.setCountdown(d.countdown);
    this.setPrompt(d.prompt ?? null);
    this.minimapTime += dt;
    this.drawMinimap(d.minimap ?? null);
    this.last = { ...d };

    if (this.titleTimer > 0) {
      this.titleTimer -= dt;
      if (this.titleTimer <= 0) this.titleCard.classList.remove('visible');
    }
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
    this.updateHitMarks(dt, d.yaw ?? 0);
  }

  /** Dano vindo de uma direção do mundo (x, z, a partir dos olhos). */
  damageFrom(x: number, z: number): void {
    const len = Math.hypot(x, z);
    if (len < 0.1) return;
    x /= len;
    z /= len;
    // Perto de uma marca que já existe (menos de 30°): só renova a marca.
    const near = this.hits.find((h) => h.x * x + h.z * z > 0.866);
    if (near) {
      Object.assign(near, { x, z, life: HIT_MARK_LIFE });
      return;
    }
    if (this.hits.length >= HIT_MARKS) this.hits.shift();
    this.hits.push({ x, z, life: HIT_MARK_LIFE });
  }

  /** Marcas numa elipse perto da borda; o ângulo acompanha para onde o jogador olha agora. */
  private updateHitMarks(dt: number, yaw: number): void {
    for (const h of this.hits) h.life -= dt;
    this.hits = this.hits.filter((h) => h.life > 0);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    this.hitMarks.forEach((m, i) => {
      const h = this.hits[i];
      if (!h) {
        m.style.opacity = '0';
        return;
      }
      const a = Math.atan2(h.x * rx + h.z * rz, h.x * fx + h.z * fz);
      // Some em degraus, como o resto da HUD.
      m.style.opacity = String(Math.min(1, Math.ceil((h.life / HIT_MARK_LIFE) * 4) / 4) * 0.9);
      m.style.transform = `translate(-50%, -50%) translate(${Math.sin(a) * 40}vw, ${-Math.cos(a) * 38}vh) rotate(${a}rad)`;
    });
  }

  /** Contagem regressiva entre ondas: número grande no centro; null esconde. */
  private setCountdown(seconds: number | null): void {
    const n = seconds === null ? -1 : Math.max(1, Math.ceil(seconds));
    if (n === this.lastCountdown) return;
    this.lastCountdown = n;
    this.countdown.classList.toggle('visible', n > 0);
    if (n > 0) {
      setPixelText(this.countdownNum, String(n), 10);
      this.countdownNum.classList.toggle('urgent', n <= 3);
    }
  }

  /** Aviso central temporário ("ONDA 2", "Onda concluída" etc.). */
  showBanner(text: string, seconds = 2.5, sub?: string): void {
    this.banner.replaceChildren(pixelEl('span', 'banner-main', text, 6));
    if (sub) this.banner.appendChild(pixelEl('span', 'banner-sub', sub, 2));
    this.banner.classList.add('visible');
    this.bannerTimer = seconds;
  }

  /** Cartão de título da arena no canto ("1-2 · Refeitório"). */
  showTitleCard(text: string, seconds: number): void {
    this.titleCard.replaceChildren(pixelEl('span', 'title-card-text', text, 3));
    this.titleCard.classList.add('visible');
    this.titleTimer = seconds;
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
    window.removeEventListener('keydown', this.onMenuKey);
    this.settings.dispose();
    this.offSettings();
    this.rl.dispose();
    this.root.remove();
  }
}
