#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Night Shift / Plantão, versão nativa (Rust + Bevy).
//! Primeira fatia: a arena Vigília com o visual de pixel art e o jogador.

mod arena;
mod config;
mod materials;
mod meshes;
mod palette;
mod pixel;
mod player;
mod rng;
mod shot;
mod station;
mod textures;

use bevy::asset::embedded_asset;
use bevy::prelude::*;
use bevy::sprite_render::Material2dPlugin;
use bevy::window::{PresentMode, PrimaryWindow};

use materials::{SceneLighting, WorldMaterial};
use pixel::FinalMaterial;
use player::{MouseLock, Player};

fn main() {
    let mut app = App::new();
    app.add_plugins(DefaultPlugins.set(WindowPlugin {
        primary_window: Some(Window {
            title: "Night Shift".into(),
            resolution: (1280, 800).into(),
            present_mode: PresentMode::AutoVsync,
            ..default()
        }),
        ..default()
    }));
    embedded_asset!(app, "shaders/world.wesl");
    embedded_asset!(app, "shaders/pixel_final.wesl");
    app.add_plugins((MaterialPlugin::<WorldMaterial>::default(), Material2dPlugin::<FinalMaterial>::default()))
        .insert_resource(ClearColor(Color::BLACK))
        .init_resource::<MouseLock>()
        .add_systems(Startup, setup)
        .add_systems(
            Update,
            (player::cursor_lock, player::player_update, station::animate_stations, pixel::resize_pixel, shot::auto_screenshot)
                .chain(),
        )
        .run();
}

fn setup(
    mut commands: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut mats: ResMut<Assets<WorldMaterial>>,
    mut images: ResMut<Assets<Image>>,
    mut finals: ResMut<Assets<FinalMaterial>>,
    window: Single<&Window, With<PrimaryWindow>>,
) {
    let light = SceneLighting::vigilia();
    let level = arena::build_vigilia(&mut commands, &mut meshes, &mut mats, &mut images, &light);
    let player = commands
        .spawn((
            Player::new(level.spawn_yaw),
            Transform::from_translation(level.spawn_point).with_rotation(Quat::from_rotation_y(level.spawn_yaw)),
            Visibility::default(),
        ))
        .id();
    pixel::setup_pixel(&mut commands, &mut images, &mut meshes, &mut finals, &window, player);
    commands.insert_resource(light);
    commands.insert_resource(level);
}
