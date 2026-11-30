import * as THREE from 'three';
import { CONFIG } from '../config';
import { createRng, range } from './random';
import { makePanelTexture } from './textures';
import { toon } from '../render/materials';
import { PALETTE } from '../render/palette';
import type { LevelMap } from './LevelMap';
import { HealthStation } from './HealthStation';

const C = CONFIG.colors;
/** Escotilhas da parede norte: centro em x = ±HATCH_X, largura e altura (m). */
const HATCH_X = 12;
const HATCH_W = 1.6;
const HATCH_H = 2.5;

/**
 * Arena procedural: piso, paredes, pilares, coberturas, caixas técnicas,
 * passarela suspensa, luzes e céu. Tudo feito com geometria e texturas de canvas.
 *
 * Colisão:
 *  - `colliders`: caixas alinhadas aos eixos (Box3) para o jogador e os drones.
 *  - `colliderMeshes`: meshes sólidos para raycast (tiro, linha de visão), inclui o piso.
 */
export class Arena implements LevelMap {
  readonly group = new THREE.Group();
  readonly colliders: THREE.Box3[] = [];
  readonly colliderMeshes: THREE.Object3D[] = [];
  /** Posição dos olhos no início da partida e direção (yaw, rad) para onde olha. */
  readonly spawnPoint: THREE.Vector3;
  readonly spawnYaw = 0;
  /** Pontos sugeridos para surgir inimigos (no ar, longe do spawn do jogador). */
  readonly droneSpawns: THREE.Vector3[] = [];
  /** Metade do lado interno da arena (m). */
  readonly halfSize: number;
  /** O jogador pode sair da sala pelo corredor escondido atrás da parede norte. */
  readonly playerBound = 24;
  readonly healthStations: HealthStation[] = [];

  private readonly rng: () => number;
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries = new Set<THREE.BufferGeometry>();

  constructor(seed: number = CONFIG.arena.seed) {
    this.rng = createRng(seed);
    this.halfSize = CONFIG.arena.size / 2;
    this.group.name = 'Arena';
    this.spawnPoint = new THREE.Vector3(0, CONFIG.player.eyeHeight, this.halfSize - 2.5);

    this.buildLights();
    this.buildSky();
    this.buildFloor();
    this.buildWalls();
    this.buildPillars();
    this.buildCoverWalls();
    this.buildBridge();
    this.buildStairs();
    this.buildSecretCorridor();
    this.buildCrates();
    this.buildDroneSpawns();

    this.group.updateMatrixWorld(true);
    for (const m of this.colliderMeshes) this.colliders.push(new THREE.Box3().setFromObject(m));
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    for (const h of this.healthStations) h.dispose();
    this.geometries.clear();
  }

  // ---------------------------------------------------------------- materiais

  private mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private tex<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  private box(w: number, h: number, d: number): THREE.BoxGeometry {
    const g = new THREE.BoxGeometry(w, h, d);
    this.geometries.add(g);
    return g;
  }

  /** Ajusta a UV de uma caixa para a textura manter escala de ~1 painel por `unit` metros. */
  private worldScaleUV(g: THREE.BoxGeometry, w: number, h: number, d: number, unit: number): void {
    const uv = g.attributes.uv as THREE.BufferAttribute;
    // Ordem das faces do BoxGeometry: +x, -x, +y, -y, +z, -z (4 vértices cada).
    const faceSize: [number, number][] = [
      [d, h],
      [d, h],
      [w, d],
      [w, d],
      [w, h],
      [w, h],
    ];
    for (let f = 0; f < 6; f++) {
      const [su, sv] = faceSize[f];
      for (let i = 0; i < 4; i++) {
        const idx = f * 4 + i;
        uv.setXY(idx, uv.getX(idx) * (su / unit), uv.getY(idx) * (sv / unit));
      }
    }
    uv.needsUpdate = true;
  }

