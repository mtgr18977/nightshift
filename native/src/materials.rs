//! Material do cenário: luz em 3 degraus (toon), neblina em faixas e
//! profundidade no canal alfa para o contorno do passe final.

use bevy::mesh::MeshVertexBufferLayoutRef;
use bevy::pbr::{MaterialPipeline, MaterialPipelineKey};
use bevy::prelude::*;
use bevy::render::render_resource::{
    AsBindGroup, BlendComponent, BlendFactor, BlendOperation, BlendState, RenderPipelineDescriptor, ShaderType,
    SpecializedMeshPipelineError,
};
use bevy::shader::ShaderRef;

use crate::config;
use crate::palette::{self, linear, role};

pub const WORLD_SHADER: &str = "embedded://night_shift/shaders/world.wesl";

#[derive(ShaderType, Clone, Debug)]
pub struct WorldParams {
    pub color: Vec4,
    pub emissive: Vec4,
    pub flags: Vec4,
    pub extra: Vec4,
    pub hemi_sky: Vec4,
    pub hemi_ground: Vec4,
    pub ambient: Vec4,
    pub key_dir: Vec4,
    pub key_color: Vec4,
    pub point_pos: [Vec4; 8],
    pub point_color: [Vec4; 8],
    pub fog_color: Vec4,
    pub fog: Vec4,
    pub counts: Vec4,
    /// Lanterna: xyz posição, w alcance; xyz direção, w cos do cone; rgb cor, w cos do miolo.
    pub spot_pos: Vec4,
    pub spot_dir: Vec4,
    pub spot_color: Vec4,
}

#[derive(Asset, TypePath, AsBindGroup, Debug, Clone)]
pub struct WorldMaterial {
    #[uniform(0)]
    pub params: WorldParams,
    #[texture(1)]
    #[sampler(2)]
    pub map: Option<Handle<Image>>,
}

impl Material for WorldMaterial {
    fn fragment_shader() -> ShaderRef {
        WORLD_SHADER.into()
    }

    fn specialize(
        _pipeline: &MaterialPipeline,
        descriptor: &mut RenderPipelineDescriptor,
        _layout: &MeshVertexBufferLayoutRef,
        _key: MaterialPipelineKey<Self>,
    ) -> Result<(), SpecializedMeshPipelineError> {
        // Faces dos dois lados: evita buracos se alguma geometria vier com a ordem invertida.
        descriptor.primitive.cull_mode = None;
        Ok(())
    }
}

/// Luzes e neblina da fase (copiadas para cada material).
#[derive(Resource, Clone)]
pub struct SceneLighting {
    pub hemi_sky: Vec3,
    pub hemi_ground: Vec3,
    pub ambient: Vec3,
    pub key_dir: Vec3,
    pub key_color: Vec3,
    /// (posição, alcance, cor * intensidade, decaimento)
    pub points: Vec<(Vec3, f32, Vec3, f32)>,
    pub fog_color: Vec3,
    pub fog_near: f32,
    pub fog_far: f32,
}

pub fn lin(hex: u32) -> Vec3 {
    Vec3::from_array(linear(hex))
}

impl SceneLighting {
    /// Luzes da Vigília (Arena.buildLights) e a neblina da fase 1.
    pub fn vigilia() -> Self {
        let h = config::arena::SIZE / 2.0 - 3.0;
        let points = vec![
            (Vec3::new(-h, 5.0, -h), 22.0, lin(role::WARNING) * 40.0, 1.6),
            (Vec3::new(h, 5.0, h), 22.0, lin(role::WARNING) * 40.0, 1.6),
            (Vec3::new(h, 5.0, -h), 22.0, lin(role::ACCENT) * 40.0, 1.6),
            (Vec3::new(-h, 5.0, h), 22.0, lin(role::ACCENT) * 40.0, 1.6),
            // luz fraca do corredor escondido
            (Vec3::new(0.0, 2.3, -22.3), 14.0, lin(role::WARNING) * 12.0, 1.8),
        ];
        Self {
            hemi_sky: lin(palette::LAVANDA) * 1.3,
            hemi_ground: lin(palette::VINHO) * 1.3,
            ambient: lin(palette::BERINJELA) * 1.0,
            key_dir: Vec3::new(12.0, 30.0, 8.0).normalize(),
            key_color: lin(palette::PESSEGO) * 1.8,
            points,
            fog_color: lin(role::FOG),
            fog_near: 24.0,
            fog_far: 95.0,
        }
    }
}

