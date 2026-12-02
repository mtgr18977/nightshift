//! Arena 1-2, Refeitório (porta de `src/game/world/MessHall.ts`): salão de
//! mesas compridas com bancos, pilares, balcão de servir que separa a cozinha
//! ao norte, máquinas de lanche na parede leste e uma galeria a 3 m na parede
//! sul. Câmara fria escondida no canto noroeste, atrás de um freezer baixo.

use bevy::prelude::*;

use super::{base_light, point};
use crate::arena::Level;
use crate::levels::MapExtras;
use crate::mapkit::{Dir, Kit};
use crate::materials::{SceneLighting, WorldMaterial};
use crate::palette as pal;
use crate::textures::{PanelOptions, Pattern};

const DECK: f32 = 3.0; // altura da galeria sul
const ROOM: f32 = 3.0; // altura da câmara fria

pub fn lighting() -> SceneLighting {
    let mut l = base_light(pal::CREME, pal::BERINJELA, 1.0, pal::BERINJELA, 0.9, Some((pal::PESSEGO, 1.0, Vec3::new(8.0, 30.0, 10.0))));
    for (x, z) in [(-10.0, -2.0), (10.0, -2.0), (-10.0, 6.0), (10.0, 6.0)] {
        point(&mut l, pal::PESSEGO, 12.0, 14.0, 1.6, Vec3::new(x, 5.0, z));
    }
    point(&mut l, pal::LARANJA, 20.0, 14.0, 1.6, Vec3::new(0.0, 2.0, -16.0));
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
    let mut k = Kit::new(commands, meshes, mats, images, light, root, 1202);
    let x = MapExtras::default();
    let h = k.half;
    let spawn = Vec3::new(0.0, 1.65, h - 7.0);

    let floor = k.panel(PanelOptions::new(pal::LILAS, pal::AMEIXA, 4, 0.5, 121).pattern(Pattern::Tiles), h / 2.0, h / 2.0);
    k.floor(&floor);
    let wall = k.panel(PanelOptions::new(pal::VINHO, pal::NOITE, 2, 0.6, 122), 10.0, 1.0);
    k.outer_walls(&wall, 7.0);
    k.stars(600);

    tables(&mut k);
    pillars(&mut k);
    counter(&mut k);
    kitchen(&mut k);
    cold_room(&mut k, light);
    gallery(&mut k);
    vending(&mut k);
    bins(&mut k);

    let enemy_spawns = [
        (-8.0, 2.5, -16.0),
        (8.0, 2.5, -16.0),
        (-17.0, 2.5, 0.0),
        (-17.0, 2.5, 8.0),
        (16.0, 2.5, -10.0),
        (-10.0, 4.5, 18.0),
        (10.0, 4.5, 18.0),
        (0.0, 4.0, -8.0),
    ]
    .into_iter()
    .map(|(a, y, b)| Vec3::new(a, y, b))
    .collect();
    Level { colliders: k.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: h, enemy_spawns, stations: k.stations, extras: x }
}

/// 3 fileiras de 3 mesas com bancos dos dois lados; a do meio caiu de lado.
fn tables(k: &mut Kit) {
    let top = k.toon(pal::PESSEGO);
    let bench = k.toon(pal::VINHO);
    let tray = k.toon(pal::TURQUESA);
    for z in [-5.0, 1.0, 7.0] {
        for x in [-10.0, 0.0, 10.0] {
            if x == 0.0 && z == 1.0 {
                // Mesa tombada: o tampo vira uma parede de 1,2 m.
                k.block(x, 0.0, z, 5.0, 1.2, 0.15, &top);
                for lx in [-2.0, 2.0] {
                    k.deco(x + lx, 0.6, z + 0.4, 0.12, 0.12, 0.7, &bench);
                }
                k.block(x, 0.0, z - 1.0, 5.0, 0.45, 0.5, &bench);
                continue;
            }
            k.block(x, 0.0, z, 5.0, 0.8, 1.2, &top);
            k.block(x, 0.0, z - 1.0, 5.0, 0.45, 0.5, &bench);
            k.block(x, 0.0, z + 1.0, 5.0, 0.45, 0.5, &bench);
            let n = 1 + (k.rand() * 3.0).floor() as i32;
            for _ in 0..n {
                let tx = k.range(-2.0, 2.0);
                let tz = k.range(-0.3, 0.3);
                k.deco(x + tx, 0.83, z + tz, 0.5, 0.05, 0.35, &tray);
            }
        }
    }
}

fn pillars(k: &mut Kit) {
    let m = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.4, 123).rivets(), 1.0, 4.0);
    let band = k.basic(pal::LIMA);
    for x in [-5.0, 5.0] {
        for z in [-2.0, 4.0] {
            k.block(x, 0.0, z, 1.0, 7.0, 1.0, &m);
            k.deco(x, 2.2, z, 1.04, 0.1, 1.04, &band);
        }
    }
}

/// Balcão de servir em z = -11, com passagem de 3 m no meio.
fn counter(k: &mut Kit) {
    let body = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.5, 124), 7.0, 1.0);
    let top = k.toon(pal::CREME);
    for side in [-1.0, 1.0] {
        let cx = side * 9.25;
        k.block(cx, 0.0, -11.0, 14.5, 1.1, 1.2, &body);
        k.deco(cx, 1.13, -11.0, 14.5, 0.06, 1.24, &top);
    }
}

