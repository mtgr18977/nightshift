//! Fase 2, Estufa (porta de `src/game/world/Greenhouse.ts`): jardim
//! hidropônico gerado por semente numa grade 6×6 de células de 6 m. Cada
//! célula sorteia canteiro baixo (cobertura, dá para pular), folhagem alta
//! (esconde, mas não para tiro), tanque d'água (sólido) ou vazio. Três
//! colmeias, uma cabana escondida no canto noroeste e uma passarela a 3 m.

use std::collections::BTreeMap;

use bevy::prelude::*;

use super::{base_light, point};
use crate::arena::{Aabb, Level};
use crate::config::arena as A;
use crate::levels::colors::green as G;
use crate::levels::MapExtras;
use crate::mapkit::{Kit, M};
use crate::materials::{SceneLighting, WorldMaterial};
use crate::meshes;
use crate::palette as pal;
use crate::textures::{PanelOptions, Pattern};

const CELL: f32 = 6.0;
const GRID: usize = 6;

#[derive(Clone, Copy, PartialEq)]
enum Cell {
    Empty,
    Bed,
    Foliage,
    Tank,
    Hive,
    Shed,
}

pub fn lighting() -> SceneLighting {
    let mut l = base_light(G::LAVANDA, G::FOLHA, 1.1, pal::BERINJELA, 0.8, Some((pal::CREME, 1.3, Vec3::new(-10.0, 30.0, 6.0))));
    let h = A::SIZE / 2.0 - 6.0;
    for (x, z) in [(-h, -h), (h, -h), (-h, h), (h, h), (0.0, 0.0)] {
        point(&mut l, if x == 0.0 { G::PESSEGO } else { G::ROSA }, 26.0, 20.0, 1.6, Vec3::new(x, 5.2, z));
    }
    l
}

fn cell_center(col: usize, row: usize) -> (f32, f32) {
    let start = -(GRID as f32 * CELL) / 2.0 + CELL / 2.0;
    (start + col as f32 * CELL, start + row as f32 * CELL)
}

/// Folhas agrupadas por cor (a web usava um InstancedMesh com cor por instância).
#[derive(Default)]
struct Leaves {
    by_color: BTreeMap<u32, Vec<Mesh>>,
}

impl Leaves {
    fn push(&mut self, k: &mut Kit, sprout: bool, x: f32, z: f32, hgt: f32, wid: f32, color: u32, lift: f32) {
        let ex = k.range(-0.25, 0.25);
        let ey = k.rand() * std::f32::consts::TAU;
        let ez = k.range(-0.25, 0.25);
        let base = if sprout {
            meshes::cone(0.18, 1.0, 4).translated_by(Vec3::Y * 0.5)
        } else {
            // Lâmina achatada (cone de 3 lados, fino em z).
            meshes::cone(0.3, 1.0, 3).scaled_by(Vec3::new(1.0, 1.0, 0.35)).translated_by(Vec3::Y * 0.5)
        };
        let tf = Transform::from_xyz(x, lift, z)
            .with_rotation(Quat::from_euler(EulerRot::XYZ, ex, ey, ez))
            .with_scale(Vec3::new(wid, hgt, wid));
        self.by_color.entry(color).or_default().push(base.transformed_by(tf));
    }

    fn spawn(self, k: &mut Kit) {
        for (color, parts) in self.by_color {
            let mut it = parts.into_iter();
            let Some(mut acc) = it.next() else { continue };
            for p in it {
                let _ = acc.merge(&p);
            }
            let m = k.toon(color);
            k.mesh(acc, &m, Transform::default());
        }
    }
}

