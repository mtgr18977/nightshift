/**
 * Teclado, mouse e Pointer Lock.
 * Guarda o estado atual das teclas e acumula o movimento do mouse entre quadros.
 */
export class InputManager {
  private readonly keys = new Set<string>();
  private readonly pressedThisFrame = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private wheelSteps = 0;
  private readonly buttons = new Set<number>();
  private readonly lockListeners = new Set<(locked: boolean) => void>();
  private readonly lockErrorListeners = new Set<() => void>();
  private readonly element: HTMLElement;

  constructor(element: HTMLElement) {
    this.element = element;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('wheel', this.onWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.handleLockChange);
    document.addEventListener('pointerlockerror', this.handleLockError);
  }

  get isLocked(): boolean {
    return document.pointerLockElement === this.element;
  }

  /** Só pode ser chamado dentro de um gesto do usuário (clique, tecla). */
  requestLock(): void {
    let result: unknown;
    try {
      result = this.element.requestPointerLock() as unknown;
    } catch {
      this.handleLockError();
      return;
    }
    // Nos navegadores atuais retorna Promise, que rejeita quando o navegador
    // recusa (ex.: Esc há menos de ~1 s, ou pedido sem clique). Os antigos só
    // disparam 'pointerlockerror'.
    if (result instanceof Promise) result.catch(this.handleLockError);
  }

  /** O navegador recusou travar o cursor. */
  onLockError(cb: () => void): () => void {
    this.lockErrorListeners.add(cb);
    return () => this.lockErrorListeners.delete(cb);
  }

  exitLock(): void {
    if (this.isLocked) document.exitPointerLock();
  }

  onLockChange(cb: (locked: boolean) => void): () => void {
    this.lockListeners.add(cb);
    return () => this.lockListeners.delete(cb);
  }

  /** Tecla mantida pressionada (KeyboardEvent.code, ex.: 'KeyW'). */
  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** Tecla que desceu desde o último endFrame(). */
  wasPressed(code: string): boolean {
    return this.pressedThisFrame.has(code);
  }

  /** Botão do mouse mantido (0 = esquerdo). Só conta com o cursor travado. */
  isMouseDown(button = 0): boolean {
    return this.buttons.has(button);
  }

  /** Movimento do mouse acumulado desde a última leitura; zera ao ler. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  /** Cliques da roda do mouse desde a última leitura (+ para baixo); zera ao ler. */
  consumeWheel(): number {
    const w = this.wheelSteps;
    this.wheelSteps = 0;
    return w;
  }

  /** Chamar no fim de cada quadro. */
  endFrame(): void {
    this.pressedThisFrame.clear();
  }

  clear(): void {
    this.keys.clear();
    this.pressedThisFrame.clear();
    this.buttons.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheelSteps = 0;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.handleLockChange);
    document.removeEventListener('pointerlockerror', this.handleLockError);
    this.lockListeners.clear();
    this.lockErrorListeners.clear();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!e.repeat) this.pressedThisFrame.add(e.code);
    this.keys.add(e.code);
    // Evita rolar a página com espaço enquanto joga.
    if (this.isLocked && e.code === 'Space') e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    // Perder o foco com uma tecla presa faria o jogador andar sozinho.
    this.clear();
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.isLocked) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.isLocked) this.buttons.add(e.button);
  };

  private onMouseUp = (e: MouseEvent): void => {
    this.buttons.delete(e.button);
  };

  private onWheel = (e: WheelEvent): void => {
    // Um "clique" por evento, não pela distância: touchpads mandam muitos deltas pequenos.
    if (this.isLocked && e.deltaY !== 0) this.wheelSteps = Math.sign(e.deltaY);
  };

  private handleLockChange = (): void => {
    const locked = this.isLocked;
    if (!locked) this.clear();
    for (const cb of this.lockListeners) cb(locked);
  };

  private handleLockError = (): void => {
    // O Chrome dispara o evento e rejeita a Promise: os ouvintes aguentam as duas vezes.
    if (this.isLocked) return;
    for (const cb of this.lockErrorListeners) cb();
  };
}
