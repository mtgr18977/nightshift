//! Capítulos e arenas (porta de `src/game/levels/levels.ts`). Os dados de cada
//! arena (neblina, ondas, objetivo, lanterna, mini-mapa) e a ordem dos
//! capítulos vêm de `data/` na raiz do repositório, os mesmos arquivos que a
//! versão web lê; ficam embutidos no executável na compilação. O desenho dos
//! mapas e as paletas continuam aqui. Também faz a troca de fase (some com o
//! mapa anterior, monta o novo e reacende os materiais com a luz da fase).

use std::sync::LazyLock;

use bevy::prelude::*;
use serde::Deserialize;

use crate::arena::{self, Level};
use crate::enemies::{Enemies, EnemyKind};
use crate::effects::Effects;
use crate::materials::{self, Flashlight, SceneLighting, WorldMaterial};
use crate::palette::{self as pal, role};
use crate::pixel::Look;

use EnemyKind::*;

// ---------------------------------------------------------------------------
// Ondas

pub struct WaveDef {
    pub enemies: Vec<(EnemyKind, u32)>,
    pub hp: f32,
    pub max_alive: usize,
    pub interval: f32,
}

// ---------------------------------------------------------------------------
// Fases

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum ObjectiveDef {
    Waves,
    Hives { count: usize, spawn_every: f32, wasps_per_spawn: u32, max_wasps: usize },
    Valves { hold: f32, radius: f32 },
    Cores,
    Keycard,
    Elevator { hold: f32, radius: f32 },
    Boss,
}

pub struct LevelDef {
    pub id: String,
    /// Qual mapa monta (o desenho fica em `maps/`).
    pub map: String,
    /// Capítulo (0..) e posição da arena dentro dele (0..).
    pub chapter: usize,
    pub arena: usize,
    /// 16 cores; a primeira é a do contorno.
    pub palette: [u32; 16],
    pub fog: (u32, f32, f32),
    pub waves: Vec<WaveDef>,
    /// Ondas recomeçam da última até o objetivo ser cumprido.
    pub loop_waves: bool,
    pub objective: ObjectiveDef,
    pub flashlight: bool,
    pub minimap: bool,
    /// Caneca escondida (pé da caneca).
    pub mug: Option<Vec3>,
}

/// 6 cores fixas em todas as fases (contorno, sombras, texto, dano) + 10 da fase.
const fn with_fixed(c: [u32; 10]) -> [u32; 16] {
    [pal::NOITE, pal::BERINJELA, pal::AMEIXA, pal::LILAS, pal::CREME, pal::CORAL, c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9]]
}