pub fn build(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    images: &mut Assets<Image>,
    light: &mut SceneLighting,
    root: Entity,
) -> Level {
    let mut k = Kit::new(commands, meshes, mats, images, light, root, 2027);
    let mut x = MapExtras::default();
    let half = k.half;
    let spawn = Vec3::new(0.0, 1.65, half - 2.5);

    let cells = plan_cells(&mut k, &mut x, 3);
    // Céu: estrelas (só o sorteio) e a lua rosada.
    k.stars(1200);
    let moon = k.basic(G::ROSA);
    // Sem neblina: a lua fica nítida lá no alto.
    if let Some(mut m) = k.mats.get_mut(&moon.h) {
        m.params.flags.y = 0.0;
    }
    let moon_mesh = meshes::icosahedron(14.0, 1);
    k.mesh(moon_mesh, &moon, Transform::from_xyz(60.0, 70.0, -110.0));

    floor(&mut k);
    walls(&mut k);
    roof(&mut k);
    build_cells(&mut k, &cells, light);
    catwalk(&mut k);

    let h = half - 2.0;
    let enemy_spawns = [(-h + 4.0, -h), (0.0, -h), (h - 4.0, -h), (-h, -4.0), (h - 3.0, -4.0), (-h, 6.0), (h - 3.0, 6.0)]
        .into_iter()
        .map(|(a, b)| Vec3::new(a, 2.5, b))
        .collect();
    Level { colliders: k.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: half, enemy_spawns, stations: k.stations, extras: x }
}

fn plan_cells(k: &mut Kit, x: &mut MapExtras, hive_count: usize) -> Vec<Cell> {
    let mut cells = vec![];
    for row in 0..GRID {
        for col in 0..GRID {
            let near_spawn = row >= GRID - 2 && (col == 2 || col == 3);
            let mut c = Cell::Empty;
            if !near_spawn {
                let r = k.rand();
                c = if r < 0.3 {
                    Cell::Bed
                } else if r < 0.62 {
                    Cell::Foliage
                } else if r < 0.74 {
                    Cell::Tank
                } else {
                    Cell::Empty
                };
            } else if row == GRID - 2 && k.rand() < 0.5 {
                c = Cell::Foliage;
            }
            cells.push(c);
        }
    }
    cells[0] = Cell::Shed;

    // Colmeias nas 4 linhas de cima, espalhadas.
    let mut candidates = vec![];
    for row in 0..GRID - 2 {
        for col in 0..GRID {
            candidates.push((col, row));
        }
    }
    let mut chosen: Vec<(usize, usize)> = vec![];
    let far: Vec<_> = candidates.iter().copied().filter(|&(col, row)| row == 0 && col > 0).collect();
    chosen.push(far[(k.rand() * far.len() as f32).floor() as usize]);
    while chosen.len() < hive_count {
        let mut best = candidates[0];
        let mut best_d = -1.0f32;
        for &c in &candidates {
            if c == (0, 0) {
                continue;
            }
            let d = chosen
                .iter()
                .map(|h| (h.0 as f32 - c.0 as f32).hypot(h.1 as f32 - c.1 as f32))
                .fold(f32::INFINITY, f32::min);
            let score = d + k.rand() * 0.6;
            if score > best_d {
                best_d = score;
                best = c;
            }
        }
        chosen.push(best);
    }
    for (col, row) in chosen {
        cells[row * GRID + col] = Cell::Hive;
        let (cx, cz) = cell_center(col, row);
        x.hive_spots.push(Vec3::new(cx, 0.0, cz));
    }
    cells
}

fn floor(k: &mut Kit) {
    let size = A::SIZE;
    let m = k.panel(PanelOptions::new(G::FOLHA, pal::NOITE, 4, 0.9, 71), size / 4.0, size / 4.0);
    k.floor(&m);
    // Trilhas de grade metálica entre as células.
    let grid = k.basic(pal::AMEIXA);
    let span = GRID as f32 * CELL;
    for i in 0..=GRID {
        let p = -span / 2.0 + i as f32 * CELL;
        k.deco(0.0, 0.01, p, span, 0.02, 0.12, &grid);
        k.deco(p, 0.01, 0.0, 0.12, 0.02, span, &grid);
    }
}

