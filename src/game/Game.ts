import * as THREE from 'three';
import { CONFIG } from './config';
import { InputManager } from './input/InputManager';
import { World } from './world/World';
import type { LevelMap } from './world/LevelMap';
import { Player } from './player/Player';
import { SIMULATING, type GameState } from './GameState';
import { PixelPipeline } from './render/PixelPipeline';
import { installFogBands } from './render/fogBands';
import { PerfOverlay } from './render/PerfOverlay';
import { disposeToonGradient } from './render/materials';
import { SETTINGS, onSettingsChange } from './settings/settings';
import { setMaxAnisotropy, setTextureDetail } from './world/textures';
import { B, pad } from './input/Gamepad';
import { padMenus } from './input/padMenus';

/** Mantido por compatibilidade com módulos que já importam este nome. */
export type GameStateName = GameState;

/** Qualquer sistema plugável no loop (combate, ondas, efeitos...). */
export interface GameSystem {
  /** Chamado só nos estados que simulam ('playing' e 'waveBreak'), com dt já limitado a CONFIG.loop.maxDelta. */
  update(dt: number): void;
  /** Volta ao estado inicial de uma partida nova (sem recarregar a página). */
  reset?(): void;
  /** Libera geometria, materiais, listeners. */
  dispose?(): void;
}

/**
 * Coordena renderer, cena, câmera, entrada, arena, jogador e sistemas plugados.
 *
 * Contrato para outros módulos:
 *  - game.scene, game.camera (já adicionada à cena; pendure a arma nela)
 *  - game.arena.colliders (Box3[]) e game.arena.colliderMeshes (Object3D[] p/ raycast)
 *  - game.arena.droneSpawns (Vector3[])
 *  - game.player.position (olhos; é o próprio camera.position), takeDamage, heal, health, dead
 *  - game.input (isDown, wasPressed, isMouseDown)
 *  - game.addSystem({ update, reset?, dispose? })
 */
