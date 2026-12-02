//! Pixel art em baixa resolução (porta de `PixelPipeline.ts`).
//!
//! 1. A câmera 3D desenha numa imagem pequena (cerca de 200 linhas), em
//!    ponto flutuante, com a profundidade linear guardada no alfa.
//! 2. Um retângulo do tamanho da janela, visto por uma câmera 2D, amplia essa
//!    imagem em escala inteira e aplica contorno, ACES, saturação e paleta.

use bevy::camera::{Hdr, RenderTarget};
use bevy::prelude::*;
use bevy::render::render_resource::{AsBindGroup, Extent3d, ShaderType, TextureFormat};
use bevy::render::view::{DebandDither, Tonemapping};
use bevy::shader::ShaderRef;
use bevy::sprite_render::{Material2d, MeshMaterial2d};
use bevy::window::{PrimaryWindow, WindowResized};

use crate::config::{camera as C, render as R};
use crate::palette::{self, role};

pub const FINAL_SHADER: &str = "embedded://night_shift/shaders/pixel_final.wesl";

#[derive(ShaderType, Clone, Debug)]
pub struct FinalParams {
    pub low: Vec4,
    pub look: Vec4,
    pub extra: Vec4,
    pub palette: [Vec4; 16],
    pub crosshair: Vec4,
}

#[derive(Asset, TypePath, AsBindGroup, Debug, Clone)]
pub struct FinalMaterial {
    #[uniform(0)]
    pub params: FinalParams,
    #[texture(1)]
    #[sampler(2)]
    pub scene: Handle<Image>,
    /// A arma em primeira pessoa, desenhada à parte (como na web).
    #[texture(3)]
    #[sampler(4)]
    pub weapon: Handle<Image>,
}

impl Material2d for FinalMaterial {
    fn fragment_shader() -> ShaderRef {
        FINAL_SHADER.into()
    }
}

/// Imagem pequena, material final e o retângulo que cobre a janela.
#[derive(Resource)]
pub struct PixelTarget {
    pub image: Handle<Image>,
    pub weapon: Handle<Image>,
    pub material: Handle<FinalMaterial>,
    pub quad: Entity,
    pub size: UVec2,
}

#[derive(Component)]
pub struct ScreenQuad;

/// Escala inteira e tamanho interno para uma janela de `phys` pixels físicos.
pub fn low_size(phys: UVec2) -> (u32, UVec2) {
    let scale = ((phys.y as f32 / R::PIXEL_HEIGHT as f32).round() as u32).max(1);
    let w = phys.x.max(1).div_ceil(scale);
    let h = phys.y.max(1).div_ceil(scale);
    (scale, UVec2::new(w.max(1), h.max(1)))
}

/// Aparência da fase: paleta de 16 cores, cor do céu (neblina) e altura da imagem em linhas.
#[derive(Resource, Clone)]
pub struct Look {
    pub palette: [u32; 16],
    pub fog: u32,
    pub pixel_height: f32,
    /// Full HD: não reduz à paleta, só puxa as cores para ela.
    pub full_hd: bool,
}

impl Default for Look {
    fn default() -> Self {
        Self { palette: palette::LIST, fog: role::FOG, pixel_height: R::PIXEL_HEIGHT, full_hd: false }
    }
}

/// Escala inteira e tamanho interno para `phys` pixels físicos e `lines` linhas.
pub fn low_size_for(phys: UVec2, lines: f32) -> (u32, UVec2) {
    let scale = ((phys.y as f32 / lines).round() as u32).max(1);
    let w = phys.x.max(1).div_ceil(scale);
    let h = phys.y.max(1).div_ceil(scale);
    (scale, UVec2::new(w.max(1), h.max(1)))
}

fn params(scale: u32, size: UVec2, look: &Look) -> FinalParams {
    let mut pal = [Vec4::ZERO; 16];
    for (i, hex) in look.palette.iter().enumerate() {
        let c = palette::srgb(*hex);
        pal[i] = Vec4::new(c[0], c[1], c[2], 1.0);
    }
    let cross = palette::srgb(palette::CREME);
    FinalParams {
        low: Vec4::new(size.x as f32, size.y as f32, scale as f32, C::FAR),
        look: Vec4::new(R::DITHER, if R::OUTLINE { 1.0 } else { 0.0 }, R::EXPOSURE, R::SATURATION),
        // A mira agora é da HUD (como na web); a do shader fica desligada.
        extra: Vec4::new(if R::CREASE_OUTLINE { 1.0 } else { 0.0 }, 0.0, if look.full_hd { 1.0 } else { 0.0 }, 0.0),
        palette: pal,
        crosshair: Vec4::new(cross[0], cross[1], cross[2], 1.0),
    }
}

