//! Fase 1, Vigília (porta de `src/game/world/Arena.ts`): piso, paredes com
//! escotilhas, pilares, muretas, console, passarela, escada, corredor
//! escondido, caixas sorteadas com a mesma semente e o planeta ao fundo.

use bevy::prelude::*;

use crate::config::{arena as A, player as P};
use crate::materials::{self, Kind, SceneLighting, WorldMaterial};
use crate::meshes::{self, FaceUv, UV_ONE};
use crate::palette::{self, role as C};
use crate::rng::Rng;
use crate::station::HealthStation;
use crate::textures::{PanelOptions, Pattern, Recipe, add};
use crate::levels::MapExtras;

/// Caixa de colisão alinhada aos eixos.
#[derive(Clone, Copy, Debug)]
pub struct Aabb {
    pub min: Vec3,
    pub max: Vec3,
}

impl Aabb {
    pub fn from_center(c: Vec3, size: Vec3) -> Self {
        Self { min: c - size / 2.0, max: c + size / 2.0 }
    }
    fn intersects(&self, o: &Aabb) -> bool {
        self.min.x <= o.max.x && self.max.x >= o.min.x && self.min.y <= o.max.y && self.max.y >= o.min.y && self.min.z <= o.max.z && self.max.z >= o.min.z
    }
}

/// O que a fase entrega ao jogo.
#[derive(Resource)]
pub struct Level {
    pub colliders: Vec<Aabb>,
    pub spawn_point: Vec3,
    pub spawn_yaw: f32,
    /// Até onde o jogador pode ir (metade do lado).
    pub player_bound: f32,
    /// Onde os inimigos aparecem (a 2,5 m do chão).
    pub enemy_spawns: Vec<Vec3>,
    /// Estações de vida (posição da base).
    pub stations: Vec<Vec3>,
    /// Objetivos, áreas que machucam e o que o mapa anima.
    pub extras: MapExtras,
}

const HATCH_X: f32 = 12.0;
const HATCH_W: f32 = 1.6;
const HATCH_H: f32 = 2.5;

struct Builder<'a, 'w, 's> {
    commands: &'a mut Commands<'w, 's>,
    meshes: &'a mut Assets<Mesh>,
    mats: &'a mut Assets<WorldMaterial>,
    images: &'a mut Assets<Image>,
    light: SceneLighting,
    colliders: Vec<Aabb>,
    stations: Vec<Vec3>,
    half: f32,
    spawn: Vec3,
    root: Entity,
}