fn walls(k: &mut Kit) {
    let (size, h, t) = (A::SIZE, A::WALL_HEIGHT, A::WALL_THICKNESS);
    let half = size / 2.0;
    let glass = k.panel(PanelOptions::new(G::MUSGO, pal::NOITE, 3, 0.3, 83), size / 6.0, 1.0);
    let frame = k.toon(pal::AMEIXA);
    for (x, z, w, d) in [(0.0, -half - t / 2.0, size + 2.0 * t, t), (0.0, half + t / 2.0, size + 2.0 * t, t), (-half - t / 2.0, 0.0, t, size), (half + t / 2.0, 0.0, t, size)] {
        k.block(x, 0.0, z, w, h, d, &glass);
        let along_x = w > d;
        let inward = if along_x { -z.signum() } else { -x.signum() };
        let mut p = -half;
        while p <= half {
            let (pw, pd) = if along_x { (0.18, 0.12) } else { (0.12, 0.18) };
            let (px, pz) = if along_x { (p, z + inward * (t / 2.0 + 0.06)) } else { (x + inward * (t / 2.0 + 0.06), p) };
            k.deco(px, h / 2.0, pz, pw, h, pd, &frame);
            p += 4.0;
        }
        let (rw, rd) = if along_x { (size, 0.12) } else { (0.12, size) };
        let (rx, rz) = if along_x { (0.0, z + inward * (t / 2.0 + 0.06)) } else { (x + inward * (t / 2.0 + 0.06), 0.0) };
        k.deco(rx, 2.2, rz, rw, 0.14, rd, &frame);
    }
}

fn roof(k: &mut Kit) {
    let (size, h) = (A::SIZE, A::WALL_HEIGHT);
    let beam = k.toon(pal::AMEIXA);
    let lamp = k.basic(G::PESSEGO);
    let mut p = -size / 2.0;
    while p <= size / 2.0 {
        k.deco(0.0, h, p, size, 0.25, 0.25, &beam);
        p += 5.0;
    }
    let mut p = -size / 2.0;
    while p <= size / 2.0 {
        k.deco(p, h - 0.2, 0.0, 0.25, 0.25, size, &beam);
        p += 10.0;
    }
    for row in 0..GRID {
        for col in 0..GRID {
            if (row + col) % 2 == 1 {
                continue;
            }
            let (x, z) = cell_center(col, row);
            k.deco(x, 5.7, z, 2.2, 0.1, 0.35, &lamp);
            k.deco(x, 6.4, z, 0.04, 1.3, 0.04, &beam);
        }
    }
}

/// Cilindro sólido: visual + caixa envolvente (como o Box3.setFromObject).
fn cylinder_solid(k: &mut Kit, r_top: f32, r_bottom: f32, h: f32, seg: u32, pos: Vec3, m: &M) {
    k.mesh(meshes::cylinder(r_top, r_bottom, h, seg), m, Transform::from_translation(pos));
    let r = r_top.max(r_bottom);
    // Vértices do three.js: x = r·sen θ, z = r·cos θ, θ = i/seg · 2π.
    let (mut ex, mut ez) = (0.0f32, 0.0f32);
    for i in 0..seg {
        let a = i as f32 / seg as f32 * std::f32::consts::TAU;
        ex = ex.max((r * a.sin()).abs());
        ez = ez.max((r * a.cos()).abs());
    }
    k.colliders.push(Aabb { min: Vec3::new(pos.x - ex, pos.y - h / 2.0, pos.z - ez), max: Vec3::new(pos.x + ex, pos.y + h / 2.0, pos.z + ez) });
}

