//! Ajudantes dos mapas das fases 2 a 5 (porta de `src/game/world/MapBase.ts`):
//! caixa sólida, caixa só visual, escada, estação de vida, paredes externas e
//! piso. Tudo nasce como filho da raiz da fase, que some inteira na troca.

use bevy::prelude::*;

use crate::arena::Aabb;
use crate::config::arena as A;
use crate::materials::{self, Kind, SceneLighting, WorldMaterial};
use crate::meshes::{self, FaceUv};
use crate::rng::Rng;
use crate::station::HealthStation;
use crate::textures::{PanelOptions, panel_texture};

/// Material e quantas vezes a textura repete em cada face (o `repeat` do three.js).
#[derive(Clone)]
pub struct M {
    pub h: Handle<WorldMaterial>,
    pub rep: Vec2,
}

impl M {
    pub fn uv(&self) -> FaceUv {
        [self.rep; 6]
    }
}

/// Direção em que a escada sobe.
#[derive(Clone, Copy)]
pub enum Dir {
    XPos,
    XNeg,
    ZPos,
    ZNeg,
}

pub struct Kit<'a, 'w, 's> {
    pub commands: &'a mut Commands<'w, 's>,
    pub meshes: &'a mut Assets<Mesh>,
    pub mats: &'a mut Assets<WorldMaterial>,
    pub images: &'a mut Assets<Image>,
    pub light: SceneLighting,
    pub root: Entity,
    pub colliders: Vec<Aabb>,
    pub stations: Vec<Vec3>,
    pub rng: Rng,
    pub half: f32,
}

impl<'a, 'w, 's> Kit<'a, 'w, 's> {
    pub fn new(
        commands: &'a mut Commands<'w, 's>,
        meshes: &'a mut Assets<Mesh>,
        mats: &'a mut Assets<WorldMaterial>,
        images: &'a mut Assets<Image>,
        light: &SceneLighting,
        root: Entity,
        seed: u32,
    ) -> Self {
        Self { commands, meshes, mats, images, light: light.clone(), root, colliders: vec![], stations: vec![], rng: Rng::new(seed), half: A::SIZE / 2.0 }
    }

    pub fn rand(&mut self) -> f32 {
        self.rng.next()
    }
    pub fn range(&mut self, a: f32, b: f32) -> f32 {
        a + self.rng.next() * (b - a)
    }

    // ------------------------------------------------------------ materiais

    pub fn toon(&mut self, color: u32) -> M {
        M { h: self.mats.add(materials::make(&self.light, Kind::Toon, color, None, None)), rep: Vec2::ONE }
    }
    pub fn toon_em(&mut self, color: u32, em: (u32, f32)) -> M {
        M { h: self.mats.add(materials::make(&self.light, Kind::Toon, color, Some(em), None)), rep: Vec2::ONE }
    }
    pub fn basic(&mut self, color: u32) -> M {
        M { h: self.mats.add(materials::make(&self.light, Kind::Basic, color, None, None)), rep: Vec2::ONE }
    }
    /// Material toon com textura de painel repetida `rx` × `ry` vezes por face.
    pub fn panel(&mut self, opts: PanelOptions, rx: f32, ry: f32) -> M {
        let img = self.images.add(panel_texture(opts));
        self.textured(img, rx, ry)
    }
    pub fn textured(&mut self, img: Handle<Image>, rx: f32, ry: f32) -> M {
        M { h: self.mats.add(materials::make(&self.light, Kind::Toon, 0xffffff, None, Some(img))), rep: Vec2::new(rx, ry) }
    }

    // ------------------------------------------------------------ peças

    /// Qualquer coisa como filha da raiz da fase.
    pub fn spawn(&mut self, bundle: impl Bundle) -> Entity {
        self.commands.spawn((ChildOf(self.root), bundle)).id()
    }

    pub fn mesh(&mut self, mesh: Mesh, m: &M, tf: Transform) -> Entity {
        let h = self.meshes.add(mesh);
        self.spawn((Mesh3d(h), MeshMaterial3d(m.h.clone()), tf, Visibility::Inherited))
    }

