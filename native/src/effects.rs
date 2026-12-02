//! Efeitos do combate (porta de `Effects.ts` e `Grenades.ts`): faíscas,
//! traçantes, clarões, anéis de choque, fumaça, destroços e as granadas do
//! morteiro. Tudo em pools de tamanho fixo e animado "em quadros" (12/s).

use std::collections::HashMap;
use std::f32::consts::{FRAC_PI_2, TAU};

use bevy::prelude::*;

use crate::combat_config::{effects as E, mortar};
use crate::materials::{self, DynamicLights, EffectMaterial, Kind, SceneLighting, WorldMaterial, lin};
use crate::meshes;
use crate::palette::{self, role};
use crate::rng::Rng;

const EFFECT_FPS: f32 = 12.0;

fn stepped(k: f32, steps: f32) -> f32 {
    (k.max(0.0) * steps).ceil() / steps
}

struct Spark {
    e: Entity,
    active: bool,
    pos: Vec3,
    vel: Vec3,
    life: f32,
    max: f32,
    size: f32,
    mat: Handle<WorldMaterial>,
}

struct Body {
    e: Entity,
    active: bool,
    pos: Vec3,
    vel: Vec3,
    rot: Quat,
    axis: Vec3,
    spin: f32,
    size: f32,
    life: f32,
    max: f32,
    mat: Handle<WorldMaterial>,
}

#[derive(Clone, Copy, PartialEq)]
enum TimedKind {
    Tracer,
    Flash,
    Ring,
}

struct Timed {
    e: Entity,
    kind: TimedKind,
    mat: Handle<EffectMaterial>,
    active: bool,
    life: f32,
    max: f32,
    from: f32,
    to: f32,
    opacity: f32,
    color: u32,
    tf: Transform,
    dirty: bool,
}

struct Grenade {
    e: Entity,
    active: bool,
    pos: Vec3,
    vel: Vec3,
    life: f32,
    spin: Vec2,
    rot: Vec2,
}

#[derive(Resource)]
pub struct Effects {
    sparks: Vec<Spark>,
    spark_cursor: usize,
    debris: Vec<Body>,
    debris_cursor: usize,
    smoke: Vec<Body>,
    smoke_cursor: usize,
    timed: Vec<Timed>,
    grenades: Vec<Grenade>,
    blast_life: f32,
    blast_pos: Vec3,
    rng: Rng,
    /// Materiais chapados por cor (faíscas e fumaça) e com luz (destroços).
    basic_cache: HashMap<(u32, u8), Handle<WorldMaterial>>,
    toon_cache: HashMap<u32, Handle<WorldMaterial>>,
    pending_mats: Vec<((u32, u8), bool)>,
    light: SceneLighting,
}

fn hidden(mesh: Handle<Mesh>) -> impl Bundle {
    (Mesh3d(mesh), Transform::from_scale(Vec3::ZERO), Visibility::Hidden)
}

