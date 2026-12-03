import { filterProfileName, PROFILE_NAME_MAX } from '../levels/progress';
import { pixelEl } from './pixelFont';
import { t } from '../i18n';
import { pad, type ButtonName } from '../input/Gamepad';

/** Uma opção de escolha (fase, dificuldade, ritmo). */
export interface MenuOption {
  id: string;
  label: string;
  hint: string;
  locked: boolean;
  /** Fase já vencida (marca ao lado). */
  cleared?: boolean;
  /** Texto da marca de vencida, quando não é o padrão ("VENCIDO" para capítulo). */
  clearedTag?: string;
}

/** Um perfil na tela de perfis. */
export interface MenuSlot {
  slot: number;
  /** Nome dado pelo jogador (undefined = "Perfil N"). */
  name?: string;
  /** "3/5 FASES" ou "VAZIO". */
  title: string;
  /** Uma linha: jogo salvo e quando. */
  detail: string;
  empty: boolean;
  active: boolean;
}

/** O que o menu mostra. */
export interface MenuModel {
  chapters: MenuOption[];
  selectedChapter: string;
  /** Arenas do capítulo escolhido. */
  levels: MenuOption[];
  selectedLevel: string;
  difficulties: MenuOption[];
  selectedDifficulty: string;
  /** Ritmo: Padrão ou Rápido (independente da dificuldade). */
  paces: MenuOption[];
  selectedPace: string;
  /** Perfil em uso (0..). */
  slot: number;
  /** Nome do perfil em uso, se tiver. */
  slotName?: string;
  /** Fases vencidas no perfil ("3/5"). */
  clearedLabel: string;
  /** Jogo salvo do perfil, para o botão Continuar (null = nenhum). */
  continueInfo: string | null;
  slots: MenuSlot[];
}

export interface MenuActions {
  onStart: () => void;
  onContinue: () => void;
  onSelectChapter: (id: string) => void;
  onSelectLevel: (id: string) => void;
  onSelectDifficulty: (id: string) => void;
  onSelectPace: (id: string) => void;
  onSelectSlot: (slot: number) => void;
  onEraseSlot: (slot: number) => void;
  onRenameSlot: (slot: number, name: string) => void;
  onSettings: () => void;
}

type Page = 'home' | 'chapter' | 'level' | 'difficulty' | 'pace' | 'ready' | 'slots' | 'controls';