impl Builder<'_, '_, '_> {
    fn mat(&mut self, kind: Kind, color: u32) -> Handle<WorldMaterial> {
        self.mats.add(materials::make(&self.light, kind, color, None, None))
    }
    fn tex_mat(&mut self, opts: PanelOptions) -> Handle<WorldMaterial> {
        let img = add(self.images, Recipe::Panel(opts));
        self.mats.add(materials::make(&self.light, Kind::Toon, 0xffffff, None, Some(img)))
    }

    /// Caixa visual (centro em `pos`).
    fn deco(&mut self, pos: Vec3, size: Vec3, uv: FaceUv, mat: &Handle<WorldMaterial>) -> Entity {
        let mesh = self.meshes.add(meshes::cuboid(size.x, size.y, size.z, uv));
        self.commands.spawn((ChildOf(self.root), Mesh3d(mesh), MeshMaterial3d(mat.clone()), Transform::from_translation(pos))).id()
    }

    /// Caixa sólida: visual + colisão.
    fn solid(&mut self, pos: Vec3, size: Vec3, uv: FaceUv, mat: &Handle<WorldMaterial>) -> Entity {
        self.colliders.push(Aabb::from_center(pos, size));
        self.deco(pos, size, uv, mat)
    }

    fn station(&mut self, p: Vec3) {
        let e = HealthStation::spawn(self.commands, self.meshes, self.mats, &self.light, p, palette::MENTA, self.stations.len());
        self.commands.entity(e).insert(ChildOf(self.root));
        self.stations.push(p);
    }

    fn crate_box(&mut self, x: f32, y: f32, z: f32, s: f32, rot_y: f32, mat: &Handle<WorldMaterial>, stripe: &Handle<WorldMaterial>) {
        let mesh = self.meshes.add(meshes::cuboid(s, s, s, UV_ONE));
        let band = self.meshes.add(meshes::cuboid(s + 0.02, s * 0.08, s + 0.02, UV_ONE));
        self.commands
            .spawn((
                ChildOf(self.root),
                Mesh3d(mesh),
                MeshMaterial3d(mat.clone()),
                Transform::from_xyz(x, y + s / 2.0, z).with_rotation(Quat::from_rotation_y(rot_y)),
            ))
            .with_children(|c| {
                c.spawn((Mesh3d(band), MeshMaterial3d(stripe.clone()), Transform::from_xyz(0.0, s * 0.3, 0.0)));
            });
        // A caixa de colisão envolve a caixa girada (como o Box3.setFromObject).
        let e = s / 2.0 * (rot_y.cos().abs() + rot_y.sin().abs());
        self.colliders.push(Aabb { min: Vec3::new(x - e, y, z - e), max: Vec3::new(x + e, y + s, z + e) });
    }

    // ------------------------------------------------------------ construção

    fn sky(&mut self) {
        let center = Vec3::new(-70.0, 55.0, -120.0);
        let mesh = self.meshes.add(meshes::sphere(45.0, 48, 32));
        let mat = self.mats.add(materials::make(&self.light, Kind::Planet(center), 0xffffff, None, None));
        self.commands.spawn((ChildOf(self.root), Mesh3d(mesh), MeshMaterial3d(mat), Transform::from_translation(center)));
    }

    fn floor(&mut self) {
        let size = A::SIZE;
        let img = add(self.images, Recipe::Panel(PanelOptions::new(palette::BERINJELA, palette::NOITE, 4, 0.7, 11).rivets()));
        let mat = self.mats.add(materials::make(&self.light, Kind::Toon, 0xffffff, None, Some(img)));
        let mesh = self.meshes.add(meshes::floor_plane(size, size, Vec2::splat(size / 4.0)));
        self.commands.spawn((ChildOf(self.root), Mesh3d(mesh), MeshMaterial3d(mat), Transform::default()));

        // Faixas-guia no piso, em cruz.
        let strip = self.mat(Kind::Basic, palette::VINHO);
        for side in [-1.0, 1.0] {
            self.deco(Vec3::new(0.0, 0.005, side * 13.0), Vec3::new(0.12, 0.01, 10.0), UV_ONE, &strip);
            self.deco(Vec3::new(side * 13.0, 0.005, 0.0), Vec3::new(10.0, 0.01, 0.12), UV_ONE, &strip);
        }
    }

    fn walls(&mut self) {
        let (size, h, t) = (A::SIZE, A::WALL_HEIGHT, A::WALL_THICKNESS);
        let half = size / 2.0;
        let mat = self.tex_mat(
            PanelOptions::new(palette::AMEIXA, palette::NOITE, 2, 0.5, 23).hazard().pattern(Pattern::Brick),
        );
        let strip_accent = self.mat(Kind::Basic, C::ACCENT);
        let lamp_warm = self.mat(Kind::Basic, C::WARNING);

        let walls: [(f32, f32, f32, f32); 4] = [
            (0.0, -half - t / 2.0, size + 2.0 * t, t),
            (0.0, half + t / 2.0, size + 2.0 * t, t),
            (-half - t / 2.0, 0.0, t, size),
            (half + t / 2.0, 0.0, t, size),
        ];
        for (x, z, w, d) in walls {
            let along_x = w > d;
            let outer = half + t;
            let side = outer - (HATCH_X + HATCH_W / 2.0);
            // Peças: (centro no eixo da parede, comprimento, base y, altura).
            let pieces: Vec<(f32, f32, f32, f32)> = if along_x && z < 0.0 {
                vec![
                    (-(outer - side / 2.0), side, 0.0, h),
                    (0.0, 2.0 * (HATCH_X - HATCH_W / 2.0), 0.0, h),
                    (outer - side / 2.0, side, 0.0, h),
                    (-HATCH_X, HATCH_W, HATCH_H, h - HATCH_H),
                    (HATCH_X, HATCH_W, HATCH_H, h - HATCH_H),
                ]
            } else {
                vec![(if along_x { x } else { z }, w.max(d), 0.0, h)]
            };
            for (c, len, y0, ph) in pieces {
                let pw = if along_x { len } else { w };
                let pd = if along_x { d } else { len };
                let uv = meshes::world_scale_uv(pw, ph, pd, h);
                let pos = Vec3::new(if along_x { c } else { x }, y0 + ph / 2.0, if along_x { z } else { c });
                self.solid(pos, Vec3::new(pw, ph, pd), uv, &mat);
            }

            let inward = if along_x { -z.signum() } else { -x.signum() };
            let strip_size = Vec3::new(if along_x { size } else { 0.06 }, 0.08, if along_x { 0.06 } else { size });
            let strip_pos = Vec3::new(
                if along_x { 0.0 } else { x + inward * (t / 2.0 + 0.03) },
                3.0,
                if along_x { z + inward * (t / 2.0 + 0.03) } else { 0.0 },
            );
            self.deco(strip_pos, strip_size, UV_ONE, &strip_accent);

            let mut p = -half + 4.0;
            while p <= half - 4.0 {
                let lamp_size = Vec3::new(if along_x { 0.6 } else { 0.15 }, 0.25, if along_x { 0.15 } else { 0.6 });
                let lamp_pos = Vec3::new(
                    if along_x { p } else { x + inward * (t / 2.0 + 0.07) },
                    5.2,
                    if along_x { z + inward * (t / 2.0 + 0.07) } else { p },
                );
                self.deco(lamp_pos, lamp_size, UV_ONE, &lamp_warm);
                p += 8.0;
            }
        }
    }

    fn pillars(&mut self) {
        let h = A::WALL_HEIGHT;
        let mat = self.tex_mat(PanelOptions::new(palette::VINHO, palette::NOITE, 2, 0.4, 37).pattern(Pattern::Pipes));
        let trim = self.mat(Kind::Toon, C::SHADOW);
        let ring = self.mat(Kind::Basic, C::ACCENT);
        let d = 9.0;
        for (x, z) in [(-d, -d), (d, -d), (-d, d), (d, d)] {
            self.solid(Vec3::new(x, h / 2.0, z), Vec3::new(2.0, h, 2.0), meshes::world_scale_uv(2.0, h, 2.0, 2.0), &mat);
            self.solid(Vec3::new(x, 0.25, z), Vec3::new(2.6, 0.5, 2.6), UV_ONE, &trim);
            self.deco(Vec3::new(x, 2.4, z), Vec3::new(2.08, 0.1, 2.08), UV_ONE, &ring);
        }
    }

    fn cover_walls(&mut self) {
        let mat = self.mat(Kind::Toon, C::METAL);
        let cap = self.mat(Kind::Basic, C::WARNING);
        let h = 1.3;
        for (x, z, w, d) in [(-7.0, 13.0, 6.0, 0.6), (7.0, -13.0, 6.0, 0.6), (13.0, 7.0, 0.6, 6.0), (-13.0, -7.0, 0.6, 6.0)] {
            self.solid(Vec3::new(x, h / 2.0, z), Vec3::new(w, h, d), UV_ONE, &mat);
            self.deco(Vec3::new(x, h + 0.025, z), Vec3::new(w + 0.02, 0.05, d + 0.02), UV_ONE, &cap);
        }
        // Console central.
        let console = self.mats.add(materials::make(&self.light, Kind::Toon, C::DEEP, Some((C::ACCENT, 0.1)), None));
        self.solid(Vec3::new(0.0, 0.5, 0.0), Vec3::new(2.4, 1.0, 2.4), UV_ONE, &console);
        let screen = self.mat(Kind::Basic, C::ACCENT);
        self.deco(Vec3::new(0.0, 1.02, 0.0), Vec3::new(1.6, 0.04, 1.6), UV_ONE, &screen);
    }

    fn bridge(&mut self) {
        let size = A::SIZE;
        let (y, width) = (4.4, 2.6);
        let deck = self.mat(Kind::Toon, palette::AMEIXA);
        let rail = self.mat(Kind::Toon, C::METAL_LIGHT);
        let glow = self.mat(Kind::Basic, C::ACCENT);
        self.solid(Vec3::new(0.0, y, 0.0), Vec3::new(size, 0.3, width), UV_ONE, &deck);
        for side in [-1.0, 1.0] {
            let zz = side * (width / 2.0 - 0.05);
            self.deco(Vec3::new(0.0, y + 1.1, zz), Vec3::new(size, 0.06, 0.06), UV_ONE, &rail);
            let mut x = -size / 2.0 + 1.0;
            while x < size / 2.0 {
                self.deco(Vec3::new(x, y + 0.7, zz), Vec3::new(0.06, 1.1, 0.06), UV_ONE, &rail);
                x += 2.0;
            }
            self.deco(Vec3::new(0.0, y - 0.17, side * (width / 2.0 - 0.2)), Vec3::new(size, 0.04, 0.08), UV_ONE, &glow);
        }
    }

    fn stairs(&mut self) {
        let (steps, rise, depth) = (10, 0.45, 0.8);
        let x0 = self.half - 1.3;
        let mat = self.tex_mat(PanelOptions::new(palette::AMEIXA, palette::NOITE, 2, 0.4, 57).rivets());
        let edge = self.mat(Kind::Basic, C::ACCENT);
        for i in 0..steps {
            let top = rise * (i + 1) as f32;
            let z = 9.3 - depth * i as f32 - depth / 2.0;
            self.solid(Vec3::new(x0, top / 2.0, z), Vec3::new(2.6, top, depth), UV_ONE, &mat);
            self.deco(Vec3::new(x0, top + 0.02, z + depth / 2.0 - 0.04), Vec3::new(2.62, 0.05, 0.08), UV_ONE, &edge);
        }
        let half = self.half;
        self.station(Vec3::new(-half + 2.5, 4.55, 0.0));
    }

    fn secret_corridor(&mut self) {
        let z_in = -self.half - 1.0;
        let depth = 2.6;
        let zc = z_in - depth / 2.0;
        let len = 2.0 * (HATCH_X + 1.5);
        let ceil = 2.7;

        let floor_img = add(self.images, Recipe::Panel(
            PanelOptions::new(palette::AMEIXA, palette::NOITE, 2, 0.8, 61).pattern(Pattern::Grate),
        ));
        let floor_mat = self.mats.add(materials::make(&self.light, Kind::Toon, 0xffffff, None, Some(floor_img)));
        let floor_mesh = self.meshes.add(meshes::floor_plane(len, depth + 1.0, Vec2::new(len / 2.0, depth / 2.0)));
        self.commands.spawn((ChildOf(self.root), Mesh3d(floor_mesh), MeshMaterial3d(floor_mat), Transform::from_xyz(0.0, 0.002, zc + 0.5)));

        let wall = self.mat(Kind::Toon, palette::BERINJELA);
        self.solid(Vec3::new(0.0, (ceil + 0.3) / 2.0, z_in - depth - 0.5), Vec3::new(len + 2.0, ceil + 0.3, 1.0), UV_ONE, &wall);
        for sx in [-1.0, 1.0] {
            self.solid(Vec3::new(sx * (len / 2.0 + 0.5), (ceil + 0.3) / 2.0, zc), Vec3::new(1.0, ceil + 0.3, depth + 1.0), UV_ONE, &wall);
        }
        self.solid(Vec3::new(0.0, ceil + 0.15, zc - 0.5), Vec3::new(len + 2.0, 0.3, depth + 1.0), UV_ONE, &wall);

        // Canos e lâmpadas.
        let pipe_mat = self.mat(Kind::Toon, palette::VINHO);
        let pipe = self.meshes.add(meshes::cylinder(0.12, 0.12, len, 6));
        for y in [0.5, 2.2] {
            self.commands.spawn((ChildOf(self.root), 
                Mesh3d(pipe.clone()),
                MeshMaterial3d(pipe_mat.clone()),
                Transform::from_xyz(0.0, y, z_in - depth + 0.2).with_rotation(Quat::from_rotation_z(std::f32::consts::FRAC_PI_2)),
            ));
        }
        let lamp = self.mat(Kind::Basic, C::WARNING);
        for x in [-8.0, 0.0, 8.0] {
            self.deco(Vec3::new(x, ceil - 0.05, zc), Vec3::new(0.5, 0.08, 0.2), UV_ONE, &lamp);
        }
        self.station(Vec3::new(0.0, 0.0, zc));

        // Caixas na frente das escotilhas.
        let crate_mat = self.mat(Kind::Toon, palette::VINHO);
        let stripe = self.mat(Kind::Basic, C::WARNING);
        let half = self.half;
        for sx in [-1.0, 1.0] {
            self.crate_box(sx * HATCH_X, 0.0, -half + 2.2, 1.3, 0.0, &crate_mat, &stripe);
            self.crate_box(sx * HATCH_X + sx * 0.1, 1.3, -half + 2.2, 0.8, 0.3, &crate_mat, &stripe);
        }
    }

    fn crates(&mut self, rng: &mut Rng) {
        let variants: Vec<Handle<WorldMaterial>> = [palette::VINHO, palette::AMEIXA, palette::VIOLETA]
            .iter()
            .enumerate()
            .map(|(i, &base)| self.tex_mat(PanelOptions::new(base, palette::NOITE, 2, 0.6, 100 + i as u32).rivets()))
            .collect();
        let stripes = [self.mat(Kind::Basic, C::WARNING), self.mat(Kind::Basic, C::ACCENT)];

        let mut occupied: Vec<Aabb> = self.colliders.clone();
        let lim = self.half - 1.5;
        let gap = 1.4;
        let mut placed = 0usize;
        let mut attempt = 0;
        while attempt < 400 && placed < A::CRATE_COUNT {
            attempt += 1;
            let s = rng.range(0.9, 1.4);
            let x = rng.range(-lim, lim);
            let z = rng.range(-lim, lim);
            let candidate = Aabb { min: Vec3::new(x - s / 2.0, 0.0, z - s / 2.0), max: Vec3::new(x + s / 2.0, s, z + s / 2.0) };
            let mut padded = Aabb { min: candidate.min - Vec3::splat(gap), max: candidate.max + Vec3::splat(gap) };
            padded.min.y = -10.0;
            padded.max.y = 10.0;
            if occupied.iter().any(|b| b.intersects(&padded)) {
                continue;
            }
            if (x - self.spawn.x).hypot(z - self.spawn.z) < A::SPAWN_CLEAR_RADIUS + s {
                continue;
            }
            if x.abs() < 2.0 + s / 2.0 || z.abs() < 1.6 + s / 2.0 {
                continue;
            }
            let rot_y = if rng.next() < 0.5 { 0.0 } else { (rng.next() - 0.5) * 0.4 };
            let (m, st) = (variants[placed % 3].clone(), stripes[placed % 2].clone());
            self.crate_box(x, 0.0, z, s, rot_y, &m, &st);
            occupied.push(candidate);
            if rng.next() < 0.3 {
                let s2 = s * rng.range(0.55, 0.75);
                let ox = rng.range(-0.15, 0.15);
                let oz = rng.range(-0.15, 0.15);
                let (m2, st2) = (variants[(placed + 1) % 3].clone(), stripes[(placed + 1) % 2].clone());
                self.crate_box(x + ox, s, z + oz, s2, rot_y + 0.3, &m2, &st2);
            }
            placed += 1;
        }
    }
}

