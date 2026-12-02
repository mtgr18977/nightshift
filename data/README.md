# Dados das arenas

A versão web (`src/game/levels/levels.ts`) e a nativa (`native/src/levels.rs`) leem
estes mesmos arquivos. Mudou aqui, muda nos dois.

- `chapters.json`: os capítulos, em ordem, e as arenas de cada um, em ordem.
  A campanha é essa lista inteira: vencer uma arena libera a seguinte.
- `arenas/<id>.json`: uma arena.
  - `map`: qual mapa monta (o desenho do mapa continua no código).
  - `fog`: cor e distâncias da neblina (m).
  - `waves`: ondas, na ordem. `enemies` é uma lista de `[tipo, quantidade]`;
    tipos: `drone`, `crawler`, `sweeper`, `wasp`, `sentinel`, `guardian`,
    `specter`, `prism`. Vespas contam por indivíduo. `hp` multiplica a vida, `maxAlive` é o teto de
    grupos vivos, `interval` são os segundos entre um spawn e outro.
  - `loopWaves`: as ondas recomeçam da última até o objetivo ser cumprido.
  - `objective.kind`: `waves`, `hives`, `valves`, `cores`, `keycard`, `elevator` ou `boss`.
  - `flashlight`, `minimap`: lanterna presa à câmera e mini-mapa.
  - `mug`: onde fica a caneca escondida da arena (x, y do pé, z). Opcional.

Nomes e textos das arenas e capítulos ficam nos arquivos de idioma
(`src/game/i18n/` e `native/src/i18n.rs`), não aqui.
