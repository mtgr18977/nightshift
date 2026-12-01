#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Night Shift / Plantão, versão nativa (Rust + Bevy).
//! Até aqui: a Vigília com pixel art, as 4 armas, a HUD, os 7 inimigos e as 5 ondas.

mod arena;
mod combat;
mod combat_config;
mod config;
mod effects;
mod enemies;
mod game;
mod hud;
mod i18n;
mod materials;
mod meshes;
mod palette;
mod pixel;
mod player;
mod rng;
mod shot;
mod station;
mod textures;
mod viewmodel;
mod weapon;

use bevy::asset::embedded_asset;
use bevy::prelude::*;
use bevy::sprite_render::Material2dPlugin;
use bevy::window::{PresentMode, PrimaryWindow};

use combat::{CombatRng, Health};
use materials::{DynamicLights, EffectMaterial, SceneLighting, WorldMaterial};
use weapon::Arsenal;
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
    embedded_asset!(app, "shaders/effect.wesl");
    app.add_plugins((
        MaterialPlugin::<WorldMaterial>::default(),
        MaterialPlugin::<EffectMaterial>::default(),
        Material2dPlugin::<FinalMaterial>::default(),
    ))
        .insert_resource(ClearColor(Color::BLACK))
        .init_resource::<MouseLock>()
        .init_resource::<Arsenal>()
        .init_resource::<Health>()
        .init_resource::<CombatRng>()
        .init_resource::<DynamicLights>()
        .init_resource::<station::StationsReady>()
        .add_systems(Startup, (setup, hud::setup_hud, hud::setup_match_hud, game::setup_match).chain())
        .add_systems(
            Update,
            (
                shot::auto_screenshot,
                game::test_hooks,
                player::cursor_lock,
                (player::player_update, weapon::arsenal_update, combat::combat_update, combat::enemies_update).chain().run_if(game::in_play),
                game::match_update,
                game::restart_on_input,
                enemies::sync_enemies,
                viewmodel::animate_viewmodel,
                effects::update_effects,
                materials::sync_dynamic_lights,
                station::animate_stations,
                hud::update_hud,
                hud::update_match_hud,
                pixel::resize_pixel,
            )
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
    mut fx: ResMut<Assets<EffectMaterial>>,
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
    let target = pixel::setup_pixel(&mut commands, &mut images, &mut meshes, &mut finals, &window, player);
    viewmodel::setup_viewmodel(&mut commands, &mut meshes, &mut mats, &mut fx, &mut images, target, player);
    effects::setup_effects(&mut commands, &mut meshes, &mut mats, &mut fx, &light);
    enemies::setup_enemies(&mut commands, &mut meshes, &mut mats, &mut fx, &light);
    commands.insert_resource(light);
    commands.insert_resource(level);
}
