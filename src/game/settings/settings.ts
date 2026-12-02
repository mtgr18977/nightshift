/**
 * Ajustes do jogador, salvos no navegador (localStorage).
 * Se o armazenamento falhar (aba anônima, bloqueio), os ajustes valem só nesta sessão.
 *
 * `SETTINGS` é mutável e lido direto pelos sistemas (Player, Game, HUD).
 * Quem precisa reagir a uma troca (resolução, FOV, mira) usa `onSettingsChange`.
 */
const KEY = 'orbita.settings.v1';

/** Retrô = pixel art (~200 linhas); Full HD = 1080 linhas e texturas detalhadas. */
export type Resolution = 'retro' | 'fullhd';

export type CrosshairSize = 'pequena' | 'media' | 'grande';

/** Idioma dos textos do jogo (ver i18n). */
export type Language = 'en' | 'pt';

export interface Settings {
  language: Language;
  /** Multiplica a sensibilidade base do mouse (CONFIG.player.mouseSensitivity). */
  sensitivity: number;
  invertY: boolean;
  /** Multiplica a velocidade base do analógico direito. */
  padSensitivity: number;
  /** Assistência de mira com controle: 0 desligada, 1 leve, 2 padrão. */
  aimAssist: number;
  /** Força da vibração do controle (0 desliga). */
  vibration: number;
  /** Graus somados ao campo de visão do ritmo (Padrão 75, Rápido 90). */
  fovOffset: number;
  resolution: Resolution;
  /** Linhas internas da imagem pixel art: menos linhas = pixels maiores (só no Retrô). */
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
  /** Cor das armas: a de sempre ou a da caneca (liberada achando as 5 canecas de um capítulo). */
  weaponSkin: WeaponSkin;
  weaponSkinUnlocked: boolean;
}

export type WeaponSkin = 'padrao' | 'caneca';
export const WEAPON_SKIN_OPTIONS: readonly WeaponSkin[] = ['padrao', 'caneca'];

/** Idioma inicial: português se o navegador estiver em português, senão inglês. */
function browserLanguage(): Language {
  try {
    const tag = navigator.languages?.[0] ?? navigator.language ?? '';
    return tag.toLowerCase().startsWith('pt') ? 'pt' : 'en';
  } catch {
    return 'en';
  }
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  language: browserLanguage(),
  sensitivity: 1,
  invertY: false,
  padSensitivity: 1,
  aimAssist: 1,
  vibration: 0.75,
  fovOffset: 0,
  resolution: 'retro',
  pixelHeight: 200,
  crosshair: 'media',
  showFps: false,
  masterVolume: 0.8,
  sfxVolume: 1,
  musicVolume: 0.6,
  weaponSkin: 'padrao',
  weaponSkinUnlocked: false,
};

/** Limites dos controles da tela de ajustes. */
export const LIMITS = {
  sensitivity: { min: 0.2, max: 3, step: 0.05 },
  padSensitivity: { min: 0.3, max: 2.5, step: 0.05 },
  vibration: { min: 0, max: 1, step: 0.25 },
  fovOffset: { min: -15, max: 20, step: 1 },
  volume: { min: 0, max: 1, step: 0.05 },
} as const;

/** Os nomes das opções ficam em i18n (settings.pixelOptions, settings.crosshairOptions). */
export const PIXEL_OPTIONS: readonly number[] = [150, 200, 270];

export const RESOLUTION_OPTIONS: readonly Resolution[] = ['retro', 'fullhd'];
/** Assistência de mira: desligada, leve, padrão (nomes em i18n, settings.aimAssistOptions). */
export const AIM_ASSIST_OPTIONS: readonly number[] = [0, 1, 2];

export const CROSSHAIR_OPTIONS: readonly CrosshairSize[] = ['pequena', 'media', 'grande'];

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Aceita só valores conhecidos; o resto volta ao padrão. */
function sanitize(raw: Partial<Settings>): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw.sensitivity === 'number' && Number.isFinite(raw.sensitivity)) {
    s.sensitivity = clamp(raw.sensitivity, LIMITS.sensitivity.min, LIMITS.sensitivity.max);
  }
  if (typeof raw.invertY === 'boolean') s.invertY = raw.invertY;
  if (typeof raw.padSensitivity === 'number' && Number.isFinite(raw.padSensitivity)) {
    s.padSensitivity = clamp(raw.padSensitivity, LIMITS.padSensitivity.min, LIMITS.padSensitivity.max);
  }
  if (AIM_ASSIST_OPTIONS.includes(raw.aimAssist!)) s.aimAssist = raw.aimAssist!;
  if (typeof raw.vibration === 'number' && Number.isFinite(raw.vibration)) s.vibration = clamp(raw.vibration, 0, 1);
  if (typeof raw.fovOffset === 'number' && Number.isFinite(raw.fovOffset)) {
    s.fovOffset = Math.round(clamp(raw.fovOffset, LIMITS.fovOffset.min, LIMITS.fovOffset.max));
  }
  if (raw.language === 'en' || raw.language === 'pt') s.language = raw.language;
  if (RESOLUTION_OPTIONS.includes(raw.resolution!)) s.resolution = raw.resolution!;
  if (PIXEL_OPTIONS.includes(raw.pixelHeight!)) s.pixelHeight = raw.pixelHeight!;
  if (CROSSHAIR_OPTIONS.includes(raw.crosshair!)) s.crosshair = raw.crosshair!;
  if (typeof raw.showFps === 'boolean') s.showFps = raw.showFps;
  if (typeof raw.weaponSkinUnlocked === 'boolean') s.weaponSkinUnlocked = raw.weaponSkinUnlocked;
  if (s.weaponSkinUnlocked && WEAPON_SKIN_OPTIONS.includes(raw.weaponSkin!)) s.weaponSkin = raw.weaponSkin!;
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

/** Volta tudo ao padrão, menos o idioma e o que já foi liberado. */
export function resetSettings(): void {
  updateSettings({ ...DEFAULT_SETTINGS, language: SETTINGS.language, weaponSkinUnlocked: SETTINGS.weaponSkinUnlocked });
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(SETTINGS));
  } catch {
    /* sem armazenamento: fica só na memória */
  }
}
