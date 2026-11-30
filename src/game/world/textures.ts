import * as THREE from 'three';
import { createRng } from './random';

/**
 * Texturas geradas em canvas, em tempo de execução. Nenhuma imagem externa.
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

export function makePanelTexture(opts: PanelTextureOptions, size = 512): THREE.CanvasTexture {
  const rng = createRng(opts.seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');

  ctx.fillStyle = hex(opts.base);
  ctx.fillRect(0, 0, size, size);

  const cell = size / opts.divisions;

  // Leve variação de tom por painel, para não parecer um bloco chapado.
  for (let y = 0; y < opts.divisions; y++) {
    for (let x = 0; x < opts.divisions; x++) {
      const v = (rng() - 0.5) * 0.12;
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }

  // Sujeira: manchas suaves.
  const spots = Math.floor(80 * opts.grime);
  for (let i = 0; i < spots; i++) {
    const r = 4 + rng() * cell * 0.6;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(0,0,0,${0.18 * opts.grime})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(rng() * size, rng() * size);
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }

  // Juntas entre painéis: linha escura + realce claro (dá ideia de relevo).
  ctx.lineWidth = 3;
  ctx.strokeStyle = hex(opts.line);
  for (let i = 0; i <= opts.divisions; i++) {
    const p = i * cell;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  for (let i = 0; i < opts.divisions; i++) {
    const p = i * cell + 3;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  if (opts.rivets) {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    const o = cell * 0.1;
    for (let y = 0; y < opts.divisions; y++) {
      for (let x = 0; x < opts.divisions; x++) {
        for (const [dx, dy] of [
          [o, o],
          [cell - o, o],
          [o, cell - o],
          [cell - o, cell - o],
        ]) {
          ctx.beginPath();
          ctx.arc(x * cell + dx, y * cell + dy, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  if (opts.hazardStripe) {
    const h = size * 0.08;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, size - h, size, h);
    ctx.clip();
    ctx.fillStyle = '#16181d';
    ctx.fillRect(0, size - h, size, h);
    ctx.fillStyle = '#c98a12';
    const w = h;
    for (let x = -h; x < size + h; x += w * 2) {
      ctx.beginPath();
      ctx.moveTo(x, size);
      ctx.lineTo(x + w, size);
      ctx.lineTo(x + w + h, size - h);
      ctx.lineTo(x + h, size - h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
