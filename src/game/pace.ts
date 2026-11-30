/**
 * Ritmo da partida: Padrão ou Rápido.
 *
 * O Rápido é independente da dificuldade (dá para jogar Fácil + Rápido ou
 * Pesadelo + Rápido). Ele acelera o jogador, as armas, os inimigos e as ondas,
 * no espírito dos tiros de arena antigos: correr o tempo todo, pulo encadeado
 * (bunny hop) que ganha embalo, troca de arma quase instantânea e pouco tempo
 * parado entre ondas.
 *
 * `PACE` é lido a cada quadro por Player, Arsenal, Combat e Match; trocar o
 * ritmo no menu só muda este objeto (e o FOV da câmera, no Game).
 */
export type PaceId = 'padrao' | 'rapido';

export interface Pace {
  id: PaceId;
  name: string;
  hint: string;
  /** Velocidade andando / correndo (m/s). */
  walkSpeed: number;
  sprintSpeed: number;
  /** Aceleração no chão (m/s²). */
  acceleration: number;
  /** Aceleração no ar (m/s²). Menor que no chão: o embalo do pulo se mantém. */
  airAcceleration: number;
  jumpSpeed: number;
  gravity: number;
  /** Segurar Espaço pula de novo ao tocar o chão. */
  autoHop: boolean;
  /** Embalo ganho a cada pulo encadeado (fração da velocidade) e o teto. */
  hopGain: number;
  hopMax: number;
  /** Multiplica o tempo das armas: cadência, recarga, carga do lança-arco, troca. */
  weaponTime: number;
  /** Multiplica o tempo dos inimigos: movimento, ataques e projéteis. */
  enemyTime: number;
  /** Multiplica a pausa entre ondas e o intervalo entre inimigos que nascem. */
  breakMult: number;
  spawnIntervalMult: number;
  /** Campo de visão (graus). Mais aberto ajuda a ler a velocidade. */
  fov: number;
}

/** Números são PALPITE até alguém jogar as 5 fases no Rápido. */
export const PACES: readonly Pace[] = [
  {
    id: 'padrao', name: 'Padrão', hint: 'Ritmo normal, dá tempo de explorar',
    walkSpeed: 5, sprintSpeed: 8.5, acceleration: 60, airAcceleration: 60, jumpSpeed: 6.2, gravity: 18,
    autoHop: false, hopGain: 0, hopMax: 1,
    weaponTime: 1, enemyTime: 1, breakMult: 1, spawnIntervalMult: 1, fov: 75,
  },
  {
    id: 'rapido', name: 'Rápido', hint: 'Tudo mais veloz; segure Espaço para pular em sequência e ganhar embalo',
    walkSpeed: 9.5, sprintSpeed: 12.5, acceleration: 120, airAcceleration: 30, jumpSpeed: 7.2, gravity: 24,
    autoHop: true, hopGain: 0.07, hopMax: 1.4,
    weaponTime: 1.4, enemyTime: 1.3, breakMult: 0.4, spawnIntervalMult: 0.6, fov: 90,
  },
];

export function paceById(id: string | undefined): Pace {
  return PACES.find((p) => p.id === id) ?? PACES[0];
}

/** Ritmo em vigor. Mutável: `setPace` troca os campos no lugar. */
export const PACE: Pace = { ...PACES[0] };

export function setPace(id: PaceId): Pace {
  Object.assign(PACE, paceById(id));
  return PACE;
}
