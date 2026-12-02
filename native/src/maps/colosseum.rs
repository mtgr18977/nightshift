//! Arena 1-4, Coliseu (porta de `src/game/world/Colosseum.ts`): piso central
//! de 5 × 5 blocos que sobem e descem em desenhos diferentes a cada 20 s,
//! arquibancadas a leste e a oeste e um telão na parede norte que esconde a
//! passarela da sala do placar (estação de vida).

use bevy::prelude::*;

use super::{base_light, point};
use crate::arena::{Aabb, Level};
use crate::levels::{Lift, MapExtras};
use crate::mapkit::Kit;
use crate::materials::{SceneLighting, WorldMaterial};
use crate::meshes;
use crate::palette as pal;
use crate::textures::{PanelOptions, Pattern};

pub const LIFT_CYCLE: f32 = 20.0;
pub const LIFT_WARN: f32 = 2.5;
pub const LIFT_SPEED: f32 = 1.2;
pub const LIFT_LEVELS: [f32; 3] = [0.02, 1.5, 3.0];
pub const LIFT_H: f32 = 4.0;
const CELL: f32 = 4.0;
/// Desenhos do piso (linhas de norte a sul, colunas de oeste a leste).
/// 0 = no chão, 1 = 1,5 m, 2 = 3 m.
const PATTERNS: [&str; 6] = [
    "1000100000000000000010001",
    "0101010101010101010101010",
    "2202220002000002000222022",
    "0020001210222220121000200",
    "1202120002001002000212021",
    "2101210001000001000121012",
];

/// Nível (0, 1 ou 2) da célula `cell` no desenho `p`.
pub fn pattern_level(p: usize, cell: usize) -> usize {
    (PATTERNS[p % PATTERNS.len()].as_bytes()[cell] - b'0') as usize
}

/// Desenho ativo, o próximo e se está no aviso, no tempo `t` (s) da fase.
pub fn lift_pattern(t: f32) -> (usize, usize, bool) {
    let i = (t / LIFT_CYCLE).floor() as usize;
    (i % PATTERNS.len(), (i + 1) % PATTERNS.len(), t - i as f32 * LIFT_CYCLE >= LIFT_CYCLE - LIFT_WARN)
}

pub fn lighting() -> SceneLighting {
    let mut l = base_light(pal::CREME, pal::BERINJELA, 1.0, pal::BERINJELA, 0.8, Some((pal::PESSEGO, 1.0, Vec3::new(10.0, 30.0, 6.0))));
    // Refletores nos cantos.
    for (x, z) in [(-17.0, -17.0), (17.0, -17.0), (-17.0, 17.0), (17.0, 17.0)] {
        point(&mut l, pal::PESSEGO, 14.0, 22.0, 1.4, Vec3::new(x, 8.0, z));
    }
    l
}

pub fn build(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    images: &mut Assets<Image>,
    light: &mut SceneLighting,
    root: Entity,
) -> Level {
    let mut k = Kit::new(commands, meshes, mats, images, light, root, 1404);
    let mut x = MapExtras::default();
    let h = k.half;
    let spawn = Vec3::new(0.0, 1.65, h - 3.0);

    let floor = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 4, 0.5, 141).pattern(Pattern::Tiles), h / 2.0, h / 2.0);
    k.floor(&floor);
    let wall = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.6, 142), 10.0, 1.0);
    k.outer_walls(&wall, 9.0);
    k.stars(700);

    stands(&mut k);
    screen(&mut k, light);
    gate(&mut k);
    let enemy_spawns = [(-17.0, -17.0), (17.0, -17.0), (-17.0, 17.0), (17.0, 17.0), (-12.0, 0.0), (12.0, 0.0), (0.0, -14.0), (-6.0, 14.0), (6.0, 14.0), (0.0, 0.0)]
        .into_iter()
        .map(|(a, b): (f32, f32)| Vec3::new(a, if a == 0.0 && b == 0.0 { 6.0 } else { 3.0 }, b))
        .collect();
    lifts(&mut k, &mut x);
    Level { colliders: k.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: h, enemy_spawns, stations: k.stations, extras: x }
}

