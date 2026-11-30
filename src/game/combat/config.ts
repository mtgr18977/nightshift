import { CONFIG } from '../config';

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

export const EFFECTS = {
  maxSparks: 220,
  maxTracers: 10,
  maxFlashes: 24,
  maxProjectiles: 40,
} as const;

/** Paleta do briefing: base grafite/azul-marinho, jogador ciano, perigo âmbar/vermelho. */
export const COLORS = {
  graphite: CONFIG.colors.graphite,
  gunmetal: 0x3a4150,
  navy: CONFIG.colors.navy,
  cyan: CONFIG.colors.cyan,
  amber: CONFIG.colors.amber,
  red: CONFIG.colors.red,
  white: 0xffffff,
} as const;

export const VIEWMODEL_LAYER = CONFIG.render.viewModelLayer;
