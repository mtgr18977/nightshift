//! Fase 3, Fundição (porta de `src/game/world/Foundry.ts`): chão de metal
//! cortado por dois canais de metal líquido em cruz (pisar machuca; pontes de
//! grade atravessam). Plataformas de canto a 3 m, torre central a 6 m, cano
//! estreito ligando os cantos do norte e uma sala escondida debaixo da
//! plataforma sudeste (entrada atrás de caixas).

use bevy::prelude::*;

use super::{base_light, point};
use crate::arena::Level;
use crate::levels::colors::forge as F;
use crate::levels::{Hazard, HazardShape, MapExtras};
use crate::mapkit::{Dir, Kit};
use crate::materials::{SceneLighting, WorldMaterial};
use crate::meshes;
use crate::palette as pal;
use crate::textures::{PanelOptions, Pattern};

const CH: f32 = 1.6; // meia largura dos canais
const P1: f32 = 3.0; // plataformas de canto
const P2: f32 = 6.0; // torre central

pub fn lighting() -> SceneLighting {
    let mut l = base_light(F::PESSEGO, F::VINHO, 1.1, pal::BERINJELA, 0.9, Some((F::PESSEGO, 1.2, Vec3::new(10.0, 30.0, 14.0))));
    for (x, z) in [(0.0, -12.0), (0.0, 12.0), (-12.0, 0.0), (12.0, 0.0)] {
        point(&mut l, F::LARANJA, 30.0, 18.0, 1.6, Vec3::new(x, 1.2, z));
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
    let mut k = Kit::new(commands, meshes, mats, images, light, root, 3031);
    let mut x = MapExtras::default();
    let h = k.half;
    let spawn = Vec3::new(-8.0, 1.65, h - 2.5);

    let floor = k.panel(PanelOptions::new(F::CARVAO, pal::NOITE, 4, 0.9, 31).rivets(), h / 2.0, h / 2.0);
    k.floor(&floor);
    let wall = k.panel(PanelOptions::new(F::FERRUGEM, pal::NOITE, 2, 0.7, 32).hazard().pattern(Pattern::Brick), 10.0, 1.0);
    k.outer_walls(&wall, 9.0);
    k.stars(700);

    channels(&mut k, &mut x);
    platforms(&mut k);
    tower(&mut k);
    furnaces(&mut k);
    secret_room(&mut k, light);
    crates(&mut k);
    valves(&mut k, &mut x);

    let hs = h - 3.0;
    let enemy_spawns = [
        (-hs, -6.0, 2.5),
        (hs, 6.0, 2.5),
        (-6.0, -hs, 2.5),
        (6.0, hs - 2.0, 2.5),
        (-hs, hs - 6.0, 4.5),
        (hs - 6.0, -hs, 4.5),
        (-10.0, -5.0, 2.5),
        (10.0, 5.0, 2.5),
    ]
    .into_iter()
    .map(|(a, b, y)| Vec3::new(a, y, b))
    .collect();
    Level { colliders: k.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: h, enemy_spawns, stations: k.stations, extras: x }
}

/// Canais em cruz (largura 3,2 m) com pontes de grade em cada braço.
fn channels(k: &mut Kit, x: &mut MapExtras) {
    let h = k.half;
    let curb = k.toon(F::VINHO);
    let arms = [(-h, -CH, -CH, CH), (CH, h, -CH, CH), (-CH, CH, -h, -CH), (-CH, CH, CH, h), (-CH, CH, -CH, CH)];
    for (i, (x0, x1, z0, z1)) in arms.into_iter().enumerate() {
        let m = k.basic(F::LARANJA);
        x.lava.push(m.h.clone());
        k.flat((x0 + x1) / 2.0, 0.02, (z0 + z1) / 2.0, x1 - x0, z1 - z0, &m);
        x.hazards.push(Hazard { shape: HazardShape::Rect { min_x: x0, max_x: x1, min_z: z0, max_z: z1 }, dps: 15.0, ring: None });
        if i < 4 {
            // Mureta baixa na borda (só visual, 0,2 m).
            let along_x = x1 - x0 > z1 - z0;
            for side in [-1.0, 1.0] {
                let w = if along_x { x1 - x0 } else { 0.2 };
                let d = if along_x { 0.2 } else { z1 - z0 };
                let cx = if along_x { (x0 + x1) / 2.0 } else { side * (CH + 0.1) };
                let cz = if along_x { side * (CH + 0.1) } else { (z0 + z1) / 2.0 };
                k.deco(cx, 0.1, cz, w, 0.2, d, &curb);
            }
        }
    }
    // Pontes: grade 1,6 m de largura, 0,3 m de altura (sobe andando).
    let grate = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 4, 0.2, 33).pattern(Pattern::Grate), 2.0, 1.0);
    for p in [-10.0, 10.0] {
        k.block(p, 0.0, 0.0, 1.6, 0.3, CH * 2.0 + 1.0, &grate);
        k.block(0.0, 0.0, p, CH * 2.0 + 1.0, 0.3, 1.6, &grate);
    }
}

