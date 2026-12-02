/**
 * Menus com o controle: o direcional e o analógico esquerdo andam pelo foco
 * (para o botão mais perto naquela direção), o botão de baixo escolhe e o da
 * direita volta (como Esc). Nas barras dos ajustes, esquerda e direita mudam
 * o valor. Nas telas desenhadas (logo, splash, abertura), qualquer botão vale
 * como uma tecla.
 */
import { B, pad } from './Gamepad';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

let stickCool = 0;
let stickHeld = false;
let overlayKey = false;

function visible(e: HTMLElement): boolean {
  if (e.getClientRects().length === 0) return false;
  const st = getComputedStyle(e);
  return st.visibility !== 'hidden' && st.pointerEvents !== 'none' && Number(st.opacity) > 0.05;
}

function key(type: 'keydown' | 'keyup', code: string): void {
  window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
}

/** Passa o foco para o elemento mais perto na direção (dx, dy). */
function moveFocus(dx: number, dy: number): void {
  const cur = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const scope: ParentNode = cur?.closest('.screen') ?? document;
  const all = [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
  if (all.length === 0) return;
  if (!cur || !all.includes(cur)) {
    all[0].focus();
    return;
  }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    const vx = b.left + b.width / 2 - ax;
    const vy = b.top + b.height / 2 - ay;
    const along = vx * dx + vy * dy;
    if (along <= 4) continue;
    const across = Math.abs(vx * dy - vy * dx);
    const score = along + across * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  // Nada naquela direção: dá a volta (primeiro ou último da lista).
  if (!best) {
    const i = all.indexOf(cur);
    best = dx + dy > 0 ? all[(i + 1) % all.length] : all[(i - 1 + all.length) % all.length];
  }
  best.focus();
  best.scrollIntoView?.({ block: 'nearest' });
}

/** Barra de ajuste em foco: um passo para o lado. */
function nudgeRange(dir: number): boolean {
  const e = document.activeElement;
  if (!(e instanceof HTMLInputElement) || e.type !== 'range') return false;
  if (dir > 0) e.stepUp();
  else e.stepDown();
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

export interface PadMenuHooks {
  /** Pausado e sem tela por cima (ajustes): voltar continua a partida. */
  paused: boolean;
  resume(): void;
}

/** Chamar a cada quadro fora da partida (menus, pausa, resultado, telas desenhadas). */
export function padMenus(dt: number, hooks: PadMenuHooks): void {
  if (!pad.connected) return;
  // Logo, splash e abertura: qualquer botão é uma tecla (segurar também vale).
  if (document.querySelector('.splash')) {
    if (pad.anyPressed() && !overlayKey) {
      overlayKey = true;
      key('keydown', 'Enter');
    }
    if (overlayKey && !pad.anyDown()) {
      overlayKey = false;
      key('keyup', 'Enter');
    }
    return;
  }
  overlayKey = false;

  const settingsOpen = !!document.querySelector('.settings-screen.visible');
  if (hooks.paused && !settingsOpen && (pad.wasPressed(B.start) || pad.wasPressed(B.select) || pad.wasPressed(B.east))) {
    hooks.resume();
    return;
  }

  let dx = 0;
  let dy = 0;
  if (pad.wasPressed(B.up)) dy = -1;
  if (pad.wasPressed(B.down)) dy = 1;
  if (pad.wasPressed(B.left)) dx = -1;
  if (pad.wasPressed(B.right)) dx = 1;
  stickCool = Math.max(0, stickCool - dt);
  const { x, y } = pad.left;
  const len = Math.hypot(x, y);
  if (len > 0.6 && stickCool <= 0) {
    if (Math.abs(x) > Math.abs(y)) dx = Math.sign(x);
    else dy = Math.sign(y);
    stickCool = stickHeld ? 0.12 : 0.32;
    stickHeld = true;
  } else if (len < 0.3) {
    stickCool = 0;
    stickHeld = false;
  }
  if (dx !== 0 && nudgeRange(dx)) dx = 0;
  if (dx !== 0 || dy !== 0) moveFocus(dx, dy);

  if (pad.wasPressed(B.south)) {
    const e = document.activeElement;
    if (e instanceof HTMLElement && e !== document.body && visible(e)) e.click();
    else moveFocus(0, 1);
  }
  if (pad.wasPressed(B.east)) {
    key('keydown', 'Escape');
    key('keyup', 'Escape');
  }
}
