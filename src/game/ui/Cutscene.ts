import { pixelTextImage } from './pixelFont';
import { PALETTE } from '../render/palette';
import { t } from '../i18n';

/**
 * Abertura em pixel art (320×180, ampliada sem suavizar), no mesmo jeito da
 * Splash: tudo desenhado com retângulos de 1 px na paleta do jogo.
 *
 * 6 cenas: a estação de fora, a estufa, o posto de guarda vazio, o Coração
 * mudando de cor, a fundição fabricando drones e a volta ao posto, com a
 * arma subindo. Uma linha de texto por cena (t().intro.lines).
 *
 * Toca quando o jogador aperta Jogar na primeira fase, antes da partida.
 * Para pular, segure qualquer tecla ou botão do mouse por 5 s (a barra no
 * canto enche). No fim, a última cena fica parada esperando uma tecla ou
 * clique: é esse gesto que libera o Pointer Lock da partida.
 */
const W = 320;
const H = 180;

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const C = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, hex(v)])) as Record<keyof typeof PALETTE, string>;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)] / 16;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Duração de cada cena, em segundos. */
/** Duração (s) de cada cena da abertura e do encerramento. */
const INTRO_SCENES = [6, 7, 5, 7, 7, 4];
const OUTRO_SCENES = [5, 5, 6, 4];
/**
 * Abertura de cada capítulo, pela fase que abre o capítulo. Por enquanto só
 * existe a do capítulo 1 (Vigília); os próximos capítulos entram aqui com as
 * suas cenas e textos.
 */
const CHAPTER_OPENERS: Record<string, number> = { vigilia: 1 };

/** Número do capítulo que esta fase abre (e que tem abertura), ou null. */
export function chapterIntro(levelId: string): number | null {
  return CHAPTER_OPENERS[levelId] ?? null;
}

/** Capítulos que têm encerramento (pelo id do capítulo; textos em i18n `outro`). */
export function chapterOutro(chapterId: string): boolean {
  return chapterId in t().outro;
}

/** Segundos segurando um botão para pular. */
const HOLD = 5;

type Img = { img: HTMLImageElement; w: number; h: number };

export class Cutscene {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private readonly stars: { x: number; y: number; p: number }[] = [];
  private readonly lines: Img[][];
  private readonly press: Img;
  private readonly scenes: number[];
  private readonly total: number;
  private readonly draws: ((g: CanvasRenderingContext2D, t: number, p: number) => void)[];
  /** Encerramento: cartão de título da última cena, em letra grande. */
  private readonly title: Img | null = null;
  private raf = 0;
  private t0 = performance.now();
  private closing = false;
  /** Teclas e botões do mouse apertados agora. */
  private readonly held = new Set<string>();
  /** Quando começou o aperto contínuo (algum botão segurado sem parar). */
  private holdSince = -1;
  /** Fim da abertura: esperando um toque novo para começar a partida. */
  private waiting = false;
  /** Só aceita o toque final depois que tudo foi solto (o aperto de pular não conta). */
  private armed = false;