pub mod colors {
    /// Estufa: verdes de mata, framboesa e pêssego das luzes de cultivo.
    pub mod green {
        pub const FOLHA: u32 = 0x1f3a2e;
        pub const MUSGO: u32 = 0x3e6b45;
        pub const SALVIA: u32 = 0x7da37a;
        pub const MENTA: u32 = 0x46c98a;
        pub const BROTO: u32 = 0xb5e08f;
        pub const FRAMBOESA: u32 = 0xe0457b;
        pub const ROSA: u32 = 0xf4a6c8;
        pub const PESSEGO: u32 = 0xf2a37e;
        pub const VIOLETA: u32 = 0x6d4bc4;
        pub const LAVANDA: u32 = 0xb8a6e6;
        pub const ALL: [u32; 10] = [FOLHA, MUSGO, SALVIA, MENTA, BROTO, FRAMBOESA, ROSA, PESSEGO, VIOLETA, LAVANDA];
    }
    /// Fundição: metal quente, ferrugem e carvão; turquesa e lima só nas válvulas.
    pub mod forge {
        pub const LARANJA: u32 = 0xff6b3d;
        pub const PESSEGO: u32 = 0xff9e7a;
        pub const VINHO: u32 = 0x6b2d5c;
        pub const FERRUGEM: u32 = 0xa8452e;
        pub const CARVAO: u32 = 0x2b2228;
        pub const BRASA: u32 = 0xff3d2e;
        pub const MAGENTA: u32 = 0xff3ea5;
        pub const ROSA: u32 = 0xff8fd1;
        pub const TURQUESA: u32 = 0x1fc9b8;
        pub const LIMA: u32 = 0xa6f04a;
        pub const ALL: [u32; 10] = [LARANJA, PESSEGO, VINHO, FERRUGEM, CARVAO, BRASA, MAGENTA, ROSA, TURQUESA, LIMA];
    }
    /// Arquivo: violetas e cinzas frios, LEDs turquesa, menta e rosa.
    pub mod archive {
        pub const VIOLETA: u32 = 0x8b4dff;
        pub const LAVANDA: u32 = 0xc59bff;
        pub const ROSA: u32 = 0xff8fd1;
        pub const MAGENTA: u32 = 0xff3ea5;
        pub const TURQUESA: u32 = 0x1fc9b8;
        pub const MENTA: u32 = 0x2fd67b;
        pub const CINZA: u32 = 0x5e5a78;
        pub const GRAFITE: u32 = 0x2a2838;
        pub const MALVA: u32 = 0x9b6b9e;
        pub const PESSEGO: u32 = 0xff9e7a;
        pub const ALL: [u32; 10] = [VIOLETA, LAVANDA, ROSA, MAGENTA, TURQUESA, MENTA, CINZA, GRAFITE, MALVA, PESSEGO];
    }
    /// Núcleo: quase monocromático, vermelhos e cremes quentes.
    pub mod heart {
        pub const CORAL: u32 = 0xe8344e;
        pub const LARANJA: u32 = 0xff6b3d;
        pub const VINHO: u32 = 0x6b2d5c;
        pub const MAGENTA: u32 = 0xff3ea5;
        pub const ROSA: u32 = 0xff8fd1;
        pub const PESSEGO: u32 = 0xff9e7a;
        pub const CARMIM: u32 = 0xb3203f;
        pub const SANGUE: u32 = 0x6e1028;
        pub const QUENTE: u32 = 0xffd6c2;
        pub const VIOLETA: u32 = 0x8b4dff;
        pub const ALL: [u32; 10] = [CORAL, LARANJA, VINHO, MAGENTA, ROSA, PESSEGO, CARMIM, SANGUE, QUENTE, VIOLETA];
    }
}

impl LevelDef {
    /// "1-2": capítulo e arena, como aparece no menu.
    pub fn code(&self) -> String {
        format!("{}-{}", self.chapter + 1, self.arena + 1)
    }
}

pub struct ChapterDef {
    pub id: String,
    /// Índices em `levels()`, na ordem.
    pub levels: Vec<usize>,
}

struct Campaign {
    chapters: Vec<ChapterDef>,
    levels: Vec<LevelDef>,
}

/// Cada arena de `data/arenas/`. Arena nova: um arquivo lá e uma linha aqui.
const ARENA_FILES: [&str; 9] = [
    include_str!("../../data/arenas/vigilia.json"),
    include_str!("../../data/arenas/refeitorio.json"),
    include_str!("../../data/arenas/dormitorios.json"),
    include_str!("../../data/arenas/coliseu.json"),
    include_str!("../../data/arenas/mercado.json"),
    include_str!("../../data/arenas/estufa.json"),
    include_str!("../../data/arenas/fundicao.json"),
    include_str!("../../data/arenas/arquivo.json"),
    include_str!("../../data/arenas/nucleo.json"),
];
const CHAPTERS_FILE: &str = include_str!("../../data/chapters.json");

#[derive(Deserialize)]
struct ChaptersFile {
    chapters: Vec<ChapterFile>,
}

