//! A partida (porta de `Match.ts`, `WaveManager.ts` e `waveConfig.ts`):
//! ondas, pausa entre elas com cura e munição, estações de vida, vitória e
//! derrota, com a dificuldade e o ritmo escolhidos no menu. Os pedidos do menu
//! (começar, recomeçar, voltar ao menu, sair) chegam por `Requests`.

use bevy::prelude::*;

use crate::arena::Level;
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

struct WaveDef {
    enemies: &'static [(EnemyKind, u32)],
    hp: f32,
    max_alive: usize,
    interval: f32,
}

use EnemyKind::*;

/// As 5 ondas da Vigília, na ordem dos tipos da web.
const WAVES: [WaveDef; 5] = [
    WaveDef { enemies: &[(Drone, 4)], hp: 1.0, max_alive: 3, interval: 1.6 },
    WaveDef { enemies: &[(Drone, 4), (Crawler, 4)], hp: 1.0, max_alive: 5, interval: 1.4 },
    WaveDef { enemies: &[(Drone, 4), (Crawler, 3), (Wasp, 10), (Prism, 1)], hp: 1.2, max_alive: 6, interval: 1.2 },
    WaveDef { enemies: &[(Drone, 4), (Crawler, 3), (Wasp, 5), (Sentinel, 1), (Specter, 1)], hp: 1.4, max_alive: 7, interval: 1.0 },
    WaveDef {
        enemies: &[(Drone, 5), (Crawler, 4), (Wasp, 10), (Sentinel, 1), (Guardian, 1), (Specter, 2), (Prism, 2)],
        hp: 1.5,
        max_alive: 8,
        interval: 0.9,
    },
];

use crate::combat_config::wasp::BAND as WASP_BAND;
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
/// A dificuldade muda só a quantidade de drones, rastejadores e vespas.
fn build_queue(def: &WaveDef, count_mult: f32) -> Vec<SpawnUnit> {
    let lists: Vec<Vec<SpawnUnit>> = def
        .enemies
        .iter()
        .map(|&(kind, n)| {
            let n = if matches!(kind, Drone | Crawler | Wasp) { ((n as f32 * count_mult).round() as u32).max(1) } else { n };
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
        self.queue = build_queue(&WAVES[index], self.count_mult);
        self.spawned = 0;
        self.spawn_timer = 0.5;
        self.active.clear();
        events.push(WaveEvent::Start(self.round));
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
                self.begin((index + 1).min(WAVES.len() - 1), &mut events);
            }
            return events;
        }
        self.active.retain(|g| g.iter().any(|id| en.is_alive(*id)));
        let def = &WAVES[index];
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
            if index + 1 >= WAVES.len() {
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
            total_waves: WAVES.len() as u32,
            remaining: 0,
            in_break: false,
            break_remaining: 0.0,
            wave_heal: 25.0,
            nightmare_just_unlocked: false,
        }
    }
}

/// Fases que já existem nesta versão (as outras aparecem bloqueadas).
pub const LEVEL_BUILT: [bool; 5] = [true, false, false, false, false];

/// O que foi escolhido no menu.
#[derive(Resource, Clone, Copy)]
pub struct MatchConfig {
    pub level: usize,
    pub difficulty: DifficultyId,
    pub pace: PaceId,
}

impl Default for MatchConfig {
    fn default() -> Self {
        Self { level: 0, difficulty: DifficultyId::Normal, pace: PaceId::Padrao }
    }
}