/** Ordem das etapas de "Nova partida"; Voltar anda para trás nela. */
const STEPS: Page[] = ['chapter', 'level', 'difficulty', 'pace', 'ready'];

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
 *          ├ Nova partida: Capítulo > Fase > Dificuldade > Ritmo > Jogar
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
  /** Perfil com o campo de nome aberto (-1 = nenhum). */
  private renaming = -1;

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
    this.renaming = -1;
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
    this.renaming = -1;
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
      case 'chapter':
        kids.push(...this.choiceStep(0, m.chapters, m.selectedChapter, (id) => this.actions.onSelectChapter(id)));
        break;
      case 'level':
        kids.push(...this.choiceStep(1, m.levels, m.selectedLevel, (id) => this.actions.onSelectLevel(id)));
        break;
      case 'difficulty':
        kids.push(...this.choiceStep(2, m.difficulties, m.selectedDifficulty, (id) => this.actions.onSelectDifficulty(id)));
        break;
      case 'pace':
        kids.push(...this.choiceStep(3, m.paces, m.selectedPace, (id) => this.actions.onSelectPace(id)));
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
    const T = t().menu;
    const name = t().title;
    // Maior escala que cabe no painel (5 px por letra + 1 de espaço; até 9).
    const cols = [...name].length * 6 - 1;
    const out: HTMLElement[] = [pixelEl('h1', 'title', name, Math.max(4, Math.min(9, Math.floor(400 / cols))))];
    const profile = el('button', 'profile-chip');
    profile.type = 'button';
    const label = m.slotName ?? T.profile(m.slot + 1);
    profile.append(pixelEl('span', 'chip-k', label, 2), pixelEl('span', 'chip-v', T.levelsCleared(m.clearedLabel), 2));
    profile.setAttribute('aria-label', T.profileAria(label, m.clearedLabel));
    profile.addEventListener('click', (e) => {
      e.stopPropagation();
      this.go('slots');
    });
    out.push(profile);

    const list = el('div', 'menu-list');
    if (m.continueInfo) {
      const c = button(T.continue, () => this.actions.onContinue(), 'btn-primary btn-two');
      c.appendChild(el('span', 'btn-sub', m.continueInfo));
      list.appendChild(c);
    }
    list.appendChild(button(T.newGame, () => this.go('chapter'), m.continueInfo ? '' : 'btn-primary'));
    list.appendChild(button(T.profiles, () => this.go('slots')));
    const row = el('div', 'menu-row');
    row.append(button(T.settings, () => this.actions.onSettings()), button(T.controls, () => this.go('controls')));
    list.appendChild(row);
    out.push(list);
    out.push(el('p', 'hint', T.autosaveHint));
    return out;
  }

  /** Cabeçalho "NOVA PARTIDA" com as 5 etapas, a atual acesa. */
  private stepper(step: number): HTMLElement[] {
    const bar = el('ol', 'stepper');
    t().menu.steps.forEach((name, i) => {
      const li = el('li', i === step ? 'on' : i < step ? 'done' : '');
      li.appendChild(pixelEl('span', 'step-n', String(i + 1), 2));
      li.appendChild(pixelEl('span', 'step-name', name, 1));
      bar.appendChild(li);
    });
    return [pixelEl('h2', 'screen-title', t().menu.newGameTitle, 3), bar];
  }

  private choiceStep(step: number, options: MenuOption[], selected: string, pick: (id: string) => void): HTMLElement[] {
    const list = el('div', `option-list option-list-${options.length}`);
    for (const o of options) {
      const b = el('button', 'btn option');
      b.type = 'button';
      const head = el('span', 'option-head');
      head.appendChild(pixelEl('span', 'btn-label', o.label, 2));
      if (o.cleared) head.appendChild(pixelEl('span', 'option-tag', o.clearedTag ?? t().menu.cleared, 1));
      if (o.locked) head.appendChild(pixelEl('span', 'option-tag locked-tag', t().menu.locked, 1));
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
    row.appendChild(button(t().menu.back, () => this.back()));
    if (next) row.appendChild(button(t().menu.next, next));
    return row;
  }

  private ready(m: MenuModel): HTMLElement[] {
    const find = (list: MenuOption[], id: string) => list.find((o) => o.id === id);
    const level = find(m.levels, m.selectedLevel);
    const T = t().menu;
    const rows: [string, string, Page][] = [
      [T.steps[0], find(m.chapters, m.selectedChapter)?.label ?? '', 'chapter'],
      [T.steps[1], level?.label ?? '', 'level'],
      [T.steps[2], find(m.difficulties, m.selectedDifficulty)?.label ?? '', 'difficulty'],
      [T.steps[3], find(m.paces, m.selectedPace)?.label ?? '', 'pace'],
    ];
    const table = el('table', 'stats summary');
    const body = el('tbody');
    for (const [k, v, page] of rows) {
      const tr = el('tr');
      const th = el('th');
      th.appendChild(pixelEl('span', 'stat-k', k, 2));
      const td = el('td');
      const edit = el('button', 'link-btn');
      edit.type = 'button';
      edit.appendChild(pixelEl('span', 'stat-v', v, 2));
      edit.setAttribute('aria-label', T.change(k, v));
      edit.addEventListener('click', (e) => {
        e.stopPropagation();
        this.go(page);
      });
      td.appendChild(edit);
      tr.append(th, td);
      body.appendChild(tr);
    }
    table.appendChild(body);
    const out: HTMLElement[] = [...this.stepper(4), table, el('p', 'lead', level?.hint ?? '')];
    out.push(button(T.play, () => this.actions.onStart(), 'btn-primary btn-big'));
    if (m.continueInfo) out.push(el('p', 'hint warn-hint', T.replacesSave(m.continueInfo)));
    out.push(el('p', 'hint', T.playHint));
    out.push(this.nav(null));
    return out;
  }

  private slots(m: MenuModel): HTMLElement[] {
    const T = t().menu;
    const list = el('div', 'slot-list');
    for (const s of m.slots) {
      const card = el('div', 'slot-card');
      card.classList.toggle('active', s.active);
      const pick = el('button', 'btn slot-pick');
      pick.type = 'button';
      const head = el('span', 'option-head');
      const label = s.name ?? T.profile(s.slot + 1);
      head.appendChild(pixelEl('span', 'btn-label', label, 2));
      head.appendChild(pixelEl('span', 'option-tag', s.title, 1));
      if (s.active) head.appendChild(pixelEl('span', 'option-tag on-tag', T.inUse, 1));
      pick.append(head, el('span', 'option-hint', s.detail));
      pick.classList.toggle('selected', s.active);
      pick.setAttribute('aria-label', T.slotAria(label, s.title, s.detail));
      pick.addEventListener('click', (e) => {
        e.stopPropagation();
        this.actions.onSelectSlot(s.slot);
        this.go('home');
      });
      card.appendChild(pick);
      if (this.renaming === s.slot) {
        card.appendChild(this.nameField(s));
      } else {
        const rename = button(T.rename, () => {
          this.renaming = s.slot;
          this.confirmErase = -1;
          this.render(false);
          this.panel.querySelector<HTMLInputElement>('.name-input')?.focus();
        }, 'btn-rename');
        card.classList.add('has-rename');
        card.appendChild(rename);
      }
      if (!s.empty) {
        card.classList.add('has-erase');
        const confirming = this.confirmErase === s.slot;
        const erase = button(confirming ? T.confirm : T.erase, () => {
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
      pixelEl('h2', 'screen-title', T.profilesTitle, 3),
      el('p', 'hint', T.profilesHint),
      list,
      this.nav(null),
    ];
  }

  /** Campo para digitar o nome do perfil. Enter salva, Esc cancela. */
  private nameField(s: MenuSlot): HTMLElement {
    const T = t().menu;
    const form = el('form', 'name-form');
    const input = el('input', 'name-input');
    input.type = 'text';
    input.maxLength = PROFILE_NAME_MAX;
    input.value = s.name ?? '';
    input.placeholder = T.profile(s.slot + 1);
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', T.nameAria);
    // Mostra já em maiúsculas e só com o que a fonte do jogo desenha.
    input.addEventListener('input', () => {
      const clean = filterProfileName(input.value);
      if (clean !== input.value) input.value = clean;
    });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.renaming = -1;
        this.render(true);
      }
    });
    const save = button(T.confirm, () => form.requestSubmit(), 'btn-rename confirm');
    save.type = 'submit';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.renaming = -1;
      this.actions.onRenameSlot(s.slot, input.value);
    });
    form.append(input, save);
    return form;
  }

  private controls(): HTMLElement[] {
    const table = el('table', 'controls');
    const rows = t().menu.controlRows;
    // Com um controle ligado, uma coluna com os botões dele.
    const n = (b: ButtonName) => pad.name(b);
    const padRows = [
      n('ls'),
      n('rs'),
      n('rt'),
      n('dpad'),
      `${n('rb')} ${n('lb')} / ${n('north')}`,
      n('west'),
      `${n('lt')} / ${n('l3')}`,
      n('south'),
      n('west'),
      `${n('start')} / ${n('select')}`,
    ];
    rows.forEach(([k, v], i) => {
      const tr = el('tr');
      const td1 = el('td');
      td1.appendChild(el('kbd', undefined, k));
      tr.appendChild(td1);
      if (pad.connected) {
        const td2 = el('td');
        td2.appendChild(el('kbd', 'pad-key', padRows[i] ?? ''));
        tr.appendChild(td2);
      }
      tr.appendChild(el('td', undefined, v));
      table.appendChild(tr);
    });
    return [pixelEl('h2', 'screen-title', t().menu.controlsTitle, 3), table, this.nav(null)];
  }
}

