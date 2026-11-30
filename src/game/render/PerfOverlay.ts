import type * as THREE from 'three';
import type { PixelPipeline } from './PixelPipeline';
import { SETTINGS, onSettingsChange, updateSettings } from '../settings/settings';

/**
 * Medidor de desempenho (tecla F3): FPS, ms por quadro, chamadas de desenho
 * e resolução interna. Atualiza duas vezes por segundo.
 */
export class PerfOverlay {
  private readonly el = document.createElement('div');
  private visible = false;
  private readonly offSettings: () => void;
  private frames = 0;
  private acc = 0;
  private calls = 0;
  private last = performance.now();

  constructor(
    container: HTMLElement,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly pixel: PixelPipeline,
  ) {
    this.el.className = 'perf-overlay';
    this.el.style.display = 'none';
    container.appendChild(this.el);
    window.addEventListener('keydown', this.onKey);
    this.offSettings = onSettingsChange((st) => this.setVisible(st.showFps));
    this.setVisible(SETTINGS.showFps);
    // As várias passadas do quadro somam numa contagem só; zera no início de cada quadro.
    renderer.info.autoReset = false;
  }

  /** Chamar no começo do quadro. */
  begin(): void {
    this.renderer.info.reset();
  }

  /** Chamar no fim do quadro. */
  end(): void {
    const now = performance.now();
    const dt = now - this.last;
    this.last = now;
    this.frames++;
    this.acc += dt;
    this.calls += this.renderer.info.render.calls;
    if (this.acc >= 500) {
      if (this.visible) {
        const fps = (this.frames * 1000) / this.acc;
        const ms = this.acc / this.frames;
        const { x, y } = this.pixel.size;
        this.el.textContent =
          `${fps.toFixed(0)} FPS  ${ms.toFixed(1)} ms\n` +
          `${Math.round(this.calls / this.frames)} chamadas\n` +
          `${x}×${y} ×${this.pixel.scale}`;
      }
      this.frames = 0;
      this.acc = 0;
      this.calls = 0;
    }
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.el.style.display = on ? 'block' : 'none';
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.offSettings();
    this.el.remove();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'F3') return;
    e.preventDefault();
    // F3 e a tela de ajustes mexem no mesmo ajuste.
    updateSettings({ showFps: !SETTINGS.showFps });
  };
}
