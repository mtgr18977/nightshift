//! Armas em primeira pessoa (os modelos de `EnergyRifle.ts`, `Scatter.ts`,
//! `ArcLance.ts` e `PlasmaMortar.ts`) e a animação: balanço ao andar em
//! degraus, coice, recarga, troca e clarão do cano.
//!
//! A arma é desenhada por uma segunda câmera, só com a camada 1, na mesma
//! imagem pequena do cenário. Ela tem luz própria, como na versão web.

use std::f32::consts::{FRAC_PI_2, PI, TAU};

use bevy::camera::visibility::RenderLayers;
use bevy::camera::{Hdr, RenderTarget};
use bevy::prelude::*;
use bevy::render::view::{DebandDither, Tonemapping};

use crate::config::camera as C;
use crate::materials::{self, DynamicLights, EffectMaterial, Kind, SceneLighting, WorldMaterial, lin};
use crate::meshes;
use crate::palette::{self, role};
use crate::textures::{Recipe, add};
use crate::weapon::{ALL, Arsenal, WeaponKind};

pub const VIEW_LAYER: usize = 1;

/// Balanço em degraus, como sprite de arma (quadros por segundo).
const SWAY_FPS: f32 = 12.0;

#[derive(Component)]
pub struct ViewCamera;

#[derive(Component)]
pub struct WeaponView {
    slot: usize,
    rest: Vec3,
}

#[derive(Component)]
pub struct WeaponModel {
    slot: usize,
}

#[derive(Component)]
pub struct FlashGroup {
    slot: usize,
}

/// Ponta do cano (para o traçante e a granada saírem dali).
#[derive(Component)]
pub struct Muzzle {
    pub slot: usize,
}

#[derive(Component, Clone, Copy)]
pub enum Part {
    RifleMag,
    ScatterPump,
    ScatterShell(u32),
    ArcCore,
    ArcFin(usize),
    ArcRing,
    MortarDrum,
    MortarLoaded,
}

#[derive(Resource)]
pub struct ViewModelMats {
    all: Vec<Handle<WorldMaterial>>,
    rifle_coil: Handle<WorldMaterial>,
    rifle_cell: Handle<WorldMaterial>,
    scatter_stripe: Handle<WorldMaterial>,
    arc_core: Handle<WorldMaterial>,
    arc_fin: Handle<WorldMaterial>,
    mortar_glow: Handle<WorldMaterial>,
    flash: Vec<Handle<EffectMaterial>>,
    /// Peças que mudam com a cor da arma: material, cor base e semente do bisel.
    skinned: Vec<(Handle<WorldMaterial>, u32, u32)>,
    skin: usize,
}

/// Cor alternativa (as 5 canecas): lilás e pêssego viram creme, o roxo vira coral.
fn skin_color(color: u32, skin: usize) -> u32 {
    if skin != 1 {
        return color;
    }
    match color {
        palette::LILAS | palette::LAVANDA | palette::PESSEGO => palette::CREME,
        palette::AMEIXA | palette::VINHO | palette::VIOLETA => palette::CORAL,
        palette::BERINJELA => palette::VINHO,
        c => c,
    }
}

#[derive(Resource, Default)]
pub struct Sway {
    last_cam: Option<Vec3>,
    bob: f32,
    clock: f32,
    sway: Vec2,
    move_amount: f32,
}

/// Luz da arma: hemisfério lavanda/berinjela e uma luz creme de cima, presas à arma.
fn view_lighting() -> SceneLighting {
    SceneLighting {
        hemi_sky: lin(palette::LAVANDA) * 1.3,
        hemi_ground: lin(palette::BERINJELA) * 1.3,
        ambient: Vec3::ZERO,
        key_dir: Vec3::Y,
        key_color: lin(palette::CREME) * 2.2,
        points: vec![],
        fog_color: Vec3::ZERO,
        fog_near: 1000.0,
        fog_far: 2000.0,
    }
}

