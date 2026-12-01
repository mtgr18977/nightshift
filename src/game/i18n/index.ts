/**
 * Idioma do jogo (inglês ou português). O idioma fica nos ajustes
 * (SETTINGS.language); `t()` devolve os textos do idioma atual.
 *
 * Telas montadas uma vez (HUD, ajustes) usam `Relabel` para trocar os textos
 * quando o jogador muda o idioma. Textos montados a cada quadro ou a cada
 * render (objetivo do HUD, menu) só precisam chamar `t()` de novo.
 */
import { SETTINGS, onSettingsChange, type Language } from '../settings/settings';
import { PT, type Strings } from './pt';
import { EN } from './en';

export type { Strings } from './pt';
export type { Language } from '../settings/settings';

const TABLES: Record<Language, Strings> = { en: EN, pt: PT };

/** Nome de cada idioma, sempre escrito no próprio idioma. */
export const LANGUAGE_OPTIONS: readonly { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'pt', label: 'Português' },
];

export function t(): Strings {
  return TABLES[SETTINGS.language] ?? EN;
}

export function language(): Language {
  return SETTINGS.language;
}

const listeners = new Set<() => void>();
let current: Language = SETTINGS.language;

/** Avisa quando o idioma muda. Devolve a função que desliga o aviso. */
export function onLanguageChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function applyDocument(): void {
  document.documentElement.lang = current === 'pt' ? 'pt-BR' : 'en';
  document.title = t().title;
}

onSettingsChange((s) => {
  if (s.language === current) return;
  current = s.language;
  applyDocument();
  for (const cb of listeners) cb();
});
applyDocument();

/** Lista de "reescreve este texto" de uma tela; roda tudo de novo ao trocar o idioma. */
export class Relabel {
  private readonly fns: (() => void)[] = [];
  private readonly off = onLanguageChange(() => this.run());

  /** Roda agora e de novo a cada troca de idioma. */
  add(fn: () => void): void {
    fn();
    this.fns.push(fn);
  }

  run(): void {
    for (const fn of this.fns) fn();
  }

  dispose(): void {
    this.off();
  }
}