#[derive(Deserialize)]
struct ChapterFile {
    id: String,
    arenas: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArenaFile {
    id: String,
    map: String,
    fog: FogFile,
    loop_waves: bool,
    objective: ObjectiveFile,
    #[serde(default)]
    flashlight: bool,
    #[serde(default)]
    minimap: bool,
    #[serde(default)]
    mug: Option<[f32; 3]>,
    waves: Vec<WaveFile>,
}

#[derive(Deserialize)]
struct FogFile {
    color: String,
    near: f32,
    far: f32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WaveFile {
    enemies: Vec<(String, u32)>,
    hp: f32,
    max_alive: usize,
    interval: f32,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum ObjectiveFile {
    Waves,
    #[serde(rename_all = "camelCase")]
    Hives { count: usize, spawn_every: f32, wasps_per_spawn: u32, max_wasps: usize },
    Valves { hold: f32, radius: f32 },
    Cores,
    Keycard,
    Elevator { hold: f32, radius: f32 },
    Boss,
}

fn enemy_kind(name: &str) -> EnemyKind {
    match name {
        "drone" => Drone,
        "crawler" => Crawler,
        "sweeper" => Sweeper,
        "wasp" => Wasp,
        "sentinel" => Sentinel,
        "guardian" => Guardian,
        "specter" => Specter,
        "prism" => Prism,
        "loader" => Loader,
        other => panic!("data/arenas: inimigo desconhecido \"{other}\""),
    }
}

/// Paleta de cada mapa: 6 cores fixas + 10 do mapa (a Vigília usa a principal).
fn map_palette(map: &str) -> [u32; 16] {
    match map {
        "estufa" => with_fixed(colors::green::ALL),
        "fundicao" => with_fixed(colors::forge::ALL),
        "arquivo" => with_fixed(colors::archive::ALL),
        "nucleo" => with_fixed(colors::heart::ALL),
        _ => pal::LIST,
    }
}

fn to_level(f: ArenaFile, chapter: usize, arena: usize) -> LevelDef {
    let fog = u32::from_str_radix(f.fog.color.trim_start_matches('#'), 16).unwrap_or(role::FOG);
    LevelDef {
        palette: map_palette(&f.map),
        id: f.id,
        map: f.map,
        chapter,
        arena,
        fog: (fog, f.fog.near, f.fog.far),
        waves: f
            .waves
            .into_iter()
            .map(|w| WaveDef { enemies: w.enemies.iter().map(|(k, n)| (enemy_kind(k), *n)).collect(), hp: w.hp, max_alive: w.max_alive, interval: w.interval })
            .collect(),
        loop_waves: f.loop_waves,
        objective: match f.objective {
            ObjectiveFile::Waves => ObjectiveDef::Waves,
            ObjectiveFile::Hives { count, spawn_every, wasps_per_spawn, max_wasps } => ObjectiveDef::Hives { count, spawn_every, wasps_per_spawn, max_wasps },
            ObjectiveFile::Valves { hold, radius } => ObjectiveDef::Valves { hold, radius },
            ObjectiveFile::Cores => ObjectiveDef::Cores,
            ObjectiveFile::Keycard => ObjectiveDef::Keycard,
            ObjectiveFile::Elevator { hold, radius } => ObjectiveDef::Elevator { hold, radius },
            ObjectiveFile::Boss => ObjectiveDef::Boss,
        },
        flashlight: f.flashlight,
        minimap: f.minimap,
        mug: f.mug.map(Vec3::from_array),
    }
}

static CAMPAIGN: LazyLock<Campaign> = LazyLock::new(|| {
    let mut files: Vec<ArenaFile> =
        ARENA_FILES.iter().map(|text| serde_json::from_str(text).unwrap_or_else(|e| panic!("data/arenas: {e}"))).collect();
    let file: ChaptersFile = serde_json::from_str(CHAPTERS_FILE).unwrap_or_else(|e| panic!("data/chapters.json: {e}"));
    let mut levels = vec![];
    let mut chapters = vec![];
    for (ci, c) in file.chapters.into_iter().enumerate() {
        let mut idx = vec![];
        for (ai, id) in c.arenas.iter().enumerate() {
            let at = files.iter().position(|f| &f.id == id).unwrap_or_else(|| panic!("data/arenas/{id}.json não está em ARENA_FILES"));
            idx.push(levels.len());
            levels.push(to_level(files.remove(at), ci, ai));
        }
        chapters.push(ChapterDef { id: c.id, levels: idx });
    }
    Campaign { chapters, levels }
});

/// A campanha inteira, em ordem: vencer uma arena libera a seguinte.
pub fn levels() -> &'static [LevelDef] {
    &CAMPAIGN.levels
}

pub fn chapters() -> &'static [ChapterDef] {
    &CAMPAIGN.chapters
}

pub fn def(i: usize) -> &'static LevelDef {
    let l = levels();
    &l[i.min(l.len() - 1)]
}

