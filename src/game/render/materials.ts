import * as THREE from 'three';

/**
 * Materiais do estilo pixel art: luz em degraus (toon), sem brilho metálico.
 * O mapa de degraus é uma textura de 3 pixels feita em código.
 */
let gradient: THREE.DataTexture | null = null;

/** Mapa de 3 tons: sombra, meia-luz, luz. NearestFilter = transição seca, sem degradê. */
export function toonGradient(): THREE.DataTexture {
  if (!gradient) {
    const data = new Uint8Array([90, 170, 255]);
    gradient = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

/** Parâmetros aceitos: os do material padrão; metalness/roughness/flatShading são ignorados. */
export type ToonParams = Pick<
  THREE.MeshStandardMaterialParameters,
  'color' | 'map' | 'emissive' | 'emissiveIntensity' | 'transparent' | 'opacity' | 'side'
> & { metalness?: number; roughness?: number; flatShading?: boolean };

export function toon(params: ToonParams = {}): THREE.MeshToonMaterial {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { metalness, roughness, flatShading, ...rest } = params;
  return new THREE.MeshToonMaterial({ ...rest, gradientMap: toonGradient() });
}

/** Libera o mapa compartilhado (só ao encerrar o jogo). */
export function disposeToonGradient(): void {
  gradient?.dispose();
  gradient = null;
}
