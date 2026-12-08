# Night Shift (Plantão)

![Tela de abertura do Night Shift](docs/imagens/titulo.png)

![Menu principal sobre a arena](docs/imagens/menu.png)

FPS 3D para navegador e para desktop (Mac, Windows e Linux), feito só para estudo. Toda a arte é gerada por código — geometria Three.js, shaders e texturas desenhadas em canvas — sem sprite, imagem ou modelo importado, e o áudio também sai do código, sem arquivo de som no repositório.

**Jogar no navegador:** <https://fps-sassa.netlify.app>

- **Web:** TypeScript + Vite + Three.js, publicado na Netlify
- **Nativo:** Rust + Bevy, na pasta [`native/`](native/)
- **Versão atual:** 0.17.1 — [releases](https://github.com/mtgr18977/nightshift/releases) · [histórico de versões](CHANGELOG.md) · [como contribuir](CONTRIBUTING.md)

## Requisitos

**Web:** um navegador com WebGL (o jogo avisa na tela se não encontrar) e, para rodar ou buildar, Node.js 20.19+ ou 22.12+ (testado com 22).

**Nativo:** Rust stable. No Linux, além do toolchain, são necessárias as bibliotecas que o Bevy usa para áudio, entrada e janela — as mesmas que a CI instala:

```bash
sudo apt-get install -y pkg-config libasound2-dev libudev-dev libwayland-dev libxkbcommon-dev
```

No macOS, o alvo é 11.0 ou mais novo; no Windows, o build usa o toolchain MSVC.

## Rodar a versão web

```bash
npm install
npm run dev        # servidor de desenvolvimento em http://localhost:5173
npm run build      # checagem de tipos + build de produção em dist/
npm run preview    # serve o build
npm test           # testes automáticos (Vitest)
```

O áudio só começa depois do primeiro clique ou tecla — é regra do navegador. No console do navegador ficam `game`, `combat`, `match`, `progress`, `sfx` e `music` para depuração.

## Rodar a versão nativa

```bash
cd native
cargo run --release
cargo test --release   # testes do nativo
```

Os builds prontos ficam nas [releases](https://github.com/mtgr18977/nightshift/releases): macOS com Apple Silicon (`.dmg`), Windows x64 (`.zip`) e Linux x64 (`.tar.gz`).

## Controles

| Entrada | Ação |
|---|---|
| W A S D / setas | mover |
| Mouse | olhar (Pointer Lock) |
| Clique esquerdo | atirar (no Lança-arco, segure e solte) |
| R | recarregar |
| Shift | correr (só para frente) |
| Espaço | pular (no ritmo Rápido, segure para encadear os pulos) |
| 1 2 3 4 | Rifle de Energia, Espalhador, Lança-arco, Morteiro de Plasma |
| Roda do mouse / Q | próxima arma / arma anterior |
| E | interagir (segurar nas válvulas da Fundição) |
| Esc | pausar e soltar o cursor |
| F3 | medidor de FPS |

No controle (Xbox, PlayStation, Switch Pro e Steam Deck): analógicos e gatilhos como no teclado e no mouse, o botão oeste interage e o L3 liga e desliga a corrida.

## Campanha

Cinco capítulos e nove arenas: o capítulo 1 tem cinco e os capítulos 2 a 5 têm uma cada. As fases aparecem com o capítulo e a arena (1-1 Vigília, 2-1 Estufa...).

| Capítulo | Fases |
|---|---|
| 1 — Turno da Noite | Vigília (5 ondas) · Refeitório (3 ondas, estreia do Faxineiro) · Dormitórios (achar o cartão de acesso) · Coliseu (piso de blocos que sobem e descem, 6 ondas) · Mercado Noturno (segurar o elevador de carga, chefe Carregador) |
| 2 — Verde | Estufa (destruir as 3 colmeias) |
| 3 — Ferro | Fundição (abrir as 3 válvulas) |
| 4 — Memória | Arquivo (labirinto escuro com lanterna e mini-mapa, pegar os 3 núcleos) |
| 5 — Coração | Núcleo (chefe Coração) |

Nas fases de objetivo, as ondas se repetem até o objetivo ser cumprido. Quatro armas (Rifle de Energia, Espalhador, Lança-arco e Morteiro de Plasma), dificuldades Fácil, Normal, Difícil e Pesadelo — o Pesadelo abre ao vencer tudo no Difícil — e ritmo Padrão ou Rápido. Cada fase tem caminhos escondidos com estação de vida.

Cada arena do capítulo 1 esconde uma caneca; achar as cinco libera a cor alternativa das armas nos ajustes.

## Ajustes e perfis

Idioma (português ou inglês), volume geral, efeitos e música, sensibilidade do mouse e do controle, inverter eixo Y, assistência de mira, vibração do controle, campo de visão, resolução (Retrô ou Full HD), tamanho dos pixels, tamanho da mira, medidor de FPS e cor das armas. A versão nativa tem ainda a opção de tela cheia.

As duas versões têm 3 perfis, cada um com nome próprio (até 12 caracteres), e salvam o jogo ao fim de cada onda e a cada objetivo cumprido. "Continuar" retoma a fase em andamento de onde parou.

## Estrutura

```
src/
  main.ts                     # checa WebGL, cria o jogo e as telas
  game/
    Game.ts                   # loop, estados e sistemas plugáveis
    GameState.ts              # estados do jogo (splash, menu, jogando, pausa...)
    Match.ts                  # partida: fase, HUD, ondas e progresso
    config.ts                 # parâmetros de jogo e balanceamento
    pace.ts                   # ritmo (Padrão e Rápido)
    audio/ combat/ effects/ enemies/ i18n/     # som, combate, efeitos, inimigos, idiomas
    input/ levels/ player/ render/ settings/   # entrada, fases, jogador, desenho, ajustes
    ui/ waves/ weapons/ world/                 # telas, ondas, armas e mundo
data/
  README.md                   # como escrever uma arena
  chapters.json               # ordem dos capítulos e das arenas
  arenas/*.json               # dados de cada arena (neblina, ondas, objetivo...)
tests/                        # testes da versão web (Vitest)
native/                       # versão nativa em Rust + Bevy
docs/lancamento/              # página de lançamento e diário do projeto
docs/imagens/                 # capturas usadas no README
```

A web e a versão nativa leem os mesmos arquivos de `data/`, então arena nova entra ali — o formato está explicado em [`data/README.md`](data/README.md). Como as peças se encaixam está em [ARCHITECTURE.md](ARCHITECTURE.md).

## Testes e integração contínua

- `npm run typecheck` e `npm test` para a versão web, `cargo test --release` para a nativa.
- O workflow da web roda tipos, testes e build em pushes e pull requests que mexam em código web.
- O workflow do nativo compila para macOS (Apple Silicon), Windows x64 e Linux x64, e roda os testes no Linux, quando muda algo em `native/` ou `data/`.
- Os dois ignoram mudanças só de Markdown, então um pull request apenas de documentação não dispara checagem.

## Licença

Código aberto, sob a licença MIT ou a Apache 2.0, à sua escolha. Veja [LICENSE-MIT](LICENSE-MIT) e [LICENSE-APACHE](LICENSE-APACHE).
