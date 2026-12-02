import {
  AIM_ASSIST_OPTIONS,
  CROSSHAIR_OPTIONS,
  WEAPON_SKIN_OPTIONS,
  LIMITS,
  PIXEL_OPTIONS,
  RESOLUTION_OPTIONS,
  SETTINGS,
  onSettingsChange,
  resetSettings,
  updateSettings,
  type Settings,
} from '../settings/settings';
import { pixelEl, setPixelText } from './pixelFont';
import { sfx } from '../audio/Sound';
import { LANGUAGE_OPTIONS, Relabel, t } from '../i18n';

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
  private readonly rl = new Relabel();
  private onClose: (() => void) | null = null;

  constructor() {
    const L = () => t().settings;
    this.root = el('div', 'screen screen-dim settings-screen');
    this.root.setAttribute('role', 'dialog');
    this.rl.add(() => this.root.setAttribute('aria-label', L().title));
    const panel = el('div', 'panel');
    panel.appendChild(this.ptext('h2', 'screen-title', () => L().title, 4));

    panel.appendChild(this.choices(() => L().language, LANGUAGE_OPTIONS.map((o) => ({ value: o.value, label: () => o.label })), (s) => s.language, (v) => ({ language: v })));

    const pct = (v: number) => `${Math.round(v * 100)}%`;
    panel.appendChild(this.ptext('span', 'menu-label', () => L().sound, 2));
    const volRows = [
      this.slider(() => L().master, LIMITS.volume, (s) => s.masterVolume, (v) => ({ masterVolume: v }), pct),
      this.slider(() => L().effects, LIMITS.volume, (s) => s.sfxVolume, (v) => ({ sfxVolume: v }), pct),
    ];
    const musicRow = this.slider(() => L().music, LIMITS.volume, (s) => s.musicVolume, (v) => ({ musicVolume: v }), pct);
    // Ao soltar a barra, um som curto para ouvir o volume novo.
    for (const r of volRows) r.querySelector('input')?.addEventListener('change', () => sfx.play('kill'));
    panel.append(...volRows, musicRow);

    panel.appendChild(this.ptext('span', 'menu-label', () => L().mouse, 2));
    panel.appendChild(
      this.slider(() => L().sensitivity, LIMITS.sensitivity, (s) => s.sensitivity, (v) => ({ sensitivity: v }), (v) => `${v.toFixed(2)}×`),
    );
    panel.appendChild(this.toggle(() => L().invertY, (s) => s.invertY, (v) => ({ invertY: v })));

    panel.appendChild(this.ptext('span', 'menu-label', () => L().controller, 2));
    panel.appendChild(
      this.slider(() => L().sensitivity, LIMITS.padSensitivity, (s) => s.padSensitivity, (v) => ({ padSensitivity: v }), (v) => `${v.toFixed(2)}×`),
    );
    panel.appendChild(this.choices(() => L().aimAssist, AIM_ASSIST_OPTIONS.map((v) => ({ value: v, label: () => L().aimAssistOptions[v] })), (s) => s.aimAssist, (v) => ({ aimAssist: v })));
    panel.appendChild(this.slider(() => L().vibration, LIMITS.vibration, (s) => s.vibration, (v) => ({ vibration: v }), (v) => (v <= 0 ? L().off : pct(v))));

    panel.appendChild(this.ptext('span', 'menu-label', () => L().image, 2));
    panel.appendChild(
      this.slider(() => L().fov, LIMITS.fovOffset, (s) => s.fovOffset, (v) => ({ fovOffset: v }), (v) => (v > 0 ? `+${v}` : String(v))),
    );
    panel.appendChild(this.hint(() => L().fovHint));
    panel.appendChild(this.choices(() => L().resolution, RESOLUTION_OPTIONS.map((v) => ({ value: v, label: () => L().resolutionOptions[v] })), (s) => s.resolution, (v) => ({ resolution: v })));
    const pixelsRow = this.choices(() => L().pixels, PIXEL_OPTIONS.map((v) => ({ value: v, label: () => L().pixelOptions[v] })), (s) => s.pixelHeight, (v) => ({ pixelHeight: v }));
    // O tamanho dos pixels só vale no Retrô.
    this.refreshers.push((s) => (pixelsRow.style.display = s.resolution === 'fullhd' ? 'none' : ''));
    panel.appendChild(pixelsRow);
    panel.appendChild(this.choices(() => L().crosshair, CROSSHAIR_OPTIONS.map((v) => ({ value: v, label: () => L().crosshairOptions[v] })), (s) => s.crosshair, (v) => ({ crosshair: v })));
    panel.appendChild(this.toggle(() => L().fps, (s) => s.showFps, (v) => ({ showFps: v })));
    panel.appendChild(this.hint(() => L().fpsHint));
    // Cor das armas: só aparece depois de achar as 5 canecas de um capítulo.
    const skinRow = this.choices(() => L().weaponSkin, WEAPON_SKIN_OPTIONS.map((v) => ({ value: v, label: () => L().weaponSkinOptions[v] })), (s) => s.weaponSkin, (v) => ({ weaponSkin: v }));
    this.refreshers.push((s) => (skinRow.style.display = s.weaponSkinUnlocked ? '' : 'none'));
    panel.appendChild(skinRow);

    const actions = el('div', 'settings-actions');
    const reset = this.button(() => L().reset, () => resetSettings());
    const back = this.button(() => L().back, () => this.close(), true);
    actions.append(reset, back);
    panel.appendChild(actions);
    this.root.appendChild(panel);

    // Clique no fundo não pode chegar ao canvas (recapturaria o mouse).
    this.root.addEventListener('click', (e) => e.stopPropagation());
    this.offSettings = onSettingsChange((s) => this.refresh(s));
    // Sim/Não dos interruptores também muda de idioma.
    this.rl.add(() => this.refresh(SETTINGS));
  }

  /** Texto pixel que acompanha o idioma. */
  private ptext<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, get: () => string, scale: number): HTMLElementTagNameMap[K] {
    const e = pixelEl(tag, cls, get(), scale);
    this.rl.add(() => setPixelText(e, get(), scale));
    return e;
  }

  private hint(get: () => string): HTMLParagraphElement {
    const p = el('p', 'hint settings-hint');
    this.rl.add(() => (p.textContent = get()));
    return p;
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
    this.rl.dispose();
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

  private row(label: () => string): { row: HTMLDivElement; control: HTMLDivElement } {
    const row = el('div', 'setting');
    row.appendChild(this.ptext('span', 'setting-label', label, 2));
    const control = el('div', 'setting-control');
    row.appendChild(control);
    return { row, control };
  }

  private slider(
    label: () => string,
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
    this.rl.add(() => input.setAttribute('aria-label', label()));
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

  private toggle(label: () => string, get: (s: Readonly<Settings>) => boolean, patch: (v: boolean) => Partial<Settings>): HTMLDivElement {
    const { row, control } = this.row(label);
    const b = el('button', 'btn choice setting-toggle');
    b.type = 'button';
    const text = el('span', 'btn-label');
    b.appendChild(text);
    b.setAttribute('role', 'switch');
    this.rl.add(() => b.setAttribute('aria-label', label()));
    b.addEventListener('click', () => updateSettings(patch(!get(SETTINGS))));
    control.appendChild(b);
    this.refreshers.push((s) => {
      const on = get(s);
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
      setPixelText(text, on ? t().settings.on : t().settings.off, 2);
    });
    return row;
  }

  private choices<T extends string | number>(
    label: () => string,
    options: readonly { value: T; label: () => string }[],
    get: (s: Readonly<Settings>) => T,
    patch: (v: T) => Partial<Settings>,
  ): HTMLDivElement {
    const { row, control } = this.row(label);
    control.classList.add('setting-choices');
    const buttons = options.map((o) => {
      const b = el('button', 'btn choice');
      b.type = 'button';
      b.appendChild(this.ptext('span', 'btn-label', o.label, 2));
      this.rl.add(() => b.setAttribute('aria-label', `${label()}: ${o.label()}`));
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

  private button(label: () => string, action: () => void, primary = false): HTMLButtonElement {
    const b = el('button', primary ? 'btn btn-primary' : 'btn');
    b.type = 'button';
    b.appendChild(this.ptext('span', 'btn-label', label, 2));
    this.rl.add(() => b.setAttribute('aria-label', label()));
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      action();
    });
    return b;
  }
}
