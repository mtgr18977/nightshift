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

export const EFFECTS = {
  maxSparks: 220,
  maxTracers: 10,
  maxFlashes: 24,
  maxProjectiles: 40,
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
