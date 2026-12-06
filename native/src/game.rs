//! A partida (porta de `Match.ts`, `WaveManager.ts` e `objectives.ts`):
//! ondas, pausa entre elas com cura e munição, estações de vida, objetivos de
//! cada fase (colmeias, válvulas, núcleos, chefe), chão que machuca, vitória e
//! derrota, com a dificuldade e o ritmo escolhidos no menu. Os pedidos do menu
//! (começar, recomeçar, voltar ao menu, sair) chegam por `Requests`.

use bevy::prelude::*;

use crate::arena::Level;
use crate::levels::{self, LevelRoot, LoadedLevel, ObjectiveDef, WaveDef};
use crate::materials::{Flashlight, SceneLighting};
use crate::pixel::Look;
use crate::audio::{Intensity, MusicState, Sfx};
use crate::combat::Health;
use crate::effects::Effects;
use crate::enemies::{EnemyKind, Enemies};
use crate::i18n::{fill, t};
use crate::materials::WorldMaterial;
use crate::palette::role;
use crate::player::Player;
use crate::rng::Rng;
use crate::flow::{Flow, Screen};
use crate::pace::{DifficultyId, PaceId, difficulty, pace, set_pace};
use crate::station::StationsReady;
use crate::weapon::Arsenal;

// ---------------------------------------------------------------------------
// Ondas

use EnemyKind::*;

use crate::combat_config::wasp::BAND as WASP_BAND;
use crate::combat_config::loader as LO;
const WAVE_AMMO: f32 = 0.4;
const MIN_SPAWN_DISTANCE: f32 = 12.0;
const STATION_HEAL: f32 = 40.0;
const STATION_COOLDOWN: f32 = 30.0;
const STATION_RADIUS: f32 = 1.1;

#[derive(Clone, Copy)]
struct SpawnUnit {
    kind: EnemyKind,
    size: u32,
}

/// Fila de grupos de uma onda, intercalando os tipos.
/// A dificuldade muda só a quantidade de drones, rastejadores, faxineiros e vespas.
fn build_queue(def: &WaveDef, count_mult: f32) -> Vec<SpawnUnit> {
    let lists: Vec<Vec<SpawnUnit>> = def
        .enemies
        .iter()
        .map(|&(kind, n)| {
            let n = if matches!(kind, Drone | Crawler | Sweeper | Wasp) { ((n as f32 * count_mult).round() as u32).max(1) } else { n };
            (kind, n)
        })
        .filter(|(_, n)| *n > 0)
        .map(|(kind, n)| {
            let band = if kind == Wasp { WASP_BAND } else { 1 };
            let mut list = vec![];
            let mut left = n;
            while left > 0 {
                list.push(SpawnUnit { kind, size: band.min(left) });
                left = left.saturating_sub(band);
            }
            list
        })
        .collect();
    let mut out = vec![];
    let mut i = 0;
    while lists.iter().any(|l| i < l.len()) {
        for l in &lists {
            if let Some(u) = l.get(i) {
                out.push(*u);
            }
        }
        i += 1;
    }
    out
}

enum WaveEvent {
    Start(u32),
    Cleared(u32),
    AllCleared,
}

#[derive(Default)]
struct Waves {
    defs: &'static [WaveDef],
    /// Depois da última onda, ela recomeça até o objetivo ser cumprido.
    looping: bool,
    /// Ajustes da dificuldade e do ritmo.
    hp_mult: f32,
    count_mult: f32,
    interval_mult: f32,
    break_seconds: f32,
    index: Option<usize>,
    queue: Vec<SpawnUnit>,
    spawned: usize,
    spawn_timer: f32,
    break_timer: f32,
    active: Vec<Vec<u64>>,
    finished: bool,
    round: u32,
}

impl Waves {
    fn begin(&mut self, index: usize, events: &mut Vec<WaveEvent>) {
        self.index = Some(index);
        self.round += 1;
        self.queue = build_queue(&self.defs[index], self.count_mult);
        self.spawned = 0;
        self.spawn_timer = 0.5;
        self.active.clear();
        events.push(WaveEvent::Start(self.round));
    }

    /// Jogo salvo: `n` ondas já feitas; a próxima vem depois de uma contagem.
    fn resume_after(&mut self, n: u32) {
        let last = self.defs.len() - 1;
        self.index = Some((n as usize).saturating_sub(1).min(last));
        self.round = n;
        self.queue.clear();
        self.spawned = 0;
        self.active.clear();
        self.finished = false;
        self.break_timer = self.break_seconds;
    }

    fn remaining(&self, en: &Enemies) -> u32 {
        if self.index.is_none() || self.finished {
            return 0;
        }
        let pending: u32 = self.queue[self.spawned..].iter().map(|u| u.size).sum();
        let alive = self.active.iter().flatten().filter(|id| en.is_alive(**id)).count() as u32;
        pending + alive
    }

    /// Avança a onda. `spawn` cria um grupo e devolve os ids.
    fn update(&mut self, dt: f32, en: &Enemies, mut spawn: impl FnMut(EnemyKind, u32, f32, usize) -> Vec<u64>) -> Vec<WaveEvent> {
        let mut events = vec![];
        let Some(index) = self.index else { return events };
        if self.finished {
            return events;
        }
        if self.break_timer > 0.0 {
            self.break_timer -= dt;
            if self.break_timer <= 0.0 {
                self.break_timer = 0.0;
                self.begin((index + 1).min(self.defs.len() - 1), &mut events);
            }
            return events;
        }
        self.active.retain(|g| g.iter().any(|id| en.is_alive(*id)));
        let def = &self.defs[index];
        if self.spawned < self.queue.len() && self.active.len() < def.max_alive {
            self.spawn_timer -= dt;
            if self.spawn_timer <= 0.0 {
                let u = self.queue[self.spawned];
                self.active.push(spawn(u.kind, u.size, def.hp * self.hp_mult, self.spawned));
                self.spawned += 1;
                self.spawn_timer = def.interval * self.interval_mult;
            }
        }
        if self.spawned >= self.queue.len() && self.active.is_empty() {
            events.push(WaveEvent::Cleared(self.round));
            if index + 1 >= self.defs.len() && !self.looping {
                self.finished = true;
                events.push(WaveEvent::AllCleared);
            } else {
                self.break_timer = self.break_seconds;
            }
        }
        events
    }
}

// ---------------------------------------------------------------------------
// Estado da partida

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Phase {
    #[default]
    Playing,
    Victory,
    Defeat,
}

/// Números da tela de resultado.
#[derive(Resource, Default)]
pub struct MatchStats {
    pub shots_fired: u32,
    pub shots_hit: u32,
    pub kills: u32,
    pub waves_cleared: u32,
    pub time: f32,
}

/// Marca de acerto em volta da mira.
#[derive(Resource, Default)]
pub struct HitMarker {
    pub timer: f32,
    pub kill: bool,
}

impl HitMarker {
    pub fn show(&mut self, kill: bool) {
        self.kill = kill;
        self.timer = if kill { 0.3 } else { 0.15 };
    }
}

/// Aviso grande no alto da tela.
#[derive(Resource, Default)]
pub struct Banner {
    pub main: String,
    pub sub: String,
    pub timer: f32,
}

impl Banner {
    fn show(&mut self, main: String, sub: String, secs: f32) {
        self.main = main;
        self.sub = sub;
        self.timer = secs;
    }
}


// ---------------------------------------------------------------------------
// Objetivos

struct HiveSlot {
    spot: usize,
    id: u64,
    timer: f32,
    wasps: Vec<u64>,
}