export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly input: InputManager;
  /** Mapa da fase atual. As listas (colliders etc.) são estáveis entre fases. */
  readonly arena: World;
  readonly player: Player;
  /** Pixel art: render em baixa resolução + contorno + paleta. */
  readonly pixel: PixelPipeline;
  private readonly perf: PerfOverlay;

  private _state: GameStateName = 'menu';
  /** Estado para onde a pausa volta ('playing' ou 'waveBreak'). */
  private resumeTo: GameStateName = 'playing';
  private readonly systems: GameSystem[] = [];
  private readonly stateListeners = new Set<(s: GameStateName, prev: GameStateName) => void>();
  private readonly timer = new THREE.Timer();
  private rafId = 0;
  private disposed = false;

  constructor(container: HTMLElement) {
    const fullHd = SETTINGS.resolution === 'fullhd';
    installFogBands(!fullHd);
    setTextureDetail(fullHd);
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Tom e cor são resolvidos no passe final do PixelPipeline (ACES + paleta).
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.domElement.classList.add('game-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(CONFIG.colors.fog);
    this.scene.fog = new THREE.Fog(CONFIG.colors.fog, 24, 95);

    const { fov, near, far } = CONFIG.camera;
    this.camera = new THREE.PerspectiveCamera(fov, container.clientWidth / container.clientHeight, near, far);
    this.scene.add(this.camera);

    this.pixel = new PixelPipeline(this.camera);
    this.pixel.pixelHeight = SETTINGS.pixelHeight;
    this.pixel.fullHd = fullHd;
    this.syncPixelSize();
    this.perf = new PerfOverlay(container, this.renderer, this.pixel);

    this.input = new InputManager(this.renderer.domElement);
    this.arena = new World(this.scene);
    this.player = new Player(this.camera, this.arena.colliders, this.arena.halfSize);

    // Esc (ou qualquer perda do Pointer Lock) pausa.
    this.input.onLockChange((locked) => {
      if (!locked && SIMULATING.has(this._state)) {
        this.resumeTo = this._state;
        this.setState('paused');
      }
    });
    // O navegador recusou travar o cursor (Continuar logo depois do Esc, por
    // exemplo): sem o cursor travado o mouse não mira, então volta para a pausa.
    // Quem joga no controle não precisa do cursor e segue jogando.
    this.input.onLockError(() => {
      if (SIMULATING.has(this._state) && !pad.using) {
        this.resumeTo = this._state;
        this.setState('paused');
      }
    });
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.offSettings = onSettingsChange((st) => {
      if (st.pixelHeight !== this.pixel.pixelHeight) {
        this.pixel.pixelHeight = st.pixelHeight;
        this.syncPixelSize();
      }
      const hd = st.resolution === 'fullhd';
      if (hd !== this.pixel.fullHd) this.setFullHd(hd);
      this.setFov(this.baseFov);
    });

    this.timer.connect(document);
    this.rafId = requestAnimationFrame(this.frame);
  }

  /**
   * Troca o mapa, a paleta e a névoa (só fora de partida: menu ou resultado).
   * Player, Combat e inimigos continuam válidos porque as listas são as mesmas.
   */
  loadLevel(map: LevelMap, palette: readonly number[], fog: { color: number; near: number; far: number }): void {
    this.arena.load(map);
    this.player.setArenaHalf(this.arena.playerBound);
    this.player.spawn(this.arena.spawnPoint, this.arena.spawnYaw);
    this.pixel.setPalette(palette);
    (this.scene.background as THREE.Color).setHex(fog.color);
    const f = this.scene.fog as THREE.Fog;
    f.color.setHex(fog.color);
    f.near = fog.near;
    f.far = fog.far;
  }

  /** Troca entre Retrô e Full HD: resolução interna, paleta, texturas e neblina. */
  private setFullHd(on: boolean): void {
    this.pixel.fullHd = on;
    this.syncPixelSize();
    setTextureDetail(on);
    installFogBands(!on);
    // A neblina fica no shader de cada material. Um objeto Fog novo faz o three
    // recompilar todos os materiais com neblina, até os que estão fora da cena.
    const f = this.scene.fog as THREE.Fog;
    this.scene.fog = new THREE.Fog(f.color.getHex(), f.near, f.far);
  }

  /** Campo de visão do ritmo, antes do ajuste do jogador. */
  private baseFov: number = CONFIG.camera.fov;
  private readonly offSettings: () => void;

  /** Campo de visão (graus). O ritmo Rápido abre mais; o ajuste do jogador soma por cima. */
  setFov(fov: number): void {
    this.baseFov = fov;
    this.camera.fov = fov + SETTINGS.fovOffset;
    this.camera.updateProjectionMatrix();
  }

  private flashlight: THREE.SpotLight | null = null;

  /** Lanterna presa à câmera (fases escuras). */
  setFlashlight(on: boolean): void {
    if (on && !this.flashlight) {
      const l = new THREE.SpotLight(0xffe6d0, 60, 26, 0.5, 0.45, 1.4);
      l.position.set(0.15, -0.1, 0);
      l.target.position.set(0, -0.1, -1);
      this.camera.add(l, l.target);
      this.flashlight = l;
    }
    if (this.flashlight) this.flashlight.visible = on;
  }

  get state(): GameStateName {
    return this._state;
  }

  onStateChange(cb: (s: GameStateName, prev: GameStateName) => void): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  addSystem(system: GameSystem): void {
    this.systems.push(system);
  }

  /** Começa uma partida nova. Chamar a partir de um clique (Pointer Lock exige gesto). */
  start(): void {
    this.reset();
    this.input.requestLock();
    this.resumeTo = 'playing';
    this.setState('playing');
  }

  /** Partida em andamento (simulando ou pausada), fora de menu e de tela de resultado. */
  get inMatch(): boolean {
    return SIMULATING.has(this._state) || this._state === 'paused';
  }

  pause(): void {
    if (!SIMULATING.has(this._state)) return;
    this.resumeTo = this._state;
    this.input.exitLock();
    this.setState('paused');
  }

  /** Chamar a partir de um clique. */
  resume(): void {
    if (this._state !== 'paused') return;
    this.input.requestLock();
    this.setState(this.resumeTo);
  }

  /** Encerra a partida (vitória ou derrota) e solta o cursor. */
  end(result: 'victory' | 'defeat'): void {
    if (!SIMULATING.has(this._state)) return;
    this.input.exitLock();
    this.setState(result);
  }

  /** Troca entre 'playing' e 'waveBreak' sem mexer no Pointer Lock. */
  setPhase(phase: 'playing' | 'waveBreak'): void {
    if (this._state === 'paused') {
      this.resumeTo = phase;
      return;
    }
    if (SIMULATING.has(this._state)) this.setState(phase);
  }

  toMenu(): void {
    this.input.exitLock();
    this.reset();
    this.setState('menu');
  }

  /** Recoloca o jogador no spawn e reinicia todos os sistemas. */
  reset(): void {
    this.player.spawn(this.arena.spawnPoint, this.arena.spawnYaw);
    this.input.clear();
    for (const s of this.systems) s.reset?.();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.offSettings();
    for (const s of this.systems) s.dispose?.();
    this.systems.length = 0;
    this.input.dispose();
    this.arena.dispose();
    this.timer.dispose();
    this.perf.dispose();
    this.pixel.dispose();
    disposeToonGradient();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.stateListeners.clear();
  }

  private setState(next: GameStateName): void {
    const prev = this._state;
    if (prev === next) return;
    this._state = next;
    for (const cb of this.stateListeners) cb(next, prev);
  }

  private frame = (timestamp: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.frame);
    this.perf.begin();
    this.timer.update(timestamp);
    const dt = Math.min(this.timer.getDelta(), CONFIG.loop.maxDelta);

    pad.poll();
    if (SIMULATING.has(this._state)) {
      // Controle: Start ou Select pausam; desconectar no meio da partida também.
      // Esc sem o cursor travado (jogando no controle) não chega como perda do
      // Pointer Lock: pausa aqui.
      const escUnlocked = this.input.wasPressed('Escape') && !this.input.isLocked;
      if (pad.wasPressed(B.start) || pad.wasPressed(B.select) || pad.lost || escUnlocked) {
        pad.lost = false;
        this.pause();
      }
    } else {
      pad.lost = false;
      padMenus(dt, { paused: this._state === 'paused', resume: () => this.resume() });
    }
    if (SIMULATING.has(this._state)) {
      this.player.update(dt, this.input);
      this.arena.update(dt, this.player.position);
      for (const s of this.systems) s.update(dt);
    }
    this.input.endFrame();
    this.render();
    this.perf.end();
  };

  /**
   * Pixel art: o PixelPipeline desenha o cenário (layer 0) e a arma
   * (layer CONFIG.render.viewModelLayer) em render targets pequenos e depois
   * amplia para a tela com contorno e paleta. A arma continua por cima das
   * paredes, mesmo com o jogador encostado nelas.
   */
  private render(): void {
    this.pixel.render(this.renderer, this.scene, CONFIG.render.viewModelLayer);
  }

  private onResize = (): void => {
    const el = this.renderer.domElement.parentElement;
    if (!el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.syncPixelSize();
  };

  private syncPixelSize(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.pixel.setSize(size.x, size.y);
  }

  private onVisibility = (): void => {
    if (document.hidden) this.pause();
  };
}
