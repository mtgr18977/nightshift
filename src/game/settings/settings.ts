/**
 * Ajustes do jogador, salvos no navegador (localStorage).
 * Se o armazenamento falhar (aba anônima, bloqueio), os ajustes valem só nesta sessão.
 *
 * `SETTINGS` é mutável e lido direto pelos sistemas (Player, Game, HUD).
 * Quem precisa reagir a uma troca (resolução, FOV, mira) usa `onSettingsChange`.
 */
const KEY = 'orbita.settings.v1';

export type CrosshairSize = 'pequena' | 'media' | 'grande';

export interface Settings {
  /** Multiplica a sensibilidade base do mouse (CONFIG.player.mouseSensitivity). */
  sensitivity: number;
  invertY: boolean;
  /** Graus somados ao campo de visão do ritmo (Padrão 75, Rápido 90). */
  fovOffset: number;
  /** Linhas internas da imagem pixel art: menos linhas = pixels maiores. */
  pixelHeight: number;
  crosshair: CrosshairSize;
  /** Medidor de FPS no canto (o mesmo da tecla F3). */
  showFps: boolean;
  /** Volume geral, 0 a 1. */
  masterVolume: number;
  /** Volume dos efeitos (tiros, passos, inimigos, interface), 0 a 1. */
  sfxVolume: number;
  /** Volume da música, 0 a 1. */
  musicVolume: number;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  sensitivity: 1,
  invertY: false,
  fovOffset: 0,
  pixelHeight: 200,
  crosshair: 'media',
  showFps: false,
  masterVolume: 0.8,
  sfxVolume: 1,
  musicVolume: 0.6,
};

/** Limites dos controles da tela de ajustes. */
export const LIMITS = {
  sensitivity: { min: 0.2, max: 3, step: 0.05 },
  fovOffset: { min: -15, max: 20, step: 1 },
  volume: { min: 0, max: 1, step: 0.05 },
} as const;

export const PIXEL_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 150, label: 'Grossos' },
  { value: 200, label: 'Padrão' },
  { value: 270, label: 'Finos' },
];

export const CROSSHAIR_OPTIONS: readonly { value: CrosshairSize; label: string }[] = [
  { value: 'pequena', label: 'Pequena' },
  { value: 'media', label: 'Média' },
  { value: 'grande', label: 'Grande' },
];

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Aceita só valores conhecidos; o resto volta ao padrão. */
function sanitize(raw: Partial<Settings>): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw.sensitivity === 'number' && Number.isFinite(raw.sensitivity)) {
    s.sensitivity = clamp(raw.sensitivity, LIMITS.sensitivity.min, LIMITS.sensitivity.max);
  }
  if (typeof raw.invertY === 'boolean') s.invertY = raw.invertY;
  if (typeof raw.fovOffset === 'number' && Number.isFinite(raw.fovOffset)) {
    s.fovOffset = Math.round(clamp(raw.fovOffset, LIMITS.fovOffset.min, LIMITS.fovOffset.max));
  }
  if (PIXEL_OPTIONS.some((o) => o.value === raw.pixelHeight)) s.pixelHeight = raw.pixelHeight!;
  if (CROSSHAIR_OPTIONS.some((o) => o.value === raw.crosshair)) s.crosshair = raw.crosshair!;
  if (typeof raw.showFps === 'boolean') s.showFps = raw.showFps;
  for (const k of ['masterVolume', 'sfxVolume', 'musicVolume'] as const) {
    const v = raw[k];
    if (typeof v === 'number' && Number.isFinite(v)) s[k] = clamp(v, 0, 1);
  }
  return s;
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sanitize(JSON.parse(raw) as Partial<Settings>);
  } catch {
    /* sem armazenamento ou JSON quebrado: padrões */
  }
  return { ...DEFAULT_SETTINGS };
}

export const SETTINGS: Settings = load();

const listeners = new Set<(s: Readonly<Settings>) => void>();

export function onSettingsChange(cb: (s: Readonly<Settings>) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Troca um ou mais ajustes, salva e avisa quem escuta. */
export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(SETTINGS, sanitize({ ...SETTINGS, ...patch }));
  save();
  for (const cb of listeners) cb(SETTINGS);
}

export function resetSettings(): void {
  updateSettings({ ...DEFAULT_SETTINGS });
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(SETTINGS));
  } catch {
    /* sem armazenamento: fica só na memória */
  }
}
