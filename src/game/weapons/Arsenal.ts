import * as THREE from 'three';
import { SWITCH_TIME } from '../combat/config';
import { PACE } from '../pace';
import { SETTINGS, onSettingsChange } from '../settings/settings';
import { EnergyRifle } from './EnergyRifle';
import { Scatter } from './Scatter';
import { ArcLance } from './ArcLance';
import { PlasmaMortar } from './PlasmaMortar';
import type { FireRequest, Trigger, Weapon } from './Weapon';

/**
 * As armas do jogador e a troca entre elas (teclas 1-4, roda do mouse, Q).
 * Trocar abaixa a arma atual e sobe a nova em SWITCH_TIME; nesse meio
 * nada dispara. Armas guardadas continuam recarregando a reserva.
 */
export class Arsenal {
  readonly weapons: Weapon[];
  private index = 0;
  private previous = 0;
  /** Para onde estamos trocando (ou -1). */
  private pending = -1;

  onSwitch?: (w: Weapon) => void;
  onReloadStart?: () => void;
  onReloadEnd?: () => void;

  constructor(camera: THREE.Camera) {
    this.weapons = [new EnergyRifle(camera), new Scatter(camera), new ArcLance(camera), new PlasmaMortar(camera)];
    for (const w of this.weapons) {
      w.onReloadStart = () => this.onReloadStart?.();
      w.onReloadEnd = () => this.onReloadEnd?.();
    }
    this.current.view.visible = true;
    this.current.draw = 1;
    let skin = SETTINGS.weaponSkin;
    this.offSettings = onSettingsChange((st) => {
      if (st.weaponSkin === skin) return;
      skin = st.weaponSkin;
      for (const w of this.weapons) w.applySkin();
    });
  }
  private readonly offSettings: () => void;

  get current(): Weapon {
    return this.weapons[this.index];
  }

  /** Posição (0..) da arma em mãos. */
  get slot(): number {
    return this.index;
  }

  /** Arma que vai entrar, ou a atual se não houver troca em andamento. */
  get selected(): number {
    return this.pending >= 0 ? this.pending : this.index;
  }

  get switching(): boolean {
    return this.pending >= 0 || this.current.draw < 1;
  }

  select(i: number): void {
    if (i < 0 || i >= this.weapons.length) return;
    if (i === this.selected) return;
    if (i === this.index) {
      // Desistiu da troca: a arma atual volta a subir.
      this.pending = -1;
      return;
    }
    this.pending = i;
    this.current.cancelReload();
  }

  /** dir = +1 próxima, -1 anterior (com volta). */
  cycle(dir: number): void {
    const n = this.weapons.length;
    this.select((((this.selected + Math.sign(dir)) % n) + n) % n);
  }

  /** Volta para a arma usada antes (tecla Q). */
  swapLast(): void {
    this.select(this.previous === this.selected ? this.index : this.previous);
  }

  update(dt: number, trigger: Trigger, wantReload: boolean): FireRequest | null {
    // Ritmo Rápido: o relógio das armas anda mais depressa (cadência, recarga, carga, troca).
    dt *= PACE.weaponTime;
    const speed = dt / (SWITCH_TIME / 2);
    const cur = this.current;
    if (this.pending >= 0) {
      cur.draw = Math.max(0, cur.draw - speed);
      if (cur.draw <= 0) {
        cur.view.visible = false;
        this.previous = this.index;
        this.index = this.pending;
        this.pending = -1;
        const next = this.current;
        next.draw = 0;
        next.view.visible = true;
        this.onSwitch?.(next);
      }
    } else if (cur.draw < 1) {
      cur.draw = Math.min(1, cur.draw + speed);
    }

    let shot: FireRequest | null = null;
    for (const w of this.weapons) {
      if (w === this.current) {
        shot = w.update(dt, trigger, wantReload, !this.switching);
      } else {
        w.tickReserve(dt);
      }
    }
    return shot;
  }

  /** Reabastece a reserva de todas as armas (fração do máximo de cada uma). */
  refill(fraction: number): void {
    for (const w of this.weapons) w.refill(fraction);
  }

  reset(): void {
    for (const w of this.weapons) {
      w.reset();
      w.view.visible = false;
      w.draw = 0;
    }
    this.index = 0;
    this.previous = 0;
    this.pending = -1;
    this.current.view.visible = true;
    this.current.draw = 1;
  }

  dispose(): void {
    this.offSettings();
    for (const w of this.weapons) w.dispose();
  }
}
