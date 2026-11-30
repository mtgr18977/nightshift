import * as THREE from 'three';
import { CONFIG } from './config';
import { InputManager } from './input/InputManager';
import { Arena } from './world/Arena';
import { Player } from './player/Player';
import { SIMULATING, type GameState } from './GameState';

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
  readonly arena: Arena;
  readonly player: Player;

  private _state: GameStateName = 'menu';
  /** Estado para onde a pausa volta ('playing' ou 'waveBreak'). */
  private resumeTo: GameStateName = 'playing';
  private readonly systems: GameSystem[] = [];
  private readonly stateListeners = new Set<(s: GameStateName, prev: GameStateName) => void>();
  private readonly timer = new THREE.Timer();
  private rafId = 0;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.domElement.classList.add('game-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(CONFIG.colors.fog);
    this.scene.fog = new THREE.Fog(CONFIG.colors.fog, 30, 110);

    const { fov, near, far } = CONFIG.camera;
    this.camera = new THREE.PerspectiveCamera(fov, container.clientWidth / container.clientHeight, near, far);
    this.scene.add(this.camera);

    this.input = new InputManager(this.renderer.domElement);
    this.arena = new Arena();
    this.scene.add(this.arena.group);

    this.player = new Player(this.camera, this.arena.colliders, this.arena.halfSize);
    this.player.spawn(this.arena.spawnPoint, this.arena.spawnYaw);

    // Esc (ou qualquer perda do Pointer Lock) pausa.
    this.input.onLockChange((locked) => {
      if (!locked && SIMULATING.has(this._state)) {
        this.resumeTo = this._state;
        this.setState('paused');
      }
    });
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.timer.connect(document);
    this.rafId = requestAnimationFrame(this.frame);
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
    for (const s of this.systems) s.dispose?.();
    this.systems.length = 0;
    this.input.dispose();
    this.arena.dispose();
    this.timer.dispose();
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
    this.timer.update(timestamp);
    const dt = Math.min(this.timer.getDelta(), CONFIG.loop.maxDelta);

    if (SIMULATING.has(this._state)) {
      this.player.update(dt, this.input);
      for (const s of this.systems) s.update(dt);
    }
    this.input.endFrame();
    this.render();
  };

  /**
   * Duas passadas: cenário (layer 0) e, com a profundidade limpa, a arma em
   * primeira pessoa (layer CONFIG.render.viewModelLayer). Assim a arma nunca
   * entra nas paredes, mesmo com o jogador encostado nelas.
   */
  private render(): void {
    const r = this.renderer;
    const layers = this.camera.layers;
    layers.set(0);
    r.render(this.scene, this.camera);
    // Fundo em Color força limpar a tela; tira-se o fundo na segunda passada.
    const bg = this.scene.background;
    this.scene.background = null;
    r.autoClear = false;
    r.clearDepth();
    layers.set(CONFIG.render.viewModelLayer);
    r.render(this.scene, this.camera);
    r.autoClear = true;
    layers.set(0);
    this.scene.background = bg;
  }

  private onResize = (): void => {
    const el = this.renderer.domElement.parentElement;
    if (!el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onVisibility = (): void => {
    if (document.hidden) this.pause();
  };
}
