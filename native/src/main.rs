#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Night Shift / Plantão, versão nativa (Rust + Bevy).
//! Logo da produtora, splash, menus, abertura, as 5 fases com pixel art, as 4
//! armas, a HUD, os inimigos, colmeias e o Coração, som e música, dificuldade e
//! ritmo, perfis com jogo salvo e ajustes.

mod arena;
mod audio;
mod canvas;
mod combat;
mod combat_config;
mod config;
mod effects;
mod enemies;
mod flow;
mod game;
mod hud;
mod i18n;
mod levels;
mod mapkit;
mod maps;
mod materials;
mod menu;
mod meshes;
mod pace;
mod pad;
mod palette;
mod pixel;
mod player;
mod progress;
mod rng;
mod screens;
mod settings;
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
use materials::{DynamicLights, EffectMaterial, WorldMaterial};
use weapon::Arsenal;
use pixel::FinalMaterial;
use player::{MouseLock, Player};

fn main() {
    // Testes: NIGHT_SHIFT_AUDIO_WAV=arquivo.wav grava os sons e a música e sai.
    if let Ok(path) = std::env::var("NIGHT_SHIFT_AUDIO_WAV") {
        audio::test_render(&path);
        return;
    }
    let mut app = App::new();
    app.add_plugins(DefaultPlugins.set(WindowPlugin {
        primary_window: Some(Window {
            title: "Night Shift".into(),
            // Classe da janela no Linux (liga a janela ao atalho .desktop).
            name: Some("night_shift".into()),
            resolution: (1280, 800).into(),
            present_mode: PresentMode::AutoVsync,
            ..default()
        }),
        ..default()
    }));
    embedded_asset!(app, "shaders/world.wesl");
    embedded_asset!(app, "shaders/pixel_final.wesl");
    embedded_asset!(app, "shaders/effect.wesl");
    app.add_plugins(audio::plugin);
    app.add_plugins((
        MaterialPlugin::<WorldMaterial>::default(),
        MaterialPlugin::<EffectMaterial>::default(),
        Material2dPlugin::<FinalMaterial>::default(),
    ))
        .insert_resource(ClearColor(Color::BLACK))
        .init_resource::<MouseLock>()
        .init_resource::<pad::ActivePad>()
        .init_resource::<pad::PadLost>()
        .init_resource::<Arsenal>()
        .init_resource::<Health>()
        .init_resource::<CombatRng>()
        .init_resource::<DynamicLights>()
        .init_resource::<station::StationsReady>()
        .init_resource::<flow::Flow>()
        .init_resource::<progress::Progress>()
        .init_resource::<pixel::Fov>()
        .init_resource::<materials::Flashlight>()
        .init_resource::<levels::LoadedLevel>()
        .add_systems(Update, set_window_icon)
        .add_systems(Startup, (setup, hud::setup_hud, hud::setup_match_hud, game::setup_match, menu::setup_menu, canvas::setup_canvas, settings::setup_fps).chain())
        .add_systems(
            Update,
            (
                (shot::auto_screenshot, game::test_hooks, pad::track, flow::flow_update, menu::menu_update, game::autosave, game::handle_requests, player::cursor_lock, player::menu_camera).chain(),
                (levels::animate_lifts, player::player_update, weapon::arsenal_update, combat::combat_update, combat::enemies_update).chain().run_if(flow::playing),
                game::match_update.run_if(game::match_running),
                enemies::sync_enemies,
                (viewmodel::apply_weapon_skin, viewmodel::animate_viewmodel).chain(),
                effects::update_effects,
                materials::sync_dynamic_lights,
                station::animate_stations,
                levels::animate_map,
                materials::sync_flashlight,
                hud::update_hud,
                hud::update_match_hud,
                flow::hud_visibility,
                game::music_update,
                audio::update_listener,
                pad::send_rumble,
                settings::apply_live,
                pixel::apply_fov,
                pixel::resize_pixel,
                canvas::present_canvas,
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
    settings::apply_globals(&settings::get());
    // A fase do menu (testes: NIGHT_SHIFT_LEVEL escolhe outra).
    let first = game::test_level();
    let root = commands.spawn((levels::LevelRoot, Transform::default(), Visibility::default())).id();
    let (level, light) = levels::build(first, &mut commands, &mut meshes, &mut mats, &mut images, root);
    materials::relight(&mut mats, &light);
    let d = levels::def(first);
    commands.insert_resource(pixel::Look { palette: d.palette, fog: d.fog.0, pixel_height: settings::get().pixel_height(), full_hd: settings::get().full_hd });
    commands.insert_resource(materials::Flashlight::new(d.flashlight));
    commands.insert_resource(levels::LoadedLevel(Some(first)));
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

/// Ícone da janela (barra de título no Windows, barra de tarefas no Linux X11).
/// No Mac o ícone vem do .app. A janela nasce depois do Startup, então tenta
/// a cada quadro até conseguir.
fn set_window_icon(mut done: Local<bool>, window: Query<Entity, With<PrimaryWindow>>, _main_thread: bevy::ecs::system::NonSendMarker) {
    if *done {
        return;
    }
    let Ok(entity) = window.single() else { return };
    bevy::winit::WINIT_WINDOWS.with_borrow(|ww| {
        let Some(w) = ww.get_window(entity) else { return };
        let rgba = include_bytes!("../icon/icon-64.rgba").to_vec();
        if let Ok(icon) = winit::window::Icon::from_rgba(rgba, 64, 64) {
            w.set_window_icon(Some(icon));
        }
        *done = true;
    });
}