#[derive(Clone, Copy)]
pub enum Kind {
    /// MeshToonMaterial: recebe luz em degraus.
    Toon,
    /// MeshBasicMaterial: cor chapada, sem luz.
    Basic,
    /// Planeta do céu: shader próprio, sem neblina.
    Planet(Vec3),
}

/// Degraus da neblina: em faixas no Retrô, contínua no Full HD.
pub fn fog_steps() -> f32 {
    if crate::settings::get().full_hd { 0.0 } else { config::render::FOG_STEPS }
}

pub fn make(light: &SceneLighting, kind: Kind, color: u32, emissive: Option<(u32, f32)>, map: Option<Handle<Image>>) -> WorldMaterial {
    let mut point_pos = [Vec4::ZERO; 8];
    let mut point_color = [Vec4::ZERO; 8];
    for (i, (p, range, c, decay)) in light.points.iter().take(8).enumerate() {
        point_pos[i] = p.extend(*range);
        point_color[i] = c.extend(*decay);
    }
    let (lit, fog, planet, extra) = match kind {
        Kind::Toon => (1.0, 1.0, 0.0, Vec4::ZERO),
        Kind::Basic => (0.0, 1.0, 0.0, Vec4::ZERO),
        Kind::Planet(center) => (0.0, 0.0, 1.0, center.extend(0.0)),
    };
    let emissive = emissive.map(|(c, k)| lin(c) * k).unwrap_or(Vec3::ZERO);
    WorldMaterial {
        params: WorldParams {
            color: lin(color).extend(1.0),
            emissive: emissive.extend(0.0),
            flags: Vec4::new(lit, fog, planet, 0.0),
            extra,
            hemi_sky: light.hemi_sky.extend(0.0),
            hemi_ground: light.hemi_ground.extend(0.0),
            ambient: light.ambient.extend(0.0),
            key_dir: light.key_dir.extend(0.0),
            key_color: light.key_color.extend(0.0),
            point_pos,
            point_color,
            fog_color: light.fog_color.extend(1.0),
            fog: Vec4::new(light.fog_near, light.fog_far, fog_steps(), config::camera::FAR),
            counts: Vec4::new(light.points.len().min(8) as f32, light.points.len().min(8) as f32, 0.0, 0.0),
            spot_pos: Vec4::ZERO,
            spot_dir: Vec4::ZERO,
            spot_color: Vec4::ZERO,
        },
        map,
    }
}

/// Troca a luz e a neblina de todos os materiais do cenário (troca de fase),
/// mantendo cor, brilho e textura de cada um. A arma tem luz própria e fica igual.
pub fn relight(mats: &mut Assets<WorldMaterial>, light: &SceneLighting) {
    let fresh = make(light, Kind::Toon, 0xffffff, None, None).params;
    for (_, m) in mats.iter_mut() {
        let p = &mut m.params;
        if p.flags.w > 0.5 {
            continue;
        }
        p.hemi_sky = fresh.hemi_sky;
        p.hemi_ground = fresh.hemi_ground;
        p.ambient = fresh.ambient;
        p.key_dir = fresh.key_dir;
        p.key_color = fresh.key_color;
        p.point_pos = fresh.point_pos;
        p.point_color = fresh.point_color;
        p.fog_color = fresh.fog_color;
        p.fog = fresh.fog;
        p.counts = fresh.counts;
        p.spot_color = Vec4::ZERO;
    }
}

/// Lanterna presa à câmera (Arquivo). `None` apaga.
#[derive(Resource, Default)]
pub struct Flashlight {
    pub on: bool,
    sent: bool,
}

impl Flashlight {
    pub fn new(on: bool) -> Self {
        Self { on, sent: false }
    }
}

