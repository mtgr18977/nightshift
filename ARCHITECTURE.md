# Arquitetura

Como o Night Shift funciona por dentro. A versão web (TypeScript + Three.js) é o
gabarito; a nativa (Rust + Bevy, em `native/`) segue as mesmas regras.

## Quadro a quadro (web)

`Game.ts` tem o único loop de jogo (`requestAnimationFrame`):

1. Mede o tempo do quadro e limita a `CONFIG.loop.maxDelta` (0,05 s). Abaixo de
   20 FPS o jogo fica mais lento em vez de dar saltos.
2. Lê o controle (`pad.poll()`), trata pausa e menus.
3. Nos estados que simulam (`playing`, `waveBreak`): `Player.update`, o mapa
   (`World.update`) e cada sistema plugado com `game.addSystem()` (combate,
   ondas, efeitos, partida).
4. Desenha pelo `PixelPipeline`.

Medições de 2026-12-03 (Chromium sem placa de vídeo): a simulação gasta de
0,04 a 0,09 ms por quadro e o desenho de 2 a 4 ms. Por isso não há passo fixo
com acumulador nem grade espacial: o que dependia do FPS foi resolvido no
próprio movimento (abaixo).

## Jogador e colisões

- O jogador é um cilindro (raio 0,35 m) contra caixas alinhadas aos eixos
  (`World.colliders`), resolvido eixo a eixo: X, Z e depois Y. Isso deixa
  deslizar nas paredes e subir degraus de até 0,5 m.
- O movimento do quadro é dividido em sub-passos de no máximo 0,1 m. A parede
  mais fina das arenas tem 0,15 m e a folga para pousar é 0,3 m, então o
  jogador não atravessa nada em FPS baixo.
- A gravidade é integrada de forma exata (`y += v·h − ½·g·h²`): o pulo tem a
  mesma altura em qualquer FPS.
- Tiros dos inimigos também andam em sub-passos de 0,1 m.

## Desenho em pixel art (`render/PixelPipeline.ts`)

1. Cenário e arma são desenhados em dois alvos pequenos (cerca de 200 linhas),
   cada um com profundidade.
2. Um passe de cor, na mesma resolução, faz o contorno de 1 pixel, as quinas,
   o tom (ACES) e reduz cada pixel às 16 cores da paleta da fase.
3. Uma cópia simples amplia para a tela em escala inteira, sem filtro.

O passe de cor roda uma vez por pixel de arte, não por pixel da tela. Em
1920×1080 isso deixou o quadro 4,8 vezes mais leve, com a imagem idêntica.

## Dados

- `data/chapters.json` e `data/arenas/*.json`: capítulos, ondas, objetivos,
  neblina e canecas. Web e nativo leem os mesmos arquivos (ver
  `data/README.md`). O desenho de cada mapa continua no código
  (`src/game/world/`, `native/src/maps/`).
- Textos ficam em `src/game/i18n/` e `native/src/i18n.rs` (português e inglês).

## Saves

- Web: `localStorage`, um registro por perfil (3 perfis). Nativo: um JSON por
  perfil na pasta de dados do sistema (`NightShift/profileN.json`), gravado em
  arquivo temporário e trocado no fim.
- Cada perfil guarda fases vencidas por dificuldade, o ponto salvo (ao fim de
  cada onda e de cada objetivo), canecas, recordes do capítulo e o nome.
- Save corrompido vira perfil vazio em vez de travar o jogo.

## Entrada

- Teclado e mouse em `input/InputManager.ts`, com Pointer Lock. Se o navegador
  recusa travar o cursor, a partida volta para a pausa (quem joga no controle
  segue jogando). Esc pausa mesmo sem o cursor travado.
- Controle em `input/Gamepad.ts` (Xbox, PlayStation, Switch Pro, Steam Deck),
  com assistência de mira em `input/aimAssist.ts`.

## Testes e CI

- Web: `npm test` (Vitest + happy-dom), em `tests/`: colisão e pulo em vários
  FPS, vida, ondas, saves e nomes de perfil, dados das arenas e Pointer Lock.
- Nativo: `cargo test --release` em `native/`: colisão, pulo e perfis.
- `.github/workflows/web.yml`: tipos, testes e build em cada push e PR.
  `.github/workflows/native.yml`: build nos 3 sistemas, testes no Linux e
  release numerada em cada push.