/// Monta a Vigília e devolve os dados da fase.
pub fn build_vigilia(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    images: &mut Assets<Image>,
    light: &SceneLighting,
    root: Entity,
) -> Level {
    let half = A::SIZE / 2.0;
    let spawn = Vec3::new(0.0, P::EYE_HEIGHT, half - 2.5);
    let mut rng = Rng::new(A::SEED);
    let mut b = Builder { commands, meshes, mats, images, light: light.clone(), colliders: vec![], half, spawn, stations: vec![], root };
    // Mesma ordem da versão web: o céu gasta números do sorteio (estrelas) antes das caixas.
    for _ in 0..1500 {
        rng.next();
        rng.next();
    }
    b.sky();
    b.floor();
    b.walls();
    b.pillars();
    b.cover_walls();
    b.bridge();
    b.stairs();
    b.secret_corridor();
    b.crates(&mut rng);
    // Mesmos pontos da web: cantos, laterais e o fundo, longe da entrada.
    let h = half - 3.0;
    let enemy_spawns = [(-h, -h), (h, -h), (-h, 0.0), (h, 0.0), (0.0, -h), (-h, h - 6.0), (h, h - 6.0)]
        .into_iter()
        .map(|(x, z)| Vec3::new(x, 2.5, z))
        .collect();
    Level { colliders: b.colliders, spawn_point: spawn, spawn_yaw: 0.0, player_bound: 24.0, enemy_spawns, stations: b.stations, extras: MapExtras::default() }
}