pub fn setup_effects(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    fx: &mut Assets<EffectMaterial>,
    light: &SceneLighting,
) {
    let cube = meshes.add(meshes::boxy(1.0, 1.0, 1.0));
    let octa = meshes.add(meshes::octahedron(1.0));
    let ring = meshes.add(meshes::torus(1.0, 0.04, 6, 32));
    // Traçante: cilindro fino com o comprimento no eixo Z (0 a 1).
    let mut tracer = meshes::cylinder(0.012, 0.012, 1.0, 6);
    tracer.rotate_by(Quat::from_rotation_x(FRAC_PI_2));
    tracer.translate_by(Vec3::new(0.0, 0.0, 0.5));
    let tracer = meshes.add(tracer);

    let mut basic_cache = HashMap::new();
    let mut toon_cache = HashMap::new();
    let creme = mats.add(materials::make(light, Kind::Basic, palette::CREME, None, None));
    basic_cache.insert((palette::CREME, 0), creme.clone());
    let deep = mats.add(materials::make(light, Kind::Toon, role::DEEP, None, None));
    toon_cache.insert(role::DEEP, deep.clone());

    let sparks = (0..E::MAX_SPARKS)
        .map(|_| Spark {
            e: commands.spawn((hidden(cube.clone()), MeshMaterial3d(creme.clone()))).id(),
            active: false,
            pos: Vec3::ZERO,
            vel: Vec3::ZERO,
            life: 0.0,
            max: 1.0,
            size: 1.0,
            mat: creme.clone(),
        })
        .collect();
    let body = |commands: &mut Commands, mat: &Handle<WorldMaterial>| Body {
        e: commands.spawn((hidden(cube.clone()), MeshMaterial3d(mat.clone()))).id(),
        active: false,
        pos: Vec3::ZERO,
        vel: Vec3::ZERO,
        rot: Quat::IDENTITY,
        axis: Vec3::Y,
        spin: 0.0,
        size: 1.0,
        life: 0.0,
        max: 1.0,
        mat: mat.clone(),
    };
    let debris = (0..E::MAX_DEBRIS).map(|_| body(commands, &deep)).collect();
    let smoke = (0..E::MAX_SMOKE).map(|_| body(commands, &creme)).collect();

    let mut timed = vec![];
    for (kind, n, mesh) in [
        (TimedKind::Tracer, E::MAX_TRACERS, &tracer),
        (TimedKind::Flash, E::MAX_FLASHES, &octa),
        (TimedKind::Ring, E::MAX_RINGS, &ring),
    ] {
        for _ in 0..n {
            let mat = fx.add(EffectMaterial::new(palette::CREME, 0.0));
            let e = commands.spawn((hidden(mesh.clone()), MeshMaterial3d(mat.clone()))).id();
            timed.push(Timed {
                e,
                kind,
                mat,
                active: false,
                life: 0.0,
                max: 1.0,
                from: 1.0,
                to: 1.0,
                opacity: 1.0,
                color: palette::CREME,
                tf: Transform::default(),
                dirty: false,
            });
        }
    }

    // Granadas: núcleo creme e brilho rosa.
    let core_mat = creme.clone();
    let glow_mat = fx.add(EffectMaterial::new(palette::ROSA, 0.85));
    let grenades = (0..mortar::MAX_GRENADES)
        .map(|_| {
            let e = commands.spawn((Transform::default(), Visibility::Hidden)).id();
            let core = commands.spawn((Mesh3d(octa.clone()), MeshMaterial3d(core_mat.clone()), Transform::from_scale(Vec3::splat(0.11)))).id();
            let glow = commands.spawn((Mesh3d(octa.clone()), MeshMaterial3d(glow_mat.clone()), Transform::from_scale(Vec3::splat(0.2)))).id();
            commands.entity(e).add_children(&[core, glow]);
            Grenade { e, active: false, pos: Vec3::ZERO, vel: Vec3::ZERO, life: 0.0, spin: Vec2::ZERO, rot: Vec2::ZERO }
        })
        .collect();

    commands.insert_resource(Effects {
        sparks,
        spark_cursor: 0,
        debris,
        debris_cursor: 0,
        smoke,
        smoke_cursor: 0,
        timed,
        grenades,
        blast_life: 0.0,
        blast_pos: Vec3::ZERO,
        rng: Rng::new(0xeffec7),
        basic_cache,
        toon_cache,
        pending_mats: vec![],
        light: light.clone(),
    });
}

impl Effects {
    /// Luz da fase para os destroços que nascerem daqui em diante.
    pub fn set_light(&mut self, light: &crate::materials::SceneLighting) {
        self.light = light.clone();
    }

    fn rand(&mut self) -> f32 {
        self.rng.next_f64() as f32
    }

    fn basic_mat(&mut self, hex: u32, white: u8) -> Handle<WorldMaterial> {
        if let Some(h) = self.basic_cache.get(&(hex, white)) {
            return h.clone();
        }
        // Material novo: criado no próximo `sync`; até lá usa o creme.
        self.pending_mats.push(((hex, white), false));
        self.basic_cache.get(&(palette::CREME, 0)).cloned().unwrap()
    }

