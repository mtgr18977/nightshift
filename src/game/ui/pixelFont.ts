/**
 * Fonte bitmap 5×7 definida em código. Cada letra é desenhada num canvas,
 * em blocos inteiros, e usada como máscara CSS: a cor vem de `color` do
 * elemento (então classes como .low continuam funcionando).
 */

const G: Record<string, string> = {
  A: '.###.#...##...#######...##...##...#', B: '####.#...##...#####.#...##...#####.',
  C: '.###.#...##....#....#....#...#.###.', D: '####.#...##...##...##...##...#####.',
  E: '######....#....####.#....#....#####', F: '######....#....####.#....#....#....',
  G: '.###.#...##....#.####...##...#.####', H: '#...##...##...#######...##...##...#',
  I: '.###...#....#....#....#....#...###.', J: '..###...#....#....#....#.#..#..##..',
  K: '#...##..#.#.#..##...#.#..#..#.#...#', L: '#....#....#....#....#....#....#####',
  M: '#...###.###.#.##.#.##...##...##...#', N: '#...###..##.#.##..###...##...##...#',
  O: '.###.#...##...##...##...##...#.###.', P: '####.#...##...#####.#....#....#....',
  Q: '.###.#...##...##...##.#.##..#..##.#', R: '####.#...##...#####.#.#..#..#.#...#',
  S: '.#####....#.....###.....#....#####.', T: '#####..#....#....#....#....#....#..',
  U: '#...##...##...##...##...##...#.###.', V: '#...##...##...##...##...#.#.#...#..',
  W: '#...##...##...##.#.##.#.##.#.#.#.#.', X: '#...##...#.#.#...#...#.#.#...##...#',
  Y: '#...##...#.#.#...#....#....#....#..', Z: '#####....#...#...#...#...#....#####',
  '0': '.###.#...##..###.#.###..##...#.###.', '1': '..#...##....#....#....#....#...###.',
  '2': '.###.#...#....#...#...#...#...#####', '3': '####.....#....#.###.....#....#####.',
  '4': '...#...##..#.#.#..#.#####...#....#.', '5': '######....####.....#....##...#.###.',
  '6': '.###.#....#....####.#...##...#.###.', '7': '#####....#...#...#...#....#....#...',
  '8': '.###.#...##...#.###.#...##...#.###.', '9': '.###.#...##...#.####....#....#.###.',
  ' ': '...................................', '/': '....#....#...#...#...#...#....#....',
  ':': '.......#....#.........#....#.......', '.': '..........................##...##..',
  ',': '.....................##....#...#...', '!': '..#....#....#....#....#.........#..',
  '?': '.###.#...#....#...#...#.........#..', '-': '...............###.................',
  '%': '##..###.#....#...#...#....#.###..##', '(': '...#...#...#....#....#.....#.....#.',
  ')': '.#.....#.....#....#....#...#...#...', '×': '.....#...#.#.#...#...#.#.#...#.....',
  '+': '.......#....#..#####..#....#.......', "'": '..#....#...#.......................',
  '·': '.................#.................',
  // Botões do PlayStation e o menos do Switch.
  '✕': '#...###.##.###...#...###.##.###...#', '○': '......###.#...##...##...#.###......',
  '□': '.....######...##...##...######.....', '△': '.......#...#.#..#.#.#...######.....',
  '−': '...............###.................',
};

/** Acentos ocupam as 2 linhas de cima; a cedilha, a linha de baixo. */
const ACCENT: Record<string, [string, string]> = {
  acute: ['...#.', '..#..'], grave: ['.#...', '..#..'], tilde: ['.##.#', '#..#.'], circ: ['..#..', '.#.#.'],
};
const ACCENTED: Record<string, [string, keyof typeof ACCENT | 'cedilla']> = {
  Á: ['A', 'acute'], À: ['A', 'grave'], Â: ['A', 'circ'], Ã: ['A', 'tilde'], É: ['E', 'acute'], Ê: ['E', 'circ'],
  Í: ['I', 'acute'], Ó: ['O', 'acute'], Ô: ['O', 'circ'], Õ: ['O', 'tilde'], Ú: ['U', 'acute'], Ç: ['C', 'cedilla'],
};

const W = 5;
/** Altura total da célula: 2 linhas de acento + 7 da letra + 1 de cedilha. */
const H = 10;

/** Linhas da letra (5 colunas × 10 linhas; a letra ocupa as linhas 2 a 8). "#" = aceso. */
export function glyphRows(ch: string): string[] {
  const rows = new Array<string>(H).fill('.....');
  const acc = ACCENTED[ch];
  const base = G[acc ? acc[0] : ch] ?? G['?'];
  for (let r = 0; r < 7; r++) rows[r + 2] = base.slice(r * W, r * W + W);
  if (acc) {
    if (acc[1] === 'cedilla') rows[9] = '..#..';
    else [rows[0], rows[1]] = ACCENT[acc[1]];
  }
  return rows;
}

const cache = new Map<string, { url: string; w: number; h: number }>();

/** Imagem (data URL) do texto, já na escala final: cada pixel da fonte vira `scale`×`scale` px. */
export function pixelTextImage(text: string, scale: number): { url: string; w: number; h: number } {
  const key = `${scale}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const chars = [...text.toUpperCase()];
  const cols = Math.max(1, chars.length * (W + 1) - 1);
  const canvas = document.createElement('canvas');
  canvas.width = cols * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fff';
    chars.forEach((ch, i) => {
      const rows = glyphRows(ch);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if (rows[y][x] === '#') ctx.fillRect((i * (W + 1) + x) * scale, y * scale, scale, scale);
    });
  }
  const out = { url: canvas.toDataURL(), w: canvas.width, h: canvas.height };
  if (cache.size > 400) cache.clear();
  cache.set(key, out);
  return out;
}

/** Mostra `text` no elemento com a fonte pixel. O texto real fica em aria-label. */
export function setPixelText(el: HTMLElement, text: string, scale = 2): void {
  if (el.dataset.ptext === `${scale}|${text}`) return;
  el.dataset.ptext = `${scale}|${text}`;
  const img = pixelTextImage(text, scale);
  el.classList.add('ptext');
  el.textContent = '';
  el.setAttribute('aria-label', text);
  el.style.width = `${img.w}px`;
  el.style.height = `${img.h}px`;
  const mask = `url(${img.url})`;
  el.style.maskImage = mask;
  el.style.setProperty('-webkit-mask-image', mask);
}

/** Cria um elemento já com texto pixel. */
export function pixelEl<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string, scale = 2): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  setPixelText(e, text, scale);
  return e;
}
