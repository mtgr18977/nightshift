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
    jumpSpeed: 5.2, // PALPITE
    gravity: 18, // PALPITE (mais forte que 9.8 para pulo arcade)
    maxHealth: 100,
    /** Sensibilidade do mouse (rad por pixel). */
    mouseSensitivity: 0.0022,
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
    graphite: 0x1c1f26,
    navy: 0x0f1a2e,
    steel: 0x5a6472,
    steelLight: 0x8a96a6,
    cyan: 0x22e6ff,
    amber: 0xffb020,
    red: 0xff3a3a,
    fog: 0x0a0f1a,
  },
} as const;
