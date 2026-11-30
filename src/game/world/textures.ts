import * as THREE from 'three';
import { createRng } from './random';
import { PALETTE } from '../render/palette';
import { CONFIG } from '../config';

/**
 * Texturas geradas em canvas, em tempo de execução. Nenhuma imagem externa.
 * Estilo pixel art: canvas pequeno, cores da paleta, filtro Nearest.
 */

function hex(c: number): string {
  return '#' + c.toString(16).padStart(6, '0');
}

const COOL = new THREE.Color(PALETTE.violeta);
const WARM = new THREE.Color(PALETTE.pessego);

/**
 * Tom mais claro ou mais escuro "à mão": como um pixel artist faz, a sombra
 * puxa para o violeta e o realce para o pêssego, em vez de só escurecer ou
 * clarear a mesma cor (que fica cinzenta e com cara de filtro).
 */
export function hueShift(base: THREE.Color, k: number): THREE.Color {
  const c = base.clone().multiplyScalar(k);
  if (k < 1) c.lerp(COOL.clone().multiplyScalar(k * 0.6), Math.min(0.35, (1 - k) * 1.2));
  else if (k > 1) c.lerp(WARM.clone().multiplyScalar(Math.min(1, c.getHSL({ h: 0, s: 0, l: 0 }).l * 2.2)), Math.min(0.18, (k - 1) * 0.45));
  return c;
}

/**
 * Textura de "bisel" para peças pequenas (arma, inimigos): borda clara de 1
 * pixel em cima e à esquerda, escura embaixo e à direita, e alguns riscos.
 * Numa caixa, cada face recebe a textura inteira: a peça ganha relevo de
 * pixel art sem precisar de mais polígonos.
 */
export function makeBevelTexture(base: number, seed = 1, size = 10): THREE.CanvasTexture {
  const rng = createRng(seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');
  const c = new THREE.Color(base);
  const fill = (k: number, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = '#' + hueShift(c, k).getHexString();
    ctx.fillRect(x, y, w, h);
  };
  fill(1, 0, 0, size, size);
  fill(1.7, 0, 0, size, 1);
  fill(1.4, 0, 0, 1, size);
  fill(0.45, 0, size - 1, size, 1);
  fill(0.6, size - 1, 0, 1, size);
  for (let i = 0; i < 2; i++) {
    const x = 2 + Math.floor(rng() * (size - 5));
    const y = 2 + Math.floor(rng() * (size - 4));
    fill(0.78, x, y, 2, 1);
    fill(1.2, x, y + 1, 2, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return tex;
}

export interface PanelTextureOptions {
  base: number;
  line: number;
  /** Painéis por lado da textura. */
  divisions: number;
  /** Intensidade do ruído de sujeira (0–1). */
  grime: number;
  seed: number;
  /** Desenha pequenos rebites nos cantos dos painéis. */
  rivets?: boolean;
  /** Faixa de aviso amarela/preta na borda inferior (para paredes). */
  hazardStripe?: boolean;
}

/**
 * Textura de painel metálico em pixel art: poucos pixels (32×32 por padrão),
 * cores chapadas e linhas de 1 pixel. Lida com NearestFilter, sem mipmap,
 * para cada texel virar um quadradinho nítido.
 */
export function makePanelTexture(opts: PanelTextureOptions, size = 32): THREE.CanvasTexture {
  const rng = createRng(opts.seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');
  ctx.imageSmoothingEnabled = false;

  const base = new THREE.Color(opts.base);
  const shade = (k: number) => '#' + hueShift(base, k).getHexString();
  const px = (x: number, y: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, 1, 1);
  };

  ctx.fillStyle = hex(opts.base);
  ctx.fillRect(0, 0, size, size);

  const cell = Math.floor(size / opts.divisions);

  // Leve variação de tom por painel (em degraus, não em degradê).
  for (let y = 0; y < opts.divisions; y++) {
    for (let x = 0; x < opts.divisions; x++) {
      const k = [0.9, 1, 1, 1.12][Math.floor(rng() * 4)];
      ctx.fillStyle = shade(k);
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }

  // Sujeira: pixels soltos mais escuros, agrupados em pequenas manchas.
  const spots = Math.floor(size * size * 0.05 * opts.grime);
  for (let i = 0; i < spots; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    px(x, y, shade(0.72));
    if (rng() < 0.5) px((x + 1) % size, y, shade(0.72));
    if (rng() < 0.3) px(x, (y + 1) % size, shade(0.72));
  }

  // Juntas: linha escura de 1 px + realce claro de 1 px ao lado (relevo).
  for (let i = 0; i < opts.divisions; i++) {
    const p = i * cell;
    ctx.fillStyle = hex(opts.line);
    ctx.fillRect(p, 0, 1, size);
    ctx.fillRect(0, p, size, 1);
    ctx.fillStyle = shade(1.35);
    ctx.fillRect(p + 1, 0, 1, size);
    ctx.fillRect(0, p + 1, size, 1);
  }

  if (opts.rivets) {
    const o = Math.max(2, Math.floor(cell * 0.15));
    for (let y = 0; y < opts.divisions; y++) {
      for (let x = 0; x < opts.divisions; x++) {
        for (const [dx, dy] of [
          [o, o],
          [cell - o, o],
          [o, cell - o],
          [cell - o, cell - o],
        ]) {
          px(x * cell + dx, y * cell + dy, shade(1.6));
        }
      }
    }
  }

  if (opts.hazardStripe) {
    // Faixa de aviso: diagonais de 2 px em coral e noite.
    const h = Math.max(3, Math.round(size * 0.12));
    for (let y = size - h; y < size; y++) {
      for (let x = 0; x < size; x++) {
        px(x, y, ((x + y) >> 1) % 2 === 0 ? hex(PALETTE.coral) : hex(PALETTE.noite));
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  const mip = CONFIG.render.textureMipmaps;
  tex.minFilter = mip ? THREE.NearestMipmapNearestFilter : THREE.NearestFilter;
  tex.generateMipmaps = mip;
  return tex;
}