fn build_cells(k: &mut Kit, cells: &[Cell], light: &mut SceneLighting) {
    let bed_m = k.panel(PanelOptions::new(pal::VINHO, pal::NOITE, 2, 0.5, 91).pattern(Pattern::Brick), 1.0, 1.0);
    let soil = k.toon(pal::BERINJELA);
    let tank = k.toon(G::SALVIA);
    let band = k.toon(pal::LILAS);
    let pad = k.toon(pal::AMEIXA);
    let glow = k.basic(G::FRAMBOESA);
    let leaf_colors = [G::MUSGO, G::SALVIA, G::MUSGO, G::MENTA, G::FOLHA, G::SALVIA];
    let flower_colors = [G::ROSA, G::FRAMBOESA, G::PESSEGO];
    let mut leaves = Leaves::default();

    for row in 0..GRID {
        for col in 0..GRID {
            let kind = cells[row * GRID + col];
            let (cx, cz) = cell_center(col, row);
            let jx = k.range(-0.4, 0.4);
            let jz = k.range(-0.4, 0.4);
            match kind {
                Cell::Bed => {
                    let along_x = k.rand() < 0.5;
                    let (w, d) = if along_x { (4.2, 1.6) } else { (1.6, 4.2) };
                    let (bx, bz) = (cx + jx * 0.5, cz + jz * 0.5);
                    k.block(bx, 0.0, bz, w, 0.6, d, &bed_m);
                    k.deco(bx, 0.61, bz, w - 0.2, 0.04, d - 0.2, &soil);
                    let n = 8 + (k.rand() * 6.0).floor() as usize;
                    for i in 0..n {
                        let px = bx + k.range(-(w - 0.4) / 2.0, (w - 0.4) / 2.0);
                        let pz = bz + k.range(-(d - 0.4) / 2.0, (d - 0.4) / 2.0);
                        let flower = k.rand() < 0.25;
                        let hgt = k.range(0.3, 0.6);
                        let c = if flower { flower_colors[i % 3] } else { leaf_colors[i % leaf_colors.len()] };
                        leaves.push(k, true, px, pz, hgt, 1.0, c, 0.6);
                    }
                }
                Cell::Foliage => {
                    let n = 16 + (k.rand() * 10.0).floor() as usize;
                    for _ in 0..n {
                        let a = k.rand() * std::f32::consts::TAU;
                        let r = k.rand().sqrt() * 2.1;
                        let hgt = k.range(1.8, 3.2);
                        let wid = k.range(0.8, 1.5);
                        let c = if k.rand() < 0.08 { G::BROTO } else { leaf_colors[(k.rand() * leaf_colors.len() as f32).floor() as usize] };
                        leaves.push(k, false, cx + jx + a.cos() * r, cz + jz + a.sin() * r, hgt, wid, c, 0.0);
                    }
                }
                Cell::Tank => {
                    let p = Vec3::new(cx + jx, 1.3, cz + jz);
                    cylinder_solid(k, 1.1, 1.1, 2.6, 8, p, &tank);
                    for y in [0.5, 2.1] {
                        k.mesh(meshes::cylinder(1.16, 1.16, 0.14, 8), &band, Transform::from_xyz(p.x, y, p.z));
                    }
                }
                Cell::Hive => {
                    // Base da colmeia: canteiro redondo baixo com brilho; a colmeia nasce em cima.
                    cylinder_solid(k, 1.3, 1.5, 0.5, 6, Vec3::new(cx, 0.25, cz), &pad);
                    k.mesh(meshes::cylinder(1.32, 1.32, 0.06, 6), &glow, Transform::from_xyz(cx, 0.5, cz));
                    for i in 0..10 {
                        let a = i as f32 / 10.0 * std::f32::consts::TAU + k.rand() * 0.3;
                        let hgt = k.range(0.6, 1.4);
                        leaves.push(k, true, cx + a.cos() * 1.8, cz + a.sin() * 1.8, hgt, 1.2, if i % 3 == 0 { G::FRAMBOESA } else { G::FOLHA }, 0.0);
                    }
                }
                Cell::Shed => {
                    shed(k, cx, cz, &bed_m, &soil, light);
                    for i in 0..26 {
                        let a = k.range(-1.2, 1.2);
                        let r = k.range(2.4, 3.0);
                        let hgt = k.range(2.0, 3.0);
                        let wid = k.range(1.0, 1.5);
                        leaves.push(k, false, cx + a.cos() * r, cz + a.sin() * r, hgt, wid, leaf_colors[i % leaf_colors.len()], 0.0);
                    }
                }
                Cell::Empty => {
                    if k.rand() < 0.5 {
                        for i in 0..5 {
                            let px = cx + k.range(-2.0, 2.0);
                            let pz = cz + k.range(-2.0, 2.0);
                            let hgt = k.range(0.2, 0.5);
                            leaves.push(k, true, px, pz, hgt, 1.0, leaf_colors[i % leaf_colors.len()], 0.0);
                        }
                    }
                }
            }
        }
    }
    leaves.spawn(k);
}

