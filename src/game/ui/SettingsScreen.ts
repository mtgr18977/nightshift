import {
  CROSSHAIR_OPTIONS,
  LIMITS,
  PIXEL_OPTIONS,
  SETTINGS,
  onSettingsChange,
  resetSettings,
  updateSettings,
  type Settings,
} from '../settings/settings';
import { pixelEl, setPixelText } from './pixelFont';
import { sfx } from '../audio/Sound';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * Tela de ajustes, aberta pelo menu ou pela pausa. Cada controle grava na hora
 * (updateSettings), então não há botão "salvar": Voltar só fecha.
 */
export class SettingsScreen {
  readonly root: HTMLDivElement;
  private readonly refreshers: ((s: Readonly<Settings>) => void)[] = [];
  private readonly offSettings: () => void;
  private onClose: (() => void) | null = null;

  constructor() {
    this.root = el('div', 'screen screen-dim settings-screen');
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Ajustes');
    const panel = el('div', 'panel');
    panel.appendChild(pixelEl('h2', 'screen-title', 'AJUSTES', 4));

    const pct = (v: number) => `${Math.round(v * 100)}%`;
    panel.appendChild(pixelEl('span', 'menu-label', 'SOM', 2));
    const volRows = [
      this.slider('Volume geral', LIMITS.volume, (s) => s.masterVolume, (v) => ({ masterVolume: v }), pct),
      this.slider('Efeitos', LIMITS.volume, (s) => s.sfxVolume, (v) => ({ sfxVolume: v }), pct),
    ];
    const musicRow = this.slider('Música', LIMITS.volume, (s) => s.musicVolume, (v) => ({ musicVolume: v }), pct);
    // Ao soltar a barra, um som curto para ouvir o volume novo.
    for (const r of volRows) r.querySelector('input')?.addEventListener('change', () => sfx.play('kill'));
    panel.append(...volRows, musicRow);

    panel.appendChild(pixelEl('span', 'menu-label', 'MOUSE', 2));
    panel.appendChild(
      this.slider('Sensibilidade', LIMITS.sensitivity, (s) => s.sensitivity, (v) => ({ sensitivity: v }), (v) => `${v.toFixed(2)}×`),
    );
    panel.appendChild(this.toggle('Inverter eixo Y', (s) => s.invertY, (v) => ({ invertY: v })));

    panel.appendChild(pixelEl('span', 'menu-label', 'IMAGEM', 2));
    panel.appendChild(
      this.slider('Campo de visão', LIMITS.fovOffset, (s) => s.fovOffset, (v) => ({ fovOffset: v }), (v) => (v > 0 ? `+${v}` : String(v))),
    );
    panel.appendChild(el('p', 'hint settings-hint', 'Somado ao campo de visão do ritmo (Padrão 75°, Rápido 90°).'));
    panel.appendChild(this.choices('Pixels', PIXEL_OPTIONS, (s) => s.pixelHeight, (v) => ({ pixelHeight: v })));
    panel.appendChild(this.choices('Mira', CROSSHAIR_OPTIONS, (s) => s.crosshair, (v) => ({ crosshair: v })));
    panel.appendChild(this.toggle('Medidor de FPS', (s) => s.showFps, (v) => ({ showFps: v })));
    panel.appendChild(el('p', 'hint settings-hint', 'A tecla F3 também liga e desliga o medidor.'));

    const actions = el('div', 'settings-actions');
    const reset = this.button('Restaurar padrões', () => resetSettings());
    const back = this.button('Voltar', () => this.close(), true);
    actions.append(reset, back);
    panel.appendChild(actions);
    this.root.appendChild(panel);

    // Clique no fundo não pode chegar ao canvas (recapturaria o mouse).
    this.root.addEventListener('click', (e) => e.stopPropagation());
    this.offSettings = onSettingsChange((s) => this.refresh(s));
    this.refresh(SETTINGS);
  }

  get isOpen(): boolean {
    return this.root.classList.contains('visible');
  }

  open(onClose: () => void): void {
    this.onClose = onClose;
    this.refresh(SETTINGS);
    this.root.classList.add('visible');
    window.addEventListener('keydown', this.onKey);
    this.root.querySelector<HTMLElement>('input, button')?.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.classList.remove('visible');
    window.removeEventListener('keydown', this.onKey);
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offSettings();
    this.root.remove();
  }

  private refresh(s: Readonly<Settings>): void {
    for (const r of this.refreshers) r(s);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      e.preventDefault();
      this.close();
    }
  };

  private row(label: string): { row: HTMLDivElement; control: HTMLDivElement } {
    const row = el('div', 'setting');
    row.appendChild(pixelEl('span', 'setting-label', label, 2));
    const control = el('div', 'setting-control');
    row.appendChild(control);
    return { row, control };
  }

  private slider(
    label: string,
    lim: { min: number; max: number; step: number },
    get: (s: Readonly<Settings>) => number,
    patch: (v: number) => Partial<Settings>,
    fmt: (v: number) => string,
  ): HTMLDivElement {
    const { row, control } = this.row(label);
    const input = el('input', 'setting-range');
    input.type = 'range';
    input.min = String(lim.min);
    input.max = String(lim.max);
    input.step = String(lim.step);
    input.setAttribute('aria-label', label);
    const value = el('span', 'setting-value');
    input.addEventListener('input', () => updateSettings(patch(Number(input.value))));
    control.append(input, value);
    this.refreshers.push((s) => {
      const v = get(s);
      input.value = String(v);
      setPixelText(value, fmt(v), 2);
      // Preenchimento da trilha até o valor (o CSS lê --fill).
      input.style.setProperty('--fill', `${((v - lim.min) / (lim.max - lim.min)) * 100}%`);
    });
    return row;
  }

  private toggle(label: string, get: (s: Readonly<Settings>) => boolean, patch: (v: boolean) => Partial<Settings>): HTMLDivElement {
    const { row, control } = this.row(label);
    const b = el('button', 'btn choice setting-toggle');
    b.type = 'button';
    const text = el('span', 'btn-label');
    b.appendChild(text);
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => updateSettings(patch(!get(SETTINGS))));
    control.appendChild(b);
    this.refreshers.push((s) => {
      const on = get(s);
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
      setPixelText(text, on ? 'Sim' : 'Não', 2);
    });
    return row;
  }

  private choices<T extends string | number>(
    label: string,
    options: readonly { value: T; label: string }[],
    get: (s: Readonly<Settings>) => T,
    patch: (v: T) => Partial<Settings>,
  ): HTMLDivElement {
    const { row, control } = this.row(label);
    control.classList.add('setting-choices');
    const buttons = options.map((o) => {
      const b = el('button', 'btn choice');
      b.type = 'button';
      b.appendChild(pixelEl('span', 'btn-label', o.label, 2));
      b.setAttribute('aria-label', `${label}: ${o.label}`);
      b.addEventListener('click', () => updateSettings(patch(o.value)));
      control.appendChild(b);
      return b;
    });
    this.refreshers.push((s) => {
      const v = get(s);
      options.forEach((o, i) => {
        buttons[i].classList.toggle('selected', o.value === v);
        buttons[i].setAttribute('aria-pressed', String(o.value === v));
      });
    });
    return row;
  }

  private button(label: string, action: () => void, primary = false): HTMLButtonElement {
    const b = el('button', primary ? 'btn btn-primary' : 'btn');
    b.type = 'button';
    b.appendChild(pixelEl('span', 'btn-label', label, 2));
    b.setAttribute('aria-label', label);
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      action();
    });
    return b;
  }
}