/// Fogões encostados na parede norte e uma bancada no meio.
fn kitchen(k: &mut Kit) {
    let stove = k.toon(pal::AMEIXA);
    let burner = k.basic(pal::CORAL);
    let hood = k.toon(pal::VINHO);
    for x in [-10.0, -5.0, 5.0, 10.0] {
        k.block(x, 0.0, -18.0, 3.0, 1.0, 2.0, &stove);
        for bx in [-0.7, 0.7] {
            k.deco(x + bx, 1.02, -18.0, 0.6, 0.03, 0.6, &burner);
        }
        k.deco(x, 3.6, -18.4, 3.2, 0.6, 2.2, &hood);
    }
    let island = k.toon(pal::LILAS);
    k.block(0.0, 0.0, -15.5, 5.0, 1.0, 1.5, &island);
}

/// Câmara fria no canto noroeste (x -20..-14, z -20..-14), teto a 3 m. A
/// abertura fica no lado sul, junto à parede oeste, atrás de um freezer baixo.
fn cold_room(k: &mut Kit, light: &mut SceneLighting) {
    let h = k.half;
    let wall = k.panel(PanelOptions::new(pal::LAVANDA, pal::AMEIXA, 2, 0.3, 125).rivets(), 2.0, 1.0);
    let (x0, x1, z0, z1) = (-h, -h + 6.0, -h, -h + 6.0);
    k.block(x1, 0.0, (z0 + z1) / 2.0, 0.3, ROOM + 0.3, 6.0, &wall);
    k.block((x0 + 1.5 + x1) / 2.0, 0.0, z1, x1 - x0 - 1.5, ROOM + 0.3, 0.3, &wall);
    k.block((x0 + x1) / 2.0, ROOM, (z0 + z1) / 2.0, 6.3, 0.3, 6.3, &wall);
    let freezer = k.toon(pal::CREME);
    k.block(x0 + 0.75, 0.0, z1 + 0.8, 1.3, 1.0, 1.0, &freezer);
    let lid = k.basic(pal::TURQUESA);
    k.deco(x0 + 0.75, 1.02, z1 + 0.8, 1.1, 0.04, 0.8, &lid);
    let shelf = k.toon(pal::VINHO);
    k.block(x0 + 2.6, 0.0, z1 + 0.55, 2.0, 2.6, 0.6, &shelf);
    point(light, pal::TURQUESA, 8.0, 7.0, 2.0, Vec3::new(x0 + 3.0, 2.2, z0 + 3.0));
    let boxm = k.toon(pal::LILAS);
    for (bx, bz) in [(x0 + 0.6, z0 + 1.0), (x0 + 0.6, z0 + 2.4), (x0 + 2.0, z0 + 0.6)] {
        k.block(bx, 0.0, bz, 0.9, 0.9, 0.9, &boxm);
    }
    k.station(Vec3::new(x0 + 3.5, 0.0, z0 + 3.5), pal::LIMA);
}

/// Galeria a 3 m ao longo da parede sul, com escada no canto sudeste.
fn gallery(k: &mut Kit) {
    let h = k.half;
    let deck = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.4, 126).pattern(Pattern::Grate), 10.0, 1.0);
    let pillar = k.toon(pal::VINHO);
    let edge = k.basic(pal::LIMA);
    let step = k.toon(pal::VINHO);
    let z_front = h - 4.0;
    k.block(0.0, DECK - 0.3, (z_front + h) / 2.0, 2.0 * h, 0.3, h - z_front, &deck);
    k.deco(0.0, DECK + 0.03, z_front, 2.0 * h, 0.06, 0.08, &edge);
    for px in [-16.0, -8.0, 8.0, 16.0] {
        k.block(px, 0.0, z_front + 0.3, 0.5, DECK - 0.3, 0.5, &pillar);
    }
    let run = 0.8 * (DECK / 0.45).ceil();
    k.stairs(h - 1.0, z_front - run, Dir::ZPos, DECK, 2.0, &step, Some(&edge), 0.0);
    k.station(Vec3::new(-h + 2.0, DECK, h - 2.0), pal::LIMA);
}

/// Máquinas de lanche na parede leste, com telas acesas.
fn vending(k: &mut Kit) {
    let h = k.half;
    let body = k.toon(pal::BERINJELA);
    let screens = [pal::MAGENTA, pal::TURQUESA, pal::LIMA, pal::LARANJA];
    for (i, z) in [-7.0, -4.0, -1.0, 2.0].into_iter().enumerate() {
        k.block(h - 0.5, 0.0, z, 0.9, 2.2, 1.2, &body);
        let s = k.basic(screens[i]);
        k.deco(h - 0.96, 1.4, z, 0.04, 0.9, 0.9, &s);
    }
}

/// Lixeiras soltas pelo salão.
fn bins(k: &mut Kit) {
    let m = k.toon(pal::VIOLETA);
    for (x, z) in [(-15.0, -6.0), (15.0, 9.0), (-15.0, 10.0), (3.0, -8.0), (-3.0, 12.0)] {
        let s = k.range(0.6, 0.9);
        k.block(x, 0.0, z, s, s * 1.2, s, &m);
    }
}
