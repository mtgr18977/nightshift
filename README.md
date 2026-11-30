# sassamaru-fps-web

FPS para navegador, feito só para estudo. Toda a arte é gerada por código (geometria Three.js, shaders e texturas de canvas): nenhum sprite, imagem ou modelo importado.

Especificação do MVP: briefing **ORBITA: Última Vigília** (TypeScript + Vite + Three.js).

## Rodar localmente

Requer Node.js 20.19+ (testado com 22).

```bash
npm install
npm run dev        # servidor de desenvolvimento em http://localhost:5173
npm run build      # checagem de tipos + build de produção em dist/
npm run preview    # serve o build
```

## Controles

| Tecla | Ação |
|---|---|
| W A S D / setas | mover |
| Mouse | olhar (Pointer Lock) |
| Shift | correr (só para frente) |
| Espaço | pular |
| Esc | pausar e soltar o cursor |

## Estrutura

```
src/
  main.ts                    # checa WebGL, cria o jogo e as telas
  game/
    Game.ts                  # loop, estados, sistemas plugáveis (addSystem)
    config.ts                # parâmetros de jogo e balanceamento
    input/InputManager.ts    # teclado, mouse, Pointer Lock
    world/Arena.ts           # arena procedural e colisores
    world/textures.ts        # texturas geradas em canvas
    world/random.ts          # RNG com semente
    player/Player.ts         # câmera em 1ª pessoa, movimento, colisão, vida
    ui/Overlay.ts            # menu, pausa e mira (provisório)
  styles/global.css
```

No console do navegador, `window.game` dá acesso ao jogo para depuração.
