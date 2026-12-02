/**
 * Textos em português (PT-BR). O inglês (en.ts) segue a mesma forma, chave a chave.
 * Textos com números ou nomes no meio são funções.
 */
export const PT = {
  /** Nome do jogo (título da aba, splash e menu). */
  title: 'Plantão',

  fatal: {
    heading: 'Não foi possível iniciar o jogo',
    noWebGL: 'Seu navegador não ofereceu WebGL, que é necessário para desenhar a cena 3D.',
    tip: 'Tente um navegador desktop atualizado (Chrome, Firefox, Edge ou Safari) com aceleração de hardware ativada.',
  },

  /** Abertura: uma linha por cena (a 6ª cena não tem texto). */
  intro: {
    lines: [
      'Estação Sassamaru. Turno da noite.',
      'Aqui em cima se planta a comida de quem vive lá embaixo.',
      'Hoje o plantão é seu.',
      '03:12. O Coração parou de responder.',
      'E começou a fabricar outra coisa.',
    ] as string[],
  },

  splash: {
    press: 'PRESSIONE QUALQUER TECLA',
    aria: (title: string) => `${title}. Pressione qualquer tecla para começar`,
  },

  levels: {
    vigilia: { name: 'Vigília', lead: 'Sobreviva a 5 ondas de máquinas corrompidas na arena da estação.' },
    refeitorio: { name: 'Refeitório', lead: 'Sobreviva a 3 ondas entre as mesas e o balcão do refeitório.' },
    dormitorios: { name: 'Dormitórios', lead: 'Ache o cartão de acesso em um dos 8 quartos e leve até a porta.' },
    coliseu: { name: 'Coliseu', lead: 'Sobreviva a 6 ondas curtas enquanto o piso sobe e desce.' },
    estufa: { name: 'Estufa', lead: 'Pragas tomaram o jardim. Destrua as 3 colmeias antes que as vespas tomem tudo.' },
    fundicao: { name: 'Fundição', lead: 'O forno vai explodir. Abra as 3 válvulas de resfriamento: no chão, numa plataforma e no alto da torre.' },
    arquivo: { name: 'Arquivo', lead: 'Labirinto de servidores no escuro. Pegue os 3 núcleos de dados e volte à saída.' },
    nucleo: { name: 'Núcleo', lead: 'O Coração da estação acordou. Derrube-o antes que o chão desabe de vez.' },
  } as Record<string, { name: string; lead: string }>,

  /** Capítulos, pelo id de data/chapters.json. */
  chapters: {
    turno: 'Turno da Noite',
    verde: 'Verde',
    ferro: 'Ferro',
    memoria: 'Memória',
    coracao: 'Coração',
  } as Record<string, string>,

  difficulties: {
    facil: { name: 'Fácil', hint: 'Menos inimigos, menos dano' },
    normal: { name: 'Normal', hint: 'Como o jogo foi pensado' },
    dificil: { name: 'Difícil', hint: 'Mais inimigos, mais resistentes' },
    pesadelo: { name: 'Pesadelo', hint: 'Sem cura entre ondas' },
  } as Record<string, { name: string; hint: string }>,
  nightmareLocked: 'Vença todas as fases no Difícil para liberar',

  paces: {
    padrao: { name: 'Padrão', hint: 'Ritmo normal, dá tempo de explorar' },
    rapido: { name: 'Rápido', hint: 'Tudo mais veloz; segure Espaço para pular em sequência e ganhar embalo' },
  } as Record<string, { name: string; hint: string }>,

  weapons: {
    rifle: 'RIFLE DE ENERGIA',
    scatter: 'ESPALHADOR',
    lance: 'LANÇA-ARCO',
    mortar: 'MORTEIRO DE PLASMA',
  },

  menu: {
    profile: (n: number) => `PERFIL ${n}`,
    levelsCleared: (label: string) => `${label} FASES`,
    profileAria: (n: number, label: string) => `Perfil ${n}, ${label} fases vencidas. Trocar perfil`,
    continue: 'Continuar',
    newGame: 'Nova partida',
    profiles: 'Perfis',
    settings: 'Ajustes',
    controls: 'Controles',
    autosaveHint: 'O jogo salva sozinho ao fim de cada onda e a cada objetivo cumprido.',
    steps: ['CAPÍTULO', 'FASE', 'DIFICULDADE', 'RITMO', 'JOGAR'],
    newGameTitle: 'NOVA PARTIDA',
    cleared: 'VENCIDA',
    chapterCleared: 'VENCIDO',
    locked: 'BLOQUEADA',
    back: 'Voltar',
    next: 'Próximo',
    change: (k: string, v: string) => `${k}: ${v}. Trocar`,
    play: 'Jogar',
    replacesSave: (info: string) => `Isto substitui o jogo salvo deste perfil (${info}).`,
    playHint: 'Clique em Jogar para capturar o mouse. Esc libera o cursor e pausa.',
    inUse: 'EM USO',
    erase: 'Apagar',
    confirm: 'Confirmar',
    profilesTitle: 'PERFIS',
    profilesHint: 'Cada perfil guarda as fases vencidas e um jogo em andamento.',
    slotAria: (n: number, title: string, detail: string) => `Perfil ${n}. ${title}. ${detail}`,
    controlsTitle: 'CONTROLES',
    controlRows: [
      ['W A S D', 'Mover'],
      ['Mouse', 'Olhar'],
      ['Clique esquerdo', 'Atirar (no lança-arco, segure e solte)'],
      ['1 2 3 4', 'Rifle, Espalhador, Lança-arco, Morteiro'],
      ['Roda / Q', 'Próxima arma / arma anterior'],
      ['R', 'Recarregar'],
      ['Shift', 'Correr'],
      ['Espaço', 'Pular (no Rápido, segure para encadear)'],
      ['E', 'Usar (válvulas)'],
      ['Esc', 'Pausar'],
    ] as [string, string][],
  },

  /** Perfis e jogo salvo (texto montado no Match). */
  save: {
    checkpoint: (n: string, level: string, wave: number, difficulty: string, pace: string | null) =>
      `Fase ${n} ${level}, onda ${wave}, ${difficulty}${pace ? ` + ${pace}` : ''}`,
    empty: 'VAZIO',
    clearedOf: (cleared: number, total: number) => `${cleared}/${total} FASES`,
    saved: (label: string, when: string) => `Salvo: ${label} - ${when}`,
    none: 'Nenhum jogo ainda',
    noRun: (when: string | null) => `Sem partida em andamento${when ? ` - ${when}` : ''}`,
    today: (hm: string) => `hoje ${hm}`,
    yesterday: (hm: string) => `ontem ${hm}`,
    locale: 'pt-BR',
  },

  hud: {
    health: 'VIDA',
    reloading: 'RECARREGANDO',
    charge: 'CARGA',
    nextWaveIn: 'PRÓXIMA ONDA EM',
    lockHint: 'Clique na tela para recapturar o mouse',
    wave: (n: number) => `ONDA ${n}`,
    waveOf: (n: number, total: number) => `ONDA ${n}/${total}`,
    hivesOf: (n: number, total: number) => `COLMEIAS ${n}/${total}`,
    enemiesLeft: (n: number) => `${n} inimigos restantes`,
    waveEnemies: (wave: number, n: number) => `onda ${wave} - ${n} inimigos`,
  },

  banner: {
    gameLoaded: 'JOGO CARREGADO',
    waveIncoming: (n: number) => `Onda ${n} a caminho`,
    reinforcements: 'Reforços chegando',
    lastWave: 'Última onda',
    waveCleared: 'ONDA CONCLUÍDA',
    healedAndAmmo: (n: number) => `+${n} de vida - munição reposta`,
    ammo: 'Munição reposta',
    healthGained: (n: number) => `+${n} DE VIDA`,
    hiveDestroyed: 'COLMEIA DESTRUÍDA',
    left: (n: number) => `Faltam ${n}`,
  },

  pause: {
    title: 'PAUSADO',
    resume: 'Retomar',
    restart: 'Reiniciar fase',
    saveQuit: 'Salvar e sair',
    hint: 'Enter ou clique em Retomar para voltar ao jogo. Salvar e sair guarda vida, munição e objetivos; a onda em andamento recomeça.',
  },

  result: {
    nextLevel: 'Próxima fase',
    toCheckpoint: 'Voltar ao ponto salvo',
    playAgain: 'Jogar novamente',
    toMenu: 'Voltar ao menu',
    gardenCleared: 'JARDIM LIMPO',
    stationDefended: 'ESTAÇÃO DEFENDIDA',
    youFell: 'VOCÊ CAIU',
    level: 'Fase',
    difficulty: 'Dificuldade',
    kills: 'Inimigos abatidos',
    accuracy: 'Precisão',
    damageTaken: 'Dano recebido',
    time: 'Tempo',
    hivesDestroyed: 'Colmeias destruídas',
    wavesCleared: 'Ondas concluídas',
    nightmareUnlocked: 'PESADELO DESBLOQUEADO',
  },

  objectives: {
    valves: {
      victory: 'FORNO RESFRIADO',
      interrupted: 'INTERROMPIDO',
      interruptedSub: 'Levar dano zera a válvula',
      opened: 'VÁLVULA ABERTA',
      hud: (n: number, total: number) => `VÁLVULAS ${n}/${total}`,
      row: 'Válvulas abertas',
      prompt: 'SEGURE E PARA ABRIR',
      promptPad: (b: string) => `SEGURE ${b} PARA ABRIR`,
    },
    cores: {
      victory: 'DADOS RESGATADOS',
      collected: 'NÚCLEO COLETADO',
      all: 'TODOS OS NÚCLEOS',
      allSub: 'Volte à saída (ponto de partida)',
      returnHud: 'VOLTE À SAÍDA',
      hud: (n: number, total: number) => `NÚCLEOS ${n}/${total}`,
      row: 'Núcleos coletados',
    },
    keycard: {
      victory: 'DORMITÓRIOS LIBERADOS',
      collected: 'CARTÃO DE ACESSO',
      all: 'CARTÃO DE ACESSO',
      allSub: 'Leve até a porta no fim do corredor',
      returnHud: 'VÁ ATÉ A PORTA',
      hud: (_n: number, _total: number) => 'ACHE O CARTÃO DE ACESSO',
      row: 'Cartão de acesso',
    },
    boss: {
      victory: 'ESTAÇÃO SALVA',
      awake: 'O CORAÇÃO DESPERTOU',
      awakeSub: 'Atire no núcleo quando a casca abrir',
      floor: 'O CHÃO VAI CAIR',
      floorOuter: 'Saia do anel de fora',
      floorInner: 'Corra para o centro ou para as ilhas',
      hud: (pct: number) => `CORAÇÃO ${pct}%`,
      row: 'Coração',
      hp: (pct: number) => `${pct}% de vida`,
      destroyed: 'Destruído',
    },
  },

  settings: {
    title: 'AJUSTES',
    language: 'Idioma',
    sound: 'SOM',
    master: 'Volume geral',
    effects: 'Efeitos',
    music: 'Música',
    controller: 'CONTROLE',
    aimAssist: 'Mira assistida',
    aimAssistOptions: ['Desligada', 'Leve', 'Padrão'],
    vibration: 'Vibração',
    mouse: 'MOUSE',
    sensitivity: 'Sensibilidade',
    invertY: 'Inverter eixo Y',
    image: 'IMAGEM',
    fov: 'Campo de visão',
    fovHint: 'Somado ao campo de visão do ritmo (Padrão 75°, Rápido 90°).',
    resolution: 'Resolução',
    resolutionOptions: { retro: 'Retrô', fullhd: 'Full HD' } as Record<string, string>,
    pixels: 'Pixels',
    pixelOptions: { 150: 'Grossos', 200: 'Padrão', 270: 'Finos' } as Record<number, string>,
    crosshair: 'Mira',
    crosshairOptions: { pequena: 'Pequena', media: 'Média', grande: 'Grande' } as Record<string, string>,
    fps: 'Medidor de FPS',
    fpsHint: 'A tecla F3 também liga e desliga o medidor.',
    reset: 'Restaurar padrões',
    back: 'Voltar',
    on: 'Sim',
    off: 'Não',
  },
};

export type Strings = typeof PT;
