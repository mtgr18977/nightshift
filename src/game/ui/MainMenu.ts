import { pixelEl } from './pixelFont';

/** Uma opção de escolha (fase, dificuldade, ritmo). */
export interface MenuOption {
  id: string;
  label: string;
  hint: string;
  locked: boolean;
  /** Fase já vencida (marca ao lado). */
  cleared?: boolean;
}

/** Um perfil na tela de perfis. */
export interface MenuSlot {
  slot: number;
  /** "3/5 FASES" ou "VAZIO". */
  title: string;
  /** Uma linha: jogo salvo e quando. */
  detail: string;
  empty: boolean;
  active: boolean;
}

/** O que o menu mostra. */
export interface MenuModel {
  levels: MenuOption[];
  selectedLevel: string;
  difficulties: MenuOption[];
  selectedDifficulty: string;
  /** Ritmo: Padrão ou Rápido (independente da dificuldade). */
  paces: MenuOption[];
  selectedPace: string;
  /** Perfil em uso (0..). */
  slot: number;
  /** Fases vencidas no perfil ("3/5"). */
  clearedLabel: string;
  /** Jogo salvo do perfil, para o botão Continuar (null = nenhum). */
  continueInfo: string | null;
  slots: MenuSlot[];
}

export interface MenuActions {
  onStart: () => void;
  onContinue: () => void;
  onSelectLevel: (id: string) => void;
  onSelectDifficulty: (id: string) => void;
  onSelectPace: (id: string) => void;
  onSelectSlot: (slot: number) => void;
  onEraseSlot: (slot: number) => void;
  onSettings: () => void;
}

type Page = 'home' | 'level' | 'difficulty' | 'pace' | 'ready' | 'slots' | 'controls';

/** Ordem das etapas de "Nova partida"; Voltar anda para trás nela. */
const STEPS: Page[] = ['level', 'difficulty', 'pace', 'ready'];
const STEP_NAMES = ['FASE', 'DIFICULDADE', 'RITMO', 'JOGAR'];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label: string, action: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', `btn ${cls}`.trim());
  b.type = 'button';
  b.appendChild(pixelEl('span', 'btn-label', label, 2));
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    action();
  });
  return b;
}

/**
 * Menu inicial em etapas: uma escolha por tela, sem rolagem.
 *
 *   Início ─ Continuar
 *          ├ Nova partida: Fase > Dificuldade > Ritmo > Jogar
 *          ├ Perfis (3 jogos salvos)
 *          ├ Ajustes
 *          └ Controles
 *
 * Esc ou Voltar sobe uma etapa.
 */
export class MainMenu {
  readonly root: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private page: Page = 'home';
  private model: MenuModel | null = null;
  /** Perfil com "Apagar" esperando confirmação. */
  private confirmErase = -1;

  constructor(private readonly actions: MenuActions) {
    this.root = el('div', 'screen main-menu');
    this.panel = el('div', 'panel menu-panel');
    this.root.appendChild(this.panel);
    this.root.addEventListener('click', (e) => e.stopPropagation());
  }

  setModel(m: MenuModel): void {
    this.model = m;
    this.render(false);
  }

  /** Volta para a tela inicial (ao entrar no menu). */
  reset(): void {
    this.page = 'home';
    this.confirmErase = -1;
    this.render(true);
  }

  /** Esc: sobe uma etapa. Devolve false se já estava no início. */
  back(): boolean {
    if (this.page === 'home') return false;
    const i = STEPS.indexOf(this.page);
    this.go(i > 0 ? STEPS[i - 1] : 'home');
    return true;
  }

  focusPrimary(): void {
    const b = this.panel.querySelector<HTMLButtonElement>('.btn-primary:not(:disabled), .btn.selected:not(:disabled)')
      ?? this.panel.querySelector<HTMLButtonElement>('.btn:not(:disabled)');
    b?.focus();
  }

  private go(page: Page): void {
    this.page = page;
    this.confirmErase = -1;
    this.render(true);
  }