/// Tema de música do mapa da arena `i` (índice em `audio::THEMES`).
/// Tema da arena (ordem de `audio::THEMES`); `boss`: o chefe chamado pelo objetivo chegou.
pub fn music_theme(i: usize, boss: bool) -> usize {
    match def(i).map.as_str() {
        "estufa" => 1,
        "fundicao" => 2,
        "arquivo" => 3,
        "nucleo" => 4,
        "refeitorio" => 5,
        "dormitorios" => 6,
        "coliseu" => 7,
        "mercado" if boss => 9,
        "mercado" => 8,
        _ => 0,
    }
}

/// Som de fundo da arena, se tiver.
pub fn ambience(i: usize) -> Option<crate::audio::Ambience> {
    use crate::audio::Ambience::*;
    match def(i).map.as_str() {
        "refeitorio" => Some(Hum),
        "dormitorios" => Some(Vent),
        "mercado" => Some(Crackle),
        _ => None,
    }
}

/// Posição da arena `id` na campanha.
pub fn index_of(id: &str) -> Option<usize> {
    levels().iter().position(|l| l.id == id)
}

// ---------------------------------------------------------------------------
// O que cada mapa entrega além do básico

#[derive(Clone, Copy, Debug)]
pub enum HazardShape {
    Rect { min_x: f32, max_x: f32, min_z: f32, max_z: f32 },
    /// Fora do círculo de raio r (vazio do Núcleo).
    Outside(f32),
    /// Coroa entre r0 e r1 (anel do chão que caiu).
    Ring(f32, f32),
}

/// Área do chão que machuca quem pisa (metal líquido, vazio).
#[derive(Clone, Copy, Debug)]
pub struct Hazard {
    pub shape: HazardShape,
    pub dps: f32,
    /// Só machuca depois que este anel do chão cair.
    pub ring: Option<usize>,
}

impl Hazard {
    pub fn contains(&self, x: f32, z: f32) -> bool {
        match self.shape {
            HazardShape::Rect { min_x, max_x, min_z, max_z } => x >= min_x && x <= max_x && z >= min_z && z <= max_z,
            HazardShape::Outside(r) => x * x + z * z > r * r,
            HazardShape::Ring(r0, r1) => {
                let d = x.hypot(z);
                d >= r0 && d <= r1
            }
        }
    }
}

/// Labirinto, para o minimapa: paredes por célula (N, L, S, O).
#[derive(Clone, Debug)]
pub struct Maze {
    pub cols: usize,
    pub rows: usize,
    pub cell: f32,
    pub origin: Vec2,
    pub walls: Vec<[bool; 4]>,
}

/// Anel do chão do Núcleo.
pub struct FloorRing {
    pub e: Entity,
    pub mat: Handle<WorldMaterial>,
    pub warn: bool,
    pub falling: bool,
    pub y: f32,
}

#[derive(Default)]
pub struct MapExtras {
    pub hazards: Vec<Hazard>,
    pub hive_spots: Vec<Vec3>,
    pub valve_spots: Vec<Vec3>,
    pub core_spots: Vec<Vec3>,
    pub exit_spot: Option<Vec3>,
    pub maze: Option<Maze>,
    pub boss_spot: Option<Vec3>,
    /// Mercado: plataforma do elevador de carga.
    pub elevator_spot: Option<Vec3>,

    // Animação e marcas de objetivo.
    pub lava: Vec<Handle<WorldMaterial>>,
    /// (roda, material, aberta)
    pub valves: Vec<(Entity, Handle<WorldMaterial>, u8)>,
    pub cores: Vec<Entity>,
    /// Índice da luz de cada núcleo em `SceneLighting.points`.
    pub core_lights: Vec<usize>,
    pub exit_mat: Option<Handle<WorldMaterial>>,
    pub exit_state: u8,
    pub fake_walls: Vec<Handle<WorldMaterial>>,
    pub rings: Vec<FloorRing>,
    pub time: f32,
    /// A luz da fase mudou (núcleo pego): reacender os materiais.
    pub relight: bool,
    /// Coliseu: blocos do piso que sobem e descem, e o relógio deles (só corre jogando).
    pub lifts: Vec<Lift>,
    pub lift_time: f32,
    /// Mercado: lanternas dos varais (piscam cada uma num ritmo).
    pub lanterns: Vec<Handle<WorldMaterial>>,
    /// Mercado: a plataforma do elevador usa `exit_mat`/`exit_state` com outras cores.
    pub pad: bool,
}