  private addSolid(mesh: THREE.Mesh): THREE.Mesh {
    this.group.add(mesh);
    this.colliderMeshes.push(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------- construção

  private buildLights(): void {
    this.group.add(new THREE.HemisphereLight(PALETTE.lavanda, PALETTE.vinho, 1.3));
    this.group.add(new THREE.AmbientLight(PALETTE.berinjela, 1.0));

    const key = new THREE.DirectionalLight(PALETTE.pessego, 1.8);
    key.position.set(12, 30, 8);
    this.group.add(key);

    // Quatro luzes pontuais: duas de emergência (laranja) e duas de serviço (turquesa).
    const h = this.halfSize - 3;
    const points: [number, number, number, number][] = [
      [-h, 5, -h, C.warning],
      [h, 5, h, C.warning],
      [h, 5, -h, C.accent],
      [-h, 5, h, C.accent],
    ];
    for (const [x, y, z, color] of points) {
      const l = new THREE.PointLight(color, 40, 22, 1.6);
      l.position.set(x, y, z);
      this.group.add(l);
    }
  }

  private buildSky(): void {
    // Estrelas: nuvem de pontos numa casca esférica.
    const count = 1500;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = this.rng() * 2 - 1;
      const t = this.rng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = 160;
      pos[i * 3] = r * s * Math.cos(t);
      pos[i * 3 + 1] = Math.abs(r * u) * 0.9 + 10; // só acima do horizonte
      pos[i * 3 + 2] = r * s * Math.sin(t);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geometries.add(starGeo);
    const stars = new THREE.Points(
      starGeo,
      this.mat(new THREE.PointsMaterial({ color: PALETTE.creme, size: 1, sizeAttenuation: false, fog: false })),
    );
    this.group.add(stars);

    // Planeta ao fundo, com gradiente e borda de atmosfera em shader simples.
    const planetGeo = new THREE.SphereGeometry(45, 48, 32);
    this.geometries.add(planetGeo);
    const planetMat = this.mat(
      new THREE.ShaderMaterial({
        fog: false,
        uniforms: {
          lightDir: { value: new THREE.Vector3(0.6, 0.5, 0.6).normalize() },
          base: { value: new THREE.Color(PALETTE.violeta) },
          rim: { value: new THREE.Color(PALETTE.rosa) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vNormal;
          varying vec3 vView;
          varying vec3 vPos;
          void main() {
            vNormal = normalize(normalMatrix * normal);
            vPos = position;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 lightDir;
          uniform vec3 base;
          uniform vec3 rim;
          varying vec3 vNormal;
          varying vec3 vView;
          varying vec3 vPos;
          void main() {
            float bands = floor((0.5 + 0.5 * sin(vPos.y * 0.35 + sin(vPos.x * 0.08) * 2.0)) * 3.0) / 2.0;
            vec3 col = mix(base * 0.6, base * 1.3, bands);
            float lit = clamp(dot(vNormal, normalize((viewMatrix * vec4(lightDir, 0.0)).xyz)), 0.0, 1.0);
            col *= 0.2 + 0.8 * floor(lit * 3.0 + 0.5) / 3.0;
            float fres = step(0.72, 1.0 - max(dot(vNormal, vView), 0.0));
            col = mix(col, rim, fres * 0.85);
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    const planet = new THREE.Mesh(planetGeo, planetMat);
    planet.position.set(-70, 55, -120);
    this.group.add(planet);
  }

  private buildFloor(): void {
    const size = CONFIG.arena.size;
    const t = this.tex(
      makePanelTexture({ base: PALETTE.berinjela, line: PALETTE.noite, divisions: 4, grime: 0.7, seed: 11, rivets: true }),
    );
    t.repeat.set(size / 4, size / 4);
    const g = new THREE.PlaneGeometry(size, size);
    this.geometries.add(g);
    const floor = new THREE.Mesh(
      g,
      this.mat(toon({ map: t, roughness: 0.75, metalness: 0.35 })),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.name = 'floor';
    this.group.add(floor);
    // O piso entra no raycast, mas não vira Box3: o jogador já trata y = 0.
    this.colliderMeshes.push(floor);

    // Faixas-guia no piso, em cruz, apontando para o centro (tom discreto: o destaque fica nas paredes).
    const stripMat = this.mat(new THREE.MeshBasicMaterial({ color: PALETTE.vinho }));
    for (const rot of [0, Math.PI / 2]) {
      for (const side of [-1, 1]) {
        const s = new THREE.Mesh(this.box(0.12, 0.01, 10), stripMat);
        s.position.set(0, 0.005, side * 13);
        const pivot = new THREE.Group();
        pivot.rotation.y = rot;
        pivot.add(s);
        this.group.add(pivot);
      }
    }
  }

  private buildWalls(): void {
    const { size, wallHeight: h, wallThickness: t } = CONFIG.arena;
    const half = size / 2;
    const tex = this.tex(
      makePanelTexture({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.5, seed: 23, hazardStripe: true, pattern: 'brick' }),
    );
    const mat = this.mat(toon({ map: tex, roughness: 0.6, metalness: 0.5 }));
    const stripAccent = this.mat(new THREE.MeshBasicMaterial({ color: C.accent }));
    const lampWarm = this.mat(new THREE.MeshBasicMaterial({ color: C.warning }));

    const walls: [number, number, number, number][] = [
      // x, z, largura (x), profundidade (z)
      [0, -half - t / 2, size + 2 * t, t],
      [0, half + t / 2, size + 2 * t, t],
      [-half - t / 2, 0, t, size],
      [half + t / 2, 0, t, size],
    ];
    for (const [x, z, w, d] of walls) {
      // Parede norte: duas escotilhas de manutenção (x = ±12) levam ao corredor escondido.
      // Peças: [centro no eixo da parede, comprimento, base y, altura].
      const outer = half + t;
      const side = outer - (HATCH_X + HATCH_W / 2);
      const pieces: [number, number, number, number][] =
        w > d && z < 0
          ? [
              [-(outer - side / 2), side, 0, h],
              [0, 2 * (HATCH_X - HATCH_W / 2), 0, h],
              [outer - side / 2, side, 0, h],
              [-HATCH_X, HATCH_W, HATCH_H, h - HATCH_H],
              [HATCH_X, HATCH_W, HATCH_H, h - HATCH_H],
            ]
          : [[w > d ? x : z, Math.max(w, d), 0, h]];
      for (const [c, len, y0, ph] of pieces) {
        const pw = w > d ? len : w;
        const pd = w > d ? d : len;
        const g = this.box(pw, ph, pd);
        // Textura com ~3.5 m por painel duplo; v = 1 cobre a altura toda (faixa embaixo).
        this.worldScaleUV(g, pw, ph, pd, h);
        const wall = new THREE.Mesh(g, mat);
        wall.position.set(w > d ? c : x, y0 + ph / 2, w > d ? z : c);
        this.addSolid(wall);
      }

      // Faixa luminosa contínua a 3 m de altura, encostada na face interna.
      const alongX = w > d;
      const inward = alongX ? -Math.sign(z) : -Math.sign(x);
      const strip = new THREE.Mesh(this.box(alongX ? size : 0.06, 0.08, alongX ? 0.06 : size), stripAccent);
      strip.position.set(
        alongX ? 0 : x + inward * (t / 2 + 0.03),
        3,
        alongX ? z + inward * (t / 2 + 0.03) : 0,
      );
      this.group.add(strip);

      // Luminárias de emergência âmbar a cada 8 m (só geometria; luz real só nos cantos).
      for (let p = -half + 4; p <= half - 4; p += 8) {
        const lamp = new THREE.Mesh(this.box(alongX ? 0.6 : 0.15, 0.25, alongX ? 0.15 : 0.6), lampWarm);
        lamp.position.set(alongX ? p : x + inward * (t / 2 + 0.07), 5.2, alongX ? z + inward * (t / 2 + 0.07) : p);
        this.group.add(lamp);
      }
    }
  }

  private buildPillars(): void {
    const h = CONFIG.arena.wallHeight;
    const tex = this.tex(
      makePanelTexture({ base: PALETTE.vinho, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 37, pattern: 'pipes' }),
    );
    const mat = this.mat(toon({ map: tex, roughness: 0.45, metalness: 0.7 }));
    const trimMat = this.mat(toon({ color: C.shadow, roughness: 0.8, metalness: 0.4 }));
    const ringMat = this.mat(new THREE.MeshBasicMaterial({ color: C.accent }));

    const d = 9;
    for (const [x, z] of [
      [-d, -d],
      [d, -d],
      [-d, d],
      [d, d],
    ]) {
      const g = this.box(2, h, 2);
      this.worldScaleUV(g, 2, h, 2, 2);
      const pillar = new THREE.Mesh(g, mat);
      pillar.position.set(x, h / 2, z);
      this.addSolid(pillar);

      // Base mais larga (também colide, é baixa) e anel luminoso.
      const base = new THREE.Mesh(this.box(2.6, 0.5, 2.6), trimMat);
      base.position.set(x, 0.25, z);
      this.addSolid(base);
      const ring = new THREE.Mesh(this.box(2.08, 0.1, 2.08), ringMat);
      ring.position.set(x, 2.4, z);
      this.group.add(ring);
    }
  }

  private buildCoverWalls(): void {
    const mat = this.mat(toon({ color: C.metal, roughness: 0.55, metalness: 0.6 }));
    const capMat = this.mat(new THREE.MeshBasicMaterial({ color: C.warning }));
    const h = 1.3;
    // Muretas de cobertura em disposição rotacional (cada quadrante tem uma).
    const covers: [number, number, number, number][] = [
      [-7, 13, 6, 0.6],
      [7, -13, 6, 0.6],
      [13, 7, 0.6, 6],
      [-13, -7, 0.6, 6],
    ];
    for (const [x, z, w, d] of covers) {
      const m = new THREE.Mesh(this.box(w, h, d), mat);
      m.position.set(x, h / 2, z);
      this.addSolid(m);
      const cap = new THREE.Mesh(this.box(w + 0.02, 0.05, d + 0.02), capMat);
      cap.position.set(x, h + 0.025, z);
      this.group.add(cap);
    }

    // Console central baixo: ponto de referência no meio da arena.
    const consoleMat = this.mat(
      toon({ color: C.deep, roughness: 0.4, metalness: 0.6, emissive: C.accent, emissiveIntensity: 0.1 }),
    );
    const core = new THREE.Mesh(this.box(2.4, 1.0, 2.4), consoleMat);
    core.position.set(0, 0.5, 0);
    this.addSolid(core);
    const screen = new THREE.Mesh(this.box(1.6, 0.04, 1.6), this.mat(new THREE.MeshBasicMaterial({ color: C.accent })));
    screen.position.set(0, 1.02, 0);
    this.group.add(screen);
  }

  private buildBridge(): void {
    // Passarela suspensa que cruza a arena de leste a oeste, acima da cabeça.
    const size = CONFIG.arena.size;
    const y = 4.4;
    const width = 2.6;
    const deckMat = this.mat(toon({ color: PALETTE.ameixa }));
    const railMat = this.mat(toon({ color: C.metalLight, roughness: 0.35, metalness: 0.9 }));
    const underGlow = this.mat(new THREE.MeshBasicMaterial({ color: C.accent }));

    const deck = new THREE.Mesh(this.box(size, 0.3, width), deckMat);
    deck.position.set(0, y, 0);
    this.addSolid(deck);

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(this.box(size, 0.06, 0.06), railMat);
      rail.position.set(0, y + 1.1, side * (width / 2 - 0.05));
      this.group.add(rail);
      for (let x = -size / 2 + 1; x < size / 2; x += 2) {
        const post = new THREE.Mesh(this.box(0.06, 1.1, 0.06), railMat);
        post.position.set(x, y + 0.7, side * (width / 2 - 0.05));
        this.group.add(post);
      }
      const glow = new THREE.Mesh(this.box(size, 0.04, 0.08), underGlow);
      glow.position.set(0, y - 0.17, side * (width / 2 - 0.2));
      this.group.add(glow);
    }
  }

  /** Escada encostada na parede leste: 10 degraus de 0,45 m até a passarela (sobe andando). */
  private buildStairs(): void {
    const steps = 10;
    const rise = 0.45;
    const depth = 0.8;
    const x0 = this.halfSize - 1.3;
    const tex = this.tex(makePanelTexture({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.4, seed: 57, rivets: true }));
    const mat = this.mat(toon({ map: tex }));
    const edgeMat = this.mat(new THREE.MeshBasicMaterial({ color: C.accent }));
    for (let i = 0; i < steps; i++) {
      const top = rise * (i + 1);
      const z = 9.3 - depth * i - depth / 2;
      const step = new THREE.Mesh(this.box(2.6, top, depth), mat);
      step.position.set(x0, top / 2, z);
      this.addSolid(step);
      const edge = new THREE.Mesh(this.box(2.62, 0.05, 0.08), edgeMat);
      edge.position.set(x0, top + 0.02, z + depth / 2 - 0.04);
      this.group.add(edge);
    }
    // Recompensa no alto: estação de vida na ponta oeste da passarela.
    this.addStation(new THREE.Vector3(-this.halfSize + 2.5, 4.55, 0));
  }

  /**
   * Corredor de manutenção atrás da parede norte (z de -21 a -23,5), baixo e
   * escuro, entre as duas escotilhas. As entradas ficam atrás de caixas.
   */
  private buildSecretCorridor(): void {
    const zIn = -this.halfSize - 1; // face externa da parede norte
    const depth = 2.6;
    const zc = zIn - depth / 2;
    const len = 2 * (HATCH_X + 1.5);
    const ceil = 2.7;

    const floorTex = this.tex(makePanelTexture({ base: PALETTE.ameixa, line: PALETTE.noite, divisions: 2, grime: 0.8, seed: 61, pattern: 'grate' }));
    floorTex.repeat.set(len / 2, depth / 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(len, depth + 1), this.mat(toon({ map: floorTex })));
    this.geometries.add(floor.geometry);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.002, zc + 0.5);
    floor.name = 'floor';
    this.group.add(floor);
    this.colliderMeshes.push(floor);

    const wallMat = this.mat(toon({ color: PALETTE.berinjela }));
    const back = new THREE.Mesh(this.box(len + 2, ceil + 0.3, 1), wallMat);
    back.position.set(0, (ceil + 0.3) / 2, zIn - depth - 0.5);
    this.addSolid(back);
    for (const sx of [-1, 1]) {
      const end = new THREE.Mesh(this.box(1, ceil + 0.3, depth + 1), wallMat);
      end.position.set(sx * (len / 2 + 0.5), (ceil + 0.3) / 2, zc);
      this.addSolid(end);
    }
    const roof = new THREE.Mesh(this.box(len + 2, 0.3, depth + 1), wallMat);
    roof.position.set(0, ceil + 0.15, zc - 0.5);
    this.addSolid(roof);

    // Canos na parede do fundo e lâmpadas laranja fracas.
    const pipeMat = this.mat(toon({ color: PALETTE.vinho }));
    for (const y of [0.5, 2.2]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 6), pipeMat);
      this.geometries.add(pipe.geometry);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, y, zIn - depth + 0.2);
      this.group.add(pipe);
    }
    const lampMat = this.mat(new THREE.MeshBasicMaterial({ color: C.warning }));
    for (const x of [-8, 0, 8]) {
      const lamp = new THREE.Mesh(this.box(0.5, 0.08, 0.2), lampMat);
      lamp.position.set(x, ceil - 0.05, zc);
      this.group.add(lamp);
    }
    const light = new THREE.PointLight(C.warning, 12, 14, 1.8);
    light.position.set(0, ceil - 0.4, zc);
    this.group.add(light);

    this.addStation(new THREE.Vector3(0, 0, zc));

    // Caixas na frente de cada escotilha: escondem a entrada, mas deixam passar pelos lados.
    const crateMat = this.mat(toon({ color: PALETTE.vinho }));
    const stripe = this.mat(new THREE.MeshBasicMaterial({ color: C.warning }));
    for (const sx of [-1, 1]) {
      this.addCrate(sx * HATCH_X, 0, -this.halfSize + 2.2, 1.3, 0, crateMat, stripe);
      this.addCrate(sx * HATCH_X + sx * 0.1, 1.3, -this.halfSize + 2.2, 0.8, 0.3, crateMat, stripe);
    }
  }

  private addStation(p: THREE.Vector3): void {
    const st = new HealthStation(p);
    this.group.add(st.group);
    this.healthStations.push(st);
  }

  private buildCrates(): void {
    const { crateCount, spawnClearRadius } = CONFIG.arena;
    const variants = [PALETTE.vinho, PALETTE.ameixa, PALETTE.violeta].map((base, i) =>
      this.mat(
        toon({
          map: this.tex(makePanelTexture({ base, line: PALETTE.noite, divisions: 2, grime: 0.6, seed: 100 + i, rivets: true })),
          roughness: 0.7,
          metalness: 0.45,
        }),
      ),
    );
    const stripeMats = [
      this.mat(new THREE.MeshBasicMaterial({ color: C.warning })),
      this.mat(new THREE.MeshBasicMaterial({ color: C.accent })),
    ];

    // Ocupação já existente (pilares, muretas, console, spawn) para não bloquear passagens.
    this.group.updateMatrixWorld(true);
    const occupied = this.colliderMeshes
      .filter((m) => m.name !== 'floor')
      .map((m) => new THREE.Box3().setFromObject(m));
    const lim = this.halfSize - 1.5;
    const gap = 1.4; // corredor mínimo entre obstáculos (m) — PALPITE

    let placed = 0;
    for (let attempt = 0; attempt < 400 && placed < crateCount; attempt++) {
      const s = range(this.rng, 0.9, 1.4); // dá para subir pulando (alcance ~1,5 m)
      const x = range(this.rng, -lim, lim);
      const z = range(this.rng, -lim, lim);
      const candidate = new THREE.Box3(new THREE.Vector3(x - s / 2, 0, z - s / 2), new THREE.Vector3(x + s / 2, s, z + s / 2));
      const padded = candidate.clone().expandByScalar(gap);
      padded.min.y = -10;
      padded.max.y = 10;
      if (occupied.some((b) => b.intersectsBox(padded))) continue;
      if (Math.hypot(x - this.spawnPoint.x, z - this.spawnPoint.z) < spawnClearRadius + s) continue;
      // Deixa um corredor livre sob a passarela e no eixo central N–S.
      if (Math.abs(x) < 2 + s / 2 || Math.abs(z) < 1.6 + s / 2) continue;

      const rotY = this.rng() < 0.5 ? 0 : (this.rng() - 0.5) * 0.4;
      this.addCrate(x, 0, z, s, rotY, variants[placed % variants.length], stripeMats[placed % 2]);
      occupied.push(candidate);

      // Às vezes empilha uma menor em cima.
      if (this.rng() < 0.3) {
        const s2 = s * range(this.rng, 0.55, 0.75);
        this.addCrate(x + range(this.rng, -0.15, 0.15), s, z + range(this.rng, -0.15, 0.15), s2, rotY + 0.3, variants[(placed + 1) % variants.length], stripeMats[(placed + 1) % 2]);
      }
      placed++;
    }
  }

  private addCrate(
    x: number,
    y: number,
    z: number,
    s: number,
    rotY: number,
    mat: THREE.Material,
    stripeMat: THREE.Material,
  ): void {
    const crate = new THREE.Mesh(this.box(s, s, s), mat);
    crate.position.set(x, y + s / 2, z);
    // Box3 é alinhada aos eixos: rotação pequena vira uma caixa um pouco maior. Aceitável no MVP.
    crate.rotation.y = rotY;
    this.addSolid(crate);
    // Faixa de sinalização ao redor da caixa.
    const band = new THREE.Mesh(this.box(s + 0.02, s * 0.08, s + 0.02), stripeMat);
    band.position.set(0, s * 0.3, 0);
    crate.add(band);
  }

  private buildDroneSpawns(): void {
    const h = this.halfSize - 3;
    for (const [x, z] of [
      [-h, -h],
      [h, -h],
      [-h, 0],
      [h, 0],
      [0, -h],
      [-h, h - 6],
      [h, h - 6],
    ]) {
      this.droneSpawns.push(new THREE.Vector3(x, 2.5, z));
    }
  }
}