    fn toon_mat(&mut self, hex: u32) -> Handle<WorldMaterial> {
        if let Some(h) = self.toon_cache.get(&hex) {
            return h.clone();
        }
        self.pending_mats.push(((hex, 0), true));
        self.toon_cache.get(&role::DEEP).cloned().unwrap()
    }

    /// Faíscas saindo de um ponto, espalhadas ao redor de uma normal.
    pub fn sparks_at(&mut self, point: Vec3, normal: Vec3, color: u32, count: u32, speed: f32) {
        for _ in 0..count {
            let white = (self.rand() * 3.0).floor() as u8; // 0..2: puxa para o branco (até 35%)
            let mat = self.basic_mat(color, white);
            let r = Vec3::new(self.rand() * 2.0 - 1.0, self.rand() * 2.0 - 1.0, self.rand() * 2.0 - 1.0);
            let k = 0.4 + self.rand() * 0.8;
            let life = 0.18 + self.rand() * 0.3;
            let size = 0.6 + self.rand() * 0.8;
            let s = &mut self.sparks[self.spark_cursor];
            self.spark_cursor = (self.spark_cursor + 1) % E::MAX_SPARKS;
            s.active = true;
            s.pos = point;
            s.vel = (r * 0.75 + normal).normalize_or(Vec3::Y) * speed * k;
            s.max = life;
            s.life = life;
            s.size = size;
            s.mat = mat;
        }
    }

    fn take_timed(&mut self, kind: TimedKind) -> usize {
        let mut oldest: Option<usize> = None;
        for (i, t) in self.timed.iter().enumerate() {
            if t.kind != kind {
                continue;
            }
            if !t.active {
                return i;
            }
            if oldest.is_none_or(|o| t.life < self.timed[o].life) {
                oldest = Some(i);
            }
        }
        oldest.unwrap()
    }

    fn start(&mut self, i: usize, tf: Transform, from: f32, to: f32, color: u32, life: f32, opacity: f32) {
        let t = &mut self.timed[i];
        t.active = true;
        t.tf = tf;
        t.from = from;
        t.to = to;
        t.color = color;
        t.life = life;
        t.max = life;
        t.opacity = opacity;
        t.dirty = true;
    }

    /// Feixe do tiro, do cano até o ponto atingido.
    pub fn tracer(&mut self, from: Vec3, to: Vec3, color: u32, width: f32, life: f32) {
        let i = self.take_timed(TimedKind::Tracer);
        let len = from.distance(to);
        let tf = Transform::from_translation(from).looking_at(from + (from - to), Vec3::Y).with_scale(Vec3::new(1.0, 1.0, len));
        self.start(i, tf, 1.6 * width, 0.2 * width, color, life, 0.9);
    }

    /// Clarão curto no ponto de impacto.
    pub fn impact_flash(&mut self, point: Vec3, color: u32, size: f32) {
        let i = self.take_timed(TimedKind::Flash);
        let rot = Quat::from_euler(EulerRot::XYZ, self.rand() * 3.0, self.rand() * 3.0, 0.0);
        self.start(i, Transform::from_translation(point).with_rotation(rot), size, size * 2.2, color, 0.1, 1.0);
    }

    pub fn debris_at(&mut self, point: Vec3, colors: &[u32], count: u32, scale: f32) {
        for i in 0..count {
            let mat = self.toon_mat(colors[i as usize % colors.len()]);
            let vel = Vec3::new(self.rand() * 2.0 - 1.0, self.rand() * 1.2 + 0.4, self.rand() * 2.0 - 1.0) * (4.0 + self.rand() * 3.0);
            let axis = Vec3::new(self.rand() - 0.5, self.rand() - 0.5, self.rand() - 0.5).normalize_or(Vec3::Y);
            let spin = 6.0 + self.rand() * 10.0;
            let size = (0.08 + self.rand() * 0.14) * scale;
            let life = 1.6 + self.rand() * 0.8;
            let b = &mut self.debris[self.debris_cursor];
            self.debris_cursor = (self.debris_cursor + 1) % E::MAX_DEBRIS;
            *b = Body { e: b.e, active: true, pos: point, vel, rot: Quat::IDENTITY, axis, spin, size, life, max: life, mat };
        }
    }

