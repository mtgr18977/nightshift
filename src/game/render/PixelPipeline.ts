import * as THREE from 'three';
import { CONFIG } from '../config';
import { PALETTE_LIST } from './palette';

/**
 * Pipeline de pixel art.
 *
 * 1. Cenário e arma são desenhados em dois render targets pequenos
 *    (~480×270), cada um com sua profundidade.
 * 2. Um passe de cor, também na resolução interna, desenha um contorno de
 *    1 pixel nas silhuetas e reduz cada pixel à paleta fixa, com dithering
 *    ordenado (Bayer 4×4).
 * 3. Uma cópia simples amplia o resultado para a tela em escala inteira, sem
 *    suavização. Assim o passe de cor roda uma vez por pixel de arte, e não
 *    uma vez por pixel da tela (em 1080p com escala 5, 25 vezes menos).
 *
 * A arma continua por cima do cenário (como nas duas passadas de antes),
 * mas passa pelo mesmo contorno e pela mesma paleta.
 */
export class PixelPipeline {
  readonly world: THREE.WebGLRenderTarget;
  readonly weapon: THREE.WebGLRenderTarget;
  /** Imagem final na resolução interna (contorno + paleta), antes de ampliar. */
  private readonly post: THREE.WebGLRenderTarget;
  /** Tamanho interno atual (pixels "de arte"). */
  readonly size = new THREE.Vector2(1, 1);
  /** Quantos pixels da tela cada pixel de arte ocupa. */
  scale = 1;

  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly blitScene = new THREE.Scene();
  private readonly blitMaterial: THREE.ShaderMaterial;

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    this.world = PixelPipeline.makeTarget();
    this.weapon = PixelPipeline.makeTarget();
    this.post = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthBuffer: false,
    });

    const palette = PALETTE_LIST.map(
      (hex) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255),
    );
    const { dither, outline, exposure, saturation, creaseOutline } = CONFIG.render;

    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tWorld: { value: this.world.texture },
        tWorldDepth: { value: this.world.depthTexture },
        tWeapon: { value: this.weapon.texture },
        tWeaponDepth: { value: this.weapon.depthTexture },
        uLow: { value: this.size },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uDither: { value: dither },
        uOutline: { value: outline ? 1 : 0 },
        uExposure: { value: exposure },
        uSaturation: { value: saturation },
        uCrease: { value: creaseOutline ? 1 : 0 },
        uQuantize: { value: 1 },
        uPalette: { value: palette },
      },
      vertexShader: /* glsl */ `
        void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D tWorld;
        uniform sampler2D tWorldDepth;
        uniform sampler2D tWeapon;
        uniform sampler2D tWeaponDepth;
        uniform vec2 uLow;
        uniform float uNear;
        uniform float uFar;
        uniform float uDither;
        uniform float uOutline;
        uniform float uExposure;
        uniform float uSaturation;
        uniform float uCrease;
        uniform float uQuantize;
        uniform vec3 uPalette[${palette.length}];

        float linDepth(sampler2D t, vec2 uv) {
          return -perspectiveDepthToViewZ(texture2D(t, uv).x, uNear, uFar);
        }

        // Bayer 4x4 por fórmula (0..1), preso à grade de pixels da tela.
        float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
        float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

        vec3 aces(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }

        // O pixel é contorno se algum vizinho está bem mais longe (o pixel é a borda do objeto da frente).
        bool edgeAt(sampler2D depthTex, vec2 uv, vec2 texel) {
          float dc = linDepth(depthTex, uv);
          if (dc >= uFar * 0.99) return false;
          float limit = max(0.35, dc * 0.08);
          float dn = max(
            max(linDepth(depthTex, uv + vec2(texel.x, 0.0)), linDepth(depthTex, uv - vec2(texel.x, 0.0))),
            max(linDepth(depthTex, uv + vec2(0.0, texel.y)), linDepth(depthTex, uv - vec2(0.0, texel.y)))
          );
          return dn - dc > limit;
        }

        // Quina: num plano, 1/profundidade varia em linha reta pela tela.
        // Se a segunda diferença (esq + dir - 2·centro) foge de zero, a superfície dobrou.
        bool creaseAt(sampler2D depthTex, vec2 uv, vec2 texel) {
          float c = linDepth(depthTex, uv);
          if (c >= uFar * 0.99) return false;
          float ic = 1.0 / c;
          float l = 1.0 / linDepth(depthTex, uv - vec2(texel.x, 0.0));
          float r = 1.0 / linDepth(depthTex, uv + vec2(texel.x, 0.0));
          float d = 1.0 / linDepth(depthTex, uv - vec2(0.0, texel.y));
          float u = 1.0 / linDepth(depthTex, uv + vec2(0.0, texel.y));
          float lap = max(abs(l + r - 2.0 * ic), abs(d + u - 2.0 * ic)) / ic;
          // Só as quinas que se afastam (côncavas viram linha escura; convexas ficam com realce do toon).
          return lap > 0.012 && lap < 0.5;
        }

        void main() {
          // Roda direto na resolução interna: cada fragmento é um pixel de arte.
          vec2 cell = floor(gl_FragCoord.xy);
          vec2 texel = 1.0 / uLow;
          vec2 uv = (cell + 0.5) * texel;

          bool isWeapon = texture2D(tWeaponDepth, uv).x < 1.0;
          vec3 col = isWeapon ? texture2D(tWeapon, uv).rgb : texture2D(tWorld, uv).rgb;
          bool edge = uOutline > 0.5 && (isWeapon ? edgeAt(tWeaponDepth, uv, texel) : edgeAt(tWorldDepth, uv, texel));

          bool crease = !edge && uCrease > 0.5 && (isWeapon ? creaseAt(tWeaponDepth, uv, texel) : creaseAt(tWorldDepth, uv, texel));
          if (crease) col *= 0.45;

          // Linear HDR -> 0..1 -> sRGB aproximado.
          col = pow(aces(col * uExposure), vec3(1.0 / 2.2));
          float l0 = dot(col, vec3(0.299, 0.587, 0.114));
          col = clamp(mix(vec3(l0), col, uSaturation), 0.0, 1.0);
          col += (bayer4(cell) - 0.5) * uDither;

          const vec3 lum = vec3(0.299, 0.587, 0.114);
          vec3 best = uPalette[0];
          float bestD = 1e9;
          for (int i = 0; i < ${palette.length}; i++) {
            vec3 p = uPalette[i];
            vec3 d = col - p;
            float dl = dot(col, lum) - dot(p, lum);
            float dist = dot(d, d) + dl * dl * 1.5;
            if (dist < bestD) { bestD = dist; best = p; }
          }
          // Full HD: não reduz à paleta, só puxa a cor para ela (a fase mantém
          // o tom, a textura mantém os detalhes). O contorno continua.
          if (uQuantize < 0.5) best = mix(col, best, 0.45);
          if (edge) best = uPalette[0];
          gl_FragColor = vec4(best, 1.0);
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    // Ampliação para a tela: só copia o pixel de arte, sem filtro.
    this.blitMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tPost: { value: this.post.texture },
        uLow: { value: this.size },
        uScale: { value: 1 },
      },
      vertexShader: /* glsl */ `
        void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tPost;
        uniform vec2 uLow;
        uniform float uScale;
        void main() {
          vec2 cell = floor(gl_FragCoord.xy / uScale);
          gl_FragColor = texture2D(tPost, (cell + 0.5) / uLow);
        }`,
    });
    const blit = new THREE.Mesh(this.quad.geometry, this.blitMaterial);
    blit.frustumCulled = false;
    this.blitScene.add(blit);
  }

  private static makeTarget(): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthBuffer: true,
    });
    t.depthTexture = new THREE.DepthTexture(1, 1);
    t.depthTexture.type = THREE.UnsignedIntType;
    return t;
  }

  /**
   * Troca as 16 cores da paleta (cada fase tem a sua). A primeira cor é a do
   * contorno, então deve ser a mais escura.
   */
  setPalette(colors: readonly number[]): void {
    const list = this.material.uniforms.uPalette.value as THREE.Vector3[];
    for (let i = 0; i < list.length; i++) {
      const hex = colors[i] ?? colors[colors.length - 1];
      list[i].set(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
    }
  }

  /** Linhas internas desejadas (ajuste "Pixels"). Chamar setSize depois de trocar. */
  pixelHeight: number = CONFIG.render.pixelHeight;

  /** Ajuste "Resolução": Full HD desenha em 1080 linhas e não reduz à paleta. Chamar setSize depois. */
  get fullHd(): boolean {
    return this.material.uniforms.uQuantize.value < 0.5;
  }
  set fullHd(on: boolean) {
    this.material.uniforms.uQuantize.value = on ? 0 : 1;
  }

  /** Recalcula a resolução interna a partir do tamanho real do canvas (em pixels do dispositivo). */
  setSize(drawWidth: number, drawHeight: number): void {
    const lines = this.fullHd ? CONFIG.render.fullHdHeight : this.pixelHeight;
    this.scale = Math.max(1, Math.round(drawHeight / lines));
    const w = Math.max(1, Math.ceil(drawWidth / this.scale));
    const h = Math.max(1, Math.ceil(drawHeight / this.scale));
    this.size.set(w, h);
    this.world.setSize(w, h);
    this.weapon.setSize(w, h);
    this.post.setSize(w, h);
    this.blitMaterial.uniforms.uScale.value = this.scale;
  }

  /** Desenha o quadro: cenário (layer 0), arma (viewLayer) e o passe final na tela. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, viewLayer: number): void {
    const layers = this.camera.layers;
    this.material.uniforms.uNear.value = this.camera.near;
    this.material.uniforms.uFar.value = this.camera.far;

    layers.set(0);
    renderer.setRenderTarget(this.world);
    renderer.render(scene, this.camera);

    // Arma: fundo transparente; o fundo da cena em Color forçaria uma cor.
    const bg = scene.background;
    scene.background = null;
    const clearAlpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    layers.set(viewLayer);
    renderer.setRenderTarget(this.weapon);
    renderer.render(scene, this.camera);
    layers.set(0);
    renderer.setClearAlpha(clearAlpha);
    scene.background = bg;

    renderer.setRenderTarget(this.post);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(null);
    renderer.render(this.blitScene, this.quadCamera);
  }

  dispose(): void {
    this.world.depthTexture?.dispose();
    this.weapon.depthTexture?.dispose();
    this.world.dispose();
    this.weapon.dispose();
    this.post.dispose();
    this.material.dispose();
    this.blitMaterial.dispose();
    this.quad.geometry.dispose();
  }
}