/// Pedidos do menu, da pausa e da tela de resultado.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Request {
    /// Começa a partida configurada (passando pela abertura na Vigília).
    Play,
    /// Começa já (fim da abertura, recomeçar, jogar novamente).
    Start,
    /// Sai da pausa.
    Resume,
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
    m.phase = Phase::Playing;
    m.ended_for = 0.0;
    m.nightmare_just_unlocked = false;
    m.wave_heal = d.wave_heal;
    *stats = MatchStats::default();
    *health = Health { mult: d.damage_taken, ..default() };
    arsenal.reset();
    arsenal.hold_fire = true;
    ready.0 = vec![true; level.stations.len()];
    m.station_cooldown = vec![0.0; level.stations.len()];
    m.waves = Waves {
        hp_mult: d.enemy_hp,
        count_mult: d.enemy_count,
        interval_mult: p.spawn_interval_mult,
        break_seconds: d.break_seconds * p.break_mult,
        ..default()
    };
    let mut ev = vec![];
    let first = first_wave.min(WAVES.len() - 1);
    m.waves.round = first as u32;
    stats.waves_cleared = first as u32;
    m.waves.begin(first, &mut ev);
    for e in ev {
        if let WaveEvent::Start(n) = e {
            wave_start_banner(banner, n);
        }
    }
}