struct Builder<'a, 'w, 's> {
    commands: &'a mut Commands<'w, 's>,
    meshes: &'a mut Assets<Mesh>,
    mats: &'a mut Assets<WorldMaterial>,
    images: &'a mut Assets<Image>,
    light: SceneLighting,
    all: Vec<Handle<WorldMaterial>>,
    skinned: Vec<(Handle<WorldMaterial>, u32, u32)>,
    skin: usize,
}

impl Builder<'_, '_, '_> {
    fn finish_mat(&mut self, mut m: WorldMaterial) -> Handle<WorldMaterial> {
        m.params.flags.y = 0.0; // sem neblina
        m.params.flags.w = 1.0; // hemisfério preso à arma
        m.params.extra = Vec4::new(0.0, 1.0, 0.0, 0.0);
        let h = self.mats.add(m);
        self.all.push(h.clone());
        h
    }
    /// Peça sem brilho: ganha a textura de bisel.
    fn mat(&mut self, color: u32) -> Handle<WorldMaterial> {
        let seed = self.all.len() as u32 + 3;
        let c = skin_color(color, self.skin);
        let tex = add(self.images, Recipe::Bevel(c, seed));
        let m = materials::make(&self.light, Kind::Toon, c, None, Some(tex));
        let h = self.finish_mat(m);
        self.skinned.push((h.clone(), color, seed));
        h
    }
    fn glow(&mut self, color: u32, emissive: u32, k: f32) -> Handle<WorldMaterial> {
        let m = materials::make(&self.light, Kind::Toon, color, Some((emissive, k)), None);
        self.finish_mat(m)
    }
    fn basic(&mut self, color: u32) -> Handle<WorldMaterial> {
        let m = materials::make(&self.light, Kind::Basic, color, None, None);
        self.finish_mat(m)
    }
    fn part(&mut self, parent: Entity, mesh: Mesh, mat: &Handle<WorldMaterial>, pos: Vec3, rot: Quat) -> Entity {
        let m = self.meshes.add(mesh);
        let e = self
            .commands
            .spawn((
                Mesh3d(m),
                MeshMaterial3d(mat.clone()),
                Transform::from_translation(pos).with_rotation(rot),
                RenderLayers::layer(VIEW_LAYER),
            ))
            .id();
        self.commands.entity(parent).add_child(e);
        e
    }
    fn group(&mut self, parent: Entity, pos: Vec3) -> Entity {
        let e = self.commands.spawn((Transform::from_translation(pos), Visibility::default())).id();
        self.commands.entity(parent).add_child(e);
        e
    }
}

fn v(x: f32, y: f32, z: f32) -> Vec3 {
    Vec3::new(x, y, z)
}
fn rx(a: f32) -> Quat {
    Quat::from_rotation_x(a)
}
fn rz(a: f32) -> Quat {
    Quat::from_rotation_z(a)
}
const NONE: Quat = Quat::IDENTITY;

