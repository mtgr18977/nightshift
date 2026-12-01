import { glyphRows } from './pixelFont';
import { PALETTE } from '../render/palette';

/**
 * Logo da produtora, antes da splash do jogo.
 *
 * Canvas 320×180 ampliado sem suavizar, como a splash. O mascote é uma
 * grade de 18×16 (abaixo) e as letras vêm da fonte pixel do jogo, então a
 * mesma cena pode ser refeita na versão nativa só com retângulos.
 *
 * Roteiro (segundos):
 *   0.30–0.85  o mascote cai do alto, esticado
 *   0.85–1.05  achata ao tocar o chão, poeira dos lados
 *   1.05–1.40  pulinho e pouso
 *   1.40–1.94  SASSAMARU, uma letra a cada 0.06 s, caindo 6 px
 *   2.05–2.45  TINY GAMES, uma letra a cada 0.04 s
 *   2.60–2.90  dois pulinhos de alegria
 *   3.05       piscada
 *   3.60–4.00  fade em degraus e segue para a splash
 *
 * Qualquer tecla ou clique pula direto para a splash.
 */
const W = 320;
const H = 180;

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** Mascote: o Sassamaru, cãozinho preto e caramelo, sentado de frente.
 * Cada letra é uma cor (ponto = vazio). */
export const MASCOT = [
  '.OOOOOO....OOOO....OOOOOO...',
  'OKKKKKKOOOOKKKKOOOOKKKKKKO..',
  'OKKKKKOOKKKKKKKKKKOOKKKKKO..',
  '.OKKKOKTTKKKKKKKKTTKOKKKO...',
  '.OKKOKKTKKKKKKKKKKTKKOKKO...',
  '.OKOKKKKKKKKKKKKKKKKKKOKO...',
  '.OKOKKKEEKKKKKKKKEEKKKOKO...',
  '..OKKKEwwEKKKKKKEEwwKKKO....',
  '..OKKEEwEETKKKKTEEwEEKKO....',
  '..OKKEEEEETtNNtTEEEEEKKO....',
  '..OKKTEEEttNkNNttEEETKKO....',
  '..OKKTTTTtttNNtttTTTTKKOO...',
  '..OKKKTTttttttttttTTKKKKKO..',
  '...OKKKTTttttttttTTKKKKKKKO.',
  '....OKKKTMMRRRRMMTKKKKOOKKKO',
  '.....OKKKKMRRRRMKKKKKKO.OKKO',
  '......OKKKKRRRRKKKKOKKO.OKKO',
  '....OOCCCCCKRRKCCCCCOO.OKKKO',
  '...OCCCCCCCTTTTCCCCCCCOOKKO.',
  '..OKKKKKKKTtwwtTKKKKKKKOOO..',
  '..OKKKKKKKTttttTKKKKKKKO....',
  '.OKKKKKKKTTttttTTKKKKKKKO...',
  '.OKKKKKKKTTttttTTKKKKKKKO...',
  '..OKKKKKKKTttttTKKKKKKKO....',
  '..OKKKKKKKTTttTTKKKKKKKO....',
  '...OKKTTTKKTTTTKKTTTKKO.....',
  '....OTttTTKKTTKKTttTTO......',
  '....OTTTTTKKKKKKTTTTTO......',
  '.....OTTTKKKKKKKKTTTO.......',
];

export const MASCOT_COLORS: Record<string, number> = {
  O: PALETTE.noite, // contorno
  K: PALETTE.berinjela, // pelo preto
  k: PALETTE.ameixa, // brilho do nariz
  T: PALETTE.laranja, // caramelo
  t: PALETTE.pessego, // caramelo claro (focinho, peito, patas)
  E: PALETTE.noite, // olhos
  w: PALETTE.creme, // brilho dos olhos e plaquinha da coleira
  N: PALETTE.noite, // nariz
  M: PALETTE.coral, // boca
  R: PALETTE.rosa, // língua
  C: PALETTE.turquesa, // coleira
};

/** Linha do meio dos olhos (para a piscada). */
const EYE_ROWS = MASCOT.map((r, y) => (r.includes('w') ? y : -1)).filter((y) => y >= 0);
const EYE_MID = EYE_ROWS[EYE_ROWS.length - 1] + 1;

const C = {
  noite: hex(PALETTE.noite),
  berinjela: hex(PALETTE.berinjela),
  vinho: hex(PALETTE.vinho),
  lilas: hex(PALETTE.lilas),
  creme: hex(PALETTE.creme),
  coral: hex(PALETTE.coral),
  lima: hex(PALETTE.lima),
};

