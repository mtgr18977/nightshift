# Night Shift (Plantão)

FPS 3D para navegador e para desktop (Mac, Windows e Linux), feito só para estudo. Toda a arte é gerada por código — geometria Three.js, shaders e texturas desenhadas em canvas — sem sprite, imagem ou modelo importado.

- **Web:** TypeScript + Vite + Three.js, publicado na Netlify
- **Nativo:** Rust + Bevy, na pasta [`native/`](native/)
- **Versão atual:** 0.17.1 — [releases](https://github.com/mtgr18977/nightshift/releases) · [histórico de versões](CHANGELOG.md) · [como contribuir](CONTRIBUTING.md)

## Rodar a versão web

Requer Node.js 20.19+ ou 22.12+ (testado com 22).

```bash
npm install
npm run dev        # servidor de desenvolvimento em http://localhost:5173
npm run build      # checagem de tipos + build de produção em dist/
npm run preview    # serve o build
npm test           # testes automáticos (Vitest)
```

No console do navegador, `window.game` dá acesso ao jogo para depuração.

## Rodar a versão nativa

```bash
cd native
cargo run --release
cargo test --release   # testes do nativo
```

Os builds prontos ficam nas [releases](https://github.com/mtgr18977/nightshift/releases): Mac com Apple Silicon (`.dmg`), Windows x64 (`.zip`) e Linux x64 (`.tar.gz`).

## Controles

| Entrada | Ação |
|---|---|
| W A S D / setas | mover |
| Mouse | olhar (Pointer Lock) |
| Shift | correr (só para frente) |
| Espaço | pular |
| 1–4 / roda do mouse / Q | trocar de arma (Q volta para a última) |
| E | interagir (segurar nas válvulas da Fundição) |
| Esc | pausar e soltar o cursor |
| F3 | medidor de FPS |
| Controle | Xbox, PlayStation, Switch Pro e Steam Deck |

## Campanha

Cinco capítulos, cada um com suas fases. As fases aparecem com o capítulo e a arena (1-1 Vigília, 2-1 Estufa...).

| Capítulo | Fases |
|---|---|
| 1 — Turno da Noite | Vigília (5 ondas) · Refeitório (3 ondas, estreia do Faxineiro) · Dormitórios (achar o cartão de acesso) · Coliseu (piso de blocos que sobem e descem, 6 ondas) · Mercado Noturno (segurar o elevador de carga, chefe Carregador) |
| 2 — Verde | Estufa (destruir as 3 colmeias) |
| 3 — Ferro | Fundição (abrir as 3 válvulas) |
| 4 — Memória | Arquivo (labirinto escuro, pegar os 3 núcleos) |
| 5 — Coração | Núcleo (chefe Coração) |

Quatro armas (Rifle de Energia, Dispersora, Lança de Arco e Morteiro de Plasma), dificuldades Fácil, Normal, Difícil e Pesadelo — o Pesadelo abre ao vencer tudo no Difícil — e ritmo Padrão ou Rápido. Cada fase tem caminhos escondidos com estação de vida.

## Ajustes e perfis

Idioma (português ou inglês), volume geral, efeitos e música, sensibilidade, inverter eixo Y, campo de visão, tamanho dos pixels, tamanho da mira, medidor de FPS e tela cheia. As duas versões têm 3 perfis, cada um com nome próprio, e salvam o jogo ao fim de cada onda e a cada objetivo cumprido.

## Estrutura

```
src/
  main.ts                     # checa WebGL, cria o jogo e as telas
  game/
    Game.ts                   # loop, estados e sistemas plugáveis
    config.ts                 # parâmetros de jogo e balanceamento
    audio/ combat/ effects/ enemies/ i18n/     # som, combate, efeitos, inimigos, idiomas
    input/ levels/ player/ render/ settings/   # entrada, fases, jogador, desenho, ajustes
    ui/ waves/ weapons/ world/                 # telas, ondas, armas e mundo
data/
  chapters.json               # ordem dos capítulos e das arenas
  arenas/*.json               # dados de cada arena (neblina, ondas, objetivo...)
native/                       # versão nativa em Rust + Bevy
```

A web e a versão nativa leem os mesmos arquivos de `data/`, então arena nova entra ali. Como as peças se encaixam está em [ARCHITECTURE.md](ARCHITECTURE.md).

Cada pull request roda a checagem de tipos, os testes e o build da web, e o build e os testes do nativo.

## Licença

Código aberto, sob a licença MIT ou a Apache 2.0, à sua escolha. Veja [LICENSE-MIT](LICENSE-MIT) e [LICENSE-APACHE](LICENSE-APACHE).
