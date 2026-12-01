import { pixelTextImage } from './pixelFont';
import { PALETTE } from '../render/palette';
import { t } from '../i18n';

/**
 * Tela de abertura, desenhada pixel a pixel num canvas pequeno (320×180)
 * e ampliada sem suavizar. Nada de imagem: céu em faixas, estrelas, o
 * planeta com o anel (a "órbita"), a estação no horizonte, um drone de
 * patrulha e o título na fonte pixel do jogo.
 *
 * Fecha com qualquer tecla ou clique (que também libera o áudio).
 */
const W = 320;
const H = 180;

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** Cores da paleta fixa do jogo. */
const C = {
  noite: hex(PALETTE.noite),
  berinjela: hex(PALETTE.berinjela),
  vinho: hex(PALETTE.vinho),
  ameixa: hex(PALETTE.ameixa),
  lilas: hex(PALETTE.lilas),
  creme: hex(PALETTE.creme),
  coral: hex(PALETTE.coral),
  laranja: hex(PALETTE.laranja),
  pessego: hex(PALETTE.pessego),
  lima: hex(PALETTE.lima),
  rosa: hex(PALETTE.magenta),
  teal: hex(PALETTE.turquesa),
};

/** Gerador pseudoaleatório fixo: as estrelas ficam sempre no mesmo lugar. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Matriz de Bayer 4×4 para as faixas pontilhadas do céu. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export class Splash {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private readonly stars: { x: number; y: number; p: number; big: boolean }[] = [];
  /** Céu pronto (não muda): desenhado uma vez. */
  private skyCache: HTMLCanvasElement | null = null;
  private raf = 0;
  private t0 = performance.now();
  private closing = false;

  constructor(parent: HTMLElement, private readonly onDone: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'splash';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', t().splash.aria(t().title));
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.className = 'splash-canvas';
    this.root.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d');

    const r = rng(1977);
    for (let i = 0; i < 90; i++) this.stars.push({ x: Math.floor(r() * W), y: Math.floor(r() * 120), p: r() * Math.PI * 2, big: r() < 0.12 });

    // Texto na fonte pixel do jogo, como imagem (escala 1: ampliado junto com o canvas).
    this.texts = {
      press: this.img(t().splash.press, 1),
    };
    // Nome com mais de uma palavra (NIGHT SHIFT) vai em duas linhas, para não cobrir o planeta.
    const name = t().title;
    this.titleLines = ([...name].length > 8 ? name.split(' ') : [name]).map((line) => this.img(line, 4));

    parent.appendChild(this.root);
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    this.root.addEventListener('pointerdown', this.onPointer);
    this.raf = requestAnimationFrame(this.frame);
  }

  private titleLines: { img: HTMLImageElement; w: number; h: number }[];
  private texts: Record<'press', { img: HTMLImageElement; w: number; h: number }>;

  private img(text: string, scale: number): { img: HTMLImageElement; w: number; h: number } {
    const t = pixelTextImage(text, scale);
    const img = new Image();
    img.src = t.url;
    return { img, w: t.w, h: t.h };
  }

  /** Durante a splash, nenhuma tecla chega ao menu (Enter não aciona botão escondido). */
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

  // ---------------------------------------------------------------- desenho

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const t = (now - this.t0) / 1000;
    const g = this.g;
    if (!g) return;
    this.sky(g);
    this.drawStars(g, t);
    this.planet(g, t);
    this.station(g, t);
    this.drone(g, t);
    this.titleBlock(g, t);
    this.scanlines(g);
  };

  /** Céu em 5 faixas, com pontilhado de Bayer entre elas. */
  private sky(g: CanvasRenderingContext2D): void {
    if (!this.skyCache) {
      this.skyCache = document.createElement('canvas');
      this.skyCache.width = W;
      this.skyCache.height = H;
      const k = this.skyCache.getContext('2d');
      if (k) this.paintSky(k);
    }
    g.drawImage(this.skyCache, 0, 0);
  }

  private paintSky(g: CanvasRenderingContext2D): void {
    const bands = [C.noite, C.berinjela, C.vinho, C.coral, C.laranja];
    const top = 0;
    const bandH = 30;
    for (let y = 0; y < H; y++) {
      const f = Math.max(0, (y - top) / bandH);
      const i = Math.min(bands.length - 1, Math.floor(f));
      const frac = f - i;
      const next = bands[Math.min(bands.length - 1, i + 1)];
      for (let x = 0; x < W; x += 1) {
        const th = BAYER[(y & 3) * 4 + (x & 3)] / 16;
        g.fillStyle = frac > 0.55 && th < (frac - 0.55) * 2.2 ? next : bands[i];
        g.fillRect(x, y, 1, 1);
      }
    }
  }

  private drawStars(g: CanvasRenderingContext2D, t: number): void {
    for (const s of this.stars) {
      const tw = Math.sin(t * 2.2 + s.p);
      if (tw < -0.6) continue;
      g.fillStyle = tw > 0.7 ? C.creme : C.lilas;
      g.fillRect(s.x, s.y, 1, 1);
      if (s.big && tw > 0.3) {
        g.fillRect(s.x - 1, s.y, 3, 1);
        g.fillRect(s.x, s.y - 1, 1, 3);
      }
    }
  }

  /** Planeta com faixas, sombra pontilhada e o anel que gira (pontos acesos correndo). */
  private planet(g: CanvasRenderingContext2D, t: number): void {
    const cx = 236;
    const cy = 64;
    const R = 34;
    const tilt = 0.28;
    // Metade de trás do anel.
    this.ring(g, cx, cy, R, tilt, t, true);
    for (let y = -R; y <= R; y++) {
      for (let x = -R; x <= R; x++) {
        const d = x * x + y * y;
        if (d > R * R) continue;
        const band = Math.floor((y + R + Math.sin((x + t * 6) * 0.15) * 2) / 7) % 3;
        let col = band === 0 ? C.laranja : band === 1 ? C.pessego : C.coral;
        // Luz vem da esquerda-cima; sombra em pontilhado à direita.
        const shade = (x * 0.8 + y * 0.6) / R;
        const th = BAYER[((y + 64) & 3) * 4 + ((x + 64) & 3)] / 16;
        if (shade > 0.25 + th * 0.5) col = C.vinho;
        if (shade > 0.7 + th * 0.3) col = C.berinjela;
        if (d > (R - 1) * (R - 1) && shade < 0) col = C.creme;
        g.fillStyle = col;
        g.fillRect(cx + x, cy + y, 1, 1);
      }
    }
    // Metade da frente do anel.
    this.ring(g, cx, cy, R, tilt, t, false);
  }

  private ring(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, tilt: number, t: number, back: boolean): void {
    const rx = R * 1.75;
    const ry = R * 1.75 * tilt;
    for (let i = 0; i < 360; i++) {
      const a = (i / 360) * Math.PI * 2;
      const sy = Math.sin(a);
      if (back ? sy > 0 : sy <= 0) continue;
      const x = Math.round(cx + Math.cos(a) * rx);
      const y = Math.round(cy - sy * ry * -1);
      const lit = Math.floor((i - t * 60) / 12) % 5 === 0;
      g.fillStyle = lit ? C.lima : back ? C.vinho : C.lilas;
      g.fillRect(x, y, 2, back ? 1 : 2);
    }
  }

  /** Estação no horizonte: silhueta com janelas que piscam e uma antena. */
  private station(g: CanvasRenderingContext2D, t: number): void {
    const base = 152;
    g.fillStyle = C.noite;
    g.fillRect(0, base, W, H - base);
    // Prédios em blocos.
    const blocks: [number, number, number][] = [
      [0, 18, 10], [18, 26, 22], [44, 14, 8], [58, 40, 30], [98, 20, 16], [118, 12, 40], [130, 30, 20],
      [160, 22, 12], [182, 34, 26], [216, 16, 10], [232, 28, 18], [260, 20, 34], [280, 40, 14],
    ];
    for (const [x, w, h] of blocks) g.fillRect(x, base - h, w, h);
    // Antena com luz.
    g.fillRect(123, base - 62, 2, 22);
    if (Math.sin(t * 3) > 0) {
      g.fillStyle = C.rosa;
      g.fillRect(122, base - 64, 4, 3);
    }
    // Janelas.
    const r = rng(42);
    for (const [x, w, h] of blocks) {
      for (let wy = base - h + 3; wy < base - 2; wy += 4) {
        for (let wx = x + 2; wx < x + w - 2; wx += 4) {
          const v = r();
          if (v < 0.55) continue;
          const on = Math.sin(t * 0.7 + v * 40) > -0.6;
          g.fillStyle = on ? (v > 0.9 ? C.teal : C.laranja) : C.berinjela;
          g.fillRect(wx, wy, 2, 2);
        }
      }
    }
    // Chão: linha de grade em perspectiva.
    g.fillStyle = C.vinho;
    g.fillRect(0, base, W, 1);
    for (let i = -8; i <= 8; i++) {
      const x0 = W / 2 + i * 22;
      for (let y = base + 2; y < H; y += 2) {
        const k = (y - base) / (H - base);
        g.fillRect(Math.round(W / 2 + (x0 - W / 2) * (1 + k * 3)), y, 1, 1);
      }
    }
    for (let j = 0; j < 4; j++) {
      const y = base + 3 + Math.floor(((j + (t * 0.8) % 1) / 4) ** 2 * (H - base));
      g.fillRect(0, y, W, 1);
    }
  }

  /** Drone de patrulha cruzando o céu, com olho que pisca. */
  private drone(g: CanvasRenderingContext2D, t: number): void {
    const x = Math.round(((t * 22) % (W + 60)) - 30);
    const y = Math.round(100 + Math.sin(t * 2) * 4);
    const px = (dx: number, dy: number, w: number, h: number, c: string) => {
      g.fillStyle = c;
      g.fillRect(x + dx, y + dy, w, h);
    };
    px(-6, -1, 12, 3, C.noite);
    px(-3, -3, 6, 7, C.noite);
    px(-9, -2, 3, 1, C.noite);
    px(6, -2, 3, 1, C.noite);
    px(-1, 0, 2, 2, Math.sin(t * 8) > 0 ? C.lima : C.teal);
    // Feixe de busca pontilhado.
    g.fillStyle = C.lima;
    for (let i = 0; i < 14; i += 2) g.fillRect(x + Math.round(Math.sin(t) * i * 0.6), y + 5 + i, 1, 1);
  }

  private titleBlock(g: CanvasRenderingContext2D, t: number): void {
    const { press } = this.texts;
    if (!this.titleLines.every((l) => l.img.complete)) return;
    const tx = 18;
    const ty = 28 + Math.round(Math.sin(t * 1.4) * 1.5);
    // Sombra dura (rosa) e contorno escuro, depois o título lima.
    let y = ty;
    for (const line of this.titleLines) {
      this.tinted(g, line.img, tx + 2, y + 2, C.rosa);
      this.tinted(g, line.img, tx + 1, y + 1, C.noite);
      this.tinted(g, line.img, tx, y, C.lima);
      y += line.h + 4;
    }
    if (Math.floor(t * 2) % 2 === 0 || t < 0.6) {
      const px = Math.round((W - press.w) / 2);
      g.fillStyle = C.noite;
      g.fillRect(px - 4, 124, press.w + 8, press.h + 2);
      this.tinted(g, press.img, px, 125, C.creme);
    }
  }

  /** Desenha a máscara branca do texto numa cor (via canvas auxiliar). */
  private tmp = document.createElement('canvas');
  private tinted(g: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, color: string): void {
    const c = this.tmp;
    if (c.width !== img.width || c.height !== img.height) {
      c.width = img.width;
      c.height = img.height;
    }
    const k = c.getContext('2d');
    if (!k) return;
    k.globalCompositeOperation = 'source-over';
    k.clearRect(0, 0, c.width, c.height);
    k.drawImage(img, 0, 0);
    k.globalCompositeOperation = 'source-in';
    k.fillStyle = color;
    k.fillRect(0, 0, c.width, c.height);
    g.drawImage(c, x, y);
  }

  /** Linhas de varredura bem leves, para o ar de monitor antigo. */
  private scanlines(g: CanvasRenderingContext2D): void {
    g.fillStyle = 'rgba(27, 16, 41, 0.18)';
    for (let y = 1; y < H; y += 2) g.fillRect(0, y, W, 1);
  }
}