    pub fn smoke_at(&mut self, point: Vec3, count: u32, scale: f32) {
        for i in 0..count {
            let mat = self.basic_mat(if i % 2 == 1 { palette::AMEIXA } else { palette::LILAS }, 0);
            let pos = point + Vec3::new(self.rand() - 0.5, self.rand() * 0.4, self.rand() - 0.5) * 0.8 * scale;
            let vel = Vec3::new((self.rand() - 0.5) * 0.6, 1.0 + self.rand() * 0.8, (self.rand() - 0.5) * 0.6);
            let axis = Vec3::new(self.rand() - 0.5, 1.0, self.rand() - 0.5).normalize();
            let rot = Quat::from_axis_angle(axis, self.rand() * 3.0);
            let spin = (self.rand() - 0.5) * 2.0;
            let size = (0.35 + self.rand() * 0.3) * scale;
            let life = 0.7 + self.rand() * 0.5;
            let b = &mut self.smoke[self.smoke_cursor];
            self.smoke_cursor = (self.smoke_cursor + 1) % E::MAX_SMOKE;
            *b = Body { e: b.e, active: true, pos, vel, rot, axis, spin, size, life, max: life, mat };
        }
    }

    /// Explosão: núcleo, anel de choque, faíscas, fumaça, destroços e luz.
    pub fn explosion(&mut self, point: Vec3, scale: f32, hull: &[u32]) {
        self.debris_at(point, hull, (10.0 * scale).round() as u32, scale);
        self.smoke_at(point, (6.0 * scale).round() as u32, scale);
        let i = self.take_timed(TimedKind::Flash);
        self.start(i, Transform::from_translation(point), 0.3 * scale, 1.6 * scale, role::WARNING, 0.35, 1.0);
        let i = self.take_timed(TimedKind::Flash);
        self.start(i, Transform::from_translation(point).with_rotation(Quat::from_euler(EulerRot::XYZ, 0.7, 0.3, 0.0)), 0.2 * scale, 0.9 * scale, palette::CREME, 0.18, 1.0);
        let i = self.take_timed(TimedKind::Ring);
        // O anel do three.js fica no plano XY; deitamos com a mesma conta.
        let rot = Quat::from_euler(EulerRot::XYZ, FRAC_PI_2 + (self.rand() - 0.5) * 0.6, 0.0, self.rand() * 3.0);
        self.start(i, Transform::from_translation(point).with_rotation(rot), 0.2 * scale, 2.4 * scale, palette::MAGENTA, 0.45, 0.9);
        self.sparks_at(point, Vec3::new(0.0, 0.6, 0.0), *hull.last().unwrap(), 40, 9.0);
        self.blast_pos = point;
        self.blast_life = 0.4;
    }

    /// Some com tudo (nova partida): o próximo quadro esconde o que estava no ar.
    pub fn clear(&mut self) {
        for s in &mut self.sparks {
            s.life = 0.0;
        }
        for b in self.debris.iter_mut().chain(self.smoke.iter_mut()) {
            b.life = 0.0;
        }
        for t in &mut self.timed {
            t.life = 0.0;
        }
        for g in &mut self.grenades {
            g.active = false;
        }
        self.blast_life = 0.0;
    }

    pub fn launch_grenade(&mut self, from: Vec3, dir: Vec3, speed: f32) {
        let spin = Vec2::new(self.rand() * 8.0 + 4.0, self.rand() * 8.0 + 4.0);
        let idx = match self.grenades.iter().position(|g| !g.active) {
            Some(i) => i,
            None => {
                let mut best = 0;
                for (i, g) in self.grenades.iter().enumerate() {
                    if g.life < self.grenades[best].life {
                        best = i;
                    }
                }
                best
            }
        };
        let g = &mut self.grenades[idx];
        g.active = true;
        g.life = mortar::FUSE;
        g.pos = from;
        g.vel = dir * speed;
        g.spin = spin;
    }