/// Bloco do piso do Coliseu: corpo, borda, material da borda e a caixa em `Level.colliders`.
pub struct Lift {
    pub e: Entity,
    pub rim: Entity,
    pub rim_mat: Handle<WorldMaterial>,
    pub collider: usize,
    pub cell: usize,
    /// Altura atual do topo (m).
    pub y: f32,
}

/// Coliseu: move os blocos do piso para o desenho da vez (a borda pisca antes de mudar).
pub fn animate_lifts(time: Res<Time>, mut level: ResMut<Level>, mut mats: ResMut<Assets<WorldMaterial>>, mut tfs: Query<&mut Transform>) {
    use crate::maps::colosseum::{LIFT_H, LIFT_LEVELS, LIFT_SPEED, lift_pattern, pattern_level};
    if level.extras.lifts.is_empty() {
        return;
    }
    let dt = time.delta_secs().min(0.1);
    let Level { extras: x, colliders, .. } = &mut *level;
    x.lift_time += dt;
    let t = x.lift_time;
    let (now, next, warn) = lift_pattern(t);
    let blink = (t * 6.0).floor() as i32 % 2 == 0;
    for l in &mut x.lifts {
        let target = LIFT_LEVELS[pattern_level(now, l.cell)];
        let d = target - l.y;
        l.y += d.signum() * d.abs().min(LIFT_SPEED * dt);
        if let Some(b) = colliders.get_mut(l.collider) {
            b.min.y = l.y - LIFT_H;
            b.max.y = l.y;
        }
        if let Ok(mut tf) = tfs.get_mut(l.e) {
            tf.translation.y = l.y - LIFT_H / 2.0;
        }
        if let Ok(mut tf) = tfs.get_mut(l.rim) {
            tf.translation.y = l.y - 0.02;
        }
        let changing = warn && pattern_level(next, l.cell) != pattern_level(now, l.cell);
        let c = if changing {
            if blink { pal::CORAL } else { pal::CREME }
        } else if l.y > 0.1 {
            pal::LIMA
        } else {
            pal::AMEIXA
        };
        let lc = materials::lin(c).extend(1.0);
        if let Some(m) = mats.get(&l.rim_mat)
            && m.params.color == lc
        {
            continue;
        }
        if let Some(mut m) = mats.get_mut(&l.rim_mat) {
            m.params.color = lc;
        }
    }
}

impl MapExtras {
    /// Anel `r` caído (os perigos ligados a ele passam a valer).
    pub fn ring_down(&self, r: usize) -> bool {
        self.rings.get(r).is_some_and(|x| x.falling)
    }

    pub fn hazard_dps(&self, x: f32, z: f32) -> f32 {
        let mut dps = 0.0f32;
        for h in &self.hazards {
            let active = h.ring.is_none_or(|r| self.ring_down(r));
            if active && h.contains(x, z) {
                dps = dps.max(h.dps);
            }
        }
        dps
    }

    /// 0 = fechada, 1 = abrindo (pisca), 2 = aberta (gira).
    pub fn set_valve(&mut self, i: usize, state: u8) {
        if let Some(v) = self.valves.get_mut(i) {
            v.2 = state;
        }
    }

    /// Núcleo pego some (e a luz dele apaga).
    pub fn take_core(&mut self, i: usize, light: &mut SceneLighting) {
        if let Some(&li) = self.core_lights.get(i)
            && let Some(p) = light.points.get_mut(li)
        {
            p.2 = Vec3::ZERO;
            self.relight = true;
        }
    }

    /// stage 1 = anel externo, 2 = anel do meio. `warn` só pisca (3 s antes de cair).
    pub fn drop_ring(&mut self, stage: usize, warn: bool) {
        if stage == 0 || stage > 3 {
            return;
        }
        let Some(r) = self.rings.get_mut(3 - stage) else { return };
        if warn {
            r.warn = true;
        } else {
            r.falling = true;
        }
    }
}

