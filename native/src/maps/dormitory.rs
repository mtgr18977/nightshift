//! Arena 1-3, Dormitórios (porta de `src/game/world/Dormitory.ts`): corredor
//! central norte-sul com 4 quartos de cada lado, separados por paredes de
//! 3,5 m, sem teto. O cartão de acesso fica na escrivaninha de um quarto
//! sorteado a cada partida; com ele, a porta no fim do corredor libera a saída.
//! Segredo: rouparia com estação de vida atrás de um guarda-roupa no quarto
//! noroeste.

use bevy::prelude::*;

use super::{base_light, point};
use crate::arena::Level;
use crate::levels::MapExtras;
use crate::mapkit::Kit;
use crate::materials::{SceneLighting, WorldMaterial};
use crate::meshes;
use crate::palette as pal;
use crate::textures::{PanelOptions, Pattern};

const WALL_H: f32 = 3.5;
const WALL_T: f32 = 0.3;
/// Meia largura do corredor central (m).
const HALL: f32 = 3.0;
/// Cor da saída antes do cartão (a animação fica em `levels::animate_map`).
const EXIT_OFF: u32 = 0x5e5a78;

pub fn lighting() -> SceneLighting {
    let mut l = base_light(pal::LAVANDA, pal::BERINJELA, 1.1, pal::BERINJELA, 0.8, Some((pal::PESSEGO, 0.8, Vec3::new(-10.0, 30.0, 8.0))));
    // Luminárias do corredor, uma na frente de cada par de portas.
    for r in 0..4 {
        point(&mut l, pal::PESSEGO, 6.0, 12.0, 1.6, Vec3::new(0.0, 3.0, -15.0 + r as f32 * 10.0));
    }
    l
}

/// Quarto i (0-3 oeste, 4-7 leste, de norte para sul): lado e centro em z.
fn room_at(i: usize) -> (f32, f32) {
    (if i < 4 { -1.0 } else { 1.0 }, -15.0 + (i % 4) as f32 * 10.0)
}

fn desk_spot(i: usize) -> (f32, f32) {
    let (s, zc) = room_at(i);
    (s * 8.5, zc - 4.45)
}

/// Sorteia o quarto do cartão (a cada partida, como `Math.random` na web).
fn pick_room() -> usize {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_nanos() ^ d.as_secs() as u32).unwrap_or(0);
    let mut r = crate::rng::Rng::new(t | 1);
    ((r.next() * 8.0) as usize).min(7)
}

pub fn build(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    images: &mut Assets<Image>,
    light: &mut SceneLighting,
    root: Entity,
) -> Level {
    let mut k = Kit::new(commands, meshes, mats, images, light, root, 1303);
    let mut x = MapExtras::default();
    let h = k.half;
    let spawn = Vec3::new(0.0, 1.65, h - 2.5);
    let exit = Vec3::new(0.0, 0.0, -h + 1.5);
    x.exit_spot = Some(exit);

    let floor = k.panel(PanelOptions::new(pal::AMEIXA, pal::NOITE, 2, 0.5, 131).pattern(Pattern::Tiles), h / 2.0, h / 2.0);
    k.floor(&floor);
    let outer = k.panel(PanelOptions::new(pal::VINHO, pal::NOITE, 2, 0.6, 132), 10.0, 1.0);
    k.outer_walls(&outer, 7.0);
    k.stars(500);

    walls(&mut k);
    for i in 0..8 {
        room(&mut k, i);
    }
    closet(&mut k, light);

    // Porta trancada no fim do corredor e a placa de saída no chão.
    let door = k.toon(pal::AMEIXA);
    k.deco(0.0, 1.5, -h + 0.1, 2.6, 3.0, 0.15, &door);
    let exit_m = k.basic(EXIT_OFF);
    k.deco(0.0, 3.15, -h + 0.12, 2.8, 0.15, 0.17, &exit_m);
    k.mesh(meshes::ring(0.9, 1.4, 8), &exit_m, Transform::from_xyz(exit.x, 0.03, exit.z).with_rotation(Quat::from_rotation_x(-std::f32::consts::FRAC_PI_2)));
    x.exit_mat = Some(exit_m.h.clone());

    // Cartão de acesso na escrivaninha do quarto sorteado.
    let (cx, cz) = desk_spot(pick_room());
    x.core_spots.push(Vec3::new(cx, 0.0, cz));
    let card = k.basic(pal::MAGENTA);
    let e = k.mesh(meshes::boxy(0.5, 0.32, 0.04), &card, Transform::from_xyz(cx, 1.2, cz));
    x.cores.push(e);
    x.core_lights.push(point(light, pal::MAGENTA, 6.0, 6.0, 2.0, Vec3::new(cx, 1.6, cz)));

    let mut enemy_spawns: Vec<Vec3> = (0..8)
        .map(|i| {
            let (s, zc) = room_at(i);
            Vec3::new(s * 13.0, 2.5, zc)
        })
        .collect();
    enemy_spawns.push(Vec3::new(0.0, 3.0, -8.0));
    enemy_spawns.push(Vec3::new(0.0, 3.0, 4.0));
    Level { colliders: k.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: h, enemy_spawns, stations: k.stations, extras: x }
}