    /// Move as granadas. `sweep(de, dir, dist)` devolve o ponto de impacto, se houver.
    /// Devolve os pontos onde alguma explodiu e onde deixar rastro.
    pub fn update_grenades(&mut self, dt: f32, sweep: impl Fn(Vec3, Vec3, f32) -> Option<Vec3>) -> (Vec<Vec3>, Vec<Vec3>) {
        let mut blasts = vec![];
        let mut trail = vec![];
        for g in &mut self.grenades {
            if !g.active {
                continue;
            }
            g.life -= dt;
            if g.life <= 0.0 {
                g.active = false;
                blasts.push(g.pos);
                continue;
            }
            g.vel.y -= mortar::GRAVITY * dt;
            let steps = ((g.vel.length() * dt) / 0.3).ceil().max(1.0) as u32;
            let h = dt / steps as f32;
            for _ in 0..steps {
                let dist = g.vel.length() * h;
                let dir = g.vel.normalize_or(Vec3::NEG_Y);
                if let Some(hit) = sweep(g.pos, dir, dist) {
                    g.active = false;
                    blasts.push(hit);
                    break;
                }
                g.pos += g.vel * h;
                if g.pos.y <= 0.05 {
                    g.pos.y = 0.05;
                    g.active = false;
                    blasts.push(g.pos);
                    break;
                }
            }
            if g.active {
                g.rot += g.spin * dt;
                trail.push(g.pos);
            }
        }
        (blasts, trail)
    }
}