/** Matriz de Bayer 4×4 (mesma da splash) para o halo pontilhado. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const NAME = 'SASSAMARU';
const SUB = 'TINY GAMES';

/** Onde o mascote pousa (pé) e o tamanho de cada pixel dele. */
const GROUND = 100;
const P = 3;
const END = 4.0;

export class StudioLogo {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  /** Mascote numa tela 18×16 (olho aberto e fechado), ampliada a cada quadro. */
  private readonly sprite: HTMLCanvasElement;
  private readonly blink: HTMLCanvasElement;
  private raf = 0;
  private readonly t0 = performance.now();
  private closing = false;

  constructor(parent: HTMLElement, private readonly onDone: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'splash studio';
    this.root.setAttribute('role', 'img');
    this.root.setAttribute('aria-label', 'Sassamaru Tiny Games');
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.className = 'splash-canvas';
    this.root.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d');
    this.sprite = this.paintMascot(false);
    this.blink = this.paintMascot(true);

    parent.appendChild(this.root);
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    this.root.addEventListener('pointerdown', this.onPointer);
    this.raf = requestAnimationFrame(this.frame);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    e.preventDefault();
    e.stopPropagation();
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    this.close();
  };
  private onPointer = (e: PointerEvent): void => {
    e.stopPropagation();
    this.close();
  };

  close(): void {
    if (this.closing) return;
    this.closing = true;
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    this.root.classList.add('leaving');
    setTimeout(() => {
      cancelAnimationFrame(this.raf);
      this.root.remove();
      this.onDone();
    }, 350);
  }

