//! Arena 1-5, Mercado Noturno (porta de `src/game/world/NightMarket.ts`):
//! barracas em duas colunas (oeste e leste), com telhados ligados por tábuas
//! que viram rota alta, e duas no sul. O elevador de carga fica no norte:
//! segurar a plataforma até ele chegar traz o Carregador. Caixotes empilhados
//! levam aos telhados; da coluna leste, uma tábua leva ao jirau escondido no
//! canto nordeste (estação de vida).

use bevy::prelude::*;

use super::{base_light, point};
use crate::arena::Level;
use crate::levels::MapExtras;
use crate::mapkit::Kit;
use crate::materials::{SceneLighting, WorldMaterial};
use crate::meshes;
use crate::palette as pal;
use crate::textures::{PanelOptions, Pattern};

/// Altura do topo dos telhados das barracas (m).
const ROOF: f32 = 2.7;
pub const AWNINGS: [u32; 6] = [pal::MAGENTA, pal::TURQUESA, pal::LARANJA, pal::LIMA, pal::VIOLETA, pal::ROSA];
const ELEVATOR: Vec3 = Vec3::new(0.0, 0.0, -14.0);
const BOSS: Vec3 = Vec3::new(0.0, 0.0, -9.0);

pub fn lighting() -> SceneLighting {
    let mut l = base_light(pal::LAVANDA, pal::BERINJELA, 0.9, pal::BERINJELA, 0.8, Some((pal::ROSA, 0.7, Vec3::new(-8.0, 30.0, 12.0))));
    for (c, x, z) in [(pal::MAGENTA, -10.0, -2.0), (pal::TURQUESA, 10.0, -2.0), (pal::LARANJA, -10.0, 10.0), (pal::LIMA, 10.0, 10.0)] {
        point(&mut l, c, 10.0, 14.0, 1.6, Vec3::new(x, 4.0, z));
    }
    point(&mut l, pal::LARANJA, 12.0, 12.0, 1.6, Vec3::new(0.0, 4.0, -15.0));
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
    let mut k = Kit::new(commands, meshes, mats, images, light, root, 1505);
    let mut x = MapExtras::default();
    let h = k.half;
    let spawn = Vec3::new(0.0, 1.65, h - 3.0);
    x.elevator_spot = Some(ELEVATOR);
    x.boss_spot = Some(BOSS);

    let floor = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 3, 0.6, 151).pattern(Pattern::Tiles), h / 2.0, h / 2.0);
    k.floor(&floor);
    let wall = k.panel(PanelOptions::new(pal::VINHO, pal::NOITE, 2, 0.6, 152), 10.0, 1.0);
    k.outer_walls(&wall, 8.0);
    k.stars(800);

    let mut n = 0;
    for s in [-1.0f32, 1.0] {
        for z in [-6.0, 1.0, 8.0] {
            stall(&mut k, s * 14.0, z, n);
            n += 1;
        }
        // Tábuas entre os telhados da coluna.
        let plank = k.toon(pal::PESSEGO);
        for z in [-2.5, 4.5] {
            k.block(s * 14.0, ROOF - 0.12, z, 0.9, 0.12, 4.6, &plank);
        }
        // Caixotes para subir: 0,9 m, 1,8 m e o telhado.
        let crate_m = k.toon(pal::PESSEGO);
        k.block(s * 11.5, 0.0, 10.3, 1.0, 0.9, 1.0, &crate_m);
        k.block(s * 12.6, 0.0, 10.3, 1.0, 1.8, 1.0, &crate_m);
    }
    for sx in [-7.0, 7.0] {
        stall(&mut k, sx, 15.0, n);
        n += 1;
    }
    loft(&mut k);
    elevator(&mut k, &mut x);
    lantern_strings(&mut k, &mut x);
    let enemy_spawns = [(-8.0, -12.0), (8.0, -12.0), (-14.0, 13.0), (14.0, 13.0), (-6.0, 4.0), (6.0, 4.0), (0.0, 10.0), (-17.0, -16.0), (17.0, 17.0)]
        .into_iter()
        .map(|(a, b)| Vec3::new(a, 3.5, b))
        .collect();
    Level { colliders: k.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: h, enemy_spawns, stations: k.stations, extras: x }
}