  private render(focus: boolean): void {
    const m = this.model;
    if (!m) return;
    const kids: HTMLElement[] = [];
    switch (this.page) {
      case 'home':
        kids.push(...this.home(m));
        break;
      case 'level':
        kids.push(...this.choiceStep(0, m.levels, m.selectedLevel, (id) => this.actions.onSelectLevel(id)));
        break;
      case 'difficulty':
        kids.push(...this.choiceStep(1, m.difficulties, m.selectedDifficulty, (id) => this.actions.onSelectDifficulty(id)));
        break;
      case 'pace':
        kids.push(...this.choiceStep(2, m.paces, m.selectedPace, (id) => this.actions.onSelectPace(id)));
        break;
      case 'ready':
        kids.push(...this.ready(m));
        break;
      case 'slots':
        kids.push(...this.slots(m));
        break;
      case 'controls':
        kids.push(...this.controls());
        break;
    }
    this.panel.dataset.page = this.page;
    this.panel.replaceChildren(...kids);
    if (focus) this.focusPrimary();
  }

  // ---------------------------------------------------------------- telas

  private home(m: MenuModel): HTMLElement[] {
    const out: HTMLElement[] = [pixelEl('h1', 'title', 'ORBITA', 9), pixelEl('p', 'subtitle', 'Última Vigília', 2)];
    const profile = el('button', 'profile-chip');
    profile.type = 'button';
    profile.append(pixelEl('span', 'chip-k', `PERFIL ${m.slot + 1}`, 2), pixelEl('span', 'chip-v', `${m.clearedLabel} FASES`, 2));
    profile.setAttribute('aria-label', `Perfil ${m.slot + 1}, ${m.clearedLabel} fases vencidas. Trocar perfil`);
    profile.addEventListener('click', (e) => {
      e.stopPropagation();
      this.go('slots');
    });
    out.push(profile);

    const list = el('div', 'menu-list');
    if (m.continueInfo) {
      const c = button('Continuar', () => this.actions.onContinue(), 'btn-primary btn-two');
      c.appendChild(el('span', 'btn-sub', m.continueInfo));
      list.appendChild(c);
    }
    list.appendChild(button('Nova partida', () => this.go('level'), m.continueInfo ? '' : 'btn-primary'));
    list.appendChild(button('Perfis', () => this.go('slots')));
    const row = el('div', 'menu-row');
    row.append(button('Ajustes', () => this.actions.onSettings()), button('Controles', () => this.go('controls')));
    list.appendChild(row);
    out.push(list);
    out.push(el('p', 'hint', 'O jogo salva sozinho ao fim de cada onda e a cada objetivo cumprido.'));
    return out;
  }

  /** Cabeçalho "NOVA PARTIDA" com as 4 etapas, a atual acesa. */
  private stepper(step: number): HTMLElement[] {
    const bar = el('ol', 'stepper');
    STEP_NAMES.forEach((name, i) => {
      const li = el('li', i === step ? 'on' : i < step ? 'done' : '');
      li.appendChild(pixelEl('span', 'step-n', String(i + 1), 2));
      li.appendChild(pixelEl('span', 'step-name', name, 1));
      bar.appendChild(li);
    });
    return [pixelEl('h2', 'screen-title', 'NOVA PARTIDA', 3), bar];
  }

