import * as THREE from 'three';
import { CONFIG } from '../config';

/**
 * Neblina em faixas: troca o trecho de neblina de todos os materiais do three
 * por uma versão em degraus. Entre um degrau e outro há uma linha de pixels
 * em xadrez (2×2), presa à grade de pixels de arte. Chamar antes de compilar
 * qualquer material.
 */
const SMOOTH_FOG = THREE.ShaderChunk.fog_fragment;
let mode = 'b';
let keyed = false;

/**
 * `banded = false` volta à neblina contínua do three (Full HD).
 * O modo entra na chave de cache dos programas, então os materiais pegam o
 * shader novo quando recompilam (o Game troca o objeto `scene.fog`, o que
 * força a recompilação de todos os materiais com neblina).
 */
export function installFogBands(banded = true): void {
  mode = banded ? 'b' : 's';
  if (!keyed) {
    keyed = true;
    const base = THREE.Material.prototype.customProgramCacheKey;
    THREE.Material.prototype.customProgramCacheKey = function (this: THREE.Material) {
      return base.call(this) + '|fog-' + mode;
    };
  }
  const steps = CONFIG.render.fogSteps;
  if (steps <= 0 || !banded) {
    THREE.ShaderChunk.fog_fragment = SMOOTH_FOG;
    return;
  }
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  {
    vec2 fc = floor( gl_FragCoord.xy );
    float chk = mod( fc.x + fc.y, 2.0 ) * 0.5 + 0.25;
    fogFactor = clamp( floor( fogFactor * ${steps.toFixed(1)} + chk ) / ${steps.toFixed(1)}, 0.0, 1.0 );
  }
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
}
