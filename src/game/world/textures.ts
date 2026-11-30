import * as THREE from 'three';
import { createRng } from './random';
import { PALETTE } from '../render/palette';

/**
 * Texturas geradas em canvas, em tempo de execução. Nenhuma imagem externa.
 * Estilo pixel art: canvas pequeno, cores da paleta, filtro Nearest.
 */

function hex(c: number): string {
  return '#' + c.toString(16).padStart(6, '0');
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
  const shade = (k: number) => '#' + base.clone().multiplyScalar(k).getHexString();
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
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return tex;
}
