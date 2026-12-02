//! As 5 fases (porta de `src/game/levels/levels.ts`): paleta, neblina, ondas,
//! objetivo e o mapa de cada uma, mais a troca de fase (some com o mapa
//! anterior, monta o novo e reacende os materiais com a luz da fase).

use bevy::prelude::*;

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
    pub enemies: &'static [(EnemyKind, u32)],
    pub hp: f32,
    pub max_alive: usize,
    pub interval: f32,
}

const fn w(enemies: &'static [(EnemyKind, u32)], hp: f32, max_alive: usize, interval: f32) -> WaveDef {
    WaveDef { enemies, hp, max_alive, interval }
}

/// As 5 ondas da Vigília.
const VIGIL_WAVES: [WaveDef; 5] = [
    w(&[(Drone, 4)], 1.0, 3, 1.6),
    w(&[(Drone, 4), (Crawler, 4)], 1.0, 5, 1.4),
    w(&[(Drone, 4), (Crawler, 3), (Wasp, 10), (Prism, 1)], 1.2, 6, 1.2),
    w(&[(Drone, 4), (Crawler, 3), (Wasp, 5), (Sentinel, 1), (Specter, 1)], 1.4, 7, 1.0),
    w(&[(Drone, 5), (Crawler, 4), (Wasp, 10), (Sentinel, 1), (Guardian, 1), (Specter, 2), (Prism, 2)], 1.5, 8, 0.9),
];

/// Reforços da Estufa: rastejadores e drones; as vespas vêm das colmeias.
const GREENHOUSE_WAVES: [WaveDef; 3] = [
    w(&[(Crawler, 3), (Drone, 2)], 1.0, 4, 1.6),
    w(&[(Crawler, 4), (Drone, 3), (Specter, 1)], 1.1, 5, 1.4),
    w(&[(Crawler, 5), (Drone, 3), (Sentinel, 1), (Prism, 1)], 1.2, 6, 1.2),
];

/// Fundição: drones e rastejadores no chão, Sentinela e Prisma no alto.
const FOUNDRY_WAVES: [WaveDef; 3] = [
    w(&[(Drone, 3), (Crawler, 2)], 1.1, 4, 1.6),
    w(&[(Drone, 3), (Crawler, 3), (Sentinel, 1)], 1.2, 5, 1.4),
    w(&[(Drone, 4), (Crawler, 2), (Wasp, 5), (Prism, 1)], 1.3, 6, 1.2),
];

/// Arquivo: emboscadas nas curvas e vespas nos corredores.
const ARCHIVE_WAVES: [WaveDef; 3] = [
    w(&[(Crawler, 3), (Drone, 2)], 1.2, 4, 1.8),
    w(&[(Crawler, 3), (Wasp, 5), (Specter, 1)], 1.3, 5, 1.5),
    w(&[(Crawler, 4), (Drone, 2), (Sentinel, 1), (Specter, 1)], 1.4, 6, 1.3),
];

/// Núcleo: só apoio, o perigo é o Coração.
const CORE_WAVES: [WaveDef; 3] = [
    w(&[(Drone, 3), (Wasp, 5)], 1.2, 4, 1.8),
    w(&[(Drone, 3), (Crawler, 2), (Prism, 1)], 1.3, 4, 1.6),
    w(&[(Wasp, 10), (Drone, 2)], 1.4, 5, 1.5),
];

// ---------------------------------------------------------------------------
// Fases

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum ObjectiveDef {
    Waves,
    Hives { count: usize, spawn_every: f32, wasps_per_spawn: u32, max_wasps: usize },
    Valves { hold: f32, radius: f32 },
    Cores,
    Boss,
}

pub struct LevelDef {
    pub id: &'static str,
    /// 16 cores; a primeira é a do contorno.
    pub palette: [u32; 16],
    pub fog: (u32, f32, f32),
    pub waves: &'static [WaveDef],
    /// Ondas recomeçam da última até o objetivo ser cumprido.
    pub loop_waves: bool,
    pub objective: ObjectiveDef,
    pub flashlight: bool,
    pub minimap: bool,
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

pub const LEVELS: [LevelDef; 5] = [
    LevelDef {
        id: "vigilia",
        palette: pal::LIST,
        fog: (role::FOG, 24.0, 95.0),
        waves: &VIGIL_WAVES,
        loop_waves: false,
        objective: ObjectiveDef::Waves,
        flashlight: false,
        minimap: false,
    },
    LevelDef {
        id: "estufa",
        palette: with_fixed(colors::green::ALL),
        fog: (0x2a1a3a, 16.0, 75.0),
        waves: &GREENHOUSE_WAVES,
        loop_waves: true,
        objective: ObjectiveDef::Hives { count: 3, spawn_every: 9.0, wasps_per_spawn: 3, max_wasps: 12 },
        flashlight: false,
        minimap: false,
    },
    LevelDef {
        id: "fundicao",
        palette: with_fixed(colors::forge::ALL),
        fog: (0x2b2228, 18.0, 80.0),
        waves: &FOUNDRY_WAVES,
        loop_waves: true,
        objective: ObjectiveDef::Valves { hold: 4.0, radius: 1.8 },
        flashlight: false,
        minimap: false,
    },
    LevelDef {
        id: "arquivo",
        palette: with_fixed(colors::archive::ALL),
        fog: (0x14101d, 3.0, 22.0),
        waves: &ARCHIVE_WAVES,
        loop_waves: true,
        objective: ObjectiveDef::Cores,
        flashlight: true,
        minimap: true,
    },
    LevelDef {
        id: "nucleo",
        palette: with_fixed(colors::heart::ALL),
        fog: (0x1b1029, 20.0, 90.0),
        waves: &CORE_WAVES,
        loop_waves: true,
        objective: ObjectiveDef::Boss,
        flashlight: false,
        minimap: false,
    },
];

pub fn def(i: usize) -> &'static LevelDef {
    &LEVELS[i.min(LEVELS.len() - 1)]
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
    let mut light = match i {
        1 => crate::maps::greenhouse::lighting(),
        2 => crate::maps::foundry::lighting(),
        3 => crate::maps::archive::lighting(),
        4 => crate::maps::core_chamber::lighting(),
        _ => SceneLighting::vigilia(),
    };
    light.fog_color = materials::lin(fog.0);
    light.fog_near = fog.1;
    light.fog_far = fog.2;
    let level = match i {
        1 => crate::maps::greenhouse::build(commands, meshes, mats, images, &mut light, root),
        2 => crate::maps::foundry::build(commands, meshes, mats, images, &mut light, root),
        3 => crate::maps::archive::build(commands, meshes, mats, images, &mut light, root),
        4 => crate::maps::core_chamber::build(commands, meshes, mats, images, &mut light, root),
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
    if let Some(h) = x.exit_mat.clone() {
        use colors::archive as AR;
        let c = if x.exit_state == 1 { if (t * 4.0).floor() as i32 % 2 == 1 { AR::MENTA } else { pal::CREME } } else { AR::CINZA };
        set_color(&mut mats, &h, c);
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