// ---------------------------------------------------------------------------
// Troca de fase

/// Raiz do mapa atual (some inteira na troca).
#[derive(Component)]
pub struct LevelRoot;

/// Qual fase está montada agora.
#[derive(Resource, Default)]
pub struct LoadedLevel(pub Option<usize>);

/// Monta a fase `i` como filha de `root`. Devolve o mapa e a luz.
pub fn build(
    i: usize,
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    images: &mut Assets<Image>,
    root: Entity,
) -> (Level, SceneLighting) {
    let fog = def(i).fog;
    let map = def(i).map.as_str();
    let mut light = match map {
        "refeitorio" => crate::maps::mess_hall::lighting(),
        "dormitorios" => crate::maps::dormitory::lighting(),
        "coliseu" => crate::maps::colosseum::lighting(),
        "mercado" => crate::maps::night_market::lighting(),
        "estufa" => crate::maps::greenhouse::lighting(),
        "fundicao" => crate::maps::foundry::lighting(),
        "arquivo" => crate::maps::archive::lighting(),
        "nucleo" => crate::maps::core_chamber::lighting(),
        _ => SceneLighting::vigilia(),
    };
    light.fog_color = materials::lin(fog.0);
    light.fog_near = fog.1;
    light.fog_far = fog.2;
    let level = match map {
        "refeitorio" => crate::maps::mess_hall::build(commands, meshes, mats, images, &mut light, root),
        "dormitorios" => crate::maps::dormitory::build(commands, meshes, mats, images, &mut light, root),
        "coliseu" => crate::maps::colosseum::build(commands, meshes, mats, images, &mut light, root),
        "mercado" => crate::maps::night_market::build(commands, meshes, mats, images, &mut light, root),
        "estufa" => crate::maps::greenhouse::build(commands, meshes, mats, images, &mut light, root),
        "fundicao" => crate::maps::foundry::build(commands, meshes, mats, images, &mut light, root),
        "arquivo" => crate::maps::archive::build(commands, meshes, mats, images, &mut light, root),
        "nucleo" => crate::maps::core_chamber::build(commands, meshes, mats, images, &mut light, root),
        _ => arena::build_vigilia(commands, meshes, mats, images, &light, root),
    };
    (level, light)
}

/// Some com o mapa atual e monta a fase `i`: luz, neblina, paleta, lanterna.
#[allow(clippy::too_many_arguments)]
pub fn load(
    i: usize,
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    images: &mut Assets<Image>,
    roots: &Query<Entity, With<LevelRoot>>,
    level: &mut Level,
    scene: &mut SceneLighting,
    en: &mut Enemies,
    fx: &mut Effects,
    look: &mut Look,
    flashlight: &mut Flashlight,
    loaded: &mut LoadedLevel,
) {
    for r in roots.iter() {
        commands.entity(r).despawn();
    }
    let root = commands.spawn((LevelRoot, Transform::default(), Visibility::default())).id();
    let (lv, light) = build(i, commands, meshes, mats, images, root);
    // Materiais que já existiam (inimigos guardados, efeitos, projéteis) ganham a luz nova.
    materials::relight(mats, &light);
    en.set_light(&light);
    fx.set_light(&light);
    *level = lv;
    *scene = light;
    let d = def(i);
    look.palette = d.palette;
    look.fog = d.fog.0;
    flashlight.on = d.flashlight;
    loaded.0 = Some(i);
}