  /** `outro` = id do capítulo cujo encerramento toca; sem ele, a abertura. */
  constructor(parent: HTMLElement, private readonly onDone: () => void, outro?: string) {
    const o = outro ? t().outro[outro] : undefined;
    this.scenes = o ? OUTRO_SCENES : INTRO_SCENES;
    this.total = this.scenes.reduce((a, b) => a + b, 0);
    this.draws = o ? [this.shaft, this.panel, this.doors, this.card] : [this.outside, this.greenhouse, this.post, this.heart, this.foundry, this.pov];
    const captions = o ? o.lines : t().intro.lines;
    this.root = document.createElement('div');
    this.root.className = 'splash cutscene';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', [...captions, o?.title ?? ''].join(' ').trim());
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.className = 'splash-canvas';
    this.root.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d');

    const r = rng(312);
    for (let i = 0; i < 120; i++) this.stars.push({ x: Math.floor(r() * W), y: Math.floor(r() * H), p: r() * Math.PI * 2 });

    this.lines = captions.map((line) => (line ? this.wrap(line.toUpperCase(), 44).map((l) => this.img(l)) : []));
    if (o) this.title = this.img(o.title.toUpperCase(), 2);
    this.press = this.img(t().splash.press);

    parent.appendChild(this.root);
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    this.root.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp, true);
    window.addEventListener('blur', this.onBlur);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.raf = requestAnimationFrame(this.frame);
  }

  private wrap(text: string, max: number): string[] {
    const out: string[] = [];
    let cur = '';
    for (const word of text.split(' ')) {
      if (cur && [...cur].length + 1 + [...word].length > max) {
        out.push(cur);
        cur = word;
      } else cur = cur ? `${cur} ${word}` : word;
    }
    if (cur) out.push(cur);
    return out;
  }

  private img(text: string, scale = 1): Img {
    const p = pixelTextImage(text, scale);
    const img = new Image();
    img.src = p.url;
    return { img, w: p.w, h: p.h };
  }

  private get elapsed(): number {
    return (performance.now() - this.t0) / 1000;
  }

  private down(id: string): void {
    if (this.held.size === 0) this.holdSince = performance.now();
    this.held.add(id);
  }

  private up(id: string): void {
    this.held.delete(id);
    if (this.held.size === 0) {
      this.holdSince = -1;
      if (this.waiting) this.armed = true;
    }
  }

  /** Toque novo no fim: começa a partida dentro do próprio evento (Pointer Lock exige gesto). */
  private tryFinish(): boolean {
    if (!this.waiting || !this.armed) return false;
    this.close();
    return true;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (e.code !== 'Escape' && this.tryFinish()) return;
    this.down(`k:${e.code}`);
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    this.up(`k:${e.code}`);
  };
  private onPointerDown = (e: PointerEvent): void => {
    e.stopPropagation();
    if (this.tryFinish()) return;
    this.down(`m:${e.button}`);
  };
  private onPointerUp = (e: PointerEvent): void => {
    this.up(`m:${e.button}`);
  };
  private onBlur = (): void => {
    this.held.clear();
    this.holdSince = -1;
    if (this.waiting) this.armed = true;
  };

  /** Vai para o fim: última cena parada, esperando um toque. */
  private toEnd(): void {
    if (this.waiting) return;
    this.waiting = true;
    this.armed = this.held.size === 0;
    this.t0 = performance.now() - (this.total - 0.5) * 1000;
  }

  close(): void {
    if (this.closing) return;
    this.closing = true;
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('pointerup', this.onPointerUp, true);
    window.removeEventListener('blur', this.onBlur);
    cancelAnimationFrame(this.raf);
    this.root.remove();
    this.onDone();
  }

  // ---------------------------------------------------------------- quadro

  private frame = (): void => {
    this.raf = requestAnimationFrame(this.frame);
    const g = this.g;
    if (this.holdSince >= 0 && !this.waiting && (performance.now() - this.holdSince) / 1000 >= HOLD) this.toEnd();
    const total = this.total;
    const scenes = this.scenes;
    if (!this.waiting && this.elapsed >= total - 0.5) this.toEnd();
    // No fim, a última cena segue animada (arma balançando), sem escurecer.
    const t = this.waiting ? total - 0.5 + ((performance.now() - this.t0) / 1000 - (total - 0.5)) : this.elapsed;
    if (!g) return;
    let start = 0;
    let i = 0;
    while (i < scenes.length - 1 && t >= start + scenes[i]) start += scenes[i++];
    const local = t - start;
    const dur = scenes[i];
    this.draws[i].call(this, g, local, Math.min(1, local / dur));
    if (i < this.lines.length && this.lines[i].length) this.caption(g, this.lines[i], local);
    if (this.waiting) this.prompt(g, t);
    else {
      this.fade(g, local, i === scenes.length - 1 ? dur + 10 : dur);
      this.holdBar(g);
    }
    this.scanlines(g);
  };

  /** Barra no canto que enche enquanto um botão está segurado. */
  private holdBar(g: CanvasRenderingContext2D): void {
    if (this.holdSince < 0) return;
    const k = Math.min(1, (performance.now() - this.holdSince) / 1000 / HOLD);
    const x = W - 50;
    const y = H - 9;
    this.rect(g, x - 1, y - 1, 42, 5, C.noite);
    this.rect(g, x, y, 40, 3, C.berinjela);
    this.rect(g, x, y, Math.round(40 * k), 3, C.lima);
  }

  /** "Pressione qualquer tecla", piscando, no fim. */
  private prompt(g: CanvasRenderingContext2D, t: number): void {
    const p = this.press;
    if (!p.img.complete || Math.floor(t * 2) % 2 === 1) return;
    const x = Math.round((W - p.w) / 2);
    const y = H - 24;
    this.rect(g, x - 4, y - 2, p.w + 8, p.h + 3, C.noite);
    this.tinted(g, p.img, x, y, C.creme);
  }

  /** Entrada e saída de cada cena em pontilhado (4 passos, como o resto do jogo). */
  private fade(g: CanvasRenderingContext2D, local: number, dur: number): void {
    const edge = Math.min(local, dur - local);
    if (edge >= 0.4) return;
    const k = Math.floor((1 - edge / 0.4) * 4) / 4;
    g.fillStyle = C.noite;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (bayer(x, y) < k) g.fillRect(x, y, 1, 1);
  }

  /** Texto embaixo, letra por letra. */
  private caption(g: CanvasRenderingContext2D, rows: Img[], local: number): void {
    if (!rows.every((r) => r.img.complete) || local < 0.5) return;
    let chars = Math.floor((local - 0.5) * 24);
    const total = rows.reduce((a, r) => a + r.h, 0) + (rows.length - 1) * 3;
    let y = H - 14 - total;
    const wmax = Math.max(...rows.map((r) => r.w));
    g.fillStyle = C.noite;
    g.fillRect(Math.round((W - wmax) / 2) - 5, y - 4, wmax + 10, total + 7);
    for (const r of rows) {
      const n = Math.round((r.w + 1) / 6);
      const show = Math.max(0, Math.min(n, chars));
      chars -= n;
      if (show > 0) this.tinted(g, r.img, Math.round((W - r.w) / 2), y, C.creme, show * 6);
      y += r.h + 3;
    }
  }

  private tmp = document.createElement('canvas');
  private tinted(g: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, color: string, clipW = img.width): void {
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
    const w = Math.min(clipW, img.width);
    g.drawImage(c, 0, 0, w, img.height, x, y, w, img.height);
  }

  private scanlines(g: CanvasRenderingContext2D): void {
    g.fillStyle = 'rgba(27, 16, 41, 0.18)';
    for (let y = 1; y < H; y += 2) g.fillRect(0, y, W, 1);
  }

  private rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string): void {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  private starfield(g: CanvasRenderingContext2D, t: number, drift = 0): void {
    this.rect(g, 0, 0, W, H, C.noite);
    for (const s of this.stars) {
      const tw = Math.sin(t * 2 + s.p);
      if (tw < -0.5) continue;
      g.fillStyle = tw > 0.6 ? C.creme : C.ameixa;
      g.fillRect(Math.round((s.x - t * drift + W) % W), s.y, 1, 1);
    }
  }

  // ---------------------------------------------------------------- cenas

  /** 1. A Sassamaru de fora, girando devagar sobre o planeta. */
  private outside(g: CanvasRenderingContext2D, t: number, p: number): void {
    this.starfield(g, t, 2);
    // Planeta embaixo: arco grande em faixas, sombra pontilhada.
    const cx = 160;
    const cy = 330;
    const R = 220;
    for (let y = 110; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > R) continue;
        const band = Math.floor((d + Math.sin(x * 0.05 + t * 0.3) * 3) / 6) % 3;
        let col = band === 0 ? C.coral : band === 1 ? C.laranja : C.vinho;
        if (dx / R > 0.15 + bayer(x, y) * 0.4) col = C.berinjela;
        if (d > R - 2) col = C.pessego;
        g.fillStyle = col;
        g.fillRect(x, y, 1, 1);
      }
    }
    // Estação: anel em elipse com raios e cubo central. Aproxima devagar.
    const z = 1 + p * 0.25;
    const sx = 160;
    const sy = 70;
    const rx = 70 * z;
    const ry = 22 * z;
    const spin = t * 0.25;
    const ring = (front: boolean) => {
      for (let i = 0; i < 240; i++) {
        const a = (i / 240) * Math.PI * 2;
        const s = Math.sin(a);
        if (front ? s < 0 : s >= 0) continue;
        const x = sx + Math.cos(a) * rx;
        const y = sy + s * ry;
        const seg = Math.floor(((a + spin) / (Math.PI * 2)) * 24 + 48) % 6;
        this.rect(g, x, y, 3, front ? 4 : 3, front ? C.lilas : C.ameixa);
        if (seg === 0 && front) this.rect(g, x + 1, y + 1, 1, 1, Math.sin(t * 3 + i) > 0 ? C.laranja : C.pessego);
      }
    };
    ring(false);
    for (let k = 0; k < 4; k++) {
      const a = spin + (k * Math.PI) / 2;
      for (let j = 0; j < 1; j += 0.05) this.rect(g, sx + Math.cos(a) * rx * j, sy + Math.sin(a) * ry * j, 1, 1, C.ameixa);
    }
    this.rect(g, sx - 9 * z, sy - 8 * z, 18 * z, 16 * z, C.berinjela);
    this.rect(g, sx - 9 * z, sy - 8 * z, 18 * z, 2, C.lilas);
    this.rect(g, sx - 1, sy - 22 * z, 2, 14 * z, C.ameixa);
    if (Math.sin(t * 3) > 0) this.rect(g, sx - 1, sy - 23 * z, 3, 2, C.magenta);
    for (let k = -2; k <= 2; k++) this.rect(g, sx + k * 3 * z, sy, 2, 2, Math.sin(t + k) > -0.4 ? C.laranja : C.vinho);
    ring(true);
  }

  /** 2. Estufa: canteiros, folhas balançando, regador pingando. */
  private greenhouse(g: CanvasRenderingContext2D, t: number): void {
    this.starfield(g, t);
    // Vidro: grade de caixilhos.
    for (let x = 0; x < W; x += 40) this.rect(g, x, 0, 2, 120, C.ameixa);
    for (let y = 0; y < 120; y += 30) this.rect(g, 0, y, W, 1, C.ameixa);
    this.rect(g, 0, 118, W, H - 118, C.berinjela);
    const r = rng(7);
    // Três fileiras de canteiros, de trás para a frente.
    for (let row = 0; row < 3; row++) {
      const base = 112 + row * 22;
      const sc = 1 + row * 0.5;
      this.rect(g, 0, base, W, 6 + row * 2, C.vinho);
      this.rect(g, 0, base, W, 1, C.coral);
      for (let x = 6; x < W; x += Math.round(16 * sc)) {
        const h = (14 + r() * 10) * sc;
        const sway = Math.sin(t * 1.3 + x * 0.07 + row) * 2 * sc;
        for (let y = 0; y < h; y++) {
          const bend = sway * (y / h) * (y / h);
          this.rect(g, x + bend, base - y, 1, 1, C.menta);
          if (y > 3 && y % Math.round(4 * sc) === 0) {
            const side = (y / Math.round(4 * sc)) % 2 === 0 ? 1 : -1;
            this.rect(g, x + bend + (side > 0 ? 1 : -3 * sc), base - y, 3 * sc, Math.max(1, sc), row === 2 ? C.lima : C.menta);
          }
        }
        if (r() < 0.3) this.rect(g, x + sway - 1, base - h - 2, 3, 3, C.coral);
      }
    }
    // Regador no teto e gotas caindo.
    this.rect(g, 0, 14, W, 2, C.lilas);
    for (let k = 0; k < 8; k++) {
      const x = 20 + k * 40;
      this.rect(g, x - 1, 16, 3, 2, C.lilas);
      for (let d = 0; d < 3; d++) {
        const y = 18 + (((t * 60 + d * 33 + k * 17) % 95));
        this.rect(g, x, y, 1, 2, C.turquesa);
      }
    }
  }

  /** 3. Posto de guarda: cadeira vazia, caneca, rádio chiando. */
  private post(g: CanvasRenderingContext2D, t: number, p: number): void {
    const pan = Math.round(p * 16);
    this.rect(g, 0, 0, W, H, C.berinjela);
    // Janela com a noite lá fora.
    this.rect(g, 30 - pan, 20, 120, 60, C.noite);
    for (const s of this.stars) if (s.x < 116 && s.y < 56) this.rect(g, 32 - pan + s.x, 22 + s.y, 1, 1, Math.sin(t * 2 + s.p) > 0 ? C.creme : C.ameixa);
    this.rect(g, 28 - pan, 18, 124, 2, C.ameixa);
    this.rect(g, 28 - pan, 80, 124, 2, C.ameixa);
    this.rect(g, 89 - pan, 20, 2, 60, C.ameixa);
    // Mesa.
    this.rect(g, 0, 118, W, 4, C.ameixa);
    this.rect(g, 0, 122, W, H - 122, C.vinho);
    // Monitor com linha lima correndo.
    const mx = 170 - pan;
    this.rect(g, mx, 70, 64, 44, C.noite);
    this.rect(g, mx + 3, 73, 58, 36, C.berinjela);
    for (let x = 0; x < 58; x++) {
      const y = 91 + Math.round(Math.sin(x * 0.3 + t * 4) * (x % 12 < 2 ? 8 : 2));
      this.rect(g, mx + 3 + x, y, 1, 1, C.lima);
    }
    this.rect(g, mx + 28, 114, 8, 4, C.noite);
    // Caneca com vapor.
    const cx = 120 - pan;
    this.rect(g, cx, 106, 10, 12, C.coral);
    this.rect(g, cx + 10, 109, 3, 6, C.coral);
    this.rect(g, cx + 1, 107, 8, 1, C.vinho);
    for (let k = 0; k < 5; k++) {
      const age = (t * 0.8 + k * 0.2) % 1;
      this.rect(g, cx + 4 + Math.sin(age * 6 + k) * 2, 104 - age * 22, 1, 1, age < 0.6 ? C.lilas : C.ameixa);
    }
    // Rádio: luz piscando e chiado.
    const rx = 252 - pan;
    this.rect(g, rx, 96, 44, 22, C.noite);
    this.rect(g, rx + 30, 84, 1, 12, C.ameixa);
    this.rect(g, rx + 3, 99, 22, 16, C.ameixa);
    const r = rng(Math.floor(t * 20));
    for (let k = 0; k < 40; k++) this.rect(g, rx + 3 + Math.floor(r() * 22), 99 + Math.floor(r() * 16), 1, 1, r() < 0.5 ? C.lilas : C.berinjela);
    this.rect(g, rx + 30, 102, 4, 4, Math.sin(t * 6) > 0 ? C.magenta : C.vinho);
    this.rect(g, rx + 36, 104, 4, 4, C.lilas);
    // Cadeira vazia em primeiro plano (contorno claro para não sumir na janela).
    const ch = 56 - pan;
    const part = (x: number, y: number, w: number, h: number) => {
      this.rect(g, x - 1, y - 1, w + 2, h + 2, C.ameixa);
      this.rect(g, x, y, w, h, C.noite);
    };
    part(ch + 21, 104, 4, 40);
    part(ch + 4, 144, 38, 3);
    part(ch + 6, 62, 34, 34);
    part(ch + 2, 98, 42, 6);
    this.rect(g, ch + 8, 64, 30, 2, C.berinjela);
    for (const wx of [ch + 3, ch + 21, ch + 39]) this.rect(g, wx, 148, 4, 3, C.ameixa);
  }

  /** 4. O Coração bate cada vez mais rápido e muda de cor. */
  private heart(g: CanvasRenderingContext2D, t: number, p: number): void {
    this.rect(g, 0, 0, W, H, C.noite);
    const rate = 1.2 + p * p * 5;
    const phase = (t * rate) % 1;
    const beat = phase < 0.15 ? 1 - phase / 0.15 : 0;
    const angry = p > 0.45;
    const core = angry ? C.coral : C.lavanda;
    const glow = angry ? C.magenta : C.violeta;
    const cx = 160;
    const cy = 78;
    // Cabos saindo do Coração para as bordas.
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + 0.2;
      for (let d = 30; d < 200; d += 2) {
        const x = cx + Math.cos(a) * d + Math.sin(d * 0.08 + k) * 4;
        const y = cy + Math.sin(a) * d * 0.7;
        const pulse = Math.floor(d - t * 80 * (angry ? 2 : 1)) % 24 < 3;
        this.rect(g, x, y, 2, 2, pulse ? glow : C.berinjela);
      }
    }
    // Anéis de contenção.
    for (let k = 0; k < 3; k++) {
      const rr = 40 + k * 10;
      for (let i = 0; i < 120; i++) {
        const a = (i / 120) * Math.PI * 2 + t * (k % 2 ? -0.4 : 0.3);
        if (i % 10 < 6) this.rect(g, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.35, 2, 1, C.ameixa);
      }
    }
    // O Coração: esfera pontilhada que incha a cada batida.
    const R = 22 + beat * 5;
    for (let y = -R; y <= R; y++) {
      for (let x = -R; x <= R; x++) {
        const d = Math.sqrt(x * x + y * y) / R;
        if (d > 1) continue;
        const th = bayer(x + 64, y + 64);
        let col = d < 0.45 + beat * 0.2 ? C.creme : d < 0.75 ? core : glow;
        if (d > 0.88 && th > 0.5) col = C.vinho;
        g.fillStyle = col;
        g.fillRect(cx + x, cy + y, 1, 1);
      }
    }
    // Relógio da estação no canto.
    if (Math.floor(t * 2) % 2 === 0) this.rect(g, 14, 14, 3, 3, C.coral);
  }

  /** 5. Fundição: fornos acesos, esteira, drones saindo da linha. */
  private foundry(g: CanvasRenderingContext2D, t: number): void {
    this.rect(g, 0, 0, W, H, C.noite);
    // Fornos ao fundo.
    for (let k = 0; k < 3; k++) {
      const x = 30 + k * 100;
      this.rect(g, x, 30, 60, 70, C.berinjela);
      this.rect(g, x + 12, 50, 36, 34, C.vinho);
      const heat = 0.5 + Math.sin(t * 5 + k * 2) * 0.5;
      for (let y = 0; y < 30; y++)
        for (let xx = 0; xx < 32; xx++) {
          const v = (y / 30) * 0.9 + heat * 0.2 + bayer(xx, y + Math.floor(t * 10)) * 0.25;
          g.fillStyle = v > 0.9 ? C.creme : v > 0.6 ? C.pessego : v > 0.35 ? C.laranja : C.coral;
          g.fillRect(x + 14 + xx, 52 + y, 1, 1);
        }
      this.rect(g, x + 26, 10, 8, 20, C.berinjela);
    }
    // Esteira com marcas correndo.
    this.rect(g, 0, 118, W, 10, C.ameixa);
    for (let x = -12; x < W; x += 12) this.rect(g, x + ((t * 30) % 12), 120, 6, 2, C.lilas);
    this.rect(g, 0, 128, W, H - 128, C.berinjela);
    // Drones prontos andando na esteira e levantando voo no fim.
    for (let k = 0; k < 4; k++) {
      const s = (t * 30 + k * 80) % (W + 40);
      const lift = s > 220 ? (s - 220) * 0.7 : 0;
      const x = s - 20;
      const y = 110 - lift;
      this.rect(g, x - 6, y - 1, 12, 3, C.lilas);
      this.rect(g, x - 3, y - 4, 6, 8, C.lilas);
      this.rect(g, x - 9, y - 2, 3, 1, C.lilas);
      this.rect(g, x + 6, y - 2, 3, 1, C.lilas);
      this.rect(g, x - 1, y - 1, 2, 2, lift > 0 ? C.lima : C.vinho);
    }
    // Vespas zanzando no alto.
    for (let k = 0; k < 6; k++) {
      const x = 40 + k * 50 + Math.sin(t * 3 + k * 1.7) * 18;
      const y = 22 + Math.cos(t * 4 + k) * 8 + (k % 2) * 6;
      this.rect(g, x, y, 3, 2, C.lima);
      if (Math.floor(t * 20 + k) % 2) this.rect(g, x - 1, y - 2, 5, 1, C.lilas);
    }
  }

  /** 6. De volta ao posto, em primeira pessoa: a arma sobe. */
  private pov(g: CanvasRenderingContext2D, t: number, p: number): void {
    this.rect(g, 0, 0, W, H, C.berinjela);
    const hy = 84;
    // Chão em grade e paredes laterais em perspectiva.
    this.rect(g, 0, hy, W, H - hy, C.noite);
    for (let i = -10; i <= 10; i++)
      for (let y = hy; y < H; y += 2) {
        const k = (y - hy) / (H - hy);
        this.rect(g, W / 2 + i * 14 * (0.2 + k * 3), y, 1, 1, C.vinho);
      }
    for (let j = 0; j < 6; j++) this.rect(g, 0, hy + Math.floor(((j + (t * 0.3) % 1) / 6) ** 2 * (H - hy)), W, 1, C.vinho);
    this.rect(g, 0, hy - 1, W, 1, C.coral);
    // Pilares do corredor dos dois lados.
    for (const [x, w] of [[0, 34], [W - 34, 34], [46, 10], [W - 56, 10]] as const) {
      this.rect(g, x, 0, w, hy + (w > 20 ? 40 : 6), C.noite);
      this.rect(g, x + (x < W / 2 ? w - 1 : 0), 0, 1, hy + (w > 20 ? 40 : 6), C.ameixa);
    }
    // Luzes de alarme piscando no fundo.
    for (let k = 0; k < 4; k++) this.rect(g, 87 + k * 46, 40, 6, 3, Math.sin(t * 6 + k) > 0 ? C.coral : C.vinho);
    // Arma subindo do canto: corpo em trapézio apontando para o centro.
    const up = Math.min(1, p * 1.8);
    const e = 1 - (1 - up) ** 3;
    const gy = Math.round(H - e * 58 + Math.sin(t * 3));
    for (let r = 0; gy + r < H; r++) {
      const x0 = Math.round(184 + r * 0.9);
      const x1 = Math.round(236 + r * 1.6);
      this.rect(g, x0, gy + r, x1 - x0, 1, r < 2 ? C.lilas : C.ameixa);
      this.rect(g, x1 - 8 - Math.floor(r / 6), gy + r, 8 + Math.floor(r / 6), 1, C.berinjela);
      if (r >= 6 && r <= 8) this.rect(g, x0 + 10, gy + r, x1 - x0 - 30, 1, C.lima);
      if (r > 24) this.rect(g, x0 - 1, gy + r, 1, 1, C.lilas);
    }
    // Cano.
    this.rect(g, 174, gy + 1, 12, 4, C.ameixa);
    this.rect(g, 174, gy + 1, 12, 1, C.lilas);
    this.rect(g, 172, gy + 2, 2, 2, C.lima);
    // Mira.
    if (up >= 1) {
      this.rect(g, 159, 86, 2, 6, C.creme);
      this.rect(g, 157, 88, 6, 2, C.creme);
    }
  }
  // ---------------------------------------------------------- encerramento

  /** 1. Elevador descendo pelo poço; as luzes do Mercado somem lá em cima. */
  private shaft(g: CanvasRenderingContext2D, t: number, p: number): void {
    this.rect(g, 0, 0, W, H, C.noite);
    // Abertura do poço lá em cima, cada vez menor, com as lanternas do Mercado.
    const open = Math.round(60 * (1 - p) + 6);
    const ox = Math.round(W / 2 - open);
    this.rect(g, ox, 0, open * 2, Math.round(14 * (1 - p)) + 2, C.berinjela);
    const colors = [C.magenta, C.turquesa, C.laranja, C.lima, C.violeta, C.rosa];
    for (let k = 0; k < 6; k++) {
      if ((Math.floor(t * 1.5) + k) % 5 === 0) continue;
      this.rect(g, ox + 4 + Math.round((k / 5) * (open * 2 - 10)), Math.round(4 * (1 - p)) + 1, 2, 2, colors[k]);
    }
    // Parede do fundo: placas com rebites passando para cima, dois cabos e os trilhos.
    const scroll = (t * 60) % 24;
    this.rect(g, 70, 18, W - 140, H, C.berinjela);
    for (let y = -24 + scroll; y < H; y += 24) {
      this.rect(g, 70, Math.round(y), W - 140, 1, C.noite);
      for (let x = 78; x < W - 78; x += 16) this.rect(g, x, Math.round(y) + 4, 1, 1, C.ameixa);
    }
    for (const x of [W / 2 - 40, W / 2 + 38]) this.rect(g, x, 0, 2, H - 40, C.noite);
    for (const x of [92, W - 96]) {
      this.rect(g, x, 0, 4, H, C.ameixa);
      this.rect(g, x + 1, 0, 1, H, C.lilas);
    }
    // De tempos em tempos passa a porta de um andar, com a faixa laranja acesa.
    const door = ((t * 60) % 150) - 60;
    if (door < H) {
      const y = Math.round(door);
      this.rect(g, 110, y, W - 220, 46, C.noite);
      this.rect(g, 114, y + 4, W - 228, 38, C.vinho);
      this.rect(g, W / 2, y + 4, 1, 38, C.noite);
      this.rect(g, 110, y - 3, W - 220, 3, C.laranja);
    }
    // Paredes laterais com vigas.
    for (const side of [0, 1]) {
      const x = side ? W - 70 : 0;
      this.rect(g, x, 0, 70, H, C.berinjela);
      const sc = (t * 60) % 30;
      for (let y = -30 + sc; y < H; y += 30) this.rect(g, x, Math.round(y), 70, 4, C.vinho);
      this.rect(g, side ? x : x + 66, 0, 4, H, C.ameixa);
    }
    // Teto da cabine e a lâmpada laranja balançando.
    this.rect(g, 70, H - 40, W - 140, 40, C.ameixa);
    this.rect(g, 70, H - 40, W - 140, 3, C.lilas);
    const sway = Math.round(Math.sin(t * 3) * 2);
    this.rect(g, W / 2 - 1 + sway, H - 60, 2, 20, C.noite);
    this.rect(g, W / 2 - 4 + sway, H - 42, 8, 4, Math.floor(t * 4) % 6 === 0 ? C.pessego : C.laranja);
  }

  /** 2. Painel do elevador: a luz desce de andar em andar até o cultivo. */
  private panel(g: CanvasRenderingContext2D, t: number, p: number): void {
    this.rect(g, 0, 0, W, H, C.berinjela);
    for (let y = 0; y < H; y += 12) this.rect(g, 0, y, W, 1, C.noite);
    const x = W / 2 - 30;
    this.rect(g, x - 3, 17, 66, 122, C.noite);
    this.rect(g, x, 20, 60, 116, C.ameixa);
    const floors = 6;
    const at = Math.min(floors - 1, Math.floor(p * 1.25 * floors));
    for (let k = 0; k < floors; k++) {
      const y = 28 + k * 17;
      const lit = k === at;
      const last = k === floors - 1;
      this.rect(g, x + 8, y, 10, 10, C.noite);
      this.rect(g, x + 9, y + 1, 8, 8, lit ? (last ? C.lima : C.laranja) : C.vinho);
      this.rect(g, x + 24, y + 4, 26, 2, lit ? C.creme : C.lilas);
    }
    // Seta para baixo piscando enquanto desce.
    if (at < floors - 1 && Math.floor(t * 3) % 2 === 0) {
      for (let k = 0; k < 4; k++) this.rect(g, x + 66 + 12 + k, 70 + k, 8 - k * 2, 1, C.laranja);
    }
  }

  /** 3. A porta abre para o setor de cultivo: folhas e vespas. */
  private doors(g: CanvasRenderingContext2D, t: number, p: number): void {
    this.greenhouse(g, t);
    // Vespas rondando.
    for (let k = 0; k < 5; k++) {
      const a = t * (1.6 + k * 0.3) + k * 1.7;
      const wx = Math.round(W / 2 + Math.cos(a) * (40 + k * 14));
      const wy = Math.round(60 + Math.sin(a * 1.3) * (14 + k * 3));
      this.rect(g, wx, wy, 3, 2, C.violeta);
      if (Math.floor(t * 20 + k) % 2 === 0) this.rect(g, wx, wy - 1, 3, 1, C.lavanda);
    }
    // Portas do elevador se abrindo.
    const k = Math.min(1, p / 0.45);
    const shut = Math.round((W / 2) * (1 - k * k * (3 - 2 * k)));
    this.rect(g, 0, 0, shut, H, C.ameixa);
    this.rect(g, W - shut, 0, shut, H, C.ameixa);
    if (shut > 0) {
      this.rect(g, shut - 2, 0, 2, H, C.noite);
      this.rect(g, W - shut, 0, 2, H, C.noite);
    }
  }

  /** 4. Cartão do próximo capítulo. */
  private card(g: CanvasRenderingContext2D, t: number): void {
    this.rect(g, 0, 0, W, H, C.noite);
    this.starfield(g, t);
    const ti = this.title;
    if (!ti || !ti.img.complete) return;
    const x = Math.round((W - ti.w) / 2);
    const y = Math.round((H - ti.h) / 2);
    this.rect(g, x - 8, y - 6, ti.w + 16, ti.h + 12, C.noite);
    this.rect(g, x - 8, y + ti.h + 6, ti.w + 16, 2, C.lima);
    this.tinted(g, ti.img, x, y, C.creme);
  }
}
