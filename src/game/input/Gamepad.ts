/**
 * Controles de console pela Gamepad API (mapeamento "standard" do navegador).
 *
 * O jogo lê os botões pela posição (0 = o de baixo), então no controle do
 * Switch o botão de pular aparece como B, e no PlayStation como ✕.
 * Também cuida da vibração (Chrome e Edge) e da curva dos analógicos.
 */
import { SETTINGS } from '../settings/settings';

/** Índices do mapeamento "standard". */
export const B = {
  south: 0,
  east: 1,
  west: 2,
  north: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  select: 8,
  start: 9,
  l3: 10,
  r3: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

export type Family = 'xbox' | 'playstation' | 'nintendo';

/** Nome de cada botão (os nomes do PlayStation e do Switch seguem a posição). */
const NAMES: Record<Family, Record<string, string>> = {
  xbox: { south: 'A', east: 'B', west: 'X', north: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', start: 'MENU', select: 'VIEW' },
  playstation: { south: '✕', east: '○', west: '□', north: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', start: 'OPTIONS', select: 'CREATE' },
  nintendo: { south: 'B', east: 'A', west: 'Y', north: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', start: '+', select: '−' },
};

export type ButtonName = keyof typeof B | 'ls' | 'rs' | 'dpad';

export interface Stick {
  x: number;
  y: number;
}

/** Zona morta radial e curva de resposta. Devolve o vetor corrigido (0 a 1). */
export function shapeStick(x: number, y: number, dead: number, power: number): Stick {
  const len = Math.hypot(x, y);
  if (len < dead) return { x: 0, y: 0 };
  const t = Math.min(1, (len - dead) / (1 - dead - 0.04)) ** power;
  return { x: (x / len) * t, y: (y / len) * t };
}

function familyOf(id: string): Family {
  const s = id.toLowerCase();
  if (s.includes('054c') || s.includes('sony') || s.includes('dualsense') || s.includes('dualshock') || s.includes('wireless controller')) return 'playstation';
  if (s.includes('057e') || s.includes('nintendo') || s.includes('pro controller') || s.includes('joy-con')) return 'nintendo';
  return 'xbox';
}

interface VibrationActuator {
  playEffect(type: 'dual-rumble', params: { duration: number; strongMagnitude: number; weakMagnitude: number; startDelay?: number }): Promise<unknown>;
}

export class GamepadInput {
  /** O último aparelho usado foi um controle. */
  using = false;
  family: Family = 'xbox';
  /** Há algum controle ligado. */
  connected = false;
  /** Analógicos crus (−1 a 1; y positivo = para baixo, como na API). */
  left: Stick = { x: 0, y: 0 };
  right: Stick = { x: 0, y: 0 };
  /** O controle em uso desconectou (quem joga pausa e limpa). */
  lost = false;

  private index = -1;
  private down: boolean[] = [];
  private prev: boolean[] = [];
  private readonly listeners = new Set<() => void>();

  constructor() {
    // Teclado ou mouse de novo: os avisos voltam a mostrar as teclas.
    const toKeyboard = (e: Event) => {
      if ((e as KeyboardEvent).isTrusted === false) return;
      this.setUsing(false);
    };
    window.addEventListener('keydown', toKeyboard, true);
    window.addEventListener('mousedown', toKeyboard, true);
    window.addEventListener('gamepaddisconnected', (e) => {
      if ((e as GamepadEvent).gamepad.index === this.index) {
        if (this.using) this.lost = true;
        this.index = -1;
      }
    });
  }

  /** Avisa quando muda de teclado para controle ou de família. */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Lê o estado dos controles. Chamar uma vez por quadro. */
  poll(): void {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    let active: Gamepad | null = null;
    let any = false;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      any = true;
      const touched = p.buttons.some((b) => b.pressed) || Math.hypot(p.axes[0] ?? 0, p.axes[1] ?? 0) > 0.5 || Math.hypot(p.axes[2] ?? 0, p.axes[3] ?? 0) > 0.5;
      if (touched && p.index !== this.index) {
        this.index = p.index;
        this.down = [];
      }
      if (p.index === this.index) active = p;
    }
    if (!active && any) {
      for (const p of pads) {
        if (p && p.connected) {
          active = p;
          this.index = p.index;
          break;
        }
      }
    }
    this.connected = any;
    this.prev = this.down;
    if (!active) {
      this.down = [];
      this.left = { x: 0, y: 0 };
      this.right = { x: 0, y: 0 };
      return;
    }
    this.down = active.buttons.map((b) => b.pressed || b.value > 0.5);
    this.left = { x: active.axes[0] ?? 0, y: active.axes[1] ?? 0 };
    this.right = { x: active.axes[2] ?? 0, y: active.axes[3] ?? 0 };
    const fam = familyOf(active.id);
    const pressedNow = this.down.some((d, i) => d && !this.prev[i]);
    const moved = Math.hypot(this.left.x, this.left.y) > 0.5 || Math.hypot(this.right.x, this.right.y) > 0.5;
    if (fam !== this.family) {
      this.family = fam;
      this.emit();
    }
    if (pressedNow || moved) this.setUsing(true);
  }

  isDown(b: number): boolean {
    return !!this.down[b];
  }

  /** Apertou neste quadro. */
  wasPressed(b: number): boolean {
    return !!this.down[b] && !this.prev[b];
  }

  wasReleased(b: number): boolean {
    return !this.down[b] && !!this.prev[b];
  }

  anyPressed(): boolean {
    return this.down.some((d, i) => d && !this.prev[i]);
  }

  anyReleased(): boolean {
    return this.prev.some((d, i) => d && !this.down[i]);
  }

  anyDown(): boolean {
    return this.down.some((d) => d);
  }

  /** Nome do botão no controle em uso. */
  name(b: ButtonName): string {
    if (b === 'ls') return 'LS';
    if (b === 'rs') return 'RS';
    if (b === 'l3') return 'L3';
    if (b === 'dpad') return 'D-PAD';
    return NAMES[this.family][b] ?? b.toUpperCase();
  }

  /** Vibração: motor forte (grave), motor fraco (agudo), duração em segundos. */
  rumble(strong: number, weak: number, secs: number): void {
    const k = SETTINGS.vibration;
    if (k <= 0 || !this.using || this.index < 0) return;
    const p = navigator.getGamepads?.()[this.index];
    const act = (p as unknown as { vibrationActuator?: VibrationActuator } | null)?.vibrationActuator;
    if (!act?.playEffect) return;
    act
      .playEffect('dual-rumble', {
        duration: Math.round(secs * 1000),
        strongMagnitude: Math.min(1, strong * k),
        weakMagnitude: Math.min(1, weak * k),
      })
      .catch(() => undefined);
  }

  private setUsing(v: boolean): void {
    if (this.using === v) return;
    this.using = v;
    document.documentElement.classList.toggle('using-pad', v);
    this.emit();
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }
}

/** O controle do jogo (um só para tudo: jogo, menus e vibração). */
export const pad = new GamepadInput();