/// Plataformas de canto a 3 m: sobre pilares (NO, NE, SO) e maciça por fora (SE, esconde a sala).
fn platforms(k: &mut Kit) {
    let h = k.half;
    let deck = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.4, 34).rivets(), 4.0, 4.0);
    let pillar = k.toon(F::VINHO);
    let edge = k.basic(F::LARANJA);
    let step = k.toon(F::FERRUGEM);
    for (sx, sz) in [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
        let cx = sx * (h - 4.0);
        let cz = sz * (h - 4.0);
        k.block(cx, P1 - 0.3, cz, 8.0, 0.3, 8.0, &deck);
        k.deco(cx - sx * 4.0, P1 + 0.03, cz, 0.08, 0.06, 8.0, &edge);
        k.deco(cx, P1 + 0.03, cz - sz * 4.0, 8.0, 0.06, 0.08, &edge);
        if !(sx == 1.0 && sz == 1.0) {
            for (px, pz) in [(-3.5, -3.5), (3.5, -3.5), (-3.5, 3.5), (3.5, 3.5)] {
                k.block(cx + px, 0.0, cz + pz, 0.6, P1 - 0.3, 0.6, &pillar);
            }
        }
    }
    // Escadas encostadas nas paredes leste/oeste.
    let run = 0.8 * (P1 / 0.45).ceil();
    k.stairs(-h + 1.0, h - 8.0 - run, Dir::ZPos, P1, 2.0, &step, Some(&edge), 0.0);
    k.stairs(-h + 1.0, -(h - 8.0 - run), Dir::ZNeg, P1, 2.0, &step, Some(&edge), 0.0);
    k.stairs(h - 1.0, -(h - 8.0 - run), Dir::ZNeg, P1, 2.0, &step, Some(&edge), 0.0);
    k.stairs(h - 1.0, h - 8.0 - run, Dir::ZPos, P1, 2.0, &step, Some(&edge), 0.0);
    // Cano estreito (0,6 m) ligando NO e NE pela parede norte, a 3 m.
    let pipe = k.toon(F::FERRUGEM);
    k.block(0.0, P1 - 0.3, -h + 0.5, 2.0 * (h - 8.0), 0.3, 0.6, &pipe);
    k.deco(0.0, P1 + 0.05, -h + 0.85, 2.0 * (h - 8.0), 0.04, 0.04, &edge);
}

/// Torre central a 6 m sobre o cruzamento, com passarela desde a plataforma NE.
fn tower(k: &mut Kit) {
    let deck = k.panel(PanelOptions::new(F::VINHO, pal::NOITE, 2, 0.4, 35).rivets(), 3.0, 3.0);
    let pillar = k.toon(F::CARVAO);
    let edge = k.basic(F::LARANJA);
    k.block(0.0, P2 - 0.3, 0.0, 8.0, 0.3, 8.0, &deck);
    for (x, z) in [(-3.3, -3.3), (3.3, -3.3), (-3.3, 3.3), (3.3, 3.3)] {
        k.block(x, 0.0, z, 0.8, P2 - 0.3, 0.8, &pillar);
    }
    k.deco(0.0, P2 + 0.03, 4.0, 8.0, 0.06, 0.08, &edge);
    k.deco(0.0, P2 + 0.03, -4.0, 8.0, 0.06, 0.08, &edge);
    let step = k.toon(F::FERRUGEM);
    let h = k.half;
    let z = -13.0;
    k.stairs(h - 8.0, z, Dir::XNeg, P2, 1.6, &step, Some(&edge), P1);
    let end_x = h - 8.0 - 0.8 * ((P2 - P1) / 0.45).ceil();
    k.block((4.0 + end_x) / 2.0, P2 - 0.3, (z - 0.8 - 2.0) / 2.0, end_x - 4.0, 0.3, -(z - 0.8) - 2.0, &deck);
}