fn wave_start_banner(banner: &mut Banner, n: u32) {
    let s = t();
    let sub = if n as usize == WAVES.len() { s.last_wave.to_string() } else { String::new() };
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

/// Atende o pedido da vez: começar, voltar ao menu ou sair.
#[allow(clippy::too_many_arguments)]
pub fn handle_requests(
    mut commands: Commands,
    mut requests: ResMut<Requests>,
    mut flow: ResMut<Flow>,
    cfg: Res<MatchConfig>,
    level: Res<Level>,
    mut m: ResMut<MatchState>,
    mut stats: ResMut<MatchStats>,
    mut banner: ResMut<Banner>,
    mut ready: ResMut<StationsReady>,
    mut en: ResMut<Enemies>,
    mut fx: ResMut<Effects>,
    mut health: ResMut<Health>,
    mut arsenal: ResMut<Arsenal>,
    mut player: Single<(&mut Player, &mut Transform)>,
    (mut exit, mut fov): (MessageWriter<AppExit>, ResMut<crate::pixel::Fov>),
) {
    let Some(req) = requests.0.take() else { return };
    let mut reset_world = |en: &mut Enemies, fx: &mut Effects, player: &mut (Mut<Player>, Mut<Transform>)| {
        en.clear(&mut commands);
        fx.clear();
        let (pl, tf) = player;
        tf.translation = level.spawn_point;
        tf.rotation = Quat::from_rotation_y(level.spawn_yaw);
        pl.velocity = Vec3::ZERO;
        pl.yaw = level.spawn_yaw;
        pl.pitch = 0.0;
    };
    match req {
        Request::Play if cfg.level == 0 => flow.go(Screen::Cutscene),
        Request::Play | Request::Start => {
            reset_world(&mut en, &mut fx, &mut player);
            start_match(&mut m, &mut stats, &mut banner, &mut ready, &level, &mut health, &mut arsenal, &cfg, 0);
            fov.0 = pace().fov;
            flow.go(Screen::Playing);
        }
        Request::Resume => {
            flow.go(Screen::Playing);
            arsenal.hold_fire = true;
        }
        Request::ToMenu => {
            reset_world(&mut en, &mut fx, &mut player);
            m.phase = Phase::Playing;
            banner.timer = 0.0;
            health.damage_level = 0.0;
            flow.go(Screen::Menu);
        }
        Request::Quit => {
            exit.write(AppExit::Success);
        }
    }
}

/// Ondas, estações de vida, vitória e derrota.
#[allow(clippy::too_many_arguments)]
pub fn match_update(
    mut commands: Commands,
    time: Res<Time>,
    level: Res<Level>,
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
    (cfg, mut progress): (Res<MatchConfig>, ResMut<crate::progress::Progress>),
) {
    let dt = time.delta_secs().min(crate::config::player::MAX_DELTA);
    banner.timer = (banner.timer - dt).max(0.0);
    marker.timer = (marker.timer - dt).max(0.0);
    if m.phase != Phase::Playing {
        m.ended_for += dt;
        health.damage_level = (health.damage_level - dt * 1.5).max(0.0);
        return;
    }
    stats.time += dt;
    let feet = player.translation - Vec3::Y * crate::config::player::EYE_HEIGHT;
    let m = &mut *m;

    // Ondas: cada grupo nasce num ponto a 12 m ou mais do jogador.
    let points = &level.enemy_spawns;
    let rng = &mut m.rng;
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
        let far: Vec<Vec3> = points.iter().copied().filter(|p| p.distance(feet) >= MIN_SPAWN_DISTANCE).collect();
        let point = if far.is_empty() {
            points.iter().copied().max_by(|a, b| a.distance(feet).total_cmp(&b.distance(feet))).unwrap_or(Vec3::new(0.0, 2.5, 0.0))
        } else {
            far[(index * 7 + (rng.next() * far.len() as f32) as usize) % far.len()]
        };
        *last = enemies.spawn_group(&mut commands, &mut meshes, &mut mats, kind, point, size, hp);
        fx.impact_flash(point, role::WARNING, 0.5);
        crate::audio::play_at(Sfx::Spawn, point);
    }
    let s = t();
    for e in events {
        match e {
            WaveEvent::Start(n) => {
                wave_start_banner(&mut banner, n);
                crate::audio::play(Sfx::WaveStart);
            }
            WaveEvent::Cleared(n) => {
                stats.waves_cleared = stats.waves_cleared.max(n);
                if (n as usize) < WAVES.len() {
                    crate::audio::play(Sfx::WaveClear);
                    let healed = health.heal(m.wave_heal).round() as i32;
                    arsenal.refill(WAVE_AMMO);
                    let sub = if healed > 0 { fill(s.healed_and_ammo, healed, "") } else { s.ammo_restocked.to_string() };
                    banner.show(s.wave_cleared.to_string(), sub, 3.0);
                }
            }
            WaveEvent::AllCleared => {
                m.phase = Phase::Victory;
                crate::audio::play(Sfx::Victory);
                banner.timer = 0.0;
                if !test_start() {
                    m.nightmare_just_unlocked = progress.record_clear(crate::progress::LEVEL_IDS[cfg.level], crate::progress::DIFF_IDS[cfg.difficulty as usize]);
                }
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
        let d = Vec2::new(feet.x - st.x, feet.z - st.z);
        if d.length_squared() > STATION_RADIUS * STATION_RADIUS || (feet.y - st.y).abs() > 1.0 {
            continue;
        }
        let gained = health.heal(STATION_HEAL).round() as i32;
        ready.0[i] = false;
        m.station_cooldown[i] = STATION_COOLDOWN;
        banner.show(fill(s.health_gained, gained, ""), String::new(), 1.5);
        crate::audio::play(Sfx::Heal);
    }

    if health.health <= 0.0 && m.phase == Phase::Playing {
        m.phase = Phase::Defeat;
        crate::audio::play(Sfx::Defeat);
        banner.timer = 0.0;
    }
}

/// Música: calma no menu e entre ondas, combate nas ondas, final na última
/// onda; abaixa na pausa e para no resultado e na abertura.
pub fn music_update(flow: Res<Flow>, m: Res<MatchState>, cfg: Res<MatchConfig>) {
    let theme = match flow.screen {
        Screen::Menu => Some(cfg.level),
        Screen::Playing | Screen::Paused if m.phase == Phase::Playing => Some(cfg.level),
        _ => None,
    };
    let intensity = if flow.screen != Screen::Menu && !m.in_break && m.wave > 0 {
        if m.wave >= m.total_waves { Intensity::Final } else { Intensity::Combate }
    } else {
        Intensity::Calma
    };
    crate::audio::music(MusicState { theme, intensity, ducked: flow.screen == Screen::Paused });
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
) {
    *frame += 1;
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
        let kinds = [Drone, Crawler, Wasp, Sentinel, Guardian, Specter, Prism];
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
        }
        Ok("defeat") => {
            m.phase = Phase::Defeat;
            *stats = MatchStats { shots_fired: 120, shots_hit: 61, kills: 14, waves_cleared: 2, time: 158.0 };
            health.taken = 100.0;
        }
        _ => {}
    }
}
