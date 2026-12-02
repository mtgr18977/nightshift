//! Fase 5, Núcleo (porta de `src/game/world/CoreChamber.ts`): sala do Coração.
//! Chão em três anéis concêntricos; os cantos fora do círculo são vazio
//! (machuca). A cada terço de vida do chefe o anel de fora cai. Ilhas altas
//! (1,2 m) ficam de pé e servem de refúgio. Uma viga escura leva do anel
//! externo a um canto escondido com estação de vida.

use bevy::prelude::*;

use super::{base_light, point};
use crate::arena::Level;
use crate::levels::colors::heart as H;
use crate::levels::{FloorRing, Hazard, HazardShape, MapExtras};
use crate::mapkit::Kit;
use crate::materials::{SceneLighting, WorldMaterial};
use crate::meshes;
use crate::palette as pal;
use crate::textures::{PanelOptions, Pattern};

/// Raios dos anéis do chão (m): disco central, anel do meio, anel externo.
const R: [f32; 3] = [8.0, 14.0, 20.0];

pub fn lighting() -> SceneLighting {
    let mut l = base_light(H::ROSA, H::SANGUE, 1.0, pal::BERINJELA, 0.8, None);
    point(&mut l, H::MAGENTA, 60.0, 30.0, 1.4, Vec3::new(0.0, 8.0, 0.0));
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
    let mut k = Kit::new(commands, meshes, mats, images, light, root, 5051);
    let mut x = MapExtras::default();
    let spawn = Vec3::new(0.0, 1.65, 17.0);

    // Piso do vazio (escuro) com uma grade fina.
    let void = k.basic(pal::NOITE);
    k.floor(&void);
    let grid = k.basic(H::SANGUE);
    let mut p = -20.0;
    while p <= 20.0 {
        k.deco(p, 0.005, 0.0, 0.06, 0.01, 40.0, &grid);
        k.deco(0.0, 0.005, p, 40.0, 0.01, 0.06, &grid);
        p += 2.5;
    }
    x.hazards.push(Hazard { shape: HazardShape::Outside(R[2]), dps: 30.0, ring: None });

    let wall = k.panel(PanelOptions::new(H::VINHO, pal::NOITE, 2, 0.5, 51).pattern(Pattern::Pipes), 10.0, 2.0);
    k.outer_walls(&wall, 10.0);
    k.stars(900);

    rings(&mut k, &mut x);
    islands(&mut k);
    hidden_beam(&mut k);

    let enemy_spawns = (0..8)
        .map(|i| {
            let a = i as f32 / 8.0 * std::f32::consts::TAU + 0.2;
            Vec3::new(a.cos() * 15.0, 3.5, a.sin() * 15.0)
        })
        .collect();
    x.boss_spot = Some(Vec3::new(0.0, 4.2, 0.0));
    Level { colliders: k.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: k.half, enemy_spawns, stations: k.stations, extras: x }
}

fn rings(k: &mut Kit, x: &mut MapExtras) {
    let colors = [H::VINHO, pal::AMEIXA, H::VINHO];
    let mut inner = 0.0;
    for (i, outer) in R.into_iter().enumerate() {
        let img = crate::textures::add(k.images, crate::textures::Recipe::Panel(PanelOptions::new(colors[i], pal::NOITE, 4, 0.6, 52 + i as u32)));
        let m = k.textured(img, 8.0, 8.0);
        let mesh = if inner == 0.0 { meshes::circle(outer, 32) } else { meshes::ring(inner, outer, 32) };
        let mesh = repeat_uv(mesh, 8.0);
        // Deitado: o disco do three.js olha para +Z; girado -90° em X fica virado para cima.
        let tf = Transform::from_xyz(0.0, 0.02, 0.0).with_rotation(Quat::from_rotation_x(-std::f32::consts::FRAC_PI_2));
        let e = k.mesh(mesh, &m, tf);
        // Faixa de brilho na borda.
        let edge = k.basic(H::CORAL);
        let edge_mesh = k.meshes.add(meshes::ring(outer - 0.15, outer, 32));
        let child = k.commands.spawn((Mesh3d(edge_mesh), MeshMaterial3d(edge.h.clone()), Transform::from_xyz(0.0, 0.0, 0.01))).id();
        k.commands.entity(e).add_child(child);
        x.hazards.push(Hazard { shape: HazardShape::Ring(inner, outer), dps: 30.0, ring: Some(i) });
        x.rings.push(FloorRing { e, mat: m.h.clone(), warn: false, falling: false, y: 0.0 });
        inner = outer;
    }
    // Pedestal do Coração e quatro pilares baixos no disco central.
    let ped = k.toon(pal::AMEIXA);
    k.block(0.0, 0.0, 0.0, 2.4, 0.6, 2.4, &ped);
    for (px, pz) in [(4.5, 4.5), (-4.5, 4.5), (4.5, -4.5), (-4.5, -4.5)] {
        k.block(px, 0.0, pz, 1.2, 1.6, 1.2, &ped);
    }
}

/// UV do disco/anel repetido `n` vezes (a textura do three.js tinha repeat 8×8).
fn repeat_uv(mut mesh: Mesh, n: f32) -> Mesh {
    if let Some(bevy::mesh::VertexAttributeValues::Float32x2(uv)) = mesh.attribute_mut(Mesh::ATTRIBUTE_UV_0) {
        for v in uv.iter_mut() {
            v[0] *= n;
            v[1] *= n;
        }
    }
    mesh
}

/// Ilhas de 3×3 m e 1,2 m de altura nos quatro eixos; colunas de cobertura no anel externo.
fn islands(k: &mut Kit) {
    let top = k.panel(PanelOptions::new(H::CARMIM, pal::NOITE, 2, 0.4, 55).rivets(), 1.0, 1.0);
    let edge = k.basic(H::QUENTE);
    for (px, pz) in [(0.0, -11.0), (0.0, 11.0), (-11.0, 0.0), (11.0, 0.0)] {
        k.block(px, 0.0, pz, 3.0, 1.2, 3.0, &top);
        k.deco(px, 1.22, pz, 3.02, 0.04, 3.02, &edge);
    }
    k.station(Vec3::new(0.0, 1.2, -11.0), H::QUENTE);
    let col = k.toon(H::VINHO);
    for (a, b) in [(12.0, 12.0), (-12.0, -12.0), (12.0, -12.0), (-12.0, 12.0)] {
        k.block(a * 0.95, 0.0, b * 0.95, 1.6, 3.2, 1.6, &col);
    }
}

/// Viga de 0,6 m a 0,4 m do chão: do anel externo (oeste) até o canto sudoeste.
fn hidden_beam(k: &mut Kit) {
    let beam = k.toon(pal::NOITE);
    k.block(-16.9, 0.0, 13.0, 3.8, 0.4, 0.6, &beam);
    k.block(-18.5, 0.0, 15.6, 0.6, 0.4, 5.2, &beam);
    k.block(-18.6, 0.0, 18.6, 2.4, 0.4, 2.4, &beam);
    k.station(Vec3::new(-18.6, 0.4, 18.6), H::QUENTE);
}