/// Copia a lanterna para os materiais iluminados a cada quadro em que está acesa.
pub fn sync_flashlight(
    mut fl: ResMut<Flashlight>,
    mut mats: ResMut<Assets<WorldMaterial>>,
    cam: Query<&GlobalTransform, With<crate::pixel::MainCamera>>,
) {
    if !fl.on && !fl.sent {
        return;
    }
    let Ok(g) = cam.single() else { return };
    // SpotLight(0xffe6d0, 60, 26, 0.5, 0.45, 1.4), um pouco à direita e abaixo dos olhos.
    let pos = g.transform_point(Vec3::new(0.15, -0.1, 0.0));
    let target = g.transform_point(Vec3::new(0.0, -0.1, -1.0));
    let dir = (target - g.transform_point(Vec3::new(0.0, -0.1, 0.0))).normalize_or_zero();
    let (angle, penumbra) = (0.5f32, 0.45f32);
    let color = if fl.on { lin(0xffe6d0) * 60.0 } else { Vec3::ZERO };
    for (_, m) in mats.iter_mut() {
        let p = &mut m.params;
        if p.flags.x < 0.5 || p.flags.w > 0.5 {
            continue;
        }
        p.spot_pos = pos.extend(26.0);
        p.spot_dir = dir.extend(angle.cos());
        p.spot_color = color.extend((angle * (1.0 - penumbra)).cos());
        p.counts.z = 1.4;
    }
    fl.sent = fl.on;
}

/// Luzes que acendem e apagam (clarão do cano, explosões). Entram depois das
/// luzes fixas de cada material, nas vagas que sobram das 8.
#[derive(Resource, Default)]
pub struct DynamicLights {
    /// (posição, alcance, cor * intensidade, decaimento)
    pub lights: Vec<(Vec3, f32, Vec3, f32)>,
    /// Quantas estavam acesas no último quadro enviado aos materiais.
    sent: usize,
}

impl DynamicLights {
    pub fn add(&mut self, pos: Vec3, range: f32, color: Vec3, decay: f32) {
        self.lights.push((pos, range, color, decay));
    }
}

/// Copia as luzes dinâmicas para todos os materiais do cenário. Só mexe nos
/// materiais quando há luz acesa (ou quando a última acabou de apagar).
pub fn sync_dynamic_lights(mut dl: ResMut<DynamicLights>, mut mats: ResMut<Assets<WorldMaterial>>) {
    let n = dl.lights.len();
    if n == 0 && dl.sent == 0 {
        return;
    }
    for (_, m) in mats.iter_mut() {
        let p = &mut m.params;
        if p.flags.x < 0.5 {
            continue;
        }
        let fixed = p.counts.y as usize;
        let mut count = fixed;
        for (pos, range, color, decay) in dl.lights.iter() {
            if count >= 8 {
                break;
            }
            p.point_pos[count] = pos.extend(*range);
            p.point_color[count] = color.extend(*decay);
            count += 1;
        }
        p.counts.x = count as f32;
    }
    dl.sent = n;
    dl.lights.clear();
}

pub const EFFECT_SHADER: &str = "embedded://night_shift/shaders/effect.wesl";

/// Brilho aditivo dos efeitos (MeshBasicMaterial com AdditiveBlending na web).
#[derive(Asset, TypePath, AsBindGroup, Debug, Clone)]
pub struct EffectMaterial {
    /// rgb: cor linear, a: opacidade
    #[uniform(0)]
    pub color: Vec4,
}

impl EffectMaterial {
    pub fn new(hex: u32, opacity: f32) -> Self {
        Self { color: lin(hex).extend(opacity) }
    }
}

impl Material for EffectMaterial {
    fn fragment_shader() -> ShaderRef {
        EFFECT_SHADER.into()
    }
    fn alpha_mode(&self) -> AlphaMode {
        AlphaMode::Add
    }
    fn specialize(
        _pipeline: &MaterialPipeline,
        descriptor: &mut RenderPipelineDescriptor,
        _layout: &MeshVertexBufferLayoutRef,
        _key: MaterialPipelineKey<Self>,
    ) -> Result<(), SpecializedMeshPipelineError> {
        descriptor.primitive.cull_mode = None;
        if let Some(ds) = descriptor.depth_stencil.as_mut() {
            ds.depth_write_enabled = Some(false);
        }
        if let Some(frag) = descriptor.fragment.as_mut() {
            for t in frag.targets.iter_mut().flatten() {
                t.blend = Some(BlendState {
                    color: BlendComponent { src_factor: BlendFactor::One, dst_factor: BlendFactor::One, operation: BlendOperation::Add },
                    alpha: BlendComponent { src_factor: BlendFactor::Zero, dst_factor: BlendFactor::One, operation: BlendOperation::Add },
                });
            }
        }
        Ok(())
    }
}