  private choiceStep(step: number, options: MenuOption[], selected: string, pick: (id: string) => void): HTMLElement[] {
    const list = el('div', `option-list option-list-${options.length}`);
    for (const o of options) {
      const b = el('button', 'btn option');
      b.type = 'button';
      const head = el('span', 'option-head');
      head.appendChild(pixelEl('span', 'btn-label', o.label, 2));
      if (o.cleared) head.appendChild(pixelEl('span', 'option-tag', 'VENCIDA', 1));
      if (o.locked) head.appendChild(pixelEl('span', 'option-tag locked-tag', 'BLOQUEADA', 1));
      b.append(head, el('span', 'option-hint', o.hint));
      b.disabled = o.locked;
      b.classList.toggle('selected', o.id === selected);
      b.classList.toggle('locked', o.locked);
      if (o.id === 'rapido') b.classList.add('fast');
      b.setAttribute('aria-pressed', String(o.id === selected));
      b.setAttribute('aria-label', `${o.label}. ${o.hint}`);
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (o.locked) return;
        pick(o.id);
        this.go(STEPS[step + 1]);
      });
      list.appendChild(b);
    }
    return [...this.stepper(step), list, this.nav(() => this.go(STEPS[step + 1]))];
  }

  /** Rodapé: Voltar e Próximo (Próximo mantém a escolha atual). */
  private nav(next: (() => void) | null): HTMLElement {
    const row = el('div', 'menu-row menu-nav');
    row.appendChild(button('Voltar', () => this.back()));
    if (next) row.appendChild(button('Próximo', next));
    return row;
  }

  private ready(m: MenuModel): HTMLElement[] {
    const find = (list: MenuOption[], id: string) => list.find((o) => o.id === id);
    const level = find(m.levels, m.selectedLevel);
    const rows: [string, string, Page][] = [
      ['FASE', level?.label ?? '', 'level'],
      ['DIFICULDADE', find(m.difficulties, m.selectedDifficulty)?.label ?? '', 'difficulty'],
      ['RITMO', find(m.paces, m.selectedPace)?.label ?? '', 'pace'],
    ];
    const t = el('table', 'stats summary');
    const body = el('tbody');
    for (const [k, v, page] of rows) {
      const tr = el('tr');
      const th = el('th');
      th.appendChild(pixelEl('span', 'stat-k', k, 2));
      const td = el('td');
      const edit = el('button', 'link-btn');
      edit.type = 'button';
      edit.appendChild(pixelEl('span', 'stat-v', v, 2));
      edit.setAttribute('aria-label', `${k}: ${v}. Trocar`);
      edit.addEventListener('click', (e) => {
        e.stopPropagation();
        this.go(page);
      });
      td.appendChild(edit);
      tr.append(th, td);
      body.appendChild(tr);
    }
    t.appendChild(body);
    const out: HTMLElement[] = [...this.stepper(3), t, el('p', 'lead', level?.hint ?? '')];
    out.push(button('Jogar', () => this.actions.onStart(), 'btn-primary btn-big'));
    if (m.continueInfo) out.push(el('p', 'hint warn-hint', `Isto substitui o jogo salvo deste perfil (${m.continueInfo}).`));
    out.push(el('p', 'hint', 'Clique em Jogar para capturar o mouse. Esc libera o cursor e pausa.'));
    out.push(this.nav(null));
    return out;
  }

  private slots(m: MenuModel): HTMLElement[] {
    const list = el('div', 'slot-list');
    for (const s of m.slots) {
      const card = el('div', 'slot-card');
      card.classList.toggle('active', s.active);
      const pick = el('button', 'btn slot-pick');
      pick.type = 'button';
      const head = el('span', 'option-head');
      head.appendChild(pixelEl('span', 'btn-label', `PERFIL ${s.slot + 1}`, 2));
      head.appendChild(pixelEl('span', 'option-tag', s.title, 1));
      if (s.active) head.appendChild(pixelEl('span', 'option-tag on-tag', 'EM USO', 1));
      pick.append(head, el('span', 'option-hint', s.detail));
      pick.classList.toggle('selected', s.active);
      pick.setAttribute('aria-label', `Perfil ${s.slot + 1}. ${s.title}. ${s.detail}`);
      pick.addEventListener('click', (e) => {
        e.stopPropagation();
        this.actions.onSelectSlot(s.slot);
        this.go('home');
      });
      card.appendChild(pick);
      if (!s.empty) {
        card.classList.add('has-erase');
        const confirming = this.confirmErase === s.slot;
        const erase = button(confirming ? 'Confirmar' : 'Apagar', () => {
          if (confirming) {
            this.confirmErase = -1;
            this.actions.onEraseSlot(s.slot);
          } else {
            this.confirmErase = s.slot;
            this.render(false);
          }
        }, confirming ? 'btn-erase confirm' : 'btn-erase');
        card.appendChild(erase);
      }
      list.appendChild(card);
    }
    return [
      pixelEl('h2', 'screen-title', 'PERFIS', 3),
      el('p', 'hint', 'Cada perfil guarda as fases vencidas e um jogo em andamento.'),
      list,
      this.nav(null),
    ];
  }

  private controls(): HTMLElement[] {
    const t = el('table', 'controls');
    const rows: [string, string][] = [
      ['W A S D', 'Mover'], ['Mouse', 'Olhar'], ['Clique esquerdo', 'Atirar (no lança-arco, segure e solte)'],
      ['1 2 3 4', 'Rifle, Espalhador, Lança-arco, Morteiro'], ['Roda / Q', 'Próxima arma / arma anterior'],
      ['R', 'Recarregar'], ['Shift', 'Correr'], ['Espaço', 'Pular (no Rápido, segure para encadear)'],
      ['E', 'Usar (válvulas)'], ['Esc', 'Pausar'],
    ];
    for (const [k, v] of rows) {
      const tr = el('tr');
      const td1 = el('td');
      td1.appendChild(el('kbd', undefined, k));
      tr.append(td1, el('td', undefined, v));
      t.appendChild(tr);
    }
    return [pixelEl('h2', 'screen-title', 'CONTROLES', 3), t, this.nav(null)];
  }
}

