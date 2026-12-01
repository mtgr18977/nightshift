//! Estação de vida (porta de `src/game/world/HealthStation.ts`): base baixa
//! com uma cruz que gira em degraus e flutua. Encostar cura; a cruz some
//! enquanto a estação recarrega (a regra fica em `game.rs`).

use bevy::prelude::*;

use crate::materials::{self, Kind, SceneLighting, WorldMaterial};
use crate::meshes::{self, UV_ONE};
use crate::palette;

#[derive(Component)]
pub struct StationCross {
    t: f32,
    pub index: usize,
}

/// Quais estações estão prontas (cruz visível).
#[derive(Resource, Default)]
pub struct StationsReady(pub Vec<bool>);

pub struct HealthStation;

impl HealthStation {
    pub fn spawn(
        commands: &mut Commands,
        meshes: &mut Assets<Mesh>,
        mats: &mut Assets<WorldMaterial>,
        light: &SceneLighting,
        pos: Vec3,
        color: u32,
        index: usize,
    ) -> Entity {
        let glow = mats.add(materials::make(light, Kind::Basic, color, None, None));
        let base_mat = mats.add(materials::make(light, Kind::Toon, palette::AMEIXA, None, None));
        let base = meshes.add(meshes::cylinder(0.55, 0.65, 0.18, 8));
        let ring = meshes.add(meshes::cylinder(0.5, 0.5, 0.04, 8));
        let bar = meshes.add(meshes::cuboid(0.5, 0.16, 0.16, UV_ONE));
        commands
            .spawn((Transform::from_translation(pos), Visibility::default()))
            .with_children(|c| {
                c.spawn((Mesh3d(base), MeshMaterial3d(base_mat), Transform::from_xyz(0.0, 0.09, 0.0)));
                c.spawn((Mesh3d(ring), MeshMaterial3d(glow.clone()), Transform::from_xyz(0.0, 0.2, 0.0)));
                c.spawn((StationCross { t: 0.0, index }, Transform::from_xyz(0.0, 0.9, 0.0), Visibility::default()))
                    .with_children(|x| {
                        x.spawn((Mesh3d(bar.clone()), MeshMaterial3d(glow.clone()), Transform::default()));
                        x.spawn((
                            Mesh3d(bar),
                            MeshMaterial3d(glow),
                            Transform::from_rotation(Quat::from_rotation_z(std::f32::consts::FRAC_PI_2)),
                        ));
                    });
            })
            .id()
    }
}

/// Gira em degraus (combina com o pixel art) e flutua.
pub fn animate_stations(time: Res<Time>, ready: Res<StationsReady>, mut q: Query<(&mut StationCross, &mut Transform, &mut Visibility)>) {
    for (mut s, mut tf, mut vis) in &mut q {
        let on = ready.0.get(s.index).copied().unwrap_or(true);
        vis.set_if_neq(if on { Visibility::Inherited } else { Visibility::Hidden });
        s.t += time.delta_secs();
        tf.rotation = Quat::from_rotation_y((s.t * 8.0).floor() / 8.0 * 1.5);
        tf.translation.y = 0.9 + (s.t * 2.0).sin().mul_add(3.0, 0.0).round() * 0.03;
    }
}
