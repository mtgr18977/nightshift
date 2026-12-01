//! Material do cenário: luz em 3 degraus (toon), neblina em faixas e
//! profundidade no canal alfa para o contorno do passe final.

use bevy::mesh::MeshVertexBufferLayoutRef;
use bevy::pbr::{MaterialPipeline, MaterialPipelineKey};
use bevy::prelude::*;
use bevy::render::render_resource::{AsBindGroup, RenderPipelineDescriptor, ShaderType, SpecializedMeshPipelineError};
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
            fog: Vec4::new(light.fog_near, light.fog_far, config::render::FOG_STEPS, config::camera::FAR),
            counts: Vec4::new(light.points.len().min(8) as f32, 0.0, 0.0, 0.0),
        },
        map,
    }
}