/// Anima tudo e copia para as entidades.
#[allow(clippy::too_many_arguments)]
pub fn update_effects(
    time: Res<Time>,
    mut fx: ResMut<Effects>,
    mut lights: ResMut<DynamicLights>,
    mut mats: ResMut<Assets<WorldMaterial>>,
    mut emats: ResMut<Assets<EffectMaterial>>,
    mut q: Query<(&mut Transform, &mut Visibility)>,
    mut mq: Query<&mut MeshMaterial3d<WorldMaterial>>,
) {
    let dt = time.delta_secs().min(0.05);
    let fx = &mut *fx;

    // Materiais que faltavam (cor nova de faísca, fumaça ou destroço).
    for ((hex, white), toon) in std::mem::take(&mut fx.pending_mats) {
        if toon {
            if fx.toon_cache.contains_key(&hex) {
                continue;
            }
            let h = mats.add(materials::make(&fx.light, Kind::Toon, hex, None, None));
            fx.toon_cache.insert(hex, h);
        } else {
            if fx.basic_cache.contains_key(&(hex, white)) {
                continue;
            }
            let mut m = materials::make(&fx.light, Kind::Basic, hex, None, None);
            let c = lin(hex).lerp(Vec3::ONE, white as f32 * 0.17);
            m.params.color = c.extend(1.0);
            let h = mats.add(m);
            fx.basic_cache.insert((hex, white), h);
        }
    }

    // Faíscas com gravidade e arrasto.
    for s in &mut fx.sparks {
        let Ok((mut tf, mut vis)) = q.get_mut(s.e) else { continue };
        if !s.active {
            if *vis != Visibility::Hidden {
                *vis = Visibility::Hidden;
            }
            continue;
        }
        s.life -= dt;
        if s.life <= 0.0 {
            s.active = false;
            *vis = Visibility::Hidden;
            continue;
        }
        s.vel.y -= 14.0 * dt;
        s.vel *= (-2.5 * dt).exp();
        s.pos += s.vel * dt;
        let k = stepped(s.life / s.max, 3.0);
        *tf = Transform::from_translation(s.pos).with_scale(Vec3::splat(0.06 * k * s.size));
        *vis = Visibility::Inherited;
        if let Ok(mut m) = mq.get_mut(s.e)
            && m.0 != s.mat
        {
            m.0 = s.mat.clone();
        }
    }

    // Destroços: caem, quicam e somem em 3 degraus.
    for b in &mut fx.debris {
        let Ok((mut tf, mut vis)) = q.get_mut(b.e) else { continue };
        if !b.active {
            if *vis != Visibility::Hidden {
                *vis = Visibility::Hidden;
            }
            continue;
        }
        b.life -= dt;
        if b.life <= 0.0 {
            b.active = false;
            *vis = Visibility::Hidden;
            continue;
        }
        b.vel.y -= 18.0 * dt;
        b.pos += b.vel * dt;
        let half = b.size / 2.0;
        if b.pos.y < half {
            b.pos.y = half;
            b.vel.y = b.vel.y.abs() * 0.35;
            b.vel.x *= 0.6;
            b.vel.z *= 0.6;
            b.spin *= 0.5;
        }
        b.rot *= Quat::from_axis_angle(b.axis, b.spin * dt);
        let k = if b.life < 0.4 { stepped(b.life / 0.4, 3.0) } else { 1.0 };
        *tf = Transform { translation: b.pos, rotation: b.rot, scale: Vec3::splat(b.size * k) };
        *vis = Visibility::Inherited;
        if let Ok(mut m) = mq.get_mut(b.e)
            && m.0 != b.mat
        {
            m.0 = b.mat.clone();
        }
    }

    // Fumaça: sobe, cresce até a metade da vida e encolhe, em degraus.
    for b in &mut fx.smoke {
        let Ok((mut tf, mut vis)) = q.get_mut(b.e) else { continue };
        if !b.active {
            if *vis != Visibility::Hidden {
                *vis = Visibility::Hidden;
            }
            continue;
        }
        b.life -= dt;
        if b.life <= 0.0 {
            b.active = false;
            *vis = Visibility::Hidden;
            continue;
        }
        b.vel *= (-1.5 * dt).exp();
        b.pos += b.vel * dt;
        b.rot *= Quat::from_axis_angle(b.axis, b.spin * dt);
        let p = 1.0 - b.life / b.max;
        let k = stepped(if p < 0.5 { 0.5 + p } else { 1.5 - p * 1.4 }, 4.0);
        *tf = Transform { translation: b.pos, rotation: b.rot, scale: Vec3::splat(b.size * k) };
        *vis = Visibility::Inherited;
        if let Ok(mut m) = mq.get_mut(b.e)
            && m.0 != b.mat
        {
            m.0 = b.mat.clone();
        }
    }

    // Traçantes, clarões e anéis: crescem e somem em quadros.
    for t in &mut fx.timed {
        let Ok((mut tf, mut vis)) = q.get_mut(t.e) else { continue };
        if !t.active {
            if *vis != Visibility::Hidden {
                *vis = Visibility::Hidden;
            }
            continue;
        }
        if t.dirty {
            t.dirty = false;
        } else {
            t.life -= dt;
        }
        if t.life <= 0.0 {
            t.active = false;
            *vis = Visibility::Hidden;
            continue;
        }
        let frames = (t.max * EFFECT_FPS).round().max(2.0);
        let p = (((1.0 - t.life / t.max) * frames).floor() / frames).min(1.0);
        let s = t.from + (t.to - t.from) * (1.0 - (1.0 - p) * (1.0 - p));
        let mut out = t.tf;
        if t.kind == TimedKind::Tracer {
            out.scale.x = s;
            out.scale.y = s;
        } else {
            out.scale = Vec3::splat(s);
        }
        *tf = out;
        *vis = Visibility::Inherited;
        if let Some(mut m) = emats.get_mut(&t.mat) {
            m.color = lin(t.color).extend(t.opacity * (1.0 - p));
        }
    }

    // Granadas.
    for g in &fx.grenades {
        let Ok((mut tf, mut vis)) = q.get_mut(g.e) else { continue };
        if g.active {
            *tf = Transform::from_translation(g.pos).with_rotation(Quat::from_euler(EulerRot::XYZ, g.rot.x % TAU, g.rot.y % TAU, 0.0));
            *vis = Visibility::Inherited;
        } else if *vis != Visibility::Hidden {
            *vis = Visibility::Hidden;
        }
    }

    // Luz da explosão, apagando em 4 degraus.
    if fx.blast_life > 0.0 {
        fx.blast_life = (fx.blast_life - dt).max(0.0);
        let k = stepped(fx.blast_life / 0.4, 4.0) * 40.0;
        if k > 0.0 {
            lights.add(fx.blast_pos, 9.0, lin(role::WARNING) * k, 2.0);
        }
    }
}
