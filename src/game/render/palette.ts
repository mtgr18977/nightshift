/**
 * Paleta fixa do jogo: 16 cores. O passe final de pixel art reduz cada pixel
 * da tela a uma destas cores (com dithering), então tudo o que for desenhado
 * acaba nelas. Sombras puxam para o roxo, não para o azul.
 */
export const PALETTE = {
  noite: 0x1b1029,
  berinjela: 0x3b1f4a,
  vinho: 0x6b2d5c,
  ameixa: 0x5a4a6b,
  lilas: 0x9a8aa8,
  creme: 0xf4ead5,
  coral: 0xe8344e,
  laranja: 0xff6b3d,
  pessego: 0xff9e7a,
  magenta: 0xff3ea5,
  rosa: 0xff8fd1,
  violeta: 0x8b4dff,
  lavanda: 0xc59bff,
  turquesa: 0x1fc9b8,
  menta: 0x2fd67b,
  lima: 0xa6f04a,
} as const;

export type PaletteName = keyof typeof PALETTE;

/** As 16 cores em ordem, para o shader. */
export const PALETTE_LIST: readonly number[] = Object.values(PALETTE);
