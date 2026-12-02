import { CONFIG } from '../config';
import { PALETTE } from '../render/palette';

/** Balanceamento do combate. Todos os números ajustáveis ficam aqui. */
export const RIFLE = {
  damage: 25,
  fireRate: 8, // tiros por segundo (automático)
  magSize: 30,
  reserveMax: 150,
  /** A reserva de energia recarrega sozinha, para a partida nunca travar sem munição. */
  reserveRechargePerSec: 3,
  reloadTime: 1.6,
  range: 120,
  spread: 0.0035, // radianos
} as const;

/** Espalhador: espingarda de energia de curta distância. */
export const SCATTER = {
  pellets: 8,
  damage: 13, // por bolinha (8 × 13 = 104 de perto: derruba um drone)
  fireRate: 1.3,
  magSize: 6,
  reserveMax: 30,
  reserveRechargePerSec: 0.6,
  /** Recarga um cartucho por vez; atirar interrompe. */
  shellTime: 0.42,
  range: 40,
  spread: 0.075, // radianos, cone das bolinhas
  /** Dano cheio até falloffStart, cai até falloffMin no falloffEnd. */
  falloffStart: 6,
  falloffEnd: 18,
  falloffMin: 0.3,
} as const;

/** Lança-arco: segura para carregar, solta um raio que atravessa inimigos. */
export const ARC = {
  damage: 150,
  chargeTime: 0.7,
  /** Quantos inimigos o raio atravessa antes de parar. */
  pierce: 4,
  fireRate: 1.1,
  magSize: 4,
  reserveMax: 16,
  reserveRechargePerSec: 0.25,
  reloadTime: 2,
  range: 160,
} as const;

/** Morteiro de plasma: granada em arco que explode no impacto. */
export const MORTAR = {
  damage: 90, // no centro
  minDamage: 20, // na borda do raio
  radius: 3.5,
  /** Fração do dano que o próprio jogador leva se estiver no raio. */
  selfDamage: 0.35,
  speed: 21,
  gravity: 14,
  fuse: 3,
  fireRate: 1.1,
  magSize: 3,
  reserveMax: 12,
  reserveRechargePerSec: 0.2,
  reloadTime: 1.9,
  maxGrenades: 8,
} as const;

/** Troca de arma: abaixar a atual + subir a nova (s). */
export const SWITCH_TIME = 0.26;

export const DRONE = {
  maxHp: 100,
  radius: 0.55,
  speed: 4.2,
  accel: 6,
  preferredRange: 9,
  minRange: 4.5,
  hoverOffset: 0.6, // acima dos olhos do jogador
  minY: 0.9,
  maxY: 5,
  sightInterval: 0.2,
  attackRange: 16,
  attackWindup: 0.75, // telegrafia antes do disparo
  attackCooldown: 2.2,
  projectileSpeed: 15,
  projectileDamage: 8,
  separation: 1.8,
  hitFlash: 0.09,
} as const;

/** Rastejador: kamikaze de chão. Chega perto, pisca e explode. */
export const CRAWLER = {
  maxHp: 50,
  radius: 0.45,
  /** Altura do centro do corpo (m). */
  height: 0.42,
  speed: 7, // entre andar (5) e correr (8,5) do jogador
  accel: 10,
  armRange: 2.2,
  /** Aviso antes de explodir (s). */
  armTime: 0.6,
  blastRadius: 3,
  blastDamage: 20,
  separation: 1.3,
} as const;

/** Vespa: anda em bando de 5, orbita o jogador e mergulha. */
/** Faxineiro: robô de limpeza baixo que mira, corre em linha reta e deixa poças que deixam o jogador lento. */
export const SWEEPER = {
  maxHp: 70,
  radius: 0.5,
  /** Altura do centro do corpo (m). */
  height: 0.3,
  /** Pausa para mirar antes de cada corrida (s). */
  aimTime: 0.7,
  /** Pausa depois de bater em algo (s). */
  recoverTime: 0.5,
  runSpeed: 8,
  accel: 6,
  /** Distância máxima de uma corrida (m). */
  runMax: 14,
  contactDamage: 15,
  /** Uma poça a cada tantos metros corridos. */
  puddleEvery: 0.8,
  puddleRadius: 0.9,
  /** Duração de cada poça (s). */
  puddleLife: 7,
  /** Velocidade do jogador pisando na poça (fração). */
  puddleSlow: 0.55,
  separation: 1.3,
} as const;

export const WASP = {
  maxHp: 25,
  radius: 0.25,
  speed: 9,
  diveSpeed: 13,
  orbitRadius: 7,
  orbitHeight: 1.4,
  /** Velocidade angular da órbita do bando (rad/s). */
  orbitSpin: 0.7,
  /** Tremida antes do mergulho (s). */
  windup: 0.35,
  contactDamage: 5,
  retreat: 1,
  /** Intervalo entre mergulhos de uma mesma vespa (s): mínimo e máximo. */
  diveEvery: [1.6, 3.2],
  /** Quantas vespas do bando podem mergulhar ao mesmo tempo. */
  maxDiving: 2,
  separation: 0.8,
} as const;

