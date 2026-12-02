//! Mapas das fases 2 a 5 (a Vigília está em `arena.rs`).

pub mod archive;
pub mod colosseum;
pub mod core_chamber;
pub mod dormitory;
pub mod foundry;
pub mod greenhouse;
pub mod mess_hall;
pub mod night_market;

use bevy::prelude::*;

use crate::materials::{SceneLighting, lin};

/// Luz base de um mapa: hemisfério, ambiente e a luz principal (direção de onde vem).
pub fn base_light(sky: u32, ground: u32, hemi: f32, ambient: u32, amb: f32, key: Option<(u32, f32, Vec3)>) -> SceneLighting {
    let (key_dir, key_color) = match key {
        Some((c, k, from)) => (from.normalize(), lin(c) * k),
        None => (Vec3::Y, Vec3::ZERO),
    };
    SceneLighting {
        hemi_sky: lin(sky) * hemi,
        hemi_ground: lin(ground) * hemi,
        ambient: lin(ambient) * amb,
        key_dir,
        key_color,
        points: vec![],
        fog_color: Vec3::ZERO,
        fog_near: 20.0,
        fog_far: 90.0,
    }
}

/// PointLight(cor, intensidade, alcance, decaimento) na posição `p`.
pub fn point(light: &mut SceneLighting, color: u32, intensity: f32, range: f32, decay: f32, p: Vec3) -> usize {
    light.points.push((p, range, lin(color) * intensity, decay));
    light.points.len() - 1
}