/// Cabana 4 × 4 m com porta virada para leste e uma estação de vida dentro.
fn shed(k: &mut Kit, cx: f32, cz: f32, wall: &M, roof: &M, light: &mut SceneLighting) {
    let (s, h, t, door) = (4.0, 2.6, 0.2, 1.3);
    let seg = (s - door) / 2.0;
    for (x, z, w, d) in [
        (cx, cz - s / 2.0, s, t),
        (cx, cz + s / 2.0, s, t),
        (cx - s / 2.0, cz, t, s),
        (cx + s / 2.0, cz - s / 2.0 + seg / 2.0, t, seg),
        (cx + s / 2.0, cz + s / 2.0 - seg / 2.0, t, seg),
    ] {
        k.block(x, 0.0, z, w, h, d, wall);
    }
    k.block(cx, h, cz, s + 0.6, 0.2, s + 0.6, roof);
    point(light, G::PESSEGO, 6.0, 5.0, 2.0, Vec3::new(cx, h - 0.4, cz));
    k.station(Vec3::new(cx - 0.6, 0.0, cz), G::MENTA);
}

/// Passarela alta (3 m) ao longo da parede leste, com escada ao longo da parede sul.
fn catwalk(k: &mut Kit) {
    let top = 3.0;
    let x0 = 17.4;
    let x1 = k.half;
    let deck = k.toon(pal::AMEIXA);
    let rail = k.toon(pal::LILAS);
    let edge = k.basic(G::PESSEGO);
    let z_min = -18.0;
    let z_max = k.half;
    k.block((x0 + x1) / 2.0, top - 0.2, (z_min + z_max) / 2.0, x1 - x0, 0.2, z_max - z_min, &deck);
    let mut z = z_min + 1.0;
    while z < z_max {
        k.deco(x0 + 0.1, top / 2.0, z, 0.1, top, 0.1, &rail);
        k.deco(x0 + 0.1, top + 0.5, z, 0.06, 1.0, 0.06, &rail);
        z += 3.0;
    }
    k.deco(x0 + 0.1, top + 1.0, (z_min + z_max) / 2.0, 0.06, 0.06, z_max - z_min, &rail);
    k.deco(x0 + 0.02, top - 0.2, (z_min + z_max) / 2.0, 0.05, 0.05, z_max - z_min, &edge);
    let (steps, depth) = (7, 1.1);
    for i in 0..steps {
        let h = top / steps as f32 * (i + 1) as f32;
        let x = x0 - depth * (steps - i) as f32 + depth / 2.0;
        k.block(x, 0.0, k.half - 1.1, depth, h, 2.2, &deck);
        k.deco(x - depth / 2.0 + 0.03, h + 0.02, k.half - 1.1, 0.06, 0.04, 2.22, &edge);
    }
    k.station(Vec3::new((x0 + x1) / 2.0, top, z_min + 1.2), G::MENTA);
}