  private paintMascot(closed: boolean): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = MASCOT[0].length;
    c.height = MASCOT.length;
    const k = c.getContext('2d');
    if (!k) return c;
    MASCOT.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        let key = ch;
        // Olho fechado: só a linha do meio do olho fica escura; acima vira pelo, abaixo caramelo.
        if (closed && (ch === 'E' || ch === 'w')) key = y === EYE_MID ? 'E' : y < EYE_MID ? 'K' : 'T';
        const col = MASCOT_COLORS[key];
        if (col === undefined) return;
        k.fillStyle = hex(col);
        k.fillRect(x, y, 1, 1);
      });
    });
    return c;
  }

  // ---------------------------------------------------------------- desenho

  private frame = (): void => {
    this.raf = requestAnimationFrame(this.frame);
    const t = (performance.now() - this.t0) / 1000;
    if (t >= END) this.close();
    const g = this.g;
    if (!g) return;
    g.imageSmoothingEnabled = false;
    g.fillStyle = C.noite;
    g.fillRect(0, 0, W, H);
    this.halo(g, t);
    this.mascot(g, t);
    this.dust(g, t);
    this.name(g, t);
    this.sub(g, t);
    this.scanlines(g);
  };

  /** Disco pontilhado atrás do mascote, que cresce em degraus depois do pouso. */
  private halo(g: CanvasRenderingContext2D, t: number): void {
    if (t < 0.85) return;
    const R = Math.min(58, 12 + Math.floor((t - 0.85) * 12) * 8);
    const cx = W / 2;
    const cy = GROUND - 42;
    for (let y = -R; y <= R; y++) {
      for (let x = -R; x <= R; x++) {
        const d = Math.sqrt(x * x + y * y) / R;
        if (d > 1) continue;
        const th = BAYER[((y + 64) & 3) * 4 + ((x + 64) & 3)] / 16;
        if (d < 0.7 || th > (d - 0.7) / 0.3) {
          g.fillStyle = d < 0.75 && (d < 0.55 || th > (d - 0.55) / 0.2) ? C.vinho : C.berinjela;
          g.fillRect(cx + x, cy + y, 1, 1);
        }
      }
    }
  }

  private mascot(g: CanvasRenderingContext2D, t: number): void {
    if (t < 0.3) return;
    const w0 = MASCOT[0].length * P;
    const h0 = MASCOT.length * P;
    let foot = GROUND;
    let sx = 1;
    let sy = 1;
    if (t < 0.85) {
      // Queda acelerada, esticado.
      const k = (t - 0.3) / 0.55;
      foot = Math.round(-10 + (GROUND + 10) * k * k);
      sx = 0.83;
      sy = 1.2;
    } else if (t < 1.05) {
      sx = 1.25;
      sy = 0.7;
    } else if (t < 1.4) {
      const k = (t - 1.05) / 0.35;
      foot = Math.round(GROUND - Math.sin(k * Math.PI) * 14);
    } else if (t < 1.5) {
      sx = 1.12;
      sy = 0.86;
    }
    // Sombra no chão, menor quando o mascote está no alto.
    const up = Math.max(0, GROUND - foot);
    const sw = Math.max(8, 52 - Math.floor(up / 3) * 2);
    g.fillStyle = C.berinjela;
    g.fillRect(Math.round(W / 2 - sw / 2), GROUND - 1, sw, 3);
    g.fillRect(Math.round(W / 2 - sw / 2) + 3, GROUND + 2, sw - 6, 1);

    // Tamanho sempre em múltiplos de P: os pixels do mascote ficam quadrados.
    const w = Math.round((w0 * sx) / P) * P;
    const h = Math.round((h0 * sy) / P) * P;
    const blinking = t > 3.05 && t < 3.17;
    const img = blinking ? this.blink : this.sprite;
    // Dois pulinhos de alegria depois do nome.
    const hop = t > 2.6 && t < 2.9 ? Math.round(Math.abs(Math.sin(((t - 2.6) / 0.15) * Math.PI)) * 2) * 2 : 0;
    g.drawImage(img, Math.round(W / 2 - w / 2), foot - h - hop, w, h);
  }

  /** Poeira dos dois lados no pouso: quadradinhos lilás que se afastam e somem. */
  private dust(g: CanvasRenderingContext2D, t: number): void {
    for (const t0 of [0.85, 1.4]) {
      const k = (t - t0) / 0.45;
      if (k < 0 || k > 1) continue;
      const step = Math.floor(k * 5);
      g.fillStyle = step < 3 ? C.lilas : C.berinjela;
      const big = t0 === 0.85 ? 1 : 0.6;
      for (const dir of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const dx = Math.round((34 + step * 5 * big + i * 6) * dir);
          const dy = -Math.round(i * 3 + step * 2 * big);
          const s = Math.max(1, 3 - Math.floor(step / 2) - (i === 2 ? 1 : 0));
          g.fillRect(W / 2 + dx, GROUND - 2 + dy, s, s);
        }
      }
    }
  }

  /** Letras da fonte do jogo, uma a uma, com sombra coral. */
  private letters(
    g: CanvasRenderingContext2D,
    text: string,
    scale: number,
    y: number,
    shown: number,
    drop: (i: number) => number,
    color: string,
    shadow: string,
  ): void {
    const chars = [...text];
    const cw = 6 * scale;
    const total = chars.length * cw - scale;
    const x0 = Math.round(W / 2 - total / 2);
    chars.forEach((ch, i) => {
      if (i >= shown || ch === ' ') return;
      const rows = glyphRows(ch);
      const yy = y - drop(i);
      for (let r = 2; r < 9; r++)
        for (let c = 0; c < 5; c++) {
          if (rows[r][c] !== '#') continue;
          const px = x0 + i * cw + c * scale;
          const py = yy + (r - 2) * scale;
          g.fillStyle = shadow;
          g.fillRect(px + scale, py + scale, scale, scale);
        }
      for (let r = 2; r < 9; r++)
        for (let c = 0; c < 5; c++) {
          if (rows[r][c] !== '#') continue;
          g.fillStyle = color;
          g.fillRect(x0 + i * cw + c * scale, yy + (r - 2) * scale, scale, scale);
        }
    });
  }

  private name(g: CanvasRenderingContext2D, t: number): void {
    const start = 1.4;
    if (t < start) return;
    const shown = Math.floor((t - start) / 0.06) + 1;
    // Cada letra cai 6 px em 3 degraus ao aparecer.
    const drop = (i: number) => {
      const age = t - (start + i * 0.06);
      return age >= 0.12 ? 0 : 6 - Math.floor(age / 0.04) * 2;
    };
    this.letters(g, NAME, 3, GROUND + 12, shown, drop, C.creme, C.coral);
  }

  private sub(g: CanvasRenderingContext2D, t: number): void {
    const start = 2.05;
    if (t < start) return;
    const shown = Math.floor((t - start) / 0.04) + 1;
    this.letters(g, SUB, 2, GROUND + 42, shown, () => 0, C.lima, C.vinho);
  }

  private scanlines(g: CanvasRenderingContext2D): void {
    g.fillStyle = 'rgba(27, 16, 41, 0.18)';
    for (let y = 1; y < H; y += 2) g.fillRect(0, y, W, 1);
  }
}