    /// Caixa só visual, com centro em (x, y, z).
    pub fn deco(&mut self, x: f32, y: f32, z: f32, w: f32, h: f32, d: f32, m: &M) -> Entity {
        let mesh = meshes::cuboid(w, h, d, m.uv());
        self.mesh(mesh, m, Transform::from_xyz(x, y, z))
    }

    /// Caixa sólida (colide e para tiro) com base em `y0`.
    pub fn block(&mut self, x: f32, y0: f32, z: f32, w: f32, h: f32, d: f32, m: &M) -> Entity {
        let c = Vec3::new(x, y0 + h / 2.0, z);
        self.colliders.push(Aabb::from_center(c, Vec3::new(w, h, d)));
        self.deco(c.x, c.y, c.z, w, h, d, m)
    }

    /// Escada reta de degraus maciços (cada degrau ≤ 0,45 m). Começa em (x, z)
    /// e sobe na direção `dir` de `base` até `top`.
    #[allow(clippy::too_many_arguments)]
    pub fn stairs(&mut self, x: f32, z: f32, dir: Dir, top: f32, width: f32, m: &M, edge: Option<&M>, base: f32) {
        let steps = (((top - base) / 0.45) - 1e-6).ceil().max(1.0) as i32;
        let rise = (top - base) / steps as f32;
        let depth = 0.8;
        let along_x = matches!(dir, Dir::XPos | Dir::XNeg);
        for i in 0..steps {
            let h = base + rise * (i + 1) as f32;
            let along = depth * i as f32 + depth / 2.0;
            let (px, pz) = match dir {
                Dir::XPos => (x + along, z),
                Dir::XNeg => (x - along, z),
                Dir::ZPos => (x, z + along),
                Dir::ZNeg => (x, z - along),
            };
            self.block(px, 0.0, pz, if along_x { depth } else { width }, h, if along_x { width } else { depth }, m);
            if let Some(e) = edge {
                self.deco(px, h + 0.02, pz, if along_x { 0.08 } else { width + 0.02 }, 0.04, if along_x { width + 0.02 } else { 0.08 }, e);
            }
        }
    }

    pub fn station(&mut self, p: Vec3, color: u32) {
        let e = HealthStation::spawn(self.commands, self.meshes, self.mats, &self.light, p, color, self.stations.len());
        self.commands.entity(e).insert(ChildOf(self.root));
        self.stations.push(p);
    }

    /// Paredes externas sólidas (quadrado de 40 m).
    pub fn outer_walls(&mut self, m: &M, height: f32) {
        let half = self.half;
        let t = A::WALL_THICKNESS;
        let size = half * 2.0;
        self.block(0.0, 0.0, -half - t / 2.0, size + 2.0 * t, height, t, m);
        self.block(0.0, 0.0, half + t / 2.0, size + 2.0 * t, height, t, m);
        self.block(-half - t / 2.0, 0.0, 0.0, t, height, size, m);
        self.block(half + t / 2.0, 0.0, 0.0, t, height, size, m);
    }

    /// Piso plano (o jogador já trata y = 0).
    pub fn floor(&mut self, m: &M) {
        let size = self.half * 2.0;
        let mesh = meshes::floor_plane(size, size, m.rep);
        self.mesh(mesh, m, Transform::default());
    }

    /// Plano deitado (lava, anéis), centrado em (x, y, z).
    pub fn flat(&mut self, x: f32, y: f32, z: f32, w: f32, d: f32, m: &M) -> Entity {
        let mesh = meshes::floor_plane(w, d, m.rep);
        self.mesh(mesh, m, Transform::from_xyz(x, y, z))
    }

    /// Estrelas da versão web: aqui só gastam os números do sorteio, para o
    /// resto do mapa sair igual (o céu nativo é a cor da neblina).
    pub fn stars(&mut self, count: usize) {
        for _ in 0..count {
            self.rng.next();
            self.rng.next();
        }
    }
}