/// Paredes do corredor (com uma porta por quarto) e divisórias entre quartos.
fn walls(k: &mut Kit) {
    let h = k.half;
    let m = k.panel(PanelOptions::new(pal::LILAS, pal::AMEIXA, 2, 0.4, 133), 4.0, 1.0);
    let trim = k.basic(pal::LIMA);
    let door = 1.8;
    for s in [-1.0f32, 1.0] {
        let mut z0 = -h;
        for r in 0..4 {
            let zc = -15.0 + r as f32 * 10.0;
            let z1 = zc - door / 2.0;
            k.block(s * HALL, 0.0, (z0 + z1) / 2.0, WALL_T, WALL_H, z1 - z0, &m);
            // Batentes acesos marcam as portas.
            for dz in [-door / 2.0, door / 2.0] {
                k.deco(s * HALL, WALL_H - 0.4, zc + dz, WALL_T + 0.06, 0.06, 0.12, &trim);
            }
            z0 = zc + door / 2.0;
        }
        k.block(s * HALL, 0.0, (z0 + h) / 2.0, WALL_T, WALL_H, h - z0, &m);
        for z in [-10.0, 0.0, 10.0] {
            k.block(s * (HALL + h) / 2.0, 0.0, z, h - HALL, WALL_H, WALL_T, &m);
        }
    }
    let runner = k.basic(pal::BERINJELA);
    k.deco(0.0, 0.01, 0.0, 1.2, 0.02, 2.0 * h - 2.0, &runner);
}

/// Dois beliches na parede de fora, armários, escrivaninha e tapete.
fn room(k: &mut Kit, i: usize) {
    let h = k.half;
    let (s, zc) = room_at(i);
    let frame = k.toon(pal::AMEIXA);
    let mattress = k.toon(pal::CREME);
    let locker = k.toon(pal::TURQUESA);
    let desk = k.toon(pal::PESSEGO);
    let rugs = [pal::CORAL, pal::LIMA, pal::VIOLETA, pal::LARANJA, pal::ROSA, pal::TURQUESA, pal::MAGENTA, pal::LAVANDA];
    let bx = s * (h - 1.1);
    for dz in [1.0, 3.6] {
        let z = zc + dz;
        k.block(bx, 0.0, z, 2.0, 0.45, 0.9, &frame);
        k.deco(bx, 0.5, z, 1.9, 0.1, 0.85, &mattress);
        k.block(bx, 1.35, z, 2.0, 0.15, 0.9, &frame);
        k.deco(bx, 1.55, z, 1.9, 0.1, 0.85, &mattress);
        for px in [-0.95, 0.95] {
            for pz in [-0.42, 0.42] {
                k.deco(bx + px, 0.9, z + pz, 0.08, 1.8, 0.08, &frame);
            }
        }
    }
    for lx in [9.0, 10.0] {
        k.block(s * lx, 0.0, zc + 4.55, 0.9, 2.0, 0.6, &locker);
    }
    let (dx, dz) = desk_spot(i);
    k.block(dx, 0.0, dz - 0.25, 1.6, 0.75, 0.8, &desk);
    k.block(dx, 0.0, dz + 0.45, 0.5, 0.45, 0.5, &frame);
    let rug = k.basic(rugs[i]);
    k.deco(s * 13.0, 0.015, zc, 3.0, 0.02, 2.0, &rug);
}

/// Rouparia escondida no quarto noroeste (x -20..-17, z -20..-17).
fn closet(k: &mut Kit, light: &mut SceneLighting) {
    let h = k.half;
    let m = k.toon(pal::LILAS);
    let x1 = -h + 3.0;
    let z1 = -h + 3.0;
    let gap = 1.1;
    k.block(x1, 0.0, (-h + z1) / 2.0, WALL_T, WALL_H, 3.0, &m);
    let wall_w = x1 - gap + h;
    k.block(-h + wall_w / 2.0, 0.0, z1, wall_w, WALL_H, WALL_T, &m);
    // Guarda-roupa afastado da parede: a fresta fica atrás dele.
    let wardrobe = k.toon(pal::VINHO);
    k.block(-h + 1.8, 0.0, z1 + 1.3, 2.0, 2.4, 0.6, &wardrobe);
    let shelf = k.toon(pal::AMEIXA);
    k.block(-h + 0.4, 0.0, -h + 1.5, 0.6, 2.2, 2.6, &shelf);
    point(light, pal::LIMA, 5.0, 5.0, 2.0, Vec3::new(-h + 1.5, 2.6, -h + 1.5));
    k.station(Vec3::new(-h + 1.6, 0.0, -h + 1.6), pal::LIMA);
}