/// Cria a câmera da arma (filha do jogador) e as 4 armas.
#[allow(clippy::too_many_arguments)]
pub fn setup_viewmodel(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    effects: &mut Assets<EffectMaterial>,
    images: &mut Assets<Image>,
    target: Handle<Image>,
    player: Entity,
) {
    let cam = commands
        .spawn((
            ViewCamera,
            Camera3d::default(),
            Camera {
                order: 1,
                // Alfa 1 = "longe": o passe final só usa a arma onde ela existe.
                clear_color: ClearColorConfig::Custom(Color::LinearRgba(LinearRgba::new(0.0, 0.0, 0.0, 1.0))),
                ..default()
            },
            RenderTarget::Image(target.into()),
            Hdr,
            Msaa::Off,
            Tonemapping::None,
            DebandDither::Disabled,
            Projection::Perspective(PerspectiveProjection {
                fov: C::FOV.to_radians(),
                near: C::NEAR,
                far: C::FAR,
                ..default()
            }),
            RenderLayers::layer(VIEW_LAYER),
            Transform::default(),
            Visibility::default(),
        ))
        .id();
    commands.entity(player).add_child(cam);

    let mut b = Builder { commands, meshes, mats, images, light: view_lighting(), all: vec![], skinned: vec![], skin: crate::settings::get().weapon_skin };
    let mut flash = vec![];
    let mut handles: Vec<Handle<WorldMaterial>> = vec![];

    for (slot, kind) in ALL.iter().enumerate() {
        let rest = match kind {
            WeaponKind::Rifle => v(0.15, -0.15, -0.3),
            WeaponKind::Scatter => v(0.16, -0.16, -0.3),
            WeaponKind::Arc => v(0.14, -0.15, -0.32),
            WeaponKind::Mortar => v(0.17, -0.17, -0.3),
        };
        let view = b
            .commands
            .spawn((WeaponView { slot, rest }, Transform::from_translation(rest), if slot == 0 { Visibility::Inherited } else { Visibility::Hidden }))
            .id();
        b.commands.entity(cam).add_child(view);
        let model = b.commands.spawn((WeaponModel { slot }, Transform::default(), Visibility::default())).id();
        b.commands.entity(view).add_child(model);

        let (muzzle_pos, flash_size, scale) = match kind {
            WeaponKind::Rifle => {
                let metal = b.mat(palette::LILAS);
                let dark = b.mat(palette::BERINJELA);
                let navy = b.mat(palette::VINHO);
                let coil = b.glow(palette::NOITE, role::PLAYER, 2.0);
                let cell = b.glow(palette::NOITE, role::PLAYER, 1.6);
                b.part(model, meshes::boxy(0.07, 0.085, 0.36), &metal, v(0.0, 0.0, 0.0), NONE);
                b.part(model, meshes::boxy(0.055, 0.025, 0.3), &navy, v(0.0, 0.055, -0.01), NONE);
                b.part(model, meshes::boxy(0.05, 0.07, 0.16), &dark, v(0.0, -0.01, 0.24), NONE);
                b.part(model, meshes::boxy(0.055, 0.1, 0.03), &dark, v(0.0, -0.02, 0.32), NONE);
                b.part(model, meshes::boxy(0.04, 0.11, 0.05), &dark, v(0.0, -0.09, 0.08), rx(0.35));
                b.part(model, meshes::cylinder(0.016, 0.02, 0.3, 10), &metal, v(0.0, 0.005, -0.32), rx(FRAC_PI_2));
                for i in 0..3 {
                    b.part(model, meshes::torus(0.028, 0.008, 6, 16), &coil, v(0.0, 0.005, -0.24 - i as f32 * 0.06), NONE);
                }
                b.part(model, meshes::cylinder(0.026, 0.02, 0.04, 8), &navy, v(0.0, 0.005, -0.48), rx(FRAC_PI_2));
                b.part(model, meshes::boxy(0.004, 0.018, 0.2), &coil, v(0.037, 0.01, -0.03), NONE);
                b.part(model, meshes::boxy(0.03, 0.03, 0.06), &navy, v(0.0, 0.085, -0.02), NONE);
                b.part(model, meshes::sphere(0.007, 8, 6), &coil, v(0.0, 0.085, -0.052), NONE);
                let mag = b.group(model, v(0.0, -0.09, -0.08));
                b.commands.entity(mag).insert(Part::RifleMag);
                b.part(mag, meshes::boxy(0.045, 0.1, 0.06), &dark, Vec3::ZERO, NONE);
                b.part(mag, meshes::boxy(0.047, 0.065, 0.03), &cell, v(0.0, -0.005, 0.0), NONE);
                handles.extend([coil, cell]);
                (v(0.0, 0.005, -0.51), 1.0, 0.62)
            }
            WeaponKind::Scatter => {
                let body = b.mat(palette::AMEIXA);
                let dark = b.mat(palette::NOITE);
                let light = b.mat(palette::LILAS);
                let stripe = b.glow(palette::NOITE, palette::CORAL, 1.8);
                let shell = b.glow(palette::CORAL, palette::PESSEGO, 0.6);
                let hole = b.basic(palette::NOITE);
                b.part(model, meshes::boxy(0.11, 0.08, 0.3), &body, Vec3::ZERO, NONE);
                b.part(model, meshes::boxy(0.09, 0.02, 0.26), &light, v(0.0, 0.045, -0.01), NONE);
                for x in [-0.057, 0.057] {
                    b.part(model, meshes::boxy(0.004, 0.016, 0.22), &stripe, v(x, 0.012, -0.02), NONE);
                }
                b.part(model, meshes::boxy(0.08, 0.09, 0.14), &dark, v(0.0, -0.02, 0.21), NONE);
                b.part(model, meshes::boxy(0.035, 0.1, 0.05), &dark, v(0.0, -0.085, 0.07), rx(0.3));
                for x in [-0.028, 0.028] {
                    b.part(model, meshes::cylinder(0.024, 0.024, 0.24, 8), &light, v(x, 0.01, -0.27), rx(FRAC_PI_2));
                    b.part(model, meshes::cylinder(0.03, 0.03, 0.03, 8), &dark, v(x, 0.01, -0.39), rx(FRAC_PI_2));
                    b.part(model, meshes::circle(0.017, 8), &hole, v(x, 0.01, -0.406), Quat::from_rotation_y(PI));
                }
                let pump = b.group(model, v(0.0, -0.045, -0.22));
                b.commands.entity(pump).insert(Part::ScatterPump);
                b.part(pump, meshes::boxy(0.1, 0.05, 0.12), &dark, Vec3::ZERO, NONE);
                for i in 0..3 {
                    b.part(pump, meshes::boxy(0.104, 0.008, 0.012), &light, v(0.0, 0.0, -0.04 + i as f32 * 0.04), NONE);
                }
                for i in 0..6u32 {
                    let e = b.part(model, meshes::boxy(0.014, 0.03, 0.022), &shell, v(0.062, -0.028, -0.1 + i as f32 * 0.03), NONE);
                    b.commands.entity(e).insert(Part::ScatterShell(i));
                }
                b.part(model, meshes::boxy(0.02, 0.02, 0.02), &stripe, v(0.0, 0.06, -0.34), NONE);
                handles.push(stripe);
                (v(0.0, 0.01, -0.42), 1.7, 0.62)
            }
            WeaponKind::Arc => {
                let body = b.mat(palette::BERINJELA);
                let plate = b.mat(palette::VIOLETA);
                let light = b.mat(palette::LAVANDA);
                let core_mat = b.glow(palette::NOITE, palette::TURQUESA, 0.6);
                let fin_mat = b.glow(palette::NOITE, palette::TURQUESA, 0.3);
                let glass = b.basic(palette::NOITE);
                b.part(model, meshes::boxy(0.06, 0.1, 0.34), &body, v(0.0, 0.0, 0.02), NONE);
                b.part(model, meshes::boxy(0.065, 0.03, 0.28), &plate, v(0.0, 0.06, 0.0), NONE);
                b.part(model, meshes::boxy(0.04, 0.03, 0.16), &body, v(0.0, 0.02, 0.26), NONE);
                b.part(model, meshes::boxy(0.04, 0.03, 0.16), &body, v(0.0, -0.05, 0.26), NONE);
                b.part(model, meshes::boxy(0.045, 0.11, 0.03), &plate, v(0.0, -0.015, 0.34), NONE);
                b.part(model, meshes::boxy(0.035, 0.1, 0.045), &body, v(0.0, -0.09, 0.1), rx(0.3));
                let core = b.part(model, meshes::octahedron(0.03), &core_mat, v(0.0, 0.01, 0.06), NONE);
                b.commands.entity(core).insert(Part::ArcCore);
                // A janela de vidro escuro (35% opaca na web) fica de fora: o núcleo aparece pela abertura.
                let _ = glass;
                b.part(model, meshes::boxy(0.03, 0.03, 0.46), &light, v(0.0, 0.01, -0.36), NONE);
                b.part(model, meshes::boxy(0.008, 0.05, 0.42), &plate, v(0.022, 0.01, -0.34), NONE);
                b.part(model, meshes::boxy(0.008, 0.05, 0.42), &plate, v(-0.022, 0.01, -0.34), NONE);
                for i in 0..3 {
                    let pivot = b.group(model, v(0.0, 0.01, -0.22 - i as f32 * 0.12));
                    b.commands.entity(pivot).insert(Transform::from_translation(v(0.0, 0.01, -0.22 - i as f32 * 0.12)).with_rotation(rz(i as f32 * 0.4)));
                    for k in 0..3 {
                        let a = k as f32 / 3.0 * TAU;
                        let f = b.part(pivot, meshes::boxy(0.012, 0.09, 0.05), &fin_mat, v(a.sin() * 0.05, a.cos() * 0.05, 0.0), rz(-a));
                        b.commands.entity(f).insert(Part::ArcFin(i * 3 + k));
                    }
                }
                for i in 0..2 {
                    let r = b.part(model, meshes::torus(0.03, 0.006, 4, 12), &core_mat, v(0.0, 0.01, -0.56 - i as f32 * 0.03), NONE);
                    b.commands.entity(r).insert(Part::ArcRing);
                }
                b.part(model, meshes::cylinder(0.02, 0.02, 0.1, 8), &body, v(0.0, 0.1, -0.02), rx(FRAC_PI_2));
                b.part(model, meshes::circle(0.016, 8), &core_mat, v(0.0, 0.1, 0.031), NONE);
                handles.extend([core_mat, fin_mat]);
                (v(0.0, 0.01, -0.62), 1.4, 0.6)
            }
            WeaponKind::Mortar => {
                let body = b.mat(palette::VINHO);
                let dark = b.mat(palette::NOITE);
                let light = b.mat(palette::PESSEGO);
                let glow = b.glow(palette::MAGENTA, palette::ROSA, 1.6);
                let hole = b.basic(palette::NOITE);
                b.part(model, meshes::boxy(0.08, 0.08, 0.22), &body, v(0.0, -0.01, 0.06), NONE);
                b.part(model, meshes::boxy(0.06, 0.08, 0.14), &dark, v(0.0, -0.02, 0.24), NONE);
                b.part(model, meshes::boxy(0.04, 0.11, 0.05), &dark, v(0.0, -0.1, 0.1), rx(0.3));
                b.part(model, meshes::cylinder(0.055, 0.05, 0.36, 10), &body, v(0.0, 0.02, -0.22), rx(FRAC_PI_2));
                b.part(model, meshes::cylinder(0.066, 0.06, 0.05, 10), &dark, v(0.0, 0.02, -0.4), rx(FRAC_PI_2));
                b.part(model, meshes::circle(0.045, 10), &hole, v(0.0, 0.02, -0.426), Quat::from_rotation_y(PI));
                for z in [-0.12, -0.3] {
                    b.part(model, meshes::cylinder(0.058, 0.058, 0.02, 10), &light, v(0.0, 0.02, z), rx(FRAC_PI_2));
                }
                let drum = b.group(model, v(0.0, -0.035, 0.0));
                b.commands.entity(drum).insert(Part::MortarDrum);
                b.part(drum, meshes::cylinder(0.06, 0.06, 0.08, 6), &dark, Vec3::ZERO, rx(FRAC_PI_2));
                for i in 0..3 {
                    let a = i as f32 / 3.0 * TAU;
                    b.part(drum, meshes::octahedron(0.022), &glow, v(a.sin() * 0.045, a.cos() * 0.045, 0.0), NONE);
                }
                let loaded = b.part(model, meshes::octahedron(0.03), &glow, v(0.0, 0.08, -0.06), NONE);
                b.commands.entity(loaded).insert(Part::MortarLoaded);
                b.part(model, meshes::boxy(0.07, 0.012, 0.09), &dark, v(0.0, 0.06, -0.06), NONE);
                b.part(model, meshes::boxy(0.04, 0.035, 0.008), &light, v(0.0, 0.09, -0.3), NONE);
                handles.push(glow);
                (v(0.0, 0.02, -0.44), 2.0, 0.6)
            }
        };
        b.commands.entity(model).insert(Transform::from_scale(Vec3::splat(scale)));

        // Clarão: estrela de 4 losangos + cone, aditivo.
        let muzzle = b.commands.spawn((Muzzle { slot }, Transform::from_translation(muzzle_pos), Visibility::default())).id();
        b.commands.entity(model).add_child(muzzle);
        let fl = b.commands.spawn((FlashGroup { slot }, Transform::default(), Visibility::Hidden)).id();
        b.commands.entity(muzzle).add_child(fl);
        let fmat = effects.add(EffectMaterial::new(kind.flash_color(), 1.0));
        let petal = b.meshes.add(meshes::octahedron(1.0));
        for i in 0..4 {
            let e = b
                .commands
                .spawn((
                    Mesh3d(petal.clone()),
                    MeshMaterial3d(fmat.clone()),
                    Transform::from_rotation(rz(i as f32 / 4.0 * PI)).with_scale(v(0.012 * flash_size, 0.05 * flash_size, 0.012 * flash_size)),
                    RenderLayers::layer(VIEW_LAYER),
                ))
                .id();
            b.commands.entity(fl).add_child(e);
        }
        let cone = b.meshes.add(meshes::cylinder(0.0, 0.03 * flash_size, 0.14 * flash_size, 8));
        let e = b
            .commands
            .spawn((
                Mesh3d(cone),
                MeshMaterial3d(fmat.clone()),
                Transform::from_translation(v(0.0, 0.0, -0.06 * flash_size)).with_rotation(rx(-FRAC_PI_2)),
                RenderLayers::layer(VIEW_LAYER),
            ))
            .id();
        b.commands.entity(fl).add_child(e);
        flash.push(fmat);
    }

    let all = std::mem::take(&mut b.all);
    let mut it = handles.into_iter();
    let mut next = || it.next().expect("material da arma");
    let res = ViewModelMats {
        all,
        rifle_coil: next(),
        rifle_cell: next(),
        scatter_stripe: next(),
        arc_core: next(),
        arc_fin: next(),
        mortar_glow: next(),
        flash,
        skinned: std::mem::take(&mut b.skinned),
        skin: b.skin,
    };
    commands.insert_resource(res);
    commands.insert_resource(Sway::default());
}