/// Barraca: balcão, fundo, 4 postes e telhado de lona (andável).
fn stall(k: &mut Kit, x: f32, z: f32, i: usize) {
    let wood = k.toon(pal::VINHO);
    let pole = k.toon(pal::NOITE);
    let awning = k.toon(AWNINGS[i % AWNINGS.len()]);
    let goods = k.basic(AWNINGS[(i + 3) % AWNINGS.len()]);
    let side = if x.abs() > 10.0 { x.signum() } else { 0.0 };
    let col = side != 0.0;
    // Balcão virado para o centro da arena.
    let (fx, fz) = if col { (x - side * 1.1, z) } else { (x, z - 1.0) };
    k.block(fx, 0.0, fz, if col { 1.0 } else { 3.2 }, 1.1, if col { 3.2 } else { 1.0 }, &wood);
    k.deco(fx, 1.2, fz, if col { 0.6 } else { 2.6 }, 0.18, if col { 2.6 } else { 0.6 }, &goods);
    // Fundo.
    let (bx, bz) = if col { (x + side * 1.5, z) } else { (x, z + 1.2) };
    k.block(bx, 0.0, bz, if col { 0.2 } else { 3.4 }, ROOF - 0.15, if col { 3.4 } else { 0.2 }, &wood);
    for dx in [-1.6, 1.6] {
        for dz in [-1.2, 1.2] {
            k.deco(x + dx, (ROOF - 0.15) / 2.0, z + dz, 0.12, ROOF - 0.15, 0.12, &pole);
        }
    }
    k.block(x, ROOF - 0.15, z, 3.4, 0.15, if col { 3.4 } else { 2.6 }, &awning);
}

/// Jirau no canto nordeste, na altura dos telhados, com estação de vida.
fn loft(k: &mut Kit) {
    let h = k.half;
    let m = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.4, 153).pattern(Pattern::Grate), 2.0, 2.0);
    k.block(h - 2.0, ROOF - 0.15, -11.0, 4.0, 0.15, 5.0, &m);
    let plank = k.toon(pal::PESSEGO);
    k.block(14.0, ROOF - 0.12, -8.6, 0.9, 0.12, 2.2, &plank);
    k.block(16.2, ROOF - 0.12, -9.4, 3.6, 0.12, 0.9, &plank);
    k.station(Vec3::new(h - 1.8, ROOF, -12.0), pal::LIMA);
}

/// Elevador de carga no norte: poço, portas e a plataforma a segurar.
fn elevator(k: &mut Kit, x: &mut MapExtras) {
    let h = k.half;
    let frame = k.toon(pal::NOITE);
    for fx in [-3.0, 3.0] {
        k.block(fx, 0.0, -h + 1.0, 0.8, 7.0, 2.0, &frame);
    }
    k.deco(0.0, 7.2, -h + 1.0, 6.8, 0.6, 2.0, &frame);
    let doors = k.toon(pal::AMEIXA);
    for dx in [-1.3, 1.3] {
        k.deco(dx, 3.2, -h + 0.3, 2.5, 6.4, 0.2, &doors);
    }
    let lamp = k.basic(pal::LARANJA);
    k.deco(0.0, 6.8, -h + 0.45, 0.6, 0.3, 0.1, &lamp);
    // Plataforma listrada (laranja e noite) com o anel que acende.
    let stripe = k.basic(pal::LARANJA);
    let dark = k.basic(pal::NOITE);
    let p = ELEVATOR;
    for i in 0..6 {
        k.deco(p.x - 2.5 + i as f32, 0.02, p.z, 0.5, 0.02, 5.0, if i % 2 == 1 { &dark } else { &stripe });
    }
    let pad = k.basic(pal::AMEIXA);
    k.mesh(meshes::ring(2.6, 3.0, 16), &pad, Transform::from_xyz(p.x, 0.04, p.z).with_rotation(Quat::from_rotation_x(-std::f32::consts::FRAC_PI_2)));
    x.exit_mat = Some(pad.h.clone());
    x.pad = true;
}

/// Varais de lanternas cruzando o corredor central.
fn lantern_strings(k: &mut Kit, x: &mut MapExtras) {
    let wire = k.basic(pal::NOITE);
    let mut n = 0;
    for z in [-4.0, 3.0, 10.0] {
        k.deco(0.0, 4.6, z, 24.0, 0.04, 0.04, &wire);
        let mut lx = -10.0;
        while lx <= 10.0 {
            let m = k.basic(AWNINGS[n % AWNINGS.len()]);
            k.mesh(meshes::boxy(0.35, 0.45, 0.35), &m, Transform::from_xyz(lx, 4.3 - (n % 2) as f32 * 0.15, z));
            x.lanterns.push(m.h.clone());
            n += 1;
            lx += 2.5;
        }
    }
}
