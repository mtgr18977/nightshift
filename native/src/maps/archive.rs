//! Fase 4, Arquivo (porta de `src/game/world/Archive.ts`): labirinto 9×9 de
//! racks de servidor (células de 4 m), gerado por busca em profundidade com
//! semente; depois 15% das paredes internas caem para criar laços. Escuro: só
//! a lanterna e os LEDs iluminam. Entre o labirinto e a parede da sala sobra um
//! corredor de 2 m; duas paredes da borda são falsas e levam até ele.

use std::collections::VecDeque;

use bevy::prelude::*;

use super::{base_light, point};
use crate::arena::Level;
use crate::levels::colors::archive as AR;
use crate::levels::{MapExtras, Maze};
use crate::mapkit::{Kit, M};
use crate::materials::{self, Kind, SceneLighting, WorldMaterial};
use crate::meshes;
use crate::palette as pal;
use crate::textures::{PanelOptions, Pattern, rack_texture};

const COLS: usize = 9;
const ROWS: usize = 9;
const CELL: f32 = 4.0;
const WALL_H: f32 = 3.2;
const WALL_T: f32 = 0.4;

pub fn lighting() -> SceneLighting {
    base_light(AR::LAVANDA, pal::NOITE, 0.6, pal::BERINJELA, 0.5, None)
}

fn center(col: usize, row: usize) -> (f32, f32) {
    (-(COLS as f32 * CELL) / 2.0 + CELL / 2.0 + col as f32 * CELL, -(ROWS as f32 * CELL) / 2.0 + CELL / 2.0 + row as f32 * CELL)
}

pub fn build(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    images: &mut Assets<Image>,
    light: &mut SceneLighting,
    root: Entity,
) -> Level {
    let mut k = Kit::new(commands, meshes, mats, images, light, root, 4041);
    let mut x = MapExtras::default();
    let start = (4usize, ROWS - 1);
    let (sx, sz) = center(start.0, start.1);
    let spawn = Vec3::new(sx, 1.65, sz);
    x.exit_spot = Some(Vec3::new(sx, 0.0, sz));

    let walls = carve(&mut k);
    x.maze = Some(Maze {
        cols: COLS,
        rows: ROWS,
        cell: CELL,
        origin: Vec2::new(-(COLS as f32 * CELL) / 2.0, -(ROWS as f32 * CELL) / 2.0),
        walls: walls.clone(),
    });

    let floor = k.panel(PanelOptions::new(AR::GRAFITE, pal::NOITE, 2, 0.6, 41).pattern(Pattern::Tiles), 20.0, 20.0);
    k.floor(&floor);
    let room = k.toon(AR::GRAFITE);
    k.outer_walls(&room, 5.0);
    k.stars(400);

    build_walls(&mut k, &mut x, &walls);
    place_cores(&mut k, &mut x, &walls, start, light);
    let exit = k.basic(AR::CINZA);
    let pad = meshes::ring(0.9, 1.4, 8);
    k.mesh(pad, &exit, Transform::from_xyz(sx, 0.03, sz).with_rotation(Quat::from_rotation_x(-std::f32::consts::FRAC_PI_2)));
    x.exit_mat = Some(exit.h.clone());
    secret_ring(&mut k, light);

    let mut enemy_spawns = vec![];
    for r in (0..ROWS).step_by(2) {
        for c in (0..COLS).step_by(2) {
            if (c as i32 - start.0 as i32).abs() + (r as i32 - start.1 as i32).abs() < 3 {
                continue;
            }
            let (cx, cz) = center(c, r);
            enemy_spawns.push(Vec3::new(cx, 2.2, cz));
        }
    }
    Level { colliders: k.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: 20.0, enemy_spawns, stations: k.stations, extras: x }
}

/// Labirinto por busca em profundidade, depois laços. Paredes por célula: N, L, S, O.
fn carve(k: &mut Kit) -> Vec<[bool; 4]> {
    let mut walls = vec![[true; 4]; COLS * ROWS];
    let mut seen = vec![false; COLS * ROWS];
    let mut stack = vec![0usize];
    seen[0] = true;
    // (dc, dr, parede aqui, parede no vizinho)
    let dirs: [(i32, i32, usize, usize); 4] = [(0, -1, 0, 2), (1, 0, 1, 3), (0, 1, 2, 0), (-1, 0, 3, 1)];
    while let Some(&cur) = stack.last() {
        let c = (cur % COLS) as i32;
        let r = (cur / COLS) as i32;
        let opts: Vec<_> = dirs
            .iter()
            .filter(|(dc, dr, _, _)| {
                let (nc, nr) = (c + dc, r + dr);
                nc >= 0 && nc < COLS as i32 && nr >= 0 && nr < ROWS as i32 && !seen[nr as usize * COLS + nc as usize]
            })
            .copied()
            .collect();
        if opts.is_empty() {
            stack.pop();
            continue;
        }
        let (dc, dr, wi, nw) = opts[(k.rand() * opts.len() as f32).floor() as usize];
        let next = (r + dr) as usize * COLS + (c + dc) as usize;
        walls[cur][wi] = false;
        walls[next][nw] = false;
        seen[next] = true;
        stack.push(next);
    }
    for r in 0..ROWS {
        for c in 0..COLS {
            let i = r * COLS + c;
            if c < COLS - 1 && walls[i][1] && k.rand() < 0.15 {
                walls[i][1] = false;
                walls[i + 1][3] = false;
            }
            if r < ROWS - 1 && walls[i][2] && k.rand() < 0.15 {
                walls[i][2] = false;
                walls[i + COLS][0] = false;
            }
        }
    }
    walls
}