/// Cria a imagem pequena, a câmera 3D (filha do jogador) e o quadro final.
/// Devolve a imagem onde a câmera da arma desenha.
pub fn setup_pixel(
    commands: &mut Commands,
    images: &mut Assets<Image>,
    meshes: &mut Assets<Mesh>,
    finals: &mut Assets<FinalMaterial>,
    window: &Window,
    player: Entity,
) -> Handle<Image> {
    let phys = window.physical_size();
    let (scale, size) = low_size(phys);
    let image = images.add(Image::new_target_texture(size.x, size.y, TextureFormat::Rgba16Float, None));
    let weapon = images.add(Image::new_target_texture(size.x, size.y, TextureFormat::Rgba16Float, None));

    let fog = palette::linear(role::FOG);
    let camera = commands
        .spawn((
            Camera3d::default(),
            Camera {
                order: 0,
                clear_color: ClearColorConfig::Custom(Color::LinearRgba(LinearRgba::new(fog[0], fog[1], fog[2], 1.0))),
                ..default()
            },
            RenderTarget::Image(image.clone().into()),
            Hdr,
            Msaa::Off,
            Tonemapping::None,
            DebandDither::Disabled,
            MainCamera,
            Projection::Perspective(PerspectiveProjection {
                fov: C::FOV.to_radians(),
                near: C::NEAR,
                far: C::FAR,
                ..default()
            }),
            Transform::default(),
        ))
        .id();
    commands.entity(player).add_child(camera);

    let material = finals.add(FinalMaterial { params: params(scale, size, &Look::default()), scene: image.clone(), weapon: weapon.clone() });
    commands.spawn((
        Camera2d,
        IsDefaultUiCamera,
        Camera { order: 2, clear_color: ClearColorConfig::Custom(Color::BLACK), ..default() },
        Msaa::Off,
        Tonemapping::None,
        DebandDither::Disabled,
    ));
    let logical = window.size();
    let quad = commands
        .spawn((
            ScreenQuad,
            Mesh2d(meshes.add(Rectangle::new(1.0, 1.0))),
            MeshMaterial2d(material.clone()),
            Transform::from_scale(logical.extend(1.0)),
        ))
        .id();
    commands.insert_resource(PixelTarget { image, weapon: weapon.clone(), material, quad, size });
    weapon
}

/// Quando a janela muda de tamanho (ou de escala), ou a fase muda de cara,
/// refaz a imagem pequena, a paleta e a cor do céu.
#[allow(clippy::too_many_arguments)]
pub fn resize_pixel(
    mut events: MessageReader<WindowResized>,
    window: Single<&Window, With<PrimaryWindow>>,
    look: Res<Look>,
    mut target: ResMut<PixelTarget>,
    mut images: ResMut<Assets<Image>>,
    mut finals: ResMut<Assets<FinalMaterial>>,
    mut quads: Query<&mut Transform, With<ScreenQuad>>,
    mut cams: Query<&mut Camera, With<MainCamera>>,
) {
    let resized = events.read().last().is_some();
    if !resized && !look.is_changed() {
        return;
    }
    if look.is_changed() {
        let fog = palette::linear(look.fog);
        for mut c in &mut cams {
            c.clear_color = ClearColorConfig::Custom(Color::LinearRgba(LinearRgba::new(fog[0], fog[1], fog[2], 1.0)));
        }
    }
    let (scale, size) = low_size_for(window.physical_size(), look.pixel_height);
    if let Ok(mut t) = quads.get_mut(target.quad) {
        t.scale = window.size().extend(1.0);
    }
    if let Some(mut mat) = finals.get_mut(&target.material) {
        mat.params = params(scale, size, &look);
    }
    if size != target.size {
        for h in [target.image.clone(), target.weapon.clone()] {
            if let Some(mut img) = images.get_mut(&h) {
                img.resize(Extent3d { width: size.x, height: size.y, depth_or_array_layers: 1 });
            }
        }
        target.size = size;
    }
}

/// Câmera da cena (o FOV segue o ritmo e os ajustes).
#[derive(Component)]
pub struct MainCamera;

/// Campo de visão desejado em graus (ritmo + ajuste do jogador).
#[derive(Resource)]
pub struct Fov(pub f32);

impl Default for Fov {
    fn default() -> Self {
        Self(C::FOV)
    }
}

pub fn apply_fov(fov: Res<Fov>, mut q: Query<&mut Projection, With<MainCamera>>) {
    if !fov.is_changed() {
        return;
    }
    for mut p in &mut q {
        if let Projection::Perspective(pp) = &mut *p {
            pp.fov = fov.0.to_radians();
        }
    }
}