/// Estado do objetivo da fase.
enum Obj {
    /// Ainda não começou (nasce no primeiro quadro da partida).
    Pending,
    Waves,
    Hives { slots: Vec<HiveSlot>, destroyed: usize, count: usize },
    Valves { opened: Vec<bool>, progress: Vec<f32>, near: Option<usize> },
    /// `card`: Dormitórios (um item só, o cartão de acesso, com outros textos).
    Cores { taken: Vec<bool>, returning: bool, card: bool },
    Boss { id: u64, stage: usize, warn: f32, frac: f32 },
    /// Mercado: segurar a plataforma `held` s; depois, o Carregador.
    Elevator { held: f32, on: bool, calls: usize, boss: Option<u64>, stage: usize, sweep_timer: f32, saved_hp: f32, frac: f32 },
}

/// O que o jogo salvo guarda do objetivo (0.7: Continuar).
#[derive(Clone, Default, Debug)]
pub struct ObjectiveSave(pub Vec<f32>);

#[derive(Resource)]
pub struct MatchState {
    pub phase: Phase,
    waves: Waves,
    station_cooldown: Vec<f32>,
    rng: Rng,
    /// Tempo desde o fim (a tela de resultado ignora cliques logo no começo).
    pub ended_for: f32,
    /// O que a HUD mostra no painel de cima.
    pub wave: u32,
    pub total_waves: u32,
    pub remaining: u32,
    pub in_break: bool,
    pub break_remaining: f32,
    wave_heal: f32,
    /// A vitória desta partida acabou de liberar o Pesadelo.
    pub nightmare_just_unlocked: bool,
    /// Fase em jogo e o objetivo dela.
    pub level: usize,
    obj: Obj,
    /// Estado salvo do objetivo para recuperar no início (Continuar).
    pub restore: Option<ObjectiveSave>,
    /// Linha principal e linha de baixo do painel de cima.
    pub objective_text: String,
    pub detail_text: String,
    /// Aviso de interação ("segure E") e o progresso.
    pub prompt: Option<(String, f32)>,
    /// Tela de resultado: título e a linha do objetivo.
    pub result_title: &'static str,
    pub result_goal: (&'static str, String),
    /// Células do labirinto já visitadas (minimapa).
    pub visited: Vec<bool>,
    /// Música: fase de chefe (sempre "final" no combate) e ondas que recomeçam.
    pub boss: bool,
    pub looping: bool,
    /// Algum passo foi cumprido: salvar o jogo (lido pelo sistema de saves).
    pub want_checkpoint: bool,
    /// Abates no começo da onda em andamento: o jogo salvo recomeça a onda, e os
    /// abates dela não podem contar duas vezes.
    pub wave_start_kills: u32,
    /// Jogo salvo escolhido em Continuar (lido ao começar).
    pub continue_from: Option<crate::progress::Checkpoint>,
    last_taken: f32,
    hazard_acc: f32,
    hazard_time: f32,
    /// Caneca escondida da arena: a malha e o pé dela.
    mug: Option<(Entity, Vec3)>,
    /// Cartão de título da arena ("1-2 · Refeitório") e quanto tempo fica.
    pub title_card: (String, f32),
    /// Fim de capítulo jogado em sequência: as linhas do resumo.
    pub chapter_rows: Option<Vec<(&'static str, String)>>,
    /// Capítulo cujo encerramento toca por cima da tela de resultado.
    pub outro: Option<usize>,
}

impl Default for MatchState {
    fn default() -> Self {
        Self {
            phase: Phase::Playing,
            waves: Waves::default(),
            station_cooldown: vec![],
            rng: Rng::new(0x5a55a),
            ended_for: 0.0,
            wave: 0,
            total_waves: 5,
            remaining: 0,
            in_break: false,
            break_remaining: 0.0,
            wave_heal: 25.0,
            nightmare_just_unlocked: false,
            level: 0,
            obj: Obj::Pending,
            restore: None,
            objective_text: String::new(),
            detail_text: String::new(),
            prompt: None,
            result_title: "",
            result_goal: ("", String::new()),
            visited: vec![],
            boss: false,
            looping: false,
            want_checkpoint: false,
            wave_start_kills: 0,
            continue_from: None,
            last_taken: 0.0,
            hazard_acc: 0.0,
            hazard_time: 0.0,
            mug: None,
            title_card: (String::new(), 0.0),
            chapter_rows: None,
            outro: None,
        }
    }
}

impl MatchState {
    /// Estado do objetivo para o jogo salvo.
    pub fn objective_save(&self) -> ObjectiveSave {
        let flags = |v: &[bool]| v.iter().map(|&b| if b { 1.0 } else { 0.0 }).collect();
        ObjectiveSave(match &self.obj {
            Obj::Hives { slots, count, .. } => {
                // Colmeias já destruídas (pelo índice do lugar).
                (0..*count).filter(|i| !slots.iter().any(|s| s.spot == *i)).map(|i| i as f32).collect()
            }
            Obj::Valves { opened, .. } => flags(opened),
            Obj::Cores { taken, .. } => flags(taken),
            Obj::Boss { stage, frac, .. } => vec![*stage as f32, *frac],
            Obj::Elevator { held, boss, frac, .. } => vec![*held, if boss.is_some() { *frac } else { 1.0 }],
            _ => vec![],
        })
    }

    /// Ondas já concluídas (o jogo salvo recomeça depois delas).
    pub fn waves_done(&self) -> u32 {
        self.waves.round.saturating_sub(if self.waves.break_timer > 0.0 || self.waves.finished { 0 } else { 1 })
    }
}

/// Fases que já existem nesta versão.

/// O que foi escolhido no menu.
#[derive(Resource, Clone, Copy)]
pub struct MatchConfig {
    pub level: usize,
    pub difficulty: DifficultyId,
    pub pace: PaceId,
}

impl Default for MatchConfig {
    fn default() -> Self {
        Self { level: test_level(), difficulty: DifficultyId::Normal, pace: PaceId::Padrao }
    }
}

/// Testes: `NIGHT_SHIFT_LEVEL=1..5` começa naquela fase.
pub fn test_level() -> usize {
    std::env::var("NIGHT_SHIFT_LEVEL").ok().and_then(|v| v.parse::<usize>().ok()).map(|n| n.clamp(1, levels::levels().len()) - 1).unwrap_or(0)
}

/// Pedidos do menu, da pausa e da tela de resultado.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Request {
    /// Começa a partida configurada (passando pela abertura na Vigília).
    Play,
    /// Começa já (fim da abertura, recomeçar, jogar novamente).
    Start,
    /// Recomeça do ponto salvo (o jogo salvo já foi lido para `MatchState.restore`).
    Continue,
    /// Sai da pausa.
    Resume,
    /// Salva o jogo e volta ao menu.
    SaveQuit,
    ToMenu,
    Quit,
}

#[derive(Resource, Default)]
pub struct Requests(pub Option<Request>);

/// Condição de execução: a partida está na tela e rolando.
pub fn match_running(flow: Res<Flow>) -> bool {
    flow.screen == Screen::Playing
}

/// Começa a partida (também usado em "Jogar novamente").
#[allow(clippy::too_many_arguments)]
fn start_match(
    m: &mut MatchState,
    stats: &mut MatchStats,
    banner: &mut Banner,
    ready: &mut StationsReady,
    level: &Level,
    health: &mut Health,
    arsenal: &mut Arsenal,
    cfg: &MatchConfig,
    first_wave: usize,
) {
    set_pace(cfg.pace);
    let d = difficulty(cfg.difficulty);
    let p = pace();
    let def = levels::def(cfg.level);
    m.phase = Phase::Playing;
    m.ended_for = 0.0;
    m.nightmare_just_unlocked = false;
    m.wave_heal = d.wave_heal;
    m.level = cfg.level;
    m.obj = Obj::Pending;
    m.prompt = None;
    m.boss = def.objective == ObjectiveDef::Boss;
    m.looping = def.loop_waves;
    m.total_waves = def.waves.len() as u32;
    m.visited = level.extras.maze.as_ref().map(|z| vec![false; z.cols * z.rows]).unwrap_or_default();
    m.last_taken = 0.0;
    m.mug = None;
    m.chapter_rows = None;
    m.outro = None;
    m.title_card = (format!("{} · {}", def.code(), crate::i18n::level_text(&def.id).0), 3.0);
    m.hazard_acc = 0.0;
    m.hazard_time = 0.0;
    m.want_checkpoint = false;
    m.wave_start_kills = 0;
    *stats = MatchStats::default();
    *health = Health { mult: d.damage_taken, ..default() };
    arsenal.reset();
    arsenal.hold_fire = true;
    ready.0 = vec![true; level.stations.len()];
    m.station_cooldown = vec![0.0; level.stations.len()];
    m.waves = Waves {
        defs: &def.waves,
        looping: def.loop_waves,
        hp_mult: d.enemy_hp,
        count_mult: d.enemy_count,
        interval_mult: p.spawn_interval_mult,
        break_seconds: (d.break_seconds * p.break_mult).max(2.0),
        ..default()
    };
    let mut ev = vec![];
    let first = first_wave.min(def.waves.len() - 1);
    m.waves.round = first_wave as u32;
    stats.waves_cleared = first_wave as u32;
    m.waves.begin(first, &mut ev);
    for e in ev {
        if let WaveEvent::Start(n) = e {
            wave_start_banner(banner, n, m.total_waves, m.looping);
        }
    }
}

fn wave_start_banner(banner: &mut Banner, n: u32, total: u32, looping: bool) {
    let s = t();
    let sub = if looping {
        s.reinforcements.to_string()
    } else if n == total {
        s.last_wave.to_string()
    } else {
        String::new()
    };
    banner.show(fill(s.wave, n, ""), sub, 2.0);
}

/// Testes: a partida começa já quando o jogo abre direto nela.
pub fn test_start() -> bool {
    std::env::var("NIGHT_SHIFT_SHOT").is_ok() || matches!(std::env::var("NIGHT_SHIFT_SCREEN").as_deref(), Ok("play" | "pause"))
}

pub fn setup_match(mut commands: Commands, level: Res<Level>, mut health: ResMut<Health>, mut arsenal: ResMut<Arsenal>) {
    let mut m = MatchState::default();
    let mut stats = MatchStats::default();
    let mut banner = Banner::default();
    let mut ready = StationsReady::default();
    let cfg = MatchConfig::default();
    if test_start() {
        // Testes: NIGHT_SHIFT_WAVE=n começa na onda n.
        let first = std::env::var("NIGHT_SHIFT_WAVE").ok().and_then(|v| v.parse::<usize>().ok()).unwrap_or(1).max(1) - 1;
        start_match(&mut m, &mut stats, &mut banner, &mut ready, &level, &mut health, &mut arsenal, &cfg, first);
        arsenal.hold_fire = false;
    }
    commands.insert_resource(cfg);
    commands.insert_resource(m);
    commands.insert_resource(stats);
    commands.insert_resource(banner);
    commands.insert_resource(ready);
    commands.insert_resource(HitMarker::default());
    commands.insert_resource(Requests::default());
}

/// O que a troca de fase precisa.
pub type LevelLoad<'w, 's> = (
    ResMut<'w, Assets<Mesh>>,
    ResMut<'w, Assets<WorldMaterial>>,
    ResMut<'w, Assets<Image>>,
    Query<'w, 's, Entity, With<LevelRoot>>,
    ResMut<'w, SceneLighting>,
    ResMut<'w, Look>,
    ResMut<'w, Flashlight>,
    ResMut<'w, LoadedLevel>,
);

/// Atende o pedido da vez: começar, voltar ao menu ou sair.
#[allow(clippy::too_many_arguments)]
pub fn handle_requests(
    mut commands: Commands,
    mut requests: ResMut<Requests>,
    mut flow: ResMut<Flow>,
    cfg: Res<MatchConfig>,
    mut level: ResMut<Level>,
    mut m: ResMut<MatchState>,
    mut stats: ResMut<MatchStats>,
    mut banner: ResMut<Banner>,
    mut ready: ResMut<StationsReady>,
    mut en: ResMut<Enemies>,
    mut fx: ResMut<Effects>,
    mut health: ResMut<Health>,
    mut arsenal: ResMut<Arsenal>,
    mut player: Single<(&mut Player, &mut Transform)>,
    (mut exit, mut fov, mut progress): (MessageWriter<AppExit>, ResMut<crate::pixel::Fov>, ResMut<crate::progress::Progress>),
    (mut meshes, mut mats, mut images, roots, mut scene, mut look, mut flashlight, mut loaded): LevelLoad,
) {
    let Some(req) = requests.0.take() else { return };
    let reset_player = |level: &Level, player: &mut (Mut<Player>, Mut<Transform>)| {
        let (pl, tf) = player;
        tf.translation = level.spawn_point;
        tf.rotation = Quat::from_rotation_y(level.spawn_yaw);
        pl.velocity = Vec3::ZERO;
        pl.yaw = level.spawn_yaw;
        pl.pitch = 0.0;
    };
    match req {
        Request::Play if levels::def(cfg.level).id == "vigilia" => {
            m.restore = None;
            flow.go(Screen::Cutscene);
        }
        Request::Play | Request::Start | Request::Continue => {
            en.clear(&mut commands);
            fx.clear();
            // Toda partida começa com o mapa refeito (anéis, válvulas e núcleos voltam).
            levels::load(
                cfg.level,
                &mut commands,
                &mut meshes,
                &mut mats,
                &mut images,
                &roots,
                &mut level,
                &mut scene,
                &mut en,
                &mut fx,
                &mut look,
                &mut flashlight,
                &mut loaded,
            );
            reset_player(&level, &mut player);
            m.restore = None;
            let from = if req == Request::Continue { m.continue_from.take() } else { None };
            if from.is_none() {
                // Partida nova substitui o jogo salvo deste perfil.
                progress.clear_checkpoint();
            }
            start_match(&mut m, &mut stats, &mut banner, &mut ready, &level, &mut health, &mut arsenal, &cfg, 0);
            if let Some(c) = from {
                resume_from(&c, &mut m, &mut stats, &mut banner, &mut health, &mut arsenal, &mut player);
            }
            fov.0 = pace().fov + crate::settings::get().fov_offset;
            flow.go(Screen::Playing);
        }
        Request::Resume => {
            flow.go(Screen::Playing);
            arsenal.hold_fire = true;
        }
        // O sistema de saves já gravou e trocou o pedido por ToMenu.
        Request::SaveQuit => {}
        Request::ToMenu => {
            en.clear(&mut commands);
            fx.clear();
            reset_player(&level, &mut player);
            m.phase = Phase::Playing;
            m.prompt = None;
            banner.timer = 0.0;
            health.damage_level = 0.0;
            flow.go(Screen::Menu);
        }
        Request::Quit => {
            exit.write(AppExit::Success);
        }
    }
}

/// Põe a partida recém-começada no ponto do jogo salvo.
fn resume_from(
    c: &crate::progress::Checkpoint,
    m: &mut MatchState,
    stats: &mut MatchStats,
    banner: &mut Banner,
    health: &mut Health,
    arsenal: &mut Arsenal,
    player: &mut (Mut<Player>, Mut<Transform>),
) {
    m.restore = Some(ObjectiveSave(c.objective.clone()));
    if c.waves_done > 0 {
        m.waves.resume_after(c.waves_done);
        stats.waves_cleared = c.waves_done;
    }
    health.health = c.health.clamp(1.0, health.max);
    health.taken = c.stats.damage_taken;
    stats.kills = c.stats.kills;
    m.wave_start_kills = c.stats.kills;
    stats.shots_fired = c.stats.shots_fired;
    stats.shots_hit = c.stats.shots_hit;
    stats.time = c.stats.time_seconds;
    arsenal.restore(c.weapon, &c.ammo);
    arsenal.hold_fire = true;
    let (pl, tf) = player;
    let p = Vec3::from_array(c.pos);
    if p.is_finite() {
        tf.translation = p;
    }
    pl.yaw = c.yaw;
    pl.pitch = 0.0;
    tf.rotation = Quat::from_rotation_y(c.yaw);
    let s = t();
    let sub = if c.waves_done > 0 { fill(s.wave, c.waves_done + 1, "") } else { String::new() };
    banner.show(s.game_loaded.to_string(), sub, 2.5);
}

/// Grava o jogo quando um passo foi cumprido e em "Salvar e sair".
#[allow(clippy::too_many_arguments)]
pub fn autosave(
    mut requests: ResMut<Requests>,
    mut m: ResMut<MatchState>,
    flow: Res<Flow>,
    cfg: Res<MatchConfig>,
    stats: Res<MatchStats>,
    health: Res<Health>,
    arsenal: Res<Arsenal>,
    player: Single<(&Transform, &Player)>,
    mut progress: ResMut<crate::progress::Progress>,
) {
    let quit = requests.0 == Some(Request::SaveQuit);
    if !m.want_checkpoint && !quit {
        return;
    }
    m.want_checkpoint = false;
    let live = matches!(flow.screen, Screen::Playing | Screen::Paused) && m.phase == Phase::Playing && health.health > 0.0 && !matches!(m.obj, Obj::Pending);
    if live {
        let (tf, pl) = *player;
        let waves_done = m.waves_done();
        let kills = checkpoint_kills(stats.kills, m.wave_start_kills, waves_done < m.waves.round);
        let ammo = arsenal.weapons.iter().map(|w| crate::progress::WeaponSave { ammo: w.ammo, reserve: w.reserve.floor() }).collect();
        progress.save_checkpoint(crate::progress::Checkpoint {
            level: crate::progress::LEVEL_IDS[cfg.level].to_string(),
            difficulty: crate::progress::DIFF_IDS[cfg.difficulty as usize].to_string(),
            pace: if cfg.pace == PaceId::Rapido { "rapido" } else { "padrao" }.to_string(),
            waves_done,
            health: health.health,
            pos: tf.translation.to_array(),
            yaw: pl.yaw,
            weapon: arsenal.selected(),
            ammo,
            stats: crate::progress::StatsSave {
                kills,
                shots_fired: stats.shots_fired,
                shots_hit: stats.shots_hit,
                damage_taken: health.taken,
                time_seconds: stats.time,
            },
            objective: m.objective_save().0,
            saved_at: crate::progress::now(),
        });
    }
    if quit {
        requests.0 = Some(Request::ToMenu);
    }
}

/// Abates que vão para o jogo salvo: com a onda em andamento, ela recomeça ao
/// continuar, então vale o número do começo dela.
fn checkpoint_kills(now: u32, wave_start: u32, wave_restarts: bool) -> u32 {
    if wave_restarts { wave_start } else { now }
}

/// Grupo de inimigos num ponto da fase a 12 m ou mais do jogador.
#[allow(clippy::too_many_arguments)]
fn spawn_far(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    en: &mut Enemies,
    fx: &mut Effects,
    points: &[Vec3],
    feet: Vec3,
    rng: &mut Rng,
    kind: EnemyKind,
    size: u32,
    hp: f32,
    index: usize,
) -> Vec<u64> {
    let far: Vec<Vec3> = points.iter().copied().filter(|p| p.distance(feet) >= MIN_SPAWN_DISTANCE).collect();
    let point = if far.is_empty() {
        points.iter().copied().max_by(|a, b| a.distance(feet).total_cmp(&b.distance(feet))).unwrap_or(Vec3::new(0.0, 2.5, 0.0))
    } else {
        far[(index * 7 + (rng.next() * far.len() as f32) as usize) % far.len()]
    };
    fx.impact_flash(point, role::WARNING, 0.5);
    crate::audio::play_at(Sfx::Spawn, point);
    en.spawn_group(commands, meshes, mats, kind, point, size, hp)
}

/// Ondas, objetivos, chão que machuca, estações de vida, vitória e derrota.
#[allow(clippy::too_many_arguments)]
pub fn match_update(
    mut commands: Commands,
    time: Res<Time>,
    mut level: ResMut<Level>,
    mut m: ResMut<MatchState>,
    mut stats: ResMut<MatchStats>,
    mut banner: ResMut<Banner>,
    mut marker: ResMut<HitMarker>,
    mut ready: ResMut<StationsReady>,
    mut en: ResMut<Enemies>,
    mut fx: ResMut<Effects>,
    mut health: ResMut<Health>,
    mut arsenal: ResMut<Arsenal>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut mats: ResMut<Assets<WorldMaterial>>,
    player: Single<&Transform, With<Player>>,
    (cfg, mut progress, keys, pads, mut scene, roots, mut tfs): (
        Res<MatchConfig>,
        ResMut<crate::progress::Progress>,
        Res<ButtonInput<KeyCode>>,
        Query<&Gamepad>,
        ResMut<SceneLighting>,
        Query<Entity, With<levels::LevelRoot>>,
        Query<&mut Transform, (Without<Player>, With<MugMark>)>,
    ),
) {
    let dt = time.delta_secs().min(crate::config::player::MAX_DELTA);
    banner.timer = (banner.timer - dt).max(0.0);
    marker.timer = (marker.timer - dt).max(0.0);
    if m.phase != Phase::Playing {
        m.ended_for += dt;
        m.prompt = None;
        health.damage_level = (health.damage_level - dt * 1.5).max(0.0);
        return;
    }
    stats.time += dt;
    let feet = player.translation - Vec3::Y * crate::config::player::EYE_HEIGHT;
    let m = &mut *m;
    let s = t();
    let d = difficulty(cfg.difficulty);
    let def = levels::def(m.level);
    let mut won = false;
    // Avisos de objetivo tocam o som de objetivo.
    let mut objective_banner = |banner: &mut Banner, main: &str, sub: String, secs: f32| {
        banner.show(main.to_string(), sub, secs);
        crate::audio::play(Sfx::Objective);
    };

    // Mercado: o elevador chegou (traz o Carregador).
    let mut arrive = false;
    // Objetivo: nasce no primeiro quadro (colmeias, chefe, marcas do mapa).
    if matches!(m.obj, Obj::Pending) {
        // Caneca escondida, se ainda não foi achada neste perfil.
        if let (Some(at), Some(root)) = (def.mug, roots.iter().next())
            && !progress.has_mug(&def.id)
        {
            m.mug = Some((spawn_mug(&mut commands, &mut meshes, &mut mats, &scene, root, at), at));
        }
        let restore = m.restore.take().map(|r| r.0).unwrap_or_default();
        m.obj = match def.objective {
            ObjectiveDef::Waves => Obj::Waves,
            ObjectiveDef::Hives { count, spawn_every, .. } => {
                let before: Vec<usize> = restore.iter().map(|v| *v as usize).collect();
                let slots = level
                    .extras
                    .hive_spots
                    .iter()
                    .take(count)
                    .enumerate()
                    .filter(|(i, _)| !before.contains(i))
                    .map(|(i, p)| {
                        let id = en.spawn_group(&mut commands, &mut meshes, &mut mats, Hive, *p, 1, d.enemy_hp)[0];
                        // Primeiro bando sai escalonado, para as 3 não soltarem juntas.
                        HiveSlot { spot: i, id, timer: spawn_every * (0.5 + i as f32 * 0.35), wasps: vec![] }
                    })
                    .collect();
                Obj::Hives { slots, destroyed: before.len(), count }
            }
            ObjectiveDef::Valves { .. } => {
                let n = level.extras.valve_spots.len();
                let opened: Vec<bool> = (0..n).map(|i| restore.get(i).is_some_and(|v| *v > 0.5)).collect();
                for (i, o) in opened.iter().enumerate() {
                    level.extras.set_valve(i, if *o { 2 } else { 0 });
                }
                Obj::Valves { opened, progress: vec![0.0; n], near: None }
            }
            ObjectiveDef::Cores | ObjectiveDef::Keycard => {
                let n = level.extras.core_spots.len();
                let taken: Vec<bool> = (0..n).map(|i| restore.get(i).is_some_and(|v| *v > 0.5)).collect();
                for (i, tk) in taken.iter().enumerate() {
                    if *tk {
                        levels::hide_core(&mut commands, &level, i);
                        level.extras.take_core(i, &mut scene);
                    }
                }
                let returning = n > 0 && taken.iter().all(|x| *x);
                level.extras.exit_state = if returning { 1 } else { 0 };
                Obj::Cores { taken, returning, card: def.objective == ObjectiveDef::Keycard }
            }
            ObjectiveDef::Boss => {
                let spot = level.extras.boss_spot.unwrap_or(Vec3::new(0.0, 4.2, 0.0));
                let id = en.spawn_group(&mut commands, &mut meshes, &mut mats, Heart, spot, 1, d.enemy_hp)[0];
                let mut stage = 0;
                let mut frac = 1.0;
                if restore.len() >= 2 {
                    stage = (restore[0] as usize).min(2);
                    for st in 1..=stage {
                        level.extras.drop_ring(st, false);
                    }
                    if restore[1] > 0.0
                        && let Some(e) = en.get_mut(id)
                    {
                        e.hp = (e.max_hp * restore[1].min(1.0)).round().max(1.0);
                        frac = e.hp / e.max_hp;
                    }
                }
                objective_banner(&mut banner, s.boss_awake, s.boss_awake_sub.to_string(), 3.0);
                Obj::Boss { id, stage, warn: -1.0, frac }
            }
            ObjectiveDef::Elevator { hold, .. } => {
                let held = restore.first().copied().unwrap_or(0.0).clamp(0.0, hold);
                let saved_hp = restore.get(1).copied().filter(|v| *v > 0.0).map(|v| v.min(1.0)).unwrap_or(1.0);
                level.extras.exit_state = 0;
                if held >= hold {
                    arrive = true;
                } else {
                    objective_banner(&mut banner, s.lift_start, s.lift_start_sub.to_string(), 3.0);
                }
                let calls = ((held / hold) * 3.0).floor() as usize;
                Obj::Elevator { held, on: false, calls, boss: None, stage: 0, sweep_timer: LO::SWEEPERS_EVERY, saved_hp, frac: 1.0 }
            }
        };
    }

    // Ondas: cada grupo nasce num ponto a 12 m ou mais do jogador.
    let enemies = &mut *en;
    let mut spawned: Vec<(EnemyKind, u32, f32, usize)> = vec![];
    let events = m.waves.update(dt, enemies, |kind, size, hp, index| {
        spawned.push((kind, size, hp, index));
        vec![]
    });
    // Os grupos são criados fora do fechamento (precisam de Commands e malhas).
    if let Some(last) = m.waves.active.last_mut()
        && !spawned.is_empty()
        && last.is_empty()
    {
        let (kind, size, hp, index) = spawned[0];
        *last = spawn_far(&mut commands, &mut meshes, &mut mats, enemies, &mut fx, &level.enemy_spawns, feet, &mut m.rng, kind, size, hp, index);
    }
    for e in events {
        match e {
            WaveEvent::Start(n) => {
                m.wave_start_kills = stats.kills;
                wave_start_banner(&mut banner, n, m.total_waves, m.looping);
                crate::audio::play(Sfx::WaveStart);
            }
            WaveEvent::Cleared(n) => {
                stats.waves_cleared = stats.waves_cleared.max(n);
                if m.looping || n < m.total_waves {
                    crate::audio::play(Sfx::WaveClear);
                    let healed = health.heal(m.wave_heal).round() as i32;
                    arsenal.refill(WAVE_AMMO);
                    let sub = if healed > 0 { fill(s.healed_and_ammo, healed, "") } else { s.ammo_restocked.to_string() };
                    banner.show(s.wave_cleared.to_string(), sub, 3.0);
                    m.want_checkpoint = true;
                }
            }
            WaveEvent::AllCleared => {
                if def.objective == ObjectiveDef::Waves {
                    won = true;
                }
            }
        }
    }

    // Reforços pedidos pelo objetivo (perto dos pontos do mapa, longe do jogador).
    let mut near: Vec<(EnemyKind, u32)> = vec![];
    let hurt = health.taken > m.last_taken;
    m.last_taken = health.taken;
    let x = &mut level.extras;
    match &mut m.obj {
        Obj::Hives { slots, destroyed, count } => {
            let ObjectiveDef::Hives { spawn_every, wasps_per_spawn, max_wasps, .. } = def.objective else { unreachable!() };
            // Conta pela vida da colmeia (explosão de rastejador também derruba).
            let dead = *count - slots.iter().filter(|h| enemies.is_alive(h.id)).count();
            while *destroyed < dead {
                *destroyed += 1;
                let left = *count - *destroyed;
                if left > 0 {
                    objective_banner(&mut banner, s.hive_destroyed, fill(s.left, left, ""), 2.5);
                    m.want_checkpoint = true;
                } else {
                    won = true;
                }
            }
            for h in slots.iter_mut() {
                h.wasps.retain(|w| enemies.is_alive(*w));
            }
            let mut alive: usize = slots.iter().map(|h| h.wasps.len()).sum();
            for h in slots.iter_mut() {
                let Some(hive) = enemies.get(h.id).filter(|e| e.alive).map(|e| e.pos) else { continue };
                h.timer -= dt;
                enemies.set_hive_charge(h.id, (1.0 - h.timer / spawn_every).clamp(0.0, 1.0));
                if h.timer > 0.0 {
                    continue;
                }
                h.timer = spawn_every;
                if alive >= max_wasps {
                    continue;
                }
                let n = ((wasps_per_spawn as f32 * d.enemy_count).round() as u32).max(1);
                let band = enemies.spawn_group(&mut commands, &mut meshes, &mut mats, Wasp, hive + Vec3::Y * 3.0, n, d.enemy_hp);
                alive += band.len();
                h.wasps.extend(band);
            }
        }
        Obj::Valves { opened, progress, near: near_valve } => {
            let ObjectiveDef::Valves { hold, radius } = def.objective else { unreachable!() };
            // Levar dano zera a válvula em curso.
            if hurt
                && let Some(i) = *near_valve
                && !opened[i]
                && progress[i] > 0.0
            {
                progress[i] = 0.0;
                objective_banner(&mut banner, s.valves_interrupted, s.valves_interrupted_sub.to_string(), 1.0);
            }
            *near_valve = None;
            for (i, sp) in x.valve_spots.iter().enumerate() {
                if !opened[i] && (feet.x - sp.x).hypot(feet.z - sp.z) < radius && (feet.y - sp.y).abs() < 1.2 {
                    *near_valve = Some(i);
                }
            }
            for i in 0..opened.len() {
                if !opened[i] {
                    x.set_valve(i, if Some(i) == *near_valve && progress[i] > 0.0 { 1 } else { 0 });
                }
            }
            if let Some(i) = *near_valve {
                let held = keys.pressed(KeyCode::KeyE) || pads.iter().any(|p| p.pressed(GamepadButton::West));
                if held {
                    progress[i] += dt / hold;
                    if progress[i] >= 1.0 {
                        opened[i] = true;
                        x.set_valve(i, 2);
                        let left = opened.iter().filter(|o| !**o).count();
                        if left == 0 {
                            won = true;
                        } else {
                            objective_banner(&mut banner, s.valve_opened, fill(s.left, left, ""), 2.5);
                            // Cada válvula aberta chama reforços.
                            near.push((Drone, 2));
                            m.want_checkpoint = true;
                        }
                    }
                } else {
                    progress[i] = (progress[i] - dt * 0.5).max(0.0);
                }
            }
        }
        Obj::Cores { taken, returning, card } => {
            for i in 0..taken.len() {
                let sp = x.core_spots[i];
                if taken[i] || (feet.x - sp.x).hypot(feet.z - sp.z) >= 1.3 {
                    continue;
                }
                taken[i] = true;
                if let Some(e) = x.cores.get(i) {
                    commands.entity(*e).insert(Visibility::Hidden);
                }
                x.take_core(i, &mut scene);
                let left = taken.iter().filter(|t| !**t).count();
                // Pegar um item acorda a fase: reforços.
                if left > 0 {
                    near.push((Crawler, 2));
                    objective_banner(&mut banner, s.core_collected, fill(s.left, left, ""), 2.5);
                } else {
                    *returning = true;
                    x.exit_state = 1;
                    if *card {
                        objective_banner(&mut banner, s.card_found, s.card_sub.to_string(), 3.0);
                        near.push((Crawler, 2));
                        near.push((Sweeper, 2));
                    } else {
                        objective_banner(&mut banner, s.cores_all, s.cores_all_sub.to_string(), 3.0);
                        near.push((Crawler, 2));
                        near.push((Specter, 1));
                    }
                }
                m.want_checkpoint = true;
            }
            if *returning
                && let Some(ex) = x.exit_spot
                && (feet.x - ex.x).hypot(feet.z - ex.z) < 1.6
            {
                won = true;
            }
        }
        Obj::Boss { id, stage, warn, frac } => {
            match enemies.get(*id).filter(|e| e.alive) {
                None => {
                    *frac = 0.0;
                    won = true;
                }
                Some(b) => {
                    *frac = b.hp / b.max_hp;
                    let want = if *frac <= 1.0 / 3.0 {
                        2
                    } else if *frac <= 2.0 / 3.0 {
                        1
                    } else {
                        0
                    };
                    if want > *stage && *warn < 0.0 {
                        *warn = 3.0;
                        x.drop_ring(*stage + 1, true);
                        crate::pad::rumble(0.3, 0.0, 0.4);
                        let sub = if *stage == 0 { s.boss_floor_outer } else { s.boss_floor_inner };
                        objective_banner(&mut banner, s.boss_floor, sub.to_string(), 3.0);
                    }
                    if *warn >= 0.0 {
                        *warn -= dt;
                        if *warn < 0.0 {
                            *stage += 1;
                            x.drop_ring(*stage, false);
                            crate::pad::rumble(1.0, 0.6, 0.6);
                            near.push((Guardian, 1));
                            near.push((Drone, 2));
                            m.want_checkpoint = true;
                        }
                    }
                }
            }
        }
        Obj::Elevator { held, on, calls, boss, stage, sweep_timer, frac, .. } => {
            let ObjectiveDef::Elevator { hold, radius } = def.objective else { unreachable!() };
            if *held < hold {
                let sp = x.elevator_spot.unwrap_or(Vec3::new(0.0, 0.0, -14.0));
                *on = (feet.x - sp.x).hypot(feet.z - sp.z) < radius && feet.y < 1.0;
                x.exit_state = if *on { 1 } else { 0 };
                if *on {
                    *held = (*held + dt).min(hold);
                    let third = ((*held / hold) * 3.0).floor() as usize;
                    if third > *calls && third < 3 {
                        *calls = third;
                        near.push((Crawler, 2));
                        m.want_checkpoint = true;
                    }
                    if *held >= hold {
                        arrive = true;
                    }
                }
            } else if let Some(id) = *boss {
                match enemies.get(id).filter(|e| e.alive) {
                    None => {
                        *frac = 0.0;
                        won = true;
                    }
                    Some(b) => {
                        *frac = b.hp / b.max_hp;
                        let st = b.stage();
                        if st > *stage {
                            *stage = st;
                            near.push((Drone, 2));
                            m.want_checkpoint = true;
                        }
                        if *stage >= 2 {
                            *sweep_timer -= dt;
                            if *sweep_timer <= 0.0 {
                                *sweep_timer = LO::SWEEPERS_EVERY;
                                near.push((Sweeper, 2));
                            }
                        }
                    }
                }
            }
        }
        Obj::Waves | Obj::Pending => {}
    }
    if arrive {
        let spot = level.extras.boss_spot.unwrap_or(Vec3::new(0.0, 0.0, -9.0));
        level.extras.exit_state = 0;
        let id = enemies.spawn_group(&mut commands, &mut meshes, &mut mats, Loader, spot, 1, d.enemy_hp)[0];
        if let Obj::Elevator { boss, stage, saved_hp, frac, .. } = &mut m.obj
            && let Some(e) = enemies.get_mut(id)
        {
            if *saved_hp < 1.0 {
                e.hp = (e.max_hp * *saved_hp).round().max(1.0);
            }
            *boss = Some(id);
            *stage = e.stage();
            *frac = e.hp / e.max_hp;
        }
        m.boss = true;
        crate::pad::rumble(0.6, 0.4, 0.5);
        objective_banner(&mut banner, s.loader, s.loader_sub.to_string(), 3.0);
        m.want_checkpoint = true;
    }
    for (kind, count) in near {
        for i in 0..count as usize {
            let size = if kind == Wasp { 3 } else { 1 };
            spawn_far(&mut commands, &mut meshes, &mut mats, enemies, &mut fx, &level.enemy_spawns, feet, &mut m.rng, kind, size, d.enemy_hp, i);
        }
    }

    // Caneca: gira em degraus; perto o bastante, é pega.
    m.title_card.1 = (m.title_card.1 - dt).max(0.0);
    if let Some((e, at)) = m.mug {
        if let Ok(mut tf) = tfs.get_mut(e) {
            tf.rotation = Quat::from_rotation_y((stats.time * 4.0).floor() / 4.0 * 0.8);
        }
        let dy = at.y - feet.y;
        if (feet.x - at.x).hypot(feet.z - at.z) < 1.1 && dy > -0.5 && dy < 2.4 {
            commands.entity(e).despawn();
            m.mug = None;
            let ch = &levels::chapters()[def.chapter];
            let ids: Vec<&str> = ch.levels.iter().map(|&i| levels::def(i)).filter(|l| l.mug.is_some()).map(|l| l.id.as_str()).collect();
            let n = progress.add_mug(&def.id, &ids);
            let mut st = crate::settings::get();
            let all = n == ids.len() && !st.weapon_skin_unlocked;
            if all {
                st.weapon_skin_unlocked = true;
                crate::settings::set(st);
            }
            let sub = if all { s.mugs_all.to_string() } else { fill(s.mug_count, n, ids.len()) };
            banner.show(s.mug.to_string(), sub, 2.5);
            crate::audio::play(Sfx::Heal);
        }
    }

    // Chão que machuca (metal líquido, vazio): só com os pés no chão.
    if feet.y <= 0.2 {
        let dps = level.extras.hazard_dps(feet.x, feet.z);
        if dps > 0.0 {
            m.hazard_acc += dps * dt;
            m.hazard_time += dt;
            // Aplicado em pedaços, para o som de dor não tocar a cada quadro.
            if m.hazard_time >= 0.25 {
                health.take(m.hazard_acc);
                m.hazard_acc = 0.0;
                m.hazard_time = 0.0;
            }
        }
    }
    m.last_taken = health.taken;

    // Minimapa: células visitadas.
    if let Some(z) = &level.extras.maze {
        let c = ((feet.x - z.origin.x) / z.cell).floor();
        let r = ((feet.z - z.origin.y) / z.cell).floor();
        if c >= 0.0 && r >= 0.0 && (c as usize) < z.cols && (r as usize) < z.rows {
            let i = r as usize * z.cols + c as usize;
            if let Some(v) = m.visited.get_mut(i) {
                *v = true;
            }
        }
    }

    m.wave = m.waves.round;
    m.remaining = m.waves.remaining(enemies);
    m.in_break = m.waves.break_timer > 0.0;
    // Bipe nos 3 últimos segundos da contagem entre ondas.
    let before = m.break_remaining.ceil() as i32;
    m.break_remaining = m.waves.break_timer;
    let sec = m.break_remaining.ceil() as i32;
    if m.in_break && sec != before && (1..=3).contains(&sec) {
        crate::audio::play(Sfx::Tick);
    }

    // Estações: encostar cura 40 e desliga a estação por 30 s.
    for (i, st) in level.stations.iter().enumerate() {
        if !ready.0[i] {
            m.station_cooldown[i] -= dt;
            if m.station_cooldown[i] <= 0.0 {
                ready.0[i] = true;
            }
            continue;
        }
        if health.health >= health.max {
            continue;
        }
        let dd = Vec2::new(feet.x - st.x, feet.z - st.z);
        if dd.length_squared() > STATION_RADIUS * STATION_RADIUS || (feet.y - st.y).abs() > 1.0 {
            continue;
        }
        let gained = health.heal(STATION_HEAL).round() as i32;
        ready.0[i] = false;
        m.station_cooldown[i] = STATION_COOLDOWN;
        banner.show(fill(s.health_gained, gained, ""), String::new(), 1.5);
        crate::audio::play(Sfx::Heal);
    }

    if won || health.health <= 0.0 {
        health.hits.clear();
    }
    if won {
        m.waves.finished = true;
        m.phase = Phase::Victory;
        m.prompt = None;
        crate::audio::play(Sfx::Victory);
        banner.timer = 0.0;
        // Capítulo jogado arena após arena: na última, o resumo do capítulo inteiro.
        let ch = &levels::chapters()[def.chapter];
        let diff = crate::progress::DIFF_IDS[cfg.difficulty as usize];
        let done = progress.record_arena(&ch.id, def.arena, ch.levels.len() - 1, diff, (stats.time, stats.kills, stats.shots_fired, stats.shots_hit, health.taken));
        if let Some(done) = done {
            let r = &done.run;
            let clock = |t: f32| format!("{}:{:02}", t as u32 / 60, t as u32 % 60);
            let acc = if r.shots_fired > 0 { (r.shots_hit as f32 / r.shots_fired as f32 * 100.0).round() as u32 } else { 0 };
            let ids: Vec<&str> = ch.levels.iter().map(|&i| levels::def(i)).filter(|l| l.mug.is_some()).map(|l| l.id.as_str()).collect();
            let mut rows = vec![
                (s.chapter_row, format!("{} {}", def.chapter + 1, s.chapters[def.chapter.min(s.chapters.len() - 1)])),
                (s.difficulty, {
                    let dn = s.difficulties[cfg.difficulty as usize].0;
                    if cfg.pace == PaceId::Padrao { dn.to_string() } else { format!("{dn} + {}", s.paces[cfg.pace as usize].0) }
                }),
                (s.chapter_time, clock(r.time)),
                (s.best, if done.record { fill(s.new_best, clock(done.best), "") } else { clock(done.best) }),
                (s.kills, r.kills.to_string()),
                (s.accuracy, format!("{}% ({}/{})", acc, r.shots_hit, r.shots_fired)),
            ];
            if !ids.is_empty() {
                rows.push((s.mugs, format!("{} / {}", progress.mug_count(&ids), ids.len())));
            }
            m.chapter_rows = Some(rows);
        }
        if def.arena == ch.levels.len() - 1 && def.chapter == 0 {
            m.outro = Some(def.chapter);
        }
        if !test_start() {
            m.nightmare_just_unlocked = progress.record_clear(crate::progress::LEVEL_IDS[cfg.level], crate::progress::DIFF_IDS[cfg.difficulty as usize]);
        }
    } else if health.health <= 0.0 {
        m.phase = Phase::Defeat;
        m.prompt = None;
        crate::audio::play(Sfx::Defeat);
        banner.timer = 0.0;
    }
    describe(m, &stats);
}

/// Marca da caneca escondida (para girar).
#[derive(Component)]
pub struct MugMark;

/// Caneca coral do posto de guarda da abertura, presa ao mapa.
fn spawn_mug(commands: &mut Commands, meshes: &mut Assets<Mesh>, mats: &mut Assets<WorldMaterial>, scene: &SceneLighting, root: Entity, at: Vec3) -> Entity {
    use crate::materials::{self, Kind};
    let coral = mats.add(materials::make(scene, Kind::Toon, crate::palette::CORAL, Some((crate::palette::CORAL, 0.25)), None));
    let dark = mats.add(materials::make(scene, Kind::Toon, crate::palette::VINHO, None, None));
    let e = commands.spawn((MugMark, Transform::from_translation(at), Visibility::default())).id();
    commands.entity(root).add_child(e);
    let parts = [
        (meshes.add(crate::meshes::cylinder(0.13, 0.12, 0.28, 10)), coral.clone(), Transform::from_xyz(0.0, 0.14, 0.0)),
        (meshes.add(crate::meshes::cylinder(0.11, 0.11, 0.02, 10)), dark, Transform::from_xyz(0.0, 0.28, 0.0)),
        (meshes.add(crate::meshes::torus(0.075, 0.025, 4, 10)), coral, Transform::from_xyz(0.15, 0.14, 0.0)),
    ];
    for (mesh, mat, tf) in parts {
        let c = commands.spawn((Mesh3d(mesh), MeshMaterial3d(mat), tf)).id();
        commands.entity(e).add_child(c);
    }
    e
}

/// Textos da HUD e da tela de resultado para o objetivo atual.
fn describe(m: &mut MatchState, stats: &MatchStats) {
    let s = t();
    let victory = m.phase == Phase::Victory;
    let pair = |a: usize, b: usize| format!("{a} / {b}");
    let count = |v: &[bool]| v.iter().filter(|x| **x).count();
    m.prompt = None;
    let (text, title, goal) = match &m.obj {
        Obj::Hives { destroyed, count: n, .. } => (fill(s.hives_of, destroyed, n), s.garden_cleared, (s.hives_destroyed, pair(*destroyed, *n))),
        Obj::Valves { opened, progress, near } => {
            if m.phase == Phase::Playing
                && let Some(i) = near
            {
                m.prompt = Some((s.valve_prompt.to_string(), progress[*i]));
            }
            (fill(s.valves_hud, count(opened), opened.len()), s.valves_victory, (s.valves_row, pair(count(opened), opened.len())))
        }
        Obj::Cores { taken, returning, card: true } => {
            let text = if *returning { s.card_return } else { s.card_hud };
            (text.to_string(), s.card_victory, (s.card_row, pair(count(taken), taken.len())))
        }
        Obj::Cores { taken, returning, .. } => {
            let text = if *returning { s.cores_return.to_string() } else { fill(s.cores_hud, count(taken), taken.len()) };
            (text, s.cores_victory, (s.cores_row, pair(count(taken), taken.len())))
        }
        Obj::Elevator { held, on, boss, frac, .. } => {
            let hold = match levels::def(m.level).objective {
                ObjectiveDef::Elevator { hold, .. } => hold,
                _ => 180.0,
            };
            if boss.is_none() {
                let left = (hold - held).ceil().max(0.0) as i32;
                let clock = format!("{}:{:02}", left / 60, left % 60);
                let text = fill(if *on { s.lift_hud } else { s.lift_away }, &clock, "");
                (text, s.lift_victory, (s.lift_row, clock))
            } else {
                let pct = (frac * 100.0).ceil() as i32;
                let v = if *frac > 0.0 { fill(s.boss_hp, pct, "") } else { s.boss_destroyed.to_string() };
                (fill(s.loader_hud, pct, ""), s.lift_victory, (s.loader_row, v))
            }
        }
        Obj::Boss { frac, .. } => {
            let pct = (frac * 100.0).ceil() as i32;
            let v = if *frac > 0.0 { fill(s.boss_hp, pct, "") } else { s.boss_destroyed.to_string() };
            (fill(s.boss_hud, pct, ""), s.boss_victory, (s.boss_row, v))
        }
        _ => (
            fill(s.wave_of, m.wave.max(1), m.total_waves),
            s.station_defended,
            (s.waves_cleared, pair(stats.waves_cleared as usize, m.total_waves as usize)),
        ),
    };
    m.objective_text = text;
    m.detail_text = if m.in_break {
        String::new()
    } else if matches!(m.obj, Obj::Waves | Obj::Pending) {
        fill(s.enemies_left, m.remaining, "")
    } else {
        fill(s.wave_enemies, m.wave.max(1), m.remaining)
    };
    m.result_title = if victory { title } else { s.you_fell };
    m.result_goal = goal;
}

/// Música: calma no menu e entre ondas, combate nas ondas, final na última
/// onda ou no chefe; abaixa na pausa e para no resultado e na abertura.
pub fn music_update(flow: Res<Flow>, m: Res<MatchState>, cfg: Res<MatchConfig>) {
    let theme = match flow.screen {
        Screen::Menu => Some(levels::music_theme(cfg.level, false)),
        Screen::Playing | Screen::Paused if m.phase == Phase::Playing => Some(levels::music_theme(cfg.level, m.boss)),
        _ => None,
    };
    let intensity = if flow.screen != Screen::Menu && !m.in_break && m.wave > 0 {
        if m.boss || (!m.looping && m.wave >= m.total_waves) { Intensity::Final } else { Intensity::Combate }
    } else {
        Intensity::Calma
    };
    crate::audio::music(MusicState { theme, intensity, ducked: flow.screen == Screen::Paused });
    let in_match = matches!(flow.screen, Screen::Playing | Screen::Paused) && m.phase == Phase::Playing;
    crate::audio::ambience(if in_match { levels::ambience(cfg.level) } else { None }, flow.screen == Screen::Paused);
}

/// Testes: `NIGHT_SHIFT_SHOWCASE=1` põe um de cada inimigo na frente do jogador
/// (sem ondas, vida alta) e `NIGHT_SHIFT_RESULT=victory|defeat` abre o resultado.
#[allow(clippy::too_many_arguments)]
pub fn test_hooks(
    mut commands: Commands,
    mut frame: Local<u32>,
    mut m: ResMut<MatchState>,
    mut en: ResMut<Enemies>,
    mut health: ResMut<Health>,
    mut stats: ResMut<MatchStats>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut mats: ResMut<Assets<WorldMaterial>>,
    (progress, mut cfg, mut requests, flow): (Res<crate::progress::Progress>, ResMut<MatchConfig>, ResMut<Requests>, Res<Flow>),
) {
    *frame += 1;
    // Testes: NIGHT_SHIFT_CONTINUE carrega o jogo salvo; NIGHT_SHIFT_SAVEQUIT=n salva e sai no quadro n.
    if *frame == 2 && std::env::var("NIGHT_SHIFT_CONTINUE").is_ok()
        && let Some(c) = progress.checkpoint().cloned()
    {
        cfg.level = crate::progress::LEVEL_IDS.iter().position(|x| *x == c.level).unwrap_or(0);
        cfg.difficulty = [DifficultyId::Facil, DifficultyId::Normal, DifficultyId::Dificil, DifficultyId::Pesadelo]
            [crate::progress::DIFF_IDS.iter().position(|x| *x == c.difficulty).unwrap_or(1)];
        cfg.pace = if c.pace == "rapido" { PaceId::Rapido } else { PaceId::Padrao };
        m.continue_from = Some(c);
        requests.0 = Some(Request::Continue);
    }
    if std::env::var("NIGHT_SHIFT_SAVEQUIT").ok().and_then(|v| v.parse::<u32>().ok()) == Some(*frame) && flow.screen == Screen::Playing {
        requests.0 = Some(Request::SaveQuit);
    }
    let showcase = std::env::var("NIGHT_SHIFT_SHOWCASE").is_ok();
    if showcase {
        health.health = health.max;
    }
    if *frame == 50 && showcase {
        en.debug_dump();
    }
    if *frame != 2 {
        return;
    }
    if showcase {
        m.waves = Waves::default();
        let kinds = [Drone, Crawler, Sweeper, Wasp, Sentinel, Guardian, Specter, Prism];
        for (i, k) in kinds.into_iter().enumerate() {
            let x = -7.5 + i as f32 * 2.5;
            let n = if k == Wasp { 3 } else { 1 };
            en.spawn_group(&mut commands, &mut meshes, &mut mats, k, Vec3::new(x * 0.6, 2.2, std::env::var("NIGHT_SHIFT_SHOWCASE_Z").ok().and_then(|v| v.parse().ok()).unwrap_or(9.0)), n, 50.0);
        }
    }
    match std::env::var("NIGHT_SHIFT_RESULT").as_deref() {
        Ok("victory") => {
            m.phase = Phase::Victory;
            *stats = MatchStats { shots_fired: 412, shots_hit: 233, kills: 52, waves_cleared: 5, time: 431.0 };
            health.taken = 187.0;
            describe(&mut m, &stats);
        }
        Ok("defeat") => {
            m.phase = Phase::Defeat;
            *stats = MatchStats { shots_fired: 120, shots_hit: 61, kills: 14, waves_cleared: 2, time: 158.0 };
            health.taken = 100.0;
            describe(&mut m, &stats);
        }
        _ => {}
    }
}

#[cfg(test)]
mod checkpoint_tests {
    use super::checkpoint_kills;

    #[test]
    fn abates_da_onda_que_recomeca_nao_contam_duas_vezes() {
        assert_eq!(checkpoint_kills(14, 10, true), 10);
        assert_eq!(checkpoint_kills(14, 10, false), 14);
    }
}