/// Anima o mapa: metal líquido, válvulas, núcleos, saída, paredes falsas e anéis.
pub fn animate_map(
    time: Res<Time>,
    mut level: ResMut<Level>,
    scene: Res<SceneLighting>,
    mut mats: ResMut<Assets<WorldMaterial>>,
    mut tfs: Query<(&mut Transform, &mut Visibility)>,
) {
    let dt = time.delta_secs().min(0.1);
    let x = &mut level.extras;
    x.time += dt;
    let t = x.time;
    if x.relight {
        x.relight = false;
        materials::relight(&mut mats, &scene);
    }
    let set_color = |mats: &mut Assets<WorldMaterial>, h: &Handle<WorldMaterial>, hex: u32| {
        let c = materials::lin(hex).extend(1.0);
        if let Some(m) = mats.get(h)
            && m.params.color == c
        {
            return;
        }
        if let Some(mut m) = mats.get_mut(h) {
            m.params.color = c;
        }
    };
    use colors::forge as F;
    // Metal líquido pulsa em 3 tons.
    let step = (t * 3.0).floor() as usize % 3;
    let tones = [F::LARANJA, F::BRASA, F::PESSEGO];
    for (i, h) in x.lava.iter().enumerate() {
        set_color(&mut mats, h, tones[(step + i) % 3]);
    }
    for (e, h, state) in &x.valves {
        let c = match state {
            2 => F::LIMA,
            1 if (t * 8.0).floor() as i32 % 2 == 1 => pal::CREME,
            _ => F::TURQUESA,
        };
        set_color(&mut mats, h, c);
        if *state == 2
            && let Ok((mut tf, _)) = tfs.get_mut(*e)
        {
            tf.rotate_local_z(dt * 2.0);
        }
    }
    // Núcleos de dados giram em degraus e flutuam.
    for (i, e) in x.cores.iter().enumerate() {
        if let Ok((mut tf, vis)) = tfs.get_mut(*e) {
            if *vis == Visibility::Hidden {
                continue;
            }
            tf.rotation = Quat::from_rotation_y((t * 6.0).floor() / 6.0 * 1.2 + i as f32);
            tf.translation.y = 1.2 + ((t * 2.0 + i as f32).sin() * 3.0).round() * 0.04;
        }
    }
    if x.pad
        && let Some(h) = x.exit_mat.clone()
    {
        // Plataforma do elevador: pisca laranja enquanto alguém segura.
        let c = if x.exit_state == 1 { if (t * 3.0).floor() as i32 % 2 == 1 { pal::LARANJA } else { pal::CREME } } else { pal::AMEIXA };
        set_color(&mut mats, &h, c);
    } else if let Some(h) = x.exit_mat.clone() {
        use colors::archive as AR;
        let c = if x.exit_state == 1 { if (t * 4.0).floor() as i32 % 2 == 1 { AR::MENTA } else { pal::CREME } } else { AR::CINZA };
        set_color(&mut mats, &h, c);
    }
    // Lanternas piscam de leve, cada uma num ritmo.
    {
        use crate::maps::night_market::AWNINGS;
        for (i, h) in x.lanterns.iter().enumerate() {
            let on = (t * 1.5 + i as f32 * 0.7).floor() as i32 % 5 == 0;
            set_color(&mut mats, h, if on { pal::CREME } else { AWNINGS[i % AWNINGS.len()] });
        }
    }
    // Paredes falsas: um brilho rosa que pisca devagar.
    let k = if (t * 1.5).floor() as i32 % 2 == 1 { 0.35 } else { 0.05 };
    for h in &x.fake_walls {
        if let Some(mut m) = mats.get_mut(h) {
            let e = materials::lin(colors::archive::ROSA) * k;
            if m.params.emissive.truncate() != e {
                m.params.emissive = e.extend(0.0);
            }
        }
    }
    // Anéis do Núcleo: piscam coral antes de cair, depois descem e somem.
    let blink = (t * 6.0).floor() as i32 % 2 == 0;
    for r in &mut x.rings {
        if r.warn && !r.falling
            && let Some(mut m) = mats.get_mut(&r.mat)
        {
            m.params.emissive = if blink { materials::lin(colors::heart::CORAL) * 0.8 } else { Vec3::ZERO }.extend(0.0);
        }
        if r.falling && r.y > -6.0 {
            if r.y == 0.0
                && let Some(mut m) = mats.get_mut(&r.mat)
            {
                m.params.emissive = Vec4::ZERO;
            }
            r.y -= dt * 4.0;
            if let Ok((mut tf, mut vis)) = tfs.get_mut(r.e) {
                tf.translation.y = 0.02 + r.y;
                if r.y < -6.0 {
                    *vis = Visibility::Hidden;
                }
            }
        }
    }
}

/// Marca núcleos pegos (some com a malha).
pub fn hide_core(commands: &mut Commands, level: &Level, i: usize) {
    if let Some(e) = level.extras.cores.get(i) {
        commands.entity(*e).insert(Visibility::Hidden);
    }
}