/// Fornos: blocos grandes com boca acesa.
fn furnaces(k: &mut Kit) {
    let body = k.panel(PanelOptions::new(F::VINHO, pal::NOITE, 2, 0.8, 36).pattern(Pattern::Pipes), 2.0, 2.0);
    let mouth = k.basic(F::BRASA);
    for (x, z) in [(-9.0, -8.0), (9.0, 8.0), (13.5, 7.5), (-8.0, 9.0)] {
        k.block(x, 0.0, z, 3.2, 3.6, 3.2, &body);
        k.deco(x, 1.0, z + if z < 0.0 { 1.62 } else { -1.62 }, 1.6, 0.9, 0.04, &mouth);
        k.block(x, 3.6, z, 1.0, 2.4, 1.0, &body);
    }
}

/// Sala debaixo da plataforma SE, com fresta no lado oeste junto à parede sul.
fn secret_room(k: &mut Kit, light: &mut SceneLighting) {
    let h = k.half;
    let wall = k.toon(F::FERRUGEM);
    let (x0, z0) = (h - 8.0, h - 8.0);
    let hh = P1 - 0.3;
    k.block(x0 + 4.0, 0.0, z0, 8.0, hh, 0.3, &wall);
    k.block(x0, 0.0, z0 + 3.45, 0.3, hh, 6.9, &wall);
    let crate_m = k.toon(F::VINHO);
    k.block(x0 - 1.4, 0.0, h - 1.0, 1.2, 1.2, 1.2, &crate_m);
    k.block(x0 - 1.4, 1.2, h - 1.2, 0.8, 0.8, 0.8, &crate_m);
    point(light, F::LARANJA, 6.0, 6.0, 2.0, Vec3::new(x0 + 4.0, 2.0, z0 + 4.0));
    k.station(Vec3::new(x0 + 4.5, 0.0, z0 + 4.5), F::LIMA);
    // E outra no alto da torre.
    k.station(Vec3::new(-2.5, P2, 2.5), F::LIMA);
}

fn crates(k: &mut Kit) {
    let m = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.6, 37).rivets(), 1.0, 1.0);
    for (x, z) in [(-5.0, -14.0), (6.0, -6.0), (-14.0, 5.0), (5.0, 14.0), (-5.0, 5.5), (12.0, -5.0), (-6.0, -10.0), (3.0, 9.0)] {
        let s = k.range(0.9, 1.3);
        k.block(x, 0.0, z, s, s, s, &m);
        if k.rand() < 0.4 {
            k.block(x + 0.1, s, z - 0.1, s * 0.7, s * 0.7, s * 0.7, &m);
        }
    }
}

/// Três válvulas: no chão (NO), na plataforma SO (3 m) e no alto da torre (6 m).
fn valves(k: &mut Kit, x: &mut MapExtras) {
    let h = k.half;
    let pipe = k.toon(pal::LILAS);
    for p in [Vec3::new(-13.0, 0.0, -4.5), Vec3::new(-(h - 4.0), P1, h - 4.0), Vec3::new(2.5, P2, -2.5)] {
        x.valve_spots.push(p);
        k.deco(p.x, p.y + 0.6, p.z, 0.3, 1.2, 0.3, &pipe);
        let m = k.basic(F::TURQUESA);
        let wheel = k.mesh(
            meshes::torus(0.45, 0.08, 4, 8),
            &m,
            Transform::from_xyz(p.x, p.y + 1.3, p.z).with_rotation(Quat::from_rotation_y(std::f32::consts::FRAC_PI_4)),
        );
        x.valves.push((wheel, m.h.clone(), 0));
    }
}