fn set_emissive(mats: &mut Assets<WorldMaterial>, h: &Handle<WorldMaterial>, hex: u32, k: f32) {
    if let Some(mut m) = mats.get_mut(h) {
        m.params.emissive = (lin(hex) * k).extend(0.0);
    }
}

/// Posição, balanço, coice, recarga, troca, clarão e peças que mexem.
#[allow(clippy::too_many_arguments)]
pub fn animate_viewmodel(
    time: Res<Time>,
    arsenal: Res<Arsenal>,
    vm: Res<ViewModelMats>,
    mut sway: ResMut<Sway>,
    mut lights: ResMut<DynamicLights>,
    mut mats: ResMut<Assets<WorldMaterial>>,
    mut fx: ResMut<Assets<EffectMaterial>>,
    cam: Single<&GlobalTransform, With<ViewCamera>>,
    mut views: Query<(&WeaponView, &mut Transform, &mut Visibility), (Without<WeaponModel>, Without<FlashGroup>, Without<Part>)>,
    mut models: Query<(&WeaponModel, &mut Transform), (Without<FlashGroup>, Without<Part>)>,
    mut flashes: Query<(&FlashGroup, &mut Transform, &mut Visibility), (Without<WeaponView>, Without<Part>)>,
    muzzles: Query<(&Muzzle, &GlobalTransform)>,
    mut parts: Query<(&Part, &mut Transform, &mut Visibility), (Without<WeaponView>, Without<FlashGroup>, Without<WeaponModel>)>,
    mut drum_angle: Local<f32>,
    flow: Res<crate::flow::Flow>,
) {
    let dt = time.delta_secs().min(0.05);
    // Nos menus a arma some.
    let armed = matches!(flow.screen, crate::flow::Screen::Playing | crate::flow::Screen::Paused);
    let t = time.elapsed_secs();
    let cam_pos = cam.translation();
    let cam_rot = cam.rotation();

    // Balanço ao andar, estimado pelo deslocamento da câmera.
    let last = sway.last_cam.unwrap_or(cam_pos);
    sway.last_cam = Some(cam_pos);
    let speed = if dt > 0.0 { (Vec2::new(cam_pos.x - last.x, cam_pos.z - last.z).length() / dt).min(10.0) } else { 0.0 };
    sway.move_amount += ((speed / 5.0).min(1.0) - sway.move_amount) * (dt * 8.0).min(1.0);
    sway.bob += dt * (4.0 + speed * 1.4);
    sway.clock += dt;
    if sway.clock >= 1.0 / SWAY_FPS {
        sway.clock %= 1.0 / SWAY_FPS;
        let (bob, m) = (sway.bob, sway.move_amount);
        sway.sway = Vec2::new(bob.sin() * 0.012 * m, (t * 1.6).sin() * 0.004 - bob.cos().abs() * 0.012 * m);
    }

    let cur = arsenal.slot();
    for (view, mut tf, mut vis) in &mut views {
        let w = &arsenal.weapons[view.slot];
        let show = view.slot == cur && armed;
        *vis = if show { Visibility::Inherited } else { Visibility::Hidden };
        if !show {
            continue;
        }
        let r = w.recoil.min(1.5).powi(2);
        let pose = w.reload_pose();
        let lower = 0.06 * pose;
        let tilt = 0.55 * pose;
        let hidden = 1.0 - w.draw * w.draw * (3.0 - 2.0 * w.draw);
        tf.translation = Vec3::new(
            view.rest.x + sway.sway.x,
            view.rest.y + sway.sway.y - lower - hidden * 0.32,
            view.rest.z + r * 0.04,
        );
        tf.rotation = Quat::from_euler(EulerRot::XYZ, r * 0.09 + tilt * 0.4 - hidden * 0.6, 0.0, tilt);
    }

    // Clarão do cano.
    for (fl, mut tf, mut vis) in &mut flashes {
        let w = &arsenal.weapons[fl.slot];
        let on = fl.slot == cur && w.flash_time > 0.0;
        *vis = if on { Visibility::Inherited } else { Visibility::Hidden };
        if on {
            tf.rotation = rz(w.flash_spin);
            tf.scale = Vec3::splat(w.flash_scale);
            if let Some(mut m) = fx.get_mut(&vm.flash[fl.slot]) {
                m.color.w = w.flash_time / 0.05;
            }
        }
    }
    let wcur = arsenal.current();
    if wcur.flash_time > 0.0 {
        if let Some((_, g)) = muzzles.iter().find(|(m, _)| m.slot == cur) {
            lights.add(g.translation(), 6.0, lin(wcur.kind.flash_color()) * 6.0, 2.0);
        }
    }

    // Peças de cada arma.
    let rifle = &arsenal.weapons[0];
    let scatter = &arsenal.weapons[1];
    let arc = &arsenal.weapons[2];
    let mortar = &arsenal.weapons[3];
    for (part, mut tf, mut vis) in &mut parts {
        match *part {
            Part::RifleMag => {
                let mut p = v(0.0, -0.09, -0.08);
                if rifle.reloading && rifle.reload_progress > 0.2 && rifle.reload_progress < 0.75 {
                    let q = (rifle.reload_progress - 0.2) / 0.55;
                    let out = if q < 0.5 { q / 0.5 } else { (1.0 - q) / 0.5 };
                    p.y -= 0.18 * out;
                    p.z += 0.03 * out;
                }
                tf.translation = p;
            }
            Part::ScatterPump => {
                let since = 1.0 - scatter.pump_kick;
                let mut pull = if since > 0.25 && since < 0.9 { ((since - 0.25) / 0.65 * PI).sin() } else { 0.0 };
                if scatter.reloading {
                    pull = pull.max((scatter.reload_progress * PI).sin() * 0.6);
                }
                tf.translation.z = -0.22 + pull * 0.07;
            }
            Part::ScatterShell(i) => {
                *vis = if i < scatter.ammo { Visibility::Inherited } else { Visibility::Hidden };
            }
            Part::ArcCore => {
                let c = arc.charge;
                tf.rotate_y(dt * (2.0 + c * 18.0));
                tf.rotate_x(dt * (1.0 + c * 6.0));
                tf.scale = Vec3::splat(0.8 + c * 0.8);
            }
            Part::ArcFin(i) => {
                let lit = arc.charge > (i / 3) as f32 / 3.0;
                tf.scale.y = if lit { 1.25 } else { 1.0 };
            }
            Part::ArcRing => {
                tf.rotate_z(dt * (1.0 + arc.charge * 12.0));
            }
            Part::MortarDrum => {
                // Tambor gira um terço a cada tiro.
                let target = mortar.drum_turn + if mortar.reloading { mortar.reload_progress * TAU } else { 0.0 };
                *drum_angle += (target - *drum_angle) * (dt * 14.0).min(1.0);
                tf.rotation = rz(*drum_angle);
            }
            Part::MortarLoaded => {
                *vis = if mortar.ammo > 0 && !mortar.reloading { Visibility::Inherited } else { Visibility::Hidden };
                tf.rotate_y(dt * 3.0);
            }
        }
    }
    // Tremida do lança-arco carregado.
    for (m, mut tf) in &mut models {
        if m.slot == 2 {
            if arc.charge >= 1.0 {
                let j = |k: f32| ((t * 97.0 + k).sin() * 43758.547).fract() - 0.5;
                tf.translation = v(j(1.0) * 0.004, j(2.0) * 0.004, 0.0);
            } else {
                tf.translation = Vec3::ZERO;
            }
        }
    }

    // Brilho das peças.
    let frac = rifle.ammo as f32 / rifle.mag_size() as f32;
    let cell_color = if frac > 0.35 { role::PLAYER } else if frac > 0.12 { role::WARNING } else { palette::MAGENTA };
    set_emissive(&mut mats, &vm.rifle_cell, cell_color, if rifle.reloading { 0.4 + 1.2 * rifle.reload_progress } else { 1.6 });
    set_emissive(&mut mats, &vm.rifle_coil, role::PLAYER, 1.4 + rifle.recoil * rifle.recoil * 3.0);
    set_emissive(&mut mats, &vm.scatter_stripe, palette::CORAL, 1.4 + scatter.recoil * 2.0);
    let c = arc.charge;
    let pulse = if c >= 1.0 { 0.5 + 0.5 * (arc.time * 30.0).sin() } else { 0.0 };
    set_emissive(&mut mats, &vm.arc_core, palette::TURQUESA, 0.5 + c * 2.2 + pulse + arc.recoil * 2.0);
    set_emissive(&mut mats, &vm.arc_fin, palette::TURQUESA, 0.2 + c * 2.0 + arc.recoil * 2.0);
    set_emissive(&mut mats, &vm.mortar_glow, palette::ROSA, 1.3 + (mortar.time * 5.0).sin() * 0.3 + mortar.recoil);

    // Luz presa à arma: a direcional vem de cima e de trás; o "alto" do hemisfério
    // segue a posição da arma no mundo (o three.js usa a posição da luz como direção).
    let key = cam_rot * Vec3::new(0.6, 1.0, 1.4).normalize();
    let up = cam_pos.normalize_or(Vec3::Y);
    for h in &vm.all {
        if let Some(mut m) = mats.get_mut(h) {
            m.params.key_dir = key.extend(0.0);
            m.params.extra = up.extend(0.0);
        }
    }
}

/// Troca a cor da arma quando o ajuste muda (refaz o bisel de cada peça).
pub fn apply_weapon_skin(vm: Option<ResMut<ViewModelMats>>, mut mats: ResMut<Assets<WorldMaterial>>, mut images: ResMut<Assets<Image>>) {
    let Some(mut vm) = vm else { return };
    let skin = crate::settings::get().weapon_skin;
    if skin == vm.skin {
        return;
    }
    vm.skin = skin;
    for (h, base, seed) in &vm.skinned {
        let c = skin_color(*base, skin);
        let tex = add(&mut images, Recipe::Bevel(c, *seed));
        if let Some(mut m) = mats.get_mut(h) {
            if let Some(old) = m.map.replace(tex) {
                images.remove(&old);
            }
            m.params.color = lin(c).extend(1.0);
        }
    }
}