/// Distância em passos (busca em largura) de `from` até cada célula.
fn distances(walls: &[[bool; 4]], from: usize) -> Vec<i32> {
    let mut d = vec![-1; COLS * ROWS];
    d[from] = 0;
    let mut q = VecDeque::from([from]);
    while let Some(cur) = q.pop_front() {
        let c = cur % COLS;
        let r = cur / COLS;
        let w = walls[cur];
        let nbs = [
            (!w[0] && r > 0, cur.wrapping_sub(COLS)),
            (!w[1] && c < COLS - 1, cur + 1),
            (!w[2] && r < ROWS - 1, cur + COLS),
            (!w[3] && c > 0, cur.wrapping_sub(1)),
        ];
        for (ok, n) in nbs {
            if ok && d[n] < 0 {
                d[n] = d[cur] + 1;
                q.push_back(n);
            }
        }
    }
    d
}

fn build_walls(k: &mut Kit, x: &mut MapExtras, walls: &[[bool; 4]]) {
    let ox = -(COLS as f32 * CELL) / 2.0;
    let oz = -(ROWS as f32 * CELL) / 2.0;
    let leds = [AR::TURQUESA, AR::MENTA, AR::ROSA, AR::LAVANDA];
    let racks: Vec<(Handle<Image>, M)> = (0..3)
        .map(|i| {
            let img = k.images.add(rack_texture(97 + i * 13, AR::GRAFITE, leds));
            let m = k.textured(img.clone(), 1.0, 1.0);
            (img, m)
        })
        .collect();
    let top = k.toon(AR::CINZA);
    let mut n = 0usize;
    let mut seg = |k: &mut Kit, x: &mut MapExtras, px: f32, pz: f32, along_x: bool, key: (char, usize, usize)| {
        let w = if along_x { CELL + WALL_T } else { WALL_T };
        let d = if along_x { WALL_T } else { CELL + WALL_T };
        let (img, m) = &racks[n % racks.len()];
        n += 1;
        if key == ('W', 0, 3) || key == ('E', 8, 6) {
            // Parede falsa: mesma cara, um brilho rosa que pisca, e não colide.
            let fm = k.mats.add(materials::make(&k.light, Kind::Toon, 0xffffff, Some((AR::ROSA, 0.05)), Some(img.clone())));
            x.fake_walls.push(fm.clone());
            let fm = M { h: fm, rep: Vec2::ONE };
            k.deco(px, WALL_H / 2.0, pz, w, WALL_H, d, &fm);
        } else {
            k.block(px, 0.0, pz, w, WALL_H, d, m);
        }
        k.deco(px, WALL_H + 0.04, pz, w, 0.08, d, &top);
    };
    for r in 0..ROWS {
        for c in 0..COLS {
            let wl = walls[r * COLS + c];
            let x0 = ox + c as f32 * CELL;
            let z0 = oz + r as f32 * CELL;
            if wl[0] {
                seg(k, x, x0 + CELL / 2.0, z0, true, ('N', c, r));
            }
            if wl[3] {
                seg(k, x, x0, z0 + CELL / 2.0, false, ('W', c, r));
            }
            if c == COLS - 1 && wl[1] {
                seg(k, x, x0 + CELL, z0 + CELL / 2.0, false, ('E', c, r));
            }
            if r == ROWS - 1 && wl[2] {
                seg(k, x, x0 + CELL / 2.0, z0 + CELL, true, ('S', c, r));
            }
        }
    }
}

/// Três núcleos nas células mais distantes da entrada (e longe um do outro).
fn place_cores(k: &mut Kit, x: &mut MapExtras, walls: &[[bool; 4]], start: (usize, usize), light: &mut SceneLighting) {
    let d = distances(walls, start.1 * COLS + start.0);
    let mut cells: Vec<(usize, i32)> = d.iter().copied().enumerate().collect();
    // Ordem estável, como o sort do JavaScript.
    cells.sort_by(|a, b| b.1.cmp(&a.1));
    let mut chosen: Vec<usize> = vec![];
    for (i, _) in cells {
        if chosen.len() >= 3 {
            break;
        }
        let (c, r) = ((i % COLS) as i32, (i / COLS) as i32);
        if chosen.iter().all(|&j| ((j % COLS) as i32 - c).abs() + ((j / COLS) as i32 - r).abs() >= 4) {
            chosen.push(i);
        }
    }
    let m = k.basic(AR::TURQUESA);
    for i in chosen {
        let (cx, cz) = center(i % COLS, i / COLS);
        x.core_spots.push(Vec3::new(cx, 0.0, cz));
        let e = k.mesh(meshes::octahedron(0.4), &m, Transform::from_xyz(cx, 1.2, cz));
        x.cores.push(e);
        x.core_lights.push(point(light, AR::TURQUESA, 8.0, 7.0, 2.0, Vec3::new(cx, 1.6, cz)));
    }
}

/// Corredor de 2 m em volta do labirinto, com estações de vida em dois cantos.
fn secret_ring(k: &mut Kit, light: &mut SceneLighting) {
    let h = k.half;
    let lamp = k.basic(AR::MAGENTA);
    for (px, pz) in [(-h + 1.0, -h + 1.0), (h - 1.0, h - 1.0), (-h + 1.0, h - 1.0), (h - 1.0, -h + 1.0)] {
        k.deco(px, 3.5, pz, 0.4, 0.1, 0.4, &lamp);
        point(light, AR::MAGENTA, 5.0, 7.0, 2.0, Vec3::new(px, 3.0, pz));
    }
    k.station(Vec3::new(-h + 1.0, 0.0, -h + 1.0), AR::MENTA);
    k.station(Vec3::new(h - 1.0, 0.0, h - 1.0), AR::MENTA);
}
