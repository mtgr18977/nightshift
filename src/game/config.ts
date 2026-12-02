import { PALETTE } from './render/palette';

/**
 * Parâmetros de jogo e de balanceamento num lugar só.
 * Valores marcados com "PALPITE" ainda não foram validados jogando.
 */
export const CONFIG = {
  loop: {
    /** dt máximo por quadro (s). Evita saltos ao voltar de uma aba inativa. */
    maxDelta: 0.05,
  },
  render: {
    /** Layer da arma em primeira pessoa: desenhada numa segunda passada, por cima do cenário. */
    viewModelLayer: 1,
    /** Pixel art: altura interna aproximada da imagem (linhas). A tela é um múltiplo inteiro disto. */
    pixelHeight: 200,
    /** Linhas internas no ajuste de resolução Full HD. */
    fullHdHeight: 1080,
    /** Força do dithering ordenado (0 = sem padrão xadrez). */
    dither: 0.0,
    /** Contorno escuro de 1 pixel nas silhuetas. */
    outline: true,
    /** Exposição antes de reduzir à paleta. */
    exposure: 1.05,
    /** Saturação antes de reduzir à paleta (1 = igual). Acima de 1 puxa os pixels para as cores vivas. */
    saturation: 1.25,
    /** Neblina em faixas (0 = contínua). Cada faixa vira um degrau de cor, como nos FPS antigos. */
    fogSteps: 4,
    /** Mipmaps com filtro Nearest nas texturas: tira o "chuvisco" do piso ao longe sem borrar. */
    textureMipmaps: true,
    /** Arma com textura de bisel e luz mais contrastada. */
    weaponBevel: true,
    /** Inimigos viram em degraus (8 = de 45° em 45°, como sprites de 8 lados). 0 = giro suave. */
    enemyYawSteps: 8,
    /** Balanço da arma em degraus: quadros por segundo (0 = suave). */
    swayFps: 12,
    /** Contorno também nas quinas internas (onde a superfície muda de direção). */
    creaseOutline: true,
  },
  camera: {
    fov: 75,
    near: 0.05,
    far: 200,
  },
  player: {
    /** Altura dos olhos em relação ao piso (m). */
    eyeHeight: 1.65,
    /** Raio do cilindro de colisão (m). */
    radius: 0.35,
    walkSpeed: 5.0, // PALPITE
    sprintSpeed: 8.5, // PALPITE
    /** Aceleração/desaceleração horizontal (m/s²): dá um pouco de inércia sem deslizar. */
    acceleration: 60, // PALPITE
    jumpSpeed: 6.2, // PALPITE (alcança ~1,07 m; com o degrau, sobe em caixas de até ~1,5 m)
    /** Borda que o jogador sobe sem pular (m): degraus e a beira de caixas durante o pulo. */
    stepHeight: 0.5,
    gravity: 18, // PALPITE (mais forte que 9.8 para pulo arcade)
    maxHealth: 100,
    /** Sensibilidade do mouse (rad por pixel). */
    mouseSensitivity: 0.0022,
    /** Velocidade de giro do analógico direito (rad/s). */
    stickLookSpeed: 3.2,
    /** Limite de inclinação vertical (rad), um pouco abaixo de 90°. */
    maxPitch: Math.PI / 2 - 0.05,
  },
  arena: {
    /** Lado da arena quadrada (m), de parede a parede. */
    size: 40,
    wallHeight: 7,
    wallThickness: 1,
    /** Semente do gerador: a mesma semente sempre gera a mesma arena. */
    seed: 1337,
    crateCount: 18, // PALPITE
    /** Raio livre ao redor do spawn do jogador (m). */
    spawnClearRadius: 4,
  },
  colors: {
    /** Contornos, cantos escuros, base do cenário. */
    shadow: PALETTE.berinjela,
    deep: PALETTE.noite,
    metal: PALETTE.ameixa,
    metalLight: PALETTE.lilas,
    /** Tudo o que é do jogador: arma, tiro, mira, HUD. */
    player: PALETTE.lima,
    /** Detalhes luminosos do cenário (faixas, anéis, telas). */
    accent: PALETTE.turquesa,
    /** Inimigo em estado normal e sinais de atenção. */
    warning: PALETTE.laranja,
    /** Ataque inimigo, dano, vida baixa. */
    danger: PALETTE.magenta,
    fog: PALETTE.noite,
  },
} as const;
