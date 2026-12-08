# Changelog

Todas as mudanças relevantes do projeto ficam registradas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e as versões seguem o [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [Não lançado]

### Alterado

- README revisado para quem chega de fora: link para jogar no navegador (`https://fps-sassa.netlify.app`), nomes certos das armas (*Espalhador* e *Lança-arco*), *atirar* e *recarregar* na tabela de controles, cinco capítulos e nove arenas, canecas escondidas e cor das armas, requisitos da web e do nativo, ajustes e perfis, estrutura atualizada e o que o console expõe.
- README agora diz que o build para macOS é Apple Silicon e que o áudio só começa depois do primeiro clique ou tecla.
- README ganhou duas capturas no topo: a tela de abertura e o menu principal sobre a arena, em `docs/imagens/`.

## [0.17.1] - 2026-12-06

### Corrigido

- Salvar no meio de uma onda e continuar recomeçava a onda, mas os abates dela já estavam somados e contavam de novo. Agora o jogo salvo guarda os abates do começo da onda. Na web e no nativo.
- A vitória podia ser registrada duas vezes no mesmo quadro, e o chão que machuca e as estações de vida continuavam agindo nesse quadro depois dela (web).
- Dano ou cura que não fosse um número (NaN) deixava a vida em NaN e o jogador imortal na web, e matava na hora no nativo. Agora é ignorado.
- Um quadro muito longo, chamado fora do loop principal, podia passar do limite de sub-passos da colisão e atravessar uma parede fina. O jogador agora limita o próprio passo de tempo e ignora um passo inválido. Na web e no nativo.
- O degrau automático subia o jogador mesmo com um teto baixo logo acima, e a cabeça ficava dentro do teto. Agora o degrau sem espaço em cima bloqueia como uma parede. Na web e no nativo.
- Uma morte no meio de um disparo podia, se fizesse outro raio de mira, apagar a lista de acertos do próprio disparo (web).
- Uma colmeia que não nascesse travava a fase das colmeias, e fase sem ponto de surgimento dava um erro confuso. Agora a colmeia é pulada e o erro diz qual fase está sem pontos (web).

### Adicionado

- 11 testes novos na web (jogo salvo, dano inválido, quadro longo, degrau sob teto) e 5 no nativo. O ritmo Rápido agora volta ao Padrão depois de cada teste, mesmo quando um falha.
- Página de lançamento com abas Plano, Changelog e Diário. A aba Changelog lê este arquivo direto do repositório; a aba Diário mostra os posts de `docs/lancamento/diario/`.
- CONTRIBUTING.md com a regra de entrada no changelog em todo PR e o passo a passo para publicar um post do diário.
- Checagem no PR que falha quando falta entrada no CHANGELOG.md.

## [0.17.0] - 2026-12-03

### Adicionado

- Perfis com nome: na tela de perfis, o botão Nome deixa escrever até 12 letras, e o nome aparece no lugar de "Perfil 1" no menu. Na web e no nativo.
- Testes automáticos: 55 na web (colisão e pulo em vários FPS, vida, ondas, saves, nomes de perfil, dados das arenas e cursor) e 5 no nativo (colisão, pulo e perfis).
- Cada pull request agora roda a checagem de tipos, os testes e o build da web, e os testes do nativo no Linux.
- ARCHITECTURE.md explica o loop, as colisões, o desenho em pixel art, os dados e os saves.

### Corrigido

- O menu aparecia por baixo do logo da produtora durante a saída dele, por uns 0,3 s antes da splash do jogo (web). No nativo, aparecia a arena. Agora o logo some sobre o fundo escuro.
- README com a versão atual e os comandos de teste.

## [0.16.2] - 2026-12-03

### Corrigido

- A altura do pulo dependia do FPS: 1,05 m a 144 FPS e 0,92 m a 20 FPS. A gravidade agora é calculada de forma exata, e o pulo alcança 1,07 m em qualquer FPS (1,08 m no ritmo Rápido). Na web e no nativo.

### Alterado

- Web: o passe que faz o contorno e reduz as cores à paleta agora roda uma vez por pixel de arte, e não uma vez por pixel da tela. A imagem fica idêntica e o quadro fica bem mais leve em telas grandes (em 1920×1080, de 150 ms para 31 ms no teste sem placa de vídeo).

## [0.16.1] - 2026-12-03

### Corrigido

- Com o jogo rodando devagar (20 FPS ou menos), o jogador caía através de plataformas e passarelas e, correndo no ritmo Rápido, podia atravessar paredes finas. O movimento agora é dividido em passos curtos, e o resultado é o mesmo em qualquer FPS. Na web e no nativo.
- Tiros dos inimigos também andam em passos mais curtos e não passam mais por paredes de 15 cm.
- Web: quando o navegador recusava travar o cursor (por exemplo, clicar em Continuar logo depois do Esc), a partida seguia sem o mouse mirar e sem jeito de pausar pelo teclado. Agora o jogo volta para a pausa e é só clicar em Continuar de novo. Quem joga no controle continua jogando normalmente.
- Web: Esc pausa também quando se joga no controle, sem o cursor travado.

## [0.16.0] - 2026-12-02

### Adicionado

- Música própria para cada arena do capítulo 1: variações do tema da Vigília (Refeitório mais leve, Dormitórios mais lento e grave, Coliseu mais rápido, Mercado em escala menor harmônica) e um tema novo para o Carregador, que entra quando ele chega no elevador.
- Sons de ambiente: geladeira zumbindo no Refeitório, ventilação nos Dormitórios e lanternas estalando no Mercado Noturno. Seguem o volume dos efeitos e abaixam na pausa.
- Dano direcional: uma marca coral perto da borda da tela mostra de que lado veio o dano e acompanha quando o jogador gira.

### Alterado

- Refeitório com mais inimigos nas 3 ondas (inclui um Prisma na 2ª) e Coliseu com inimigos um pouco mais resistentes, para o capítulo ficar mais difícil a cada arena.

## [0.15.0] - 2026-12-02

### Adicionado

- Ao entrar numa arena, o nome dela aparece no canto da tela por 3 segundos (por exemplo, "1-2 · Refeitório").
- Uma caneca escondida em cada arena do capítulo 1. Achar as 5 libera uma cor alternativa para as armas (creme e coral), que se escolhe em Ajustes > Cor das armas.
- Resumo do capítulo: quem joga as 5 arenas em sequência vê, ao vencer a última, o tempo somado, o recorde, inimigos, precisão e canecas do capítulo inteiro.
- CG de encerramento do capítulo 1: a descida no elevador de carga até o setor de cultivo, terminando no título do capítulo 2. Segurar um botão por 5 segundos pula a cena, como na abertura.

## [0.14.0] - 2026-12-02

### Adicionado

- Arena 1-5, Mercado Noturno: barracas coloridas em duas colunas, com telhados ligados por tábuas que viram rota alta, varais de lanternas e um jirau escondido no canto nordeste, com estação de vida. O objetivo é segurar o elevador de carga: ficar 3 minutos na plataforma (o relógio só corre com o jogador em cima). As ondas se repetem até lá.
- Chefe novo, o Carregador: empilhadeira que chega no elevador. A frente é blindada e o motor nas costas é o ponto fraco. Joga rajadas de caixotes; com 2/3 da vida passa a investir em linha reta e fica parado um tempo depois, de costas expostas. Com 1/3, fica mais rápido e chama Faxineiros.

## [0.13.0] - 2026-12-02

### Adicionado

- Arena 1-4, Coliseu: o piso central tem 25 blocos de 4 m que sobem e descem (até 1,5 m ou 3 m) num desenho novo a cada 20 s; as bordas piscam antes de mudar e quem está em cima sobe junto. Arquibancadas a leste e a oeste servem de rota alta. 6 ondas curtas. Atrás do telão fica a sala do placar, com estação de vida.

## [0.12.0] - 2026-12-02

### Adicionado

- Arena 1-3, Dormitórios: corredor central com 4 quartos de cada lado, cada um com beliches, armários, escrivaninha e tapete de cor própria. O objetivo é achar o cartão de acesso, que fica na escrivaninha de um quarto sorteado a cada partida, e levá-lo até a porta no fim do corredor. As ondas se repetem até lá. Uma rouparia com estação de vida fica escondida atrás de um guarda-roupa.

## [0.10.0] - 2026-12-02

### Adicionado

- Arena 1-2, Refeitório: salão de mesas compridas com bancos, uma mesa tombada no meio, balcão de servir na frente da cozinha, máquinas de lanche e uma galeria a 3 m na parede sul. Tem uma câmara fria escondida atrás de um freezer, com estação de vida. 3 ondas.
- Inimigo novo, o Faxineiro: robô de limpeza baixo que para, mira e corre em linha reta, ferindo quem atropela. Pelo caminho deixa poças que deixam o jogador mais lento por alguns segundos. Aparece a partir do Refeitório.

## [0.9.0] - 2026-12-02

### Adicionado

- Capítulos: as 5 fases viram os 5 capítulos da campanha (Turno da Noite, Verde, Ferro, Memória e Coração), por enquanto com uma arena cada. Nova partida agora é Capítulo > Fase > Dificuldade > Ritmo > Jogar, na web e na versão nativa. As fases aparecem com capítulo e arena (1-1 Vigília, 2-1 Estufa...).
- Pasta `data/` com os dados de cada arena (neblina, ondas, objetivo, lanterna, mini-mapa) e a ordem dos capítulos. A web e a versão nativa leem os mesmos arquivos; arenas novas entram ali.

### Mudado

- Ao vencer, "Próxima fase" passa pela abertura do capítulo quando a próxima fase abre um capítulo que tem abertura.
- Jogos salvos continuam valendo: as fases vencidas e o ponto salvo de cada perfil não mudam.

## [0.8.0] - 2026-12-02

### Adicionado

#### Controles de console (versão nativa e web)

- Controles de Xbox, PlayStation, Switch Pro e Steam Deck. O mapeamento segue a posição dos botões: correr no gatilho esquerdo ou no clique do analógico esquerdo, armas no LB/RB e no direcional (uma arma por direção), Start ou Select pausam.
- Os avisos e a tela de controles mostram os botões do controle em uso (A/B/X/Y, ✕/○/□/△ ou B/A/Y/X).
- Assistência de mira leve, só com controle: a mira freia perto do inimigo e é puxada de leve enquanto o jogador mexe os analógicos.
- Giro mais rápido com o analógico direito no fim do curso.
- Vibração ao atirar, ao levar dano, em explosões perto e quando o chão do Coração cai. No Mac a versão nativa não vibra; na web, só no Chrome e no Edge.
- Ajustes novos na seção Controle: sensibilidade, mira assistida (desligada, leve, padrão) e vibração.
- Menus navegáveis pelo controle também na web; a abertura e a splash aceitam qualquer botão.
- Se o controle desconectar no meio da partida, o jogo pausa.

## [0.7.1] - 2026-12-02

### Adicionado

#### Versão nativa

- Ícone do jogo em pixel art (o Sassamaru de plantão, sob a lua) no Mac (app e .dmg), no Windows (.exe e barra de tarefas) e no Linux (janela e atalho).
- Linux: `criar-atalho.sh` põe o Night Shift no menu de aplicativos, com o ícone.

### Corrigido

- Mac: o app mostrava a versão 0.1.0 em Sobre; agora mostra a versão certa.

## [0.7.0] - 2026-12-01

### Adicionado

#### Versão nativa

- 3 perfis, cada um com as fases vencidas e um jogo em andamento. Tela de perfis para trocar ou apagar (com confirmação).
- O jogo salva sozinho ao fim de cada onda e a cada objetivo cumprido: vida, posição, arma, munição, estatísticas, onda e objetivo (colmeias, válvulas, núcleos e a vida do Coração).
- Continuar no menu principal, com a fase, a onda e a dificuldade do jogo salvo.
- Salvar e sair na pausa. Na derrota, Voltar ao ponto salvo.
- Tela de ajustes (no menu e na pausa): idioma, volume geral, efeitos e música, sensibilidade do mouse, inverter eixo Y, campo de visão, tamanho dos pixels, tamanho da mira, medidor de FPS (F3) e tela cheia. Setas, direcional ou clique mudam o valor; tudo vale na hora e fica salvo.

## [0.6.0] - 2026-12-01

### Adicionado

#### Versão nativa

- As outras 4 fases da versão web, com o mesmo mapa e a mesma semente: Estufa, Fundição, Arquivo e Núcleo.
- Estufa: destrua as 3 colmeias, que soltam bandos de vespas enquanto estão de pé.
- Fundição: abra as 3 válvulas segurando E (ou X no controle) perto delas. Levar dano zera o progresso. Canais de lava machucam.
- Arquivo: labirinto escuro de racks, só com a lanterna. Pegue os 3 núcleos e volte à saída. Minimapa no canto mostra o que você já visitou.
- Núcleo: luta contra o Coração. A cada terço da vida dele o anel externo do chão pisca e cai no vazio.
- Novos inimigos: Colmeia e Coração (chefe, com casca que abre e fecha, anéis de tiros e rajadas).
- Cada fase com sua paleta, neblina, luzes e música.
- Caminhos escondidos das fases (sala secreta na Fundição, paredes falsas no Arquivo, viga no Núcleo) com estações de vida.
- Objetivo da fase e progresso no HUD e na tela de resultado.

## [0.5.0] - 2026-12-01

Inclui também tudo o que estava previsto para a 0.4.0 (logo, splash, menus, abertura e pausa).

### Adicionado

#### Versão nativa

- Som: os 27 efeitos da versão web, gerados na hora por um sintetizador no estilo dos chips de 8 bits (armas, recarga, troca de arma, acertos, abates, inimigos, explosões, passos, pulo, pouso, dano, cura, ondas, contagem, vitória, derrota e menus).
- Sons no mundo caem com a distância e vêm do lado certo.
- Música de cada fase, composta a partir de uma semente fixa como na web: calma no menu e entre ondas, bateria nas ondas e melodia na última onda. Abaixa na pausa.
- Logo da Sassamaru Tiny Games ao abrir o jogo, seguido da splash do Night Shift (Plantão), com os mesmos desenhos da versão web.
- Menu principal: Nova partida, Controles e Sair do jogo, com a câmera girando devagar pela arena ao fundo.
- Nova partida em 4 passos, como na web: fase, dificuldade, ritmo e resumo antes de jogar. Fases ainda não liberadas aparecem bloqueadas.
- Dificuldades Fácil, Normal, Difícil e Pesadelo (liberado ao vencer todas as fases no Difícil), que mudam vida e quantidade de inimigos, dano recebido, cura entre ondas e pausa.
- Ritmos Padrão e Rápido. No Rápido tudo fica mais veloz e segurar Espaço encadeia pulos ganhando embalo.
- CG de abertura antes da Vigília, com as 6 cenas e as legendas da web. Segure qualquer botão por 5 segundos para pular.
- Pausa com Esc (ou Start no controle, ou ao sair da janela): Retomar, Reiniciar fase, Controles e Voltar ao menu.
- Tela de resultado com Jogar novamente e Voltar ao menu.
- Tela de controles.
- Menus funcionam com mouse, teclado (setas, WASD, Enter, Esc) e controle (direcional, analógico, A e B).
- A vitória fica registrada por fase e dificuldade (base dos perfis da versão 0.7).

## [0.3.0] - 2026-12-01

### Adicionado

#### Versão nativa

- Os 7 inimigos da Vigília, com os mesmos modelos, animações e comportamento da versão web: drone, rastejador, vespa (em bando), sentinela, guardião, espectro e prisma.
- Tiros inimigos, explosão do rastejador (que também fere outros inimigos), escudo do guardião e prisma que devolve o tiro quando está fechado.
- Pontos fracos e partes blindadas, barra de vida sobre o inimigo e faíscas de acordo com o tipo de acerto.
- As 5 ondas da Vigília, com pausa de 8 segundos entre elas, cura de 25 e reposição de munição.
- Estações de vida: curam 40 e voltam depois de 30 segundos.
- HUD da partida: onda atual, inimigos restantes, avisos de onda, contagem para a próxima onda e marca de acerto.
- Tela de resultado com fase, dificuldade, ondas, abates, precisão, dano recebido e tempo, e o botão "Jogar novamente" (também com Enter ou com a tecla A do controle).

## [0.2.0] - 2026-12-01

### Adicionado

#### Versão nativa

- As 4 armas da versão web: Rifle de Energia, Dispersora, Lança de Arco e Morteiro de Plasma, com os mesmos modelos, cadência, recarga e munição.
- Arma em primeira pessoa com balanço, coice, recarga animada e clarão no cano.
- Tiros com rastro, faíscas e brilho onde acertam; granadas em arco com explosão, fumaça e estilhaços.
- A explosão do morteiro machuca o próprio jogador se for perto demais.
- Troca de arma pelas teclas 1 a 4, pela roda do mouse, pela tecla Q (última arma) e pelo controle.
- HUD igual à da web: vida, armas, munição, barras de recarga e de carga, mira e vinheta de dano.
- Textos da HUD em português ou inglês, conforme o idioma do sistema.

## [0.1.0] - 2026-12-01

Primeira versão numerada. O jogo agora se chama **Night Shift** (em português, **Plantão**).

### Adicionado

#### Versão nativa (Mac, Windows e Linux)

- Primeira versão nativa, em Rust com Bevy, sem navegador.
- Arena Vigília completa, com o corredor secreto e as caixas no mesmo lugar da versão web.
- Movimento em primeira pessoa: andar, correr, pular e subir degraus, com colisão nas paredes.
- Mouse, teclado e controle (gamepad).
- Visual em pixel art igual ao da versão web: cerca de 200 linhas, contorno, neblina em faixas e paleta de 16 cores.
- Builds para Mac com Apple Silicon (`.dmg`), Windows x64 (`.zip`) e Linux x64 (`.tar.gz`).

#### Versão web

- Abertura em pixel art no início do primeiro capítulo, em português e inglês. Para pular, segure uma tecla por 5 segundos.
- Jogo em inglês e português, com seletor de idioma nos ajustes.
- Menu em etapas (fase, dificuldade, ritmo), tela de abertura e jogo salvo com 3 perfis.
- Efeitos sonoros para armas, inimigos, passos, ondas e menus.
- Música com um tema por fase, que ganha camadas durante o combate.
- Tela de ajustes: sensibilidade, inverter Y, campo de visão, tamanho do pixel, mira e medidor de FPS.
- Ritmo Rápido, independente da dificuldade.
- Cinco fases: Vigília, Estufa, Fundição, Arquivo e Núcleo, com o chefe Coração.
- Quatro armas: Rifle de Energia, Espalhador, Lança-Arco e Morteiro de Plasma.
- Inimigos: Rastejador, Drone, Enxame de Vespas com Colmeias, Sentinela, Guardião, Espectro e Prisma.
- Dificuldades Fácil, Normal, Difícil e Pesadelo (liberada ao vencer tudo no Difícil).
- HUD em pixel art e efeitos em quadros.
- Publicação na Netlify.

### Mudado

- Visual em pixel art 3D: inimigos em 8 direções, paredes com tijolo, grade, ladrilho e cano, contorno nas quinas.
- Novo nome: **Night Shift** / **Plantão** (antes "ORBITA: Última Vigília").

[Não lançado]: https://github.com/mtgr18977/nightshift/compare/v0.17.1...HEAD
[0.17.1]: https://github.com/mtgr18977/nightshift/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.17.0
[0.16.2]: https://github.com/mtgr18977/nightshift/releases/tag/v0.16.2
[0.16.1]: https://github.com/mtgr18977/nightshift/releases/tag/v0.16.1
[0.16.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.16.0
[0.15.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.15.0
[0.14.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.14.0
[0.13.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.13.0
[0.12.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.12.0
[0.11.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.11.0
[0.10.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.10.0
[0.9.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.9.0
[0.8.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.8.0
[0.7.1]: https://github.com/mtgr18977/nightshift/releases/tag/v0.7.1
[0.7.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.7.0
[0.6.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.6.0
[0.5.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.5.0
[0.3.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.3.0
[0.2.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.2.0
[0.1.0]: https://github.com/mtgr18977/nightshift/releases/tag/v0.1.0