/** Sentinela: tanque lento. Frente blindada, núcleo exposto nas costas, feixe que varre. */
export const SENTINEL = {
  maxHp: 400,
  /** Raio do corpo no chão (m) e altura do centro do corpo. */
  radius: 0.95,
  height: 1.1,
  speed: 1.8,
  accel: 3,
  /** Quão rápido gira para o jogador (menor = mais fácil de flanquear). */
  turnRate: 1.1,
  preferredRange: 9,
  attackRange: 22,
  /** Laser fino de aviso antes do feixe (s). */
  telegraph: 1.5,
  /** Duração do feixe (s) e quanto ele ainda segue o jogador (rad/s). */
  beamTime: 1.6,
  beamTrack: 0.45,
  beamDps: 30,
  beamWidth: 0.55,
  cooldown: 2.4,
  /** Multiplicadores de dano por zona. */
  armorZone: 0.25,
  coreZone: 2,
} as const;

/** Guardião: suporte voador. Protege aliados por perto e foge do jogador. */
export const GUARDIAN = {
  maxHp: 150,
  radius: 0.6,
  speed: 3.5,
  accel: 3,
  shieldRadius: 8,
  /** Dano que os protegidos recebem (0,5 = metade). */
  shieldMult: 0.5,
  /** Distância que tenta manter do jogador. */
  keepAway: 13,
  hover: 3.2,
  maxLinks: 12,
} as const;

/** Espectro: some, reaparece atrás do jogador (com aviso no chão) e dá uma rajada. */
export const SPECTER = {
  maxHp: 80,
  radius: 0.4,
  speed: 4,
  hover: 1.3,
  preferredRange: 8,
  /** Intervalo entre teleportes (s): mínimo e máximo. */
  blinkEvery: [4, 6],
  /** Quanto demora para sumir (s) e quanto o aviso no chão fica antes de ele voltar. */
  fade: 0.4,
  warn: 0.55,
  /** Distância atrás do jogador onde reaparece (m). */
  behind: 4,
  burst: 3,
  burstGap: 0.16,
  /** Pausa entre reaparecer e o primeiro tiro (s). */
  aimDelay: 0.25,
  projectileDamage: 6,
  recover: 1,
} as const;

/** Prisma: torre flutuante. Fechado, devolve os tiros; abre para disparar e fica exposto. */
export const PRISM = {
  maxHp: 120,
  radius: 0.6,
  hover: 2.2,
  speed: 1.5,
  preferredRange: 11,
  /** Tempo fechado (s): mínimo e máximo. */
  closedTime: [2.6, 3.6],
  /** Abrindo (aviso), aberto e fechando (s). */
  opening: 0.45,
  openTime: 1.6,
  closing: 0.3,
  shots: 3,
  projectileDamage: 7,
  /** Dano do tiro do jogador devolvido quando está fechado. */
  reflectDamage: 4,
} as const;

/** Coração (chefe da Fase 5): núcleo flutuante com casca que abre e fecha. */
export const HEART = {
  maxHp: 2400,
  hover: 4.2,
  /** Casca fechada (dano ×0,2) e aberta (núcleo exposto, ×1,5), em segundos. */
  closedTime: 4,
  openTime: 3,
  shellZone: 0.2,
  coreZone: 1.5,
  /** Anel de projéteis: quantos e de quanto em quanto tempo, por fase (1, 2, 3). */
  ringCount: [10, 14, 18],
  ringEvery: [3.2, 2.6, 2.0],
  /** Rajada mirada (fases 2 e 3): tiros e intervalo. */
  burst: 3,
  burstEvery: 1.8,
  projectileDamage: 9,
} as const;

/** Carregador: empilhadeira, chefe do Mercado Noturno. Ponto fraco: o motor nas costas. */
export const LOADER = {
  maxHp: 1600,
  radius: 1.5,
  /** Altura do centro do corpo (m). */
  height: 0.9,
  driveSpeed: 2.6,
  /** Giro (rad/s) dirigindo e correndo. */
  turnRate: 1.3,
  chargeTurnRate: 0.25,
  /** Dano por zona: frente blindada, corpo, motor. */
  frontZone: 0.3,
  engineZone: 2,
  /** Caixotes: tiros por rajada, abertura (rad), intervalo (s) e dano. */
  volley: 3,
  volleySpread: 0.18,
  volleyEvery: 3.2,
  volleyDamage: 14,
  /** Investida (a partir da fase 2): aviso, velocidade, distância, pausa depois. */
  chargeEvery: 6,
  chargeWindup: 1.1,
  chargeSpeed: 11,
  chargeMax: 18,
  chargeRecover: 1.6,
  chargeDamage: 30,
  /** Encostar nele dirigindo. */
  contactDamage: 8,
  contactCooldown: 1,
  /** Fase 3: o objetivo chama Faxineiros a cada tantos segundos. */
  sweepersEvery: 12,
} as const;

/** Colmeia da Estufa: alvo parado que solta vespas. */
export const HIVE = {
  maxHp: 300,
} as const;

export const EFFECTS = {
  maxSparks: 220,
  maxTracers: 28,
  maxFlashes: 24,
  maxProjectiles: 64,
  maxDebris: 160,
  maxSmoke: 60,
} as const;

/** Cores do combate, tiradas da paleta fixa: jogador lima, inimigo laranja, perigo magenta. */
export const COLORS = {
  shadow: CONFIG.colors.shadow,
  hull: PALETTE.vinho,
  deep: CONFIG.colors.deep,
  player: CONFIG.colors.player,
  warning: CONFIG.colors.warning,
  danger: CONFIG.colors.danger,
  light: PALETTE.creme,
} as const;

export const VIEWMODEL_LAYER = CONFIG.render.viewModelLayer;