/// Piso central: 25 blocos de 4 m que sobem e descem (`levels::animate_lifts`).
fn lifts(k: &mut Kit, x: &mut MapExtras) {
    let top = k.panel(PanelOptions::new(pal::LILAS, pal::AMEIXA, 2, 0.4, 143).rivets(), 1.0, 1.0);
    let s = CELL - 0.1;
    for r in 0..5 {
        for c in 0..5 {
            let (cx, cz) = ((c as f32 - 2.0) * CELL, (r as f32 - 2.0) * CELL);
            let cell = r * 5 + c;
            let y = LIFT_LEVELS[pattern_level(0, cell)];
            let e = k.mesh(meshes::cuboid(s, LIFT_H, s, top.uv()), &top, Transform::from_xyz(cx, y - LIFT_H / 2.0, cz));
            let edge = k.basic(pal::AMEIXA);
            let rim = k.mesh(meshes::boxy(CELL - 0.06, 0.06, CELL - 0.06), &edge, Transform::from_xyz(cx, y - 0.02, cz));
            k.colliders.push(Aabb { min: Vec3::new(cx - s / 2.0, y - LIFT_H, cz - s / 2.0), max: Vec3::new(cx + s / 2.0, y, cz + s / 2.0) });
            x.lifts.push(Lift { e, rim, rim_mat: edge.h.clone(), collider: k.colliders.len() - 1, cell, y });
        }
    }
}

/// Arquibancadas de 4 degraus a leste e a oeste. A leste, vai até a parede norte.
fn stands(k: &mut Kit) {
    let h = k.half;
    let seat = k.panel(PanelOptions::new(pal::VINHO, pal::NOITE, 2, 0.5, 144), 6.0, 1.0);
    let trim = k.basic(pal::TURQUESA);
    for s in [-1.0f32, 1.0] {
        let z0 = if s > 0.0 { -h } else { -12.0 };
        let z1 = 12.0;
        for i in 0..4 {
            let inner = 14.5 + i as f32 * 1.4;
            let w = h - inner;
            let top = 0.45 * (i + 1) as f32;
            k.block(s * (inner + w / 2.0), 0.0, (z0 + z1) / 2.0, w, top, z1 - z0, &seat);
            k.deco(s * (inner + 0.03), top + 0.02, (z0 + z1) / 2.0, 0.08, 0.04, z1 - z0, &trim);
        }
    }
}

/// Telão na parede norte; atrás dele, a passarela da sala do placar.
fn screen(k: &mut Kit, light: &mut SceneLighting) {
    let h = k.half;
    let frame = k.toon(pal::VINHO);
    k.deco(0.0, 6.0, -h + 1.5, 12.4, 4.4, 0.2, &frame);
    for (i, c) in [pal::MAGENTA, pal::TURQUESA, pal::LIMA, pal::LARANJA].into_iter().enumerate() {
        let m = k.basic(c);
        k.deco(-4.5 + i as f32 * 3.0, 6.0, -h + 1.62, 2.4, 3.6, 0.04, &m);
    }
    let walk = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.4, 145).pattern(Pattern::Grate), 6.0, 1.0);
    let (x0, x1) = (-6.0, 17.0);
    k.block((x0 + x1) / 2.0, 3.3, -h + 0.65, x1 - x0, 0.3, 1.3, &walk);
    // Caixa de câmera: o degrau entre a arquibancada (1,8 m) e a passarela.
    let cam = k.toon(pal::VIOLETA);
    k.block(17.6, 0.0, -h + 1.7, 1.2, 2.7, 1.2, &cam);
    point(light, pal::TURQUESA, 5.0, 6.0, 2.0, Vec3::new(0.0, 5.0, -h + 0.6));
    k.station(Vec3::new(0.0, 3.6, -h + 0.65), pal::LIMA);
}

/// Portão de entrada no sul, atrás do ponto de partida.
fn gate(k: &mut Kit) {
    let h = k.half;
    let m = k.toon(pal::AMEIXA);
    for gx in [-2.2, 2.2] {
        k.deco(gx, 2.2, h - 0.2, 0.6, 4.4, 0.4, &m);
    }
    let top = k.basic(pal::LARANJA);
    k.deco(0.0, 4.6, h - 0.2, 5.0, 0.5, 0.4, &top);
}
