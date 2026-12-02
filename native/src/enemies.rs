//! Inimigos (porta de `src/game/enemies/*.ts` e da parte de inimigos de
//! `Combat.ts`): drone, rastejador, vespa, sentinela, guardião, espectro e
//! prisma, mais os projéteis inimigos.
//!
//! Cada inimigo guarda o próprio estado aqui (posição, vida, IA) e uma lista
//! de nós (entidades) que o `sync_enemies` copia para a cena a cada quadro.
//! As hitboxes são formas simples (esfera ou caixa) presas ao corpo.

use std::collections::HashMap;
use std::f32::consts::{FRAC_PI_2, FRAC_PI_4, PI, TAU};

use bevy::prelude::*;

use crate::arena::Aabb;
use crate::combat::cast;
use crate::combat_config::{
    self as cc, EYE_TO_CHEST, crawler as CR, drone as DR, guardian as GU, loader as LO, prism as PR, sentinel as SE, specter as SP,
    sweeper as SW, wasp as WA,
};
use crate::materials::{self, EffectMaterial, Kind as MK, SceneLighting, WorldMaterial, lin};
use crate::meshes;
use crate::palette::{self, role};
use crate::rng::Rng;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum EnemyKind {
    Drone,
    Crawler,
    Sweeper,
    Wasp,
    Sentinel,
    Guardian,
    Specter,
    Prism,
    Hive,
    Heart,
    Loader,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum State {
    Chase,
    Windup,
    Attack,
    Recover,
    Flee,
}

// ---------------------------------------------------------------------------
// Peças: nós da cena, materiais e hitboxes

struct Node {
    e: Entity,
    tf: Transform,
    vis: bool,
    sent_tf: Transform,
    sent_vis: bool,
}

struct EMat {
    h: Handle<WorldMaterial>,
    color: Vec3,
    emissive: Vec3,
    sent_color: Vec3,
    sent_em: Vec3,
}

#[derive(Clone, Copy)]
enum Shape {
    Sphere(f32),
    /// Meia-largura em cada eixo.
    Box(Vec3),
}

struct Hitbox {
    /// Presa ao corpo (gira com ele) ou ao centro do inimigo.
    on_body: bool,
    center: Vec3,
    shape: Shape,
    zone: f32,
}

/// Barra de vida sobre o inimigo, virada para a câmera. Aparece no primeiro dano.
struct Bar {
    bg: usize,
    fg: usize,
    fg_mat: usize,
    height: f32,
    width: f32,
    shown: bool,
}

/// Malhas compartilhadas e luz da fase.
pub struct EnemyAssets {
    meshes: HashMap<&'static str, Handle<Mesh>>,
    light: SceneLighting,
}

struct Build<'a, 'w, 's> {
    commands: &'a mut Commands<'w, 's>,
    meshes: &'a mut Assets<Mesh>,
    mats: &'a mut Assets<WorldMaterial>,
    assets: &'a mut EnemyAssets,
    nodes: Vec<Node>,
    emats: Vec<EMat>,
    hitboxes: Vec<Hitbox>,
    bar: Option<Bar>,
    detached: Vec<Entity>,
}

impl Build<'_, '_, '_> {
    fn geo(&mut self, key: &'static str, f: impl FnOnce() -> Mesh) -> Handle<Mesh> {
        if let Some(h) = self.assets.meshes.get(key) {
            return h.clone();
        }
        let h = self.meshes.add(f());
        self.assets.meshes.insert(key, h.clone());
        h
    }
    fn mat(&mut self, kind: MK, color: u32, em: Option<(u32, f32)>) -> usize {
        let m = materials::make(&self.assets.light, kind, color, em, None);
        let (c, e) = (m.params.color.truncate(), m.params.emissive.truncate());
        self.emats.push(EMat { h: self.mats.add(m), color: c, emissive: e, sent_color: c, sent_em: e });
        self.emats.len() - 1
    }
    fn push(&mut self, e: Entity, tf: Transform, vis: bool) -> usize {
        self.nodes.push(Node { e, tf, vis, sent_tf: tf, sent_vis: vis });
        self.nodes.len() - 1
    }
    fn group(&mut self, parent: usize, tf: Transform) -> usize {
        let e = self.commands.spawn((tf, Visibility::Inherited)).id();
        let p = self.nodes[parent].e;
        self.commands.entity(p).add_child(e);
        self.push(e, tf, true)
    }
    fn part(&mut self, parent: usize, mesh: Handle<Mesh>, mat: usize, tf: Transform) -> usize {
        let e = self.commands.spawn((Mesh3d(mesh), MeshMaterial3d(self.emats[mat].h.clone()), tf, Visibility::Inherited)).id();
        let p = self.nodes[parent].e;
        self.commands.entity(p).add_child(e);
        self.push(e, tf, true)
    }
    /// Peça solta no mundo (não acompanha o inimigo).
    fn world_part(&mut self, mesh: Handle<Mesh>, mat: usize, tf: Transform, vis: bool) -> usize {
        let v = if vis { Visibility::Inherited } else { Visibility::Hidden };
        let e = self.commands.spawn((Mesh3d(mesh), MeshMaterial3d(self.emats[mat].h.clone()), tf, v)).id();
        self.detached.push(e);
        self.push(e, tf, vis)
    }
    fn hit(&mut self, on_body: bool, center: Vec3, shape: Shape, zone: f32) {
        self.hitboxes.push(Hitbox { on_body, center, shape, zone });
    }
    fn bar(&mut self, height: f32, width: f32) {
        let g = self.geo("bar", || meshes::cuboid(1.0, 0.07, 0.002, meshes::UV_ONE).translated_by(Vec3::new(0.5, 0.0, 0.0)));
        let bg_m = self.mat(MK::Basic, palette::NOITE, None);
        let fg_m = self.mat(MK::Basic, role::WARNING, None);
        let bg = self.part(0, g.clone(), bg_m, Transform::from_scale(Vec3::new(width, 1.0, 1.0)));
        self.nodes[bg].vis = false;
        self.nodes[bg].sent_vis = true; // força o primeiro envio (esconder)
        let fg = self.part(bg, g, fg_m, Transform::from_xyz(0.0, 0.0, 0.004));
        self.bar = Some(Bar { bg, fg, fg_mat: fg_m, height, width, shown: false });
    }
}

fn v3(x: f32, y: f32, z: f32) -> Vec3 {
    Vec3::new(x, y, z)
}
fn at(x: f32, y: f32, z: f32) -> Transform {
    Transform::from_xyz(x, y, z)
}
fn rx(a: f32) -> Quat {
    Quat::from_rotation_x(a)
}
fn ry(a: f32) -> Quat {
    Quat::from_rotation_y(a)
}
fn rz(a: f32) -> Quat {
    Quat::from_rotation_z(a)
}

// ---------------------------------------------------------------------------
// Contexto: o que um inimigo vê e pede ao mundo

#[derive(Clone, Copy)]
pub struct Other {
    id: u64,
    pos: Vec3,
    alive: bool,
    kind: EnemyKind,
}

/// Bando de vespas: o ângulo da órbita é comum a todas.
pub struct Swarm {
    angle: f32,
    /// Membros vivos na ordem em que nasceram.
    order: Vec<u64>,
    /// Quantas estão tremendo ou mergulhando agora.
    diving: usize,
}

/// Pedidos dos inimigos, aplicados depois que todos pensaram.
#[derive(Default)]
pub struct Out {
    pub projectiles: Vec<(Vec3, Vec3, f32)>,
    pub sparks: Vec<(Vec3, u32, u32)>,
    pub damage: Vec<(f32, Vec3)>,
    /// (centro, raio, dano, quem explodiu)
    pub blasts: Vec<(Vec3, f32, f32, u64)>,
    /// Poças do Faxineiro (centro do corpo).
    pub puddles: Vec<Vec3>,
}

pub struct Ctx<'a> {
    pub eye: Vec3,
    pub cam_rot: Quat,
    pub boxes: &'a [Aabb],
    others: &'a [Other],
    swarms: &'a mut HashMap<u32, Swarm>,
    rng: &'a mut Rng,
    pub out: &'a mut Out,
}

impl Ctx<'_> {
    fn rand(&mut self) -> f32 {
        self.rng.next()
    }
    fn range(&mut self, r: [f32; 2]) -> f32 {
        r[0] + self.rand() * (r[1] - r[0])
    }
    fn los(&self, from: Vec3, to: Vec3) -> bool {
        let d = to - from;
        let dist = d.length();
        if dist < 1e-3 {
            return true;
        }
        cast(self.boxes, from, d / dist, dist - 0.2).is_none()
    }
    fn cast_ray(&self, from: Vec3, dir: Vec3, max: f32) -> f32 {
        cast(self.boxes, from, dir, max).map(|(t, _)| t).unwrap_or(max)
    }
    pub fn dist_to_player(&self, p: Vec3) -> f32 {
        dist_to_segment(p, self.eye - Vec3::Y * EYE_TO_CHEST, self.eye)
    }
}

pub fn dist_to_segment(p: Vec3, a: Vec3, b: Vec3) -> f32 {
    let ab = b - a;
    let len2 = ab.length_squared();
    let t = if len2 > 0.0 { ((p - a).dot(ab) / len2).clamp(0.0, 1.0) } else { 0.0 };
    p.distance(a + ab * t)
}

// ---------------------------------------------------------------------------
// Estado próprio de cada tipo

struct DroneB {
    cooldown: f32,
    strafe_sign: f32,
    strafe_timer: f32,
    phase: f32,
    spark_timer: f32,
    ring: usize,
    ring_spin: f32,
    core: usize,
    hull: usize,
    trim: usize,
    core_m: usize,
    tilt: Vec2,
}

struct CrawlerB {
    detonated: bool,
    gait: f32,
    legs: [usize; 6],
    hull: usize,
    eye: usize,
}

struct SweeperB {
    run_dir: Vec3,
    aim_dir: Vec3,
    run_left: f32,
    puddle_acc: f32,
    spin: f32,
    fresh_aim: bool,
    brushes: [usize; 2],
    hull: usize,
    eye: usize,
}

struct WaspB {
    swarm: u32,
    dive_timer: f32,
    dive_dir: Vec3,
    hit_player: bool,
    wings: [usize; 2],
    hull: usize,
    tilt: f32,
}

struct SentinelB {
    aim: Vec3,
    cooldown: f32,
    beam_acc: f32,
    gait: f32,
    legs: [usize; 4],
    beam: usize,
    hull: usize,
    armor: usize,
    core_m: usize,
    beam_m: usize,
}

struct GuardianB {
    ring: usize,
    fins: usize,
    hull: usize,
    core_m: usize,
    links: Vec<usize>,
    protected: Vec<Vec3>,
}

struct SpecterB {
    blink_timer: f32,
    shots_left: u32,
    shot_timer: f32,
    target: Vec3,
    tails: [usize; 4],
    marker: usize,
    hull: usize,
    glow: usize,
}

struct PrismB {
    closed_for: f32,
    shots_left: u32,
    shot_timer: f32,
    open: f32,
    top: usize,
    bottom: usize,
    shards: usize,
    shell: usize,
    core_m: usize,
}

struct HiveB {
    charge: f32,
    rings: Vec<usize>,
    shell: usize,
    core_m: usize,
}

struct HeartB {
    open: f32,
    cycle: f32,
    ring_timer: f32,
    burst_timer: f32,
    burst_left: u32,
    burst_gap: f32,
    spin: f32,
    plates: Vec<(usize, Vec3)>,
    core: usize,
    shell: usize,
    core_m: usize,
}

struct LoaderB {
    heading: f32,
    volley_timer: f32,
    charge_timer: f32,
    charge_left: f32,
    contact_timer: f32,
    roll: f32,
    lift: f32,
    forks: usize,
    crate_n: usize,
    wheels: [usize; 4],
    hull: usize,
    engine: usize,
    beacon: usize,
}

enum Brain {
    None,
    Loader(LoaderB),
    Drone(DroneB),
    Crawler(CrawlerB),
    Sweeper(SweeperB),
    Wasp(WaspB),
    Sentinel(SentinelB),
    Guardian(GuardianB),
    Specter(SpecterB),
    Prism(PrismB),
    Hive(HiveB),
    Heart(HeartB),
}

// ---------------------------------------------------------------------------
// Inimigo

pub struct Enemy {
    pub id: u64,
    pub kind: EnemyKind,
    pub alive: bool,
    pub hp: f32,
    pub max_hp: f32,
    pub state: State,
    pub pos: Vec3,
    pub vel: Vec3,
    /// O Guardião baixa isto para os protegidos a cada quadro.
    pub damage_taken_mult: f32,
    pub shielded: bool,
    /// Morreu por tiro ou explosão do jogador (conta como abate).
    pub by_player: bool,
    pub death_scale: f32,
    pub debris: [u32; 3],
    state_time: f32,
    time: f32,
    hit_flash: f32,
    can_see: bool,
    sight_timer: f32,
    stuck_timer: f32,
    detour_time: f32,
    detour_dir: Vec3,
    last_pos: Vec3,
    /// Giro contínuo e o giro mostrado (em degraus).
    yaw: f32,
    yaw_shown: f32,
    hidden: bool,
    nodes: Vec<Node>,
    emats: Vec<EMat>,
    hitboxes: Vec<Hitbox>,
    bar: Option<Bar>,
    detached: Vec<Entity>,
    brain: Brain,
}

const HIT_FLASH: f32 = 0.09;

impl Enemy {
    fn set_state(&mut self, s: State) {
        self.state = s;
        self.state_time = 0.0;
    }

    fn em(&mut self, m: usize, hex: u32, k: f32) {
        self.emats[m].emissive = lin(hex) * k;
    }
    fn em_rgb(&mut self, m: usize, v: f32) {
        self.emats[m].emissive = Vec3::splat(v);
    }
    fn color(&mut self, m: usize, hex: u32) {
        self.emats[m].color = lin(hex);
    }

    fn show_bar(&mut self) {
        if let Some(b) = &mut self.bar {
            b.shown = true;
        }
    }

    fn update_bar(&mut self, cam_rot: Quat, frac: f32, color: u32) {
        let Some(b) = &self.bar else { return };
        if !b.shown {
            return;
        }
        let (bg, fg, fgm, h, w) = (b.bg, b.fg, b.fg_mat, b.height, b.width);
        let n = &mut self.nodes[bg];
        n.vis = true;
        n.tf.rotation = cam_rot;
        n.tf.translation = Vec3::Y * h + cam_rot * Vec3::new(-w / 2.0, 0.0, 0.0);
        n.tf.scale = Vec3::new(w, 1.0, 1.0);
        self.nodes[fg].tf.scale = Vec3::new(frac.max(0.001), 1.0, 1.0);
        self.color(fgm, color);
    }

    fn bar_color(&self) -> u32 {
        if self.hp / self.max_hp > 0.35 { role::WARNING } else { role::DANGER }
    }

    /// Aplica dano. Devolve true se morreu com este golpe.
    pub fn take_damage(&mut self, amount: f32, zone: f32, by_player: bool, rng: &mut Rng) -> bool {
        if !self.alive {
            return false;
        }
        self.hp = (self.hp - amount * zone * self.damage_taken_mult).max(0.0);
        self.hit_flash = HIT_FLASH;
        if self.kind != EnemyKind::Wasp {
            self.show_bar();
        }
        // Às vezes um acerto interrompe o ataque que o drone estava carregando.
        if self.kind == EnemyKind::Drone && self.state == State::Windup && rng.next() < 0.25 {
            if let Brain::Drone(d) = &mut self.brain {
                d.cooldown = 0.6;
            }
            self.set_state(State::Chase);
        }
        if self.hp <= 0.0 {
            self.alive = false;
            self.by_player = by_player;
            return true;
        }
        false
    }

    /// Prisma fechado: o tiro não fere e volta contra o jogador.
    pub fn reflects_shots(&self) -> bool {
        matches!(&self.brain, Brain::Prism(p) if p.open < 0.5)
    }

    pub fn on_shot_reflected(&mut self) {
        self.hit_flash = HIT_FLASH;
        self.show_bar();
    }

    /// Raio contra as hitboxes. Devolve (distância, normal, zona) da mais perto.
    pub fn ray_hit(&self, o: Vec3, d: Vec3, max: f32) -> Option<(f32, Vec3, f32)> {
        if self.hidden || !self.alive {
            return None;
        }
        let rot = ry(self.yaw_shown);
        let off = self.nodes[1].tf.translation;
        let mut best: Option<(f32, Vec3, f32)> = None;
        for h in &self.hitboxes {
            let (c, r) = if h.on_body { (self.pos + rot * (off + h.center), rot) } else { (self.pos + h.center, Quat::IDENTITY) };
            let hit = match h.shape {
                Shape::Sphere(rad) => ray_sphere(o, d, c, rad),
                Shape::Box(half) => ray_obb(o, d, c, r, half),
            };
            if let Some((t, n)) = hit
                && t <= max
                && best.is_none_or(|(bt, _, _)| t < bt)
            {
                best = Some((t, n, h.zone));
            }
        }
        best
    }

    fn update(&mut self, dt: f32, ctx: &mut Ctx) {
        if !self.alive {
            return;
        }
        self.time += dt;
        self.state_time += dt;
        self.hit_flash = (self.hit_flash - dt).max(0.0);
        self.sight_timer -= dt;
        if self.sight_timer <= 0.0 {
            self.sight_timer = 0.2 * (0.8 + ctx.rand() * 0.4);
            let from = self.sight_origin();
            self.can_see = ctx.los(from, ctx.eye);
        }
        let mut brain = std::mem::replace(&mut self.brain, Brain::None);
        match &mut brain {
            Brain::Drone(b) => drone_tick(self, b, dt, ctx),
            Brain::Crawler(b) => crawler_tick(self, b, dt, ctx),
            Brain::Sweeper(b) => sweeper_tick(self, b, dt, ctx),
            Brain::Wasp(b) => wasp_tick(self, b, dt, ctx),
            Brain::Sentinel(b) => sentinel_tick(self, b, dt, ctx),
            Brain::Guardian(b) => guardian_tick(self, b, dt, ctx),
            Brain::Specter(b) => specter_tick(self, b, dt, ctx),
            Brain::Prism(b) => prism_tick(self, b, dt, ctx),
            Brain::Hive(b) => hive_tick(self, b, dt, ctx),
            Brain::Heart(b) => heart_tick(self, b, dt, ctx),
            Brain::Loader(b) => loader_tick(self, b, dt, ctx),
            Brain::None => {}
        }
        self.brain = brain;
        self.nodes[0].tf.translation = self.pos;
    }

    fn sight_origin(&self) -> Vec3 {
        if self.kind == EnemyKind::Sentinel { self.pos + ry(self.yaw_shown) * EMITTER } else { self.pos }
    }

    /// Empurra a esfera para fora das caixas. `ground` = só no plano XZ (quem anda no chão).
    fn resolve_collisions(&mut self, boxes: &[Aabb], r: f32, ground: bool) {
        for b in boxes {
            let p = self.pos;
            if p.x < b.min.x - r || p.x > b.max.x + r || p.z < b.min.z - r || p.z > b.max.z + r {
                continue;
            }
            if ground {
                // Obstáculo abaixo da metade da altura do corpo não bloqueia.
                if b.max.y < p.y * 0.5 || b.min.y > p.y + r {
                    continue;
                }
                let cx = p.x.clamp(b.min.x, b.max.x);
                let cz = p.z.clamp(b.min.z, b.max.z);
                let (mut dx, mut dz) = (p.x - cx, p.z - cz);
                let d2 = dx * dx + dz * dz;
                if d2 > r * r {
                    continue;
                }
                if d2 < 1e-8 {
                    // Centro dentro da caixa: sai pelo lado mais próximo.
                    let mut opts = [
                        (p.x - b.min.x, -1.0, 0.0),
                        (b.max.x - p.x, 1.0, 0.0),
                        (p.z - b.min.z, 0.0, -1.0),
                        (b.max.z - p.z, 0.0, 1.0),
                    ];
                    opts.sort_by(|a, c| a.0.total_cmp(&c.0));
                    self.pos.x += opts[0].1 * (opts[0].0 + r);
                    self.pos.z += opts[0].2 * (opts[0].0 + r);
                    continue;
                }
                let d = d2.sqrt();
                dx /= d;
                dz /= d;
                self.pos.x += dx * (r - d);
                self.pos.z += dz * (r - d);
                let vn = self.vel.x * dx + self.vel.z * dz;
                if vn < 0.0 {
                    self.vel.x -= vn * dx;
                    self.vel.z -= vn * dz;
                }
                continue;
            }
            if p.y < b.min.y - r || p.y > b.max.y + r {
                continue;
            }
            let closest = p.clamp(b.min, b.max);
            let delta = p - closest;
            let d2 = delta.length_squared();
            if d2 > r * r {
                continue;
            }
            if d2 > 1e-8 {
                let d = d2.sqrt();
                self.pos += delta * ((r - d) / d);
                let n = delta / d;
                let vn = self.vel.dot(n);
                if vn < 0.0 {
                    self.vel -= n * vn;
                }
            } else {
                self.pos.y = b.max.y + r;
            }
        }
    }

    /// Queria andar, mas quase não saiu do lugar: escolhe um desvio lateral por ~1 s.
    fn check_stuck(&mut self, dt: f32, wanted_speed: f32, dir: Vec3, climb: f32, rng: &mut Rng) {
        let moved = self.pos.distance(self.last_pos);
        self.last_pos = self.pos;
        if self.detour_time > 0.0 {
            self.detour_time -= dt;
            return;
        }
        let wanted = wanted_speed * dt;
        if wanted > 0.02 && moved < wanted * 0.3 {
            self.stuck_timer += dt;
            if self.stuck_timer > 0.5 {
                self.stuck_timer = 0.0;
                self.detour_time = 0.8 + rng.next() * 0.6;
                let s = if rng.next() < 0.5 { -1.0 } else { 1.0 };
                self.detour_dir = Vec3::new(-dir.z * s, climb, dir.x * s).normalize_or_zero();
            }
        } else if moved > wanted * 0.6 {
            self.stuck_timer = 0.0;
        }
    }

    /// Separação simples entre inimigos próximos (soma em `desired`).
    fn separate(&self, desired: &mut Vec3, others: &[Other], radius: f32, strength: f32, flat: bool) {
        for o in others {
            if o.id == self.id || !o.alive {
                continue;
            }
            let d = self.pos.distance(o.pos);
            if d < radius && d > 1e-4 {
                let push = (radius - d) / radius * strength;
                let mut a = self.pos - o.pos;
                if flat {
                    a.y = 0.0;
                }
                if a.length_squared() > 1e-8 {
                    *desired += a.normalize() * push;
                }
            }
        }
    }

    /// Vira o corpo em Y suavemente; o giro mostrado vai em degraus de 45°.
    fn face_yaw(&mut self, dir: Vec3, dt: f32, rate: f32) {
        let yaw = (-dir.x).atan2(-dir.z);
        let mut dy = yaw - self.yaw;
        dy = dy.sin().atan2(dy.cos());
        self.yaw += dy * (dt * rate).min(1.0);
        let step = TAU / cc::ENEMY_YAW_STEPS;
        self.yaw_shown = (self.yaw / step).round() * step;
    }

    fn flash(&self) -> f32 {
        self.hit_flash / HIT_FLASH
    }
}

// ---------------------------------------------------------------------------
// Raios contra esfera e caixa girada

fn ray_sphere(o: Vec3, d: Vec3, c: Vec3, r: f32) -> Option<(f32, Vec3)> {
    let oc = o - c;
    if oc.length_squared() <= r * r {
        return None;
    }
    let b = oc.dot(d);
    let disc = b * b - (oc.length_squared() - r * r);
    if disc < 0.0 {
        return None;
    }
    let t = -b - disc.sqrt();
    if t < 0.0 {
        return None;
    }
    Some((t, (o + d * t - c) / r))
}

fn ray_obb(o: Vec3, d: Vec3, c: Vec3, rot: Quat, half: Vec3) -> Option<(f32, Vec3)> {
    let inv = rot.inverse();
    let lo = inv * (o - c);
    let ld = inv * d;
    let (mut tmin, mut tmax) = (f32::NEG_INFINITY, f32::INFINITY);
    let mut n = Vec3::ZERO;
    for a in 0..3 {
        if ld[a].abs() < 1e-8 {
            if lo[a] < -half[a] || lo[a] > half[a] {
                return None;
            }
            continue;
        }
        let mut t1 = (-half[a] - lo[a]) / ld[a];
        let mut t2 = (half[a] - lo[a]) / ld[a];
        let mut na = Vec3::ZERO;
        na[a] = -1.0;
        if t1 > t2 {
            std::mem::swap(&mut t1, &mut t2);
            na[a] = 1.0;
        }
        if t1 > tmin {
            tmin = t1;
            n = na;
        }
        tmax = tmax.min(t2);
        if tmin > tmax {
            return None;
        }
    }
    if tmin < 0.0 {
        return None; // começa dentro
    }
    Some((tmin, rot * n))
}

// ---------------------------------------------------------------------------
// Drone

fn drone_build(b: &mut Build, rng: &mut Rng) -> Brain {
    let hull_g = b.geo("drone.hull", || meshes::icosahedron(0.38, 0));
    let core_g = b.geo("drone.core", || meshes::icosahedron(0.17, 1));
    let ring_g = b.geo("drone.ring", || meshes::torus(0.55, 0.035, 6, 24));
    let fin_g = b.geo("drone.fin", || meshes::boxy(0.42, 0.04, 0.16));
    let lens_g = b.geo("drone.lens", || meshes::cylinder(0.09, 0.12, 0.12, 10).rotated_by(rx(FRAC_PI_2)));
    let hull = b.mat(MK::Toon, palette::VINHO, None);
    let trim = b.mat(MK::Toon, role::DEEP, Some((role::WARNING, 0.25)));
    let core_m = b.mat(MK::Toon, palette::NOITE, Some((role::WARNING, 2.2)));
    b.part(1, hull_g, hull, Transform::from_scale(v3(1.0, 0.72, 1.0)));
    let core = b.part(1, core_g, core_m, at(0.0, 0.0, -0.27));
    b.part(1, lens_g, trim, at(0.0, 0.0, -0.3));
    for side in [-1.0f32, 1.0] {
        b.part(1, fin_g.clone(), trim, at(side * 0.42, 0.0, 0.04).with_rotation(rz(side * -0.25)));
    }
    let ring = b.part(1, ring_g, trim, Transform::from_rotation(rx(FRAC_PI_2)));
    b.hit(false, Vec3::ZERO, Shape::Sphere(DR::RADIUS + 0.08), 1.0);
    b.bar(0.75, 0.8);
    Brain::Drone(DroneB {
        cooldown: 0.8 + rng.next() * 1.2, // não atira no instante em que nasce
        strafe_sign: if rng.next() < 0.5 { -1.0 } else { 1.0 },
        strafe_timer: 0.0,
        phase: rng.next() * TAU,
        spark_timer: 0.0,
        ring,
        ring_spin: 0.0,
        core,
        hull,
        trim,
        core_m,
        tilt: Vec2::ZERO,
    })
}

fn drone_tick(e: &mut Enemy, d: &mut DroneB, dt: f32, ctx: &mut Ctx) {
    d.cooldown -= dt;
    let to = ctx.eye - e.pos;
    let dist = to.length();
    let dir = to / dist.max(1e-4);

    // Pensar.
    match e.state {
        State::Chase => {
            if e.can_see && dist < DR::ATTACK_RANGE && d.cooldown <= 0.0 {
                e.set_state(State::Windup);
            }
        }
        State::Windup => {
            if !e.can_see {
                d.cooldown = 0.6;
                e.set_state(State::Chase);
            } else if e.state_time >= DR::ATTACK_WINDUP {
                let from = e.pos + ry(e.yaw_shown) * (e.nodes[1].tf.translation + e.nodes[d.core].tf.translation);
                let aim = (ctx.eye - from).normalize_or_zero();
                ctx.out.projectiles.push((from, aim, DR::PROJECTILE_DAMAGE));
                e.set_state(State::Recover);
            }
        }
        State::Recover => {
            if e.state_time > 0.35 {
                d.cooldown = DR::ATTACK_COOLDOWN * (0.8 + ctx.rand() * 0.4);
                e.set_state(State::Chase);
            }
        }
        _ => e.set_state(State::Chase),
    }

    // Mover.
    let speed = DR::SPEED * if e.state == State::Windup { 0.25 } else { 1.0 };
    let side = Vec3::new(-dir.z, 0.0, dir.x).normalize_or_zero();
    d.strafe_timer -= dt;
    if d.strafe_timer <= 0.0 {
        d.strafe_timer = 1.5 + ctx.rand() * 2.0;
        if ctx.rand() < 0.5 {
            d.strafe_sign *= -1.0;
        }
    }
    let mut desired = if e.detour_time > 0.0 {
        // Saindo de um obstáculo: anda de lado e sobe um pouco.
        e.detour_dir * speed
    } else if !e.can_see || dist > DR::PREFERRED_RANGE {
        dir * speed
    } else if dist < DR::MIN_RANGE {
        dir * (-speed * 0.7)
    } else {
        side * (speed * 0.55 * d.strafe_sign)
    };
    // Altura: paira um pouco acima dos olhos do jogador, oscilando.
    let target_y = ctx.eye.y + DR::HOVER_OFFSET + (e.time * 1.3 + d.phase).sin() * 0.35;
    if e.detour_time <= 0.0 {
        desired.y = (target_y - e.pos.y) * 2.0;
    }
    e.separate(&mut desired, ctx.others, DR::SEPARATION, speed * 1.5, false);
    let k = 1.0 - (-DR::ACCEL * dt).exp();
    e.vel = e.vel.lerp(desired, k);
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, DR::RADIUS, false);
    e.pos.y = e.pos.y.clamp(DR::MIN_Y, DR::MAX_Y);
    e.check_stuck(dt, desired.length(), dir, 0.55, ctx.rng);

    // Animar: vira para o jogador, inclina pela velocidade.
    e.face_yaw(dir, dt, 6.0);
    let local = ry(-e.yaw_shown) * e.vel;
    let kk = (dt * 5.0).min(1.0);
    d.tilt.x += (local.z * 0.06 - d.tilt.x) * kk;
    d.tilt.y += (-local.x * 0.06 - d.tilt.y) * kk;
    d.ring_spin += dt * if e.state == State::Windup { 14.0 } else { 3.0 };
    e.nodes[d.ring].tf.rotation = rx(FRAC_PI_2) * rz(d.ring_spin);

    // Núcleo: laranja em perseguição, magenta pulsante e crescendo ao mirar.
    let (mut core_color, mut intensity, mut core_scale) = (role::WARNING, 2.2, 1.0);
    if e.state == State::Windup {
        let p = (e.state_time / DR::ATTACK_WINDUP).min(1.0);
        core_color = role::DANGER;
        intensity = 3.0 + p * 6.0 + (e.state_time * 40.0).sin() * 1.5;
        core_scale = 1.0 + p * 0.6;
    } else if e.state == State::Recover {
        core_color = role::DANGER;
        intensity = 1.2;
    }
    let low = e.hp / e.max_hp < 0.35;
    if low && e.state == State::Chase && (e.time * 23.0).sin() > 0.6 {
        intensity *= 0.3;
    }
    e.em(d.core_m, core_color, intensity);
    e.nodes[d.core].tf.scale = Vec3::splat(core_scale);
    let shielded = e.shielded;
    e.em(d.trim, if shielded { palette::TURQUESA } else { core_color }, if e.state == State::Windup || shielded { 0.9 } else { 0.25 });

    // Flash claro ao receber dano.
    let f = e.flash();
    e.em_rgb(d.hull, f * 1.5);
    e.nodes[1].tf.translation = dir * (-0.06 * f);
    e.nodes[1].tf.rotation = rx(d.tilt.x) * ry(e.yaw_shown) * rz(d.tilt.y);

    // Drone danificado solta faíscas.
    if low {
        d.spark_timer -= dt;
        if d.spark_timer <= 0.0 {
            d.spark_timer = 0.15 + ctx.rand() * 0.3;
            ctx.out.sparks.push((e.pos, role::WARNING, 3));
        }
    }
    let c = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, c);
}

// ---------------------------------------------------------------------------
// Rastejador

fn crawler_build(b: &mut Build, rng: &mut Rng) -> Brain {
    let hull_g = b.geo("crawler.hull", || meshes::octahedron(0.4));
    let plate_g = b.geo("crawler.plate", || meshes::boxy(0.34, 0.08, 0.5));
    let eye_g = b.geo("crawler.eye", || meshes::boxy(0.16, 0.08, 0.06));
    let upper_g = b.geo("crawler.upper", || meshes::boxy(0.34, 0.06, 0.06).translated_by(v3(0.17, 0.0, 0.0)));
    let lower_g = b.geo("crawler.lower", || meshes::boxy(0.06, 0.4, 0.06).translated_by(v3(0.0, -0.2, 0.0)));
    let hull = b.mat(MK::Toon, palette::VINHO, None);
    let leg_m = b.mat(MK::Toon, palette::NOITE, None);
    let eye = b.mat(MK::Toon, palette::NOITE, Some((palette::CORAL, 2.5)));
    b.part(1, hull_g, hull, Transform::from_scale(v3(1.2, 0.55, 1.4)));
    b.part(1, plate_g, leg_m, at(0.0, 0.2, 0.0));
    b.part(1, eye_g, eye, at(0.0, 0.06, -0.5));
    // Seis pernas: coxa saindo do corpo e canela descendo ao chão.
    let mut legs = [0; 6];
    for (i, leg) in legs.iter_mut().enumerate() {
        let side = if i < 3 { -1.0 } else { 1.0 };
        let z = ((i % 3) as f32 - 1.0) * 0.28;
        let hip = b.group(1, at(side * 0.3, 0.0, z).with_rotation(ry(if side < 0.0 { PI } else { 0.0 })));
        b.part(hip, upper_g.clone(), leg_m, Transform::from_rotation(rz(0.5)));
        let knee = b.group(hip, at(0.3, 0.16, 0.0).with_rotation(rz(0.35)));
        b.part(knee, lower_g.clone(), leg_m, Transform::default());
        *leg = hip;
    }
    b.hit(false, Vec3::ZERO, Shape::Sphere(0.55), 1.0);
    b.bar(0.7, 0.6);
    Brain::Crawler(CrawlerB { detonated: false, gait: rng.next() * TAU, legs, hull, eye })
}

fn crawler_tick(e: &mut Enemy, c: &mut CrawlerB, dt: f32, ctx: &mut Ctx) {
    let mut to = ctx.eye - e.pos;
    to.y = 0.0;
    let dist = to.length();
    let dir = to / dist.max(1e-4);

    if e.state == State::Chase && dist < CR::ARM_RANGE && e.can_see {
        e.set_state(State::Windup);
    }
    if e.state == State::Windup && e.state_time >= CR::ARM_TIME {
        e.alive = false; // recolhido no fim do quadro, sem contar como abate
        crawler_detonate(e, c, ctx.out);
        return;
    }
    if e.state != State::Chase && e.state != State::Windup {
        e.set_state(State::Chase);
    }

    let arming = e.state == State::Windup;
    let speed = CR::SPEED * if arming { 0.15 } else { 1.0 };
    let mut desired = if e.detour_time > 0.0 { e.detour_dir * speed } else { dir * speed };
    e.separate(&mut desired, ctx.others, CR::SEPARATION, speed, true);
    desired.y = 0.0;
    let k = 1.0 - (-CR::ACCEL * dt).exp();
    e.vel = e.vel.lerp(desired, k);
    e.vel.y = 0.0;
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, CR::RADIUS, true);
    let lim = 19.3;
    e.pos.x = e.pos.x.clamp(-lim, lim);
    e.pos.z = e.pos.z.clamp(-lim, lim);
    e.check_stuck(dt, desired.length(), dir, 0.0, ctx.rng);

    // Animar.
    let move_dir = if e.vel.length_squared() > 0.5 { e.vel.normalize() } else { dir };
    e.face_yaw(move_dir, dt, 10.0);
    let spd = e.vel.x.hypot(e.vel.z);
    c.gait += dt * spd * 3.2;
    let amp = (spd / CR::SPEED).min(1.0) * 0.45;
    for (i, &leg) in c.legs.iter().enumerate() {
        let phase = c.gait + if i % 2 == 0 { 0.0 } else { PI } + if i < 3 { 0.0 } else { PI };
        let base = if i < 3 { PI } else { 0.0 };
        e.nodes[leg].tf.rotation = ry(base + phase.sin() * amp) * rz(phase.cos().max(0.0) * amp * 0.5);
    }
    let bob = (c.gait.sin()).abs() * 0.04 * if amp > 0.1 { 1.0 } else { 0.0 };
    e.nodes[1].tf.translation = Vec3::Y * bob;
    e.nodes[1].tf.rotation = ry(e.yaw_shown);

    // Olho: coral parado; ao armar, pisca coral/creme cada vez mais rápido e o corpo incha.
    if arming {
        let p = e.state_time / CR::ARM_TIME;
        let on = (e.state_time * (12.0 + p * 40.0)).sin() > 0.0;
        e.em(c.eye, if on { palette::CREME } else { palette::CORAL }, 2.5);
        if on {
            e.em(c.hull, palette::CORAL, 0.8);
        } else {
            e.em_rgb(c.hull, 0.0);
        }
        e.nodes[1].tf.scale = Vec3::splat(1.0 + p * 0.25);
    } else {
        let sh = e.shielded;
        e.em(c.eye, if sh { palette::TURQUESA } else { palette::CORAL }, 2.5);
        let f = e.flash();
        e.em_rgb(c.hull, f * 1.5);
    }
    let col = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, col);
}

fn crawler_detonate(e: &Enemy, c: &mut CrawlerB, out: &mut Out) {
    if c.detonated {
        return;
    }
    c.detonated = true;
    out.blasts.push((e.pos, CR::BLAST_RADIUS, CR::BLAST_DAMAGE, e.id));
}

// ---------------------------------------------------------------------------
// Faxineiro

fn sweeper_build(b: &mut Build) -> Brain {
    let hull_g = b.geo("sweeper.hull", || meshes::cylinder(0.42, 0.5, 0.26, 12));
    let cap_g = b.geo("sweeper.cap", || meshes::cylinder(0.26, 0.3, 0.1, 10));
    let bumper_g = b.geo("sweeper.bumper", || meshes::torus(0.5, 0.05, 4, 16).rotated_by(rx(FRAC_PI_2)));
    let eye_g = b.geo("sweeper.eye", || meshes::boxy(0.3, 0.07, 0.06));
    let bristle_g = b.geo("sweeper.bristle", || meshes::boxy(0.36, 0.02, 0.05));
    let hull = b.mat(MK::Toon, palette::CREME, None);
    let trim = b.mat(MK::Toon, palette::TURQUESA, None);
    let dark = b.mat(MK::Toon, palette::NOITE, None);
    let bristle = b.mat(MK::Toon, palette::LIMA, None);
    let eye = b.mat(MK::Toon, palette::NOITE, Some((palette::CORAL, 2.5)));
    b.part(1, hull_g, hull, at(0.0, -0.1, 0.0));
    b.part(1, cap_g, trim, at(0.0, 0.08, 0.0));
    b.part(1, bumper_g, dark, at(0.0, -0.18, 0.0));
    b.part(1, eye_g, eye, at(0.0, -0.06, -0.47));
    // Duas escovas giratórias na frente, rentes ao chão.
    let mut brushes = [0; 2];
    for (i, side) in [-1.0f32, 1.0].into_iter().enumerate() {
        let g = b.group(1, at(side * 0.32, -0.27, -0.36));
        for a in [0.0, FRAC_PI_2] {
            b.part(g, bristle_g.clone(), bristle, Transform::from_rotation(ry(a)));
        }
        brushes[i] = g;
    }
    b.hit(false, Vec3::ZERO, Shape::Sphere(0.6), 1.0);
    b.bar(0.6, 0.7);
    Brain::Sweeper(SweeperB {
        run_dir: Vec3::NEG_Z,
        aim_dir: Vec3::NEG_Z,
        run_left: 0.0,
        puddle_acc: 0.0,
        spin: 0.0,
        fresh_aim: true,
        brushes,
        hull,
        eye,
    })
}

fn sweeper_aim(e: &mut Enemy, s: &mut SweeperB) {
    e.set_state(State::Windup);
    s.fresh_aim = true;
}

fn sweeper_tick(e: &mut Enemy, s: &mut SweeperB, dt: f32, ctx: &mut Ctx) {
    let mut to = ctx.eye - e.pos;
    to.y = 0.0;
    let dist = to.length();
    let dir = to / dist.max(1e-4);

    if !matches!(e.state, State::Windup | State::Attack | State::Recover) {
        sweeper_aim(e, s);
    }
    // Mirando: segue o jogador; sem linha de visão, mira de lado para contornar.
    if e.state == State::Windup {
        if s.fresh_aim {
            s.fresh_aim = false;
            s.aim_dir = dir;
            if !e.can_see {
                let sign = if ctx.rand() < 0.5 { -1.0 } else { 1.0 };
                let a = sign * (0.5 + ctx.rand() * 0.6);
                s.aim_dir = ry(a) * dir;
            }
        } else if e.can_see {
            s.aim_dir = s.aim_dir.lerp(dir, 1.0 - (-4.0 * dt).exp()).normalize_or(dir);
        }
        if e.state_time >= SW::AIM_TIME {
            s.run_dir = s.aim_dir;
            s.run_left = SW::RUN_MAX;
            e.set_state(State::Attack);
        }
    }
    if e.state == State::Recover && e.state_time >= SW::RECOVER_TIME {
        sweeper_aim(e, s);
    }

    let running = e.state == State::Attack;
    let mut desired = Vec3::ZERO;
    if running {
        desired = s.run_dir * SW::RUN_SPEED;
    } else {
        e.separate(&mut desired, ctx.others, SW::SEPARATION, 2.0, true);
    }
    desired.y = 0.0;
    let k = 1.0 - (-(if running { SW::ACCEL } else { 8.0 }) * dt).exp();
    e.vel = e.vel.lerp(desired, k);
    e.vel.y = 0.0;
    let before = e.pos;
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, SW::RADIUS, true);
    let lim = 19.3;
    e.pos.x = e.pos.x.clamp(-lim, lim);
    e.pos.z = e.pos.z.clamp(-lim, lim);

    if running {
        let moved = (e.pos.x - before.x).hypot(e.pos.z - before.z);
        s.run_left -= moved;
        s.puddle_acc += moved;
        if s.puddle_acc >= SW::PUDDLE_EVERY {
            s.puddle_acc = 0.0;
            ctx.out.puddles.push(e.pos);
        }
        let expected = e.vel.x.hypot(e.vel.z) * dt;
        let bumped = e.state_time > 0.35 && moved < expected.max(SW::RUN_SPEED * 0.3 * dt) * 0.3;
        if ctx.dist_to_player(e.pos) < SW::RADIUS + 0.45 {
            ctx.out.damage.push((SW::CONTACT_DAMAGE, e.pos));
            ctx.out.sparks.push((e.pos, palette::TURQUESA, 8));
            e.vel *= -0.3;
            e.set_state(State::Recover);
        } else if bumped || s.run_left <= 0.0 {
            if bumped {
                ctx.out.sparks.push((e.pos, palette::CREME, 5));
            }
            e.set_state(State::Recover);
        }
    }

    // Animar.
    let face = if running { s.run_dir } else { s.aim_dir };
    e.face_yaw(face, dt, if running { 12.0 } else { 8.0 });
    let spin_rate = if running {
        26.0
    } else if e.state == State::Windup {
        10.0 + e.state_time * 20.0
    } else {
        4.0
    };
    s.spin += dt * spin_rate;
    e.nodes[s.brushes[0]].tf.rotation = ry(s.spin);
    e.nodes[s.brushes[1]].tf.rotation = ry(-s.spin);
    let bob = if running { (e.time * 40.0).sin() * 0.012 } else { 0.0 };
    e.nodes[1].tf.translation = Vec3::Y * bob;
    e.nodes[1].tf.rotation = ry(e.yaw_shown);

    // Olho: coral; mirando, pisca lima cada vez mais rápido.
    if e.state == State::Windup {
        let p = e.state_time / SW::AIM_TIME;
        let on = (e.state_time * (10.0 + p * 30.0)).sin() > 0.0;
        e.em(s.eye, if on { palette::LIMA } else { palette::CORAL }, 2.5);
    } else {
        let sh = e.shielded;
        e.em(s.eye, if sh { palette::TURQUESA } else { palette::CORAL }, 2.5);
    }
    let f = e.flash();
    e.em_rgb(s.hull, f * 1.5);
    let col = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, col);
}

// ---------------------------------------------------------------------------
// Carregador (chefe do Mercado Noturno)

impl Enemy {
    /// Carregador: fase (0, 1 ou 2) pela vida que sobra.
    pub fn stage(&self) -> usize {
        let f = self.hp / self.max_hp;
        if f <= 1.0 / 3.0 {
            2
        } else if f <= 2.0 / 3.0 {
            1
        } else {
            0
        }
    }
}

fn loader_build(b: &mut Build) -> Brain {
    let bx = |b: &mut Build, key: &'static str, w: f32, h: f32, d: f32| b.geo(key, move || meshes::boxy(w, h, d));
    let chassis = bx(b, "loader.chassis", 2.2, 0.9, 3.0);
    let counter = bx(b, "loader.counter", 2.2, 0.7, 0.6);
    let post = bx(b, "loader.post", 0.1, 1.5, 0.1);
    let roof = bx(b, "loader.roof", 2.1, 0.12, 1.7);
    let beacon_g = bx(b, "loader.beacon", 0.3, 0.2, 0.3);
    let engine_g = bx(b, "loader.engine", 1.3, 0.7, 0.4);
    let grill = bx(b, "loader.grill", 1.0, 0.45, 0.06);
    let mast = bx(b, "loader.mast", 0.15, 2.6, 0.15);
    let fork = bx(b, "loader.fork", 0.15, 0.08, 1.4);
    let crate_g = bx(b, "loader.crate", 1.0, 0.8, 1.0);
    let wheel_g = b.geo("loader.wheel", || meshes::cylinder(0.42, 0.42, 0.3, 10).rotated_by(rz(FRAC_PI_2)));
    let hull = b.mat(MK::Toon, palette::LARANJA, None);
    let engine = b.mat(MK::Toon, palette::NOITE, Some((palette::MAGENTA, 1.6)));
    let beacon = b.mat(MK::Toon, palette::NOITE, Some((palette::CORAL, 0.4)));
    let dark = b.mat(MK::Toon, palette::AMEIXA, None);
    let black = b.mat(MK::Toon, palette::NOITE, None);
    let crate_m = b.mat(MK::Toon, palette::PESSEGO, None);
    // Chassi, contrapeso atrás e a cabine (4 colunas e teto).
    b.part(1, chassis, hull, at(0.0, -0.1, 0.0));
    b.part(1, counter, dark, at(0.0, 0.55, 1.1));
    for (x, z) in [(-0.95, -0.9), (0.95, -0.9), (-0.95, 0.6), (0.95, 0.6)] {
        b.part(1, post.clone(), black, at(x, 1.1, z));
    }
    b.part(1, roof, hull, at(0.0, 1.85, -0.15));
    b.part(1, beacon_g, beacon, at(0.0, 2.02, -0.15));
    // Motor nas costas: a grade brilha (o ponto fraco).
    b.part(1, engine_g, dark, at(0.0, 0.05, 1.7));
    b.part(1, grill, engine, at(0.0, 0.05, 1.92));
    // Mastro e garfos na frente; os garfos sobem para jogar o caixote.
    for x in [-0.7, 0.7] {
        b.part(1, mast.clone(), black, at(x, 0.75, -1.6));
    }
    let forks = b.group(1, at(0.0, -0.55, -1.75));
    for x in [-0.5, 0.5] {
        b.part(forks, fork.clone(), dark, at(x, 0.0, -0.65));
    }
    let crate_n = b.part(forks, crate_g, crate_m, at(0.0, 0.45, -0.7));
    let mut wheels = [0; 4];
    for (i, (x, z)) in [(-1.15, -1.0), (1.15, -1.0), (-1.15, 1.0), (1.15, 1.0)].into_iter().enumerate() {
        wheels[i] = b.part(1, wheel_g.clone(), black, at(x, -0.5, z));
    }
    // Hitboxes: frente blindada (mastro e garfos), motor e corpo.
    b.hit(true, v3(0.0, 0.5, -1.9), Shape::Box(v3(1.1, 1.2, 0.5)), LO::FRONT_ZONE);
    b.hit(true, v3(0.0, 0.05, 1.72), Shape::Box(v3(0.7, 0.45, 0.25)), LO::ENGINE_ZONE);
    b.hit(true, v3(0.0, 0.5, 0.0), Shape::Box(v3(1.15, 1.2, 1.4)), 1.0);
    b.bar(2.6, 2.2);
    if let Some(bar) = &mut b.bar {
        bar.shown = true;
    }
    Brain::Loader(LoaderB {
        heading: 0.0,
        volley_timer: 2.0,
        charge_timer: LO::CHARGE_EVERY,
        charge_left: 0.0,
        contact_timer: 0.0,
        roll: 0.0,
        lift: 0.0,
        forks,
        crate_n,
        wheels,
        hull,
        engine,
        beacon,
    })
}

fn loader_tick(e: &mut Enemy, s: &mut LoaderB, dt: f32, ctx: &mut Ctx) {
    let mut to = ctx.eye - e.pos;
    to.y = 0.0;
    let dist = to.length();
    let want = (-to.x).atan2(-to.z);
    let stage = e.stage();
    s.contact_timer -= dt;

    let mut speed = 0.0;
    let mut turn = LO::TURN_RATE * if stage == 2 { 1.3 } else { 1.0 };
    match e.state {
        State::Windup => {
            turn *= 1.5;
            if e.state_time >= LO::CHARGE_WINDUP {
                s.charge_left = LO::CHARGE_MAX;
                e.set_state(State::Attack);
            }
        }
        State::Attack => {
            speed = LO::CHARGE_SPEED;
            turn = LO::CHARGE_TURN_RATE;
        }
        State::Recover => {
            turn = 0.0;
            if e.state_time >= LO::CHARGE_RECOVER {
                e.set_state(State::Chase);
            }
        }
        _ => {
            if e.state != State::Chase {
                e.set_state(State::Chase);
            }
            speed = if dist > 6.0 { LO::DRIVE_SPEED * if stage == 2 { 1.35 } else { 1.0 } } else { 0.0 };
            s.volley_timer -= dt;
            if s.volley_timer <= 0.0 && e.can_see {
                s.volley_timer = LO::VOLLEY_EVERY * if stage == 2 { 0.75 } else { 1.0 };
                // Levanta os garfos e solta uma rajada de caixotes.
                let dir = to / dist.max(1e-4);
                let from = e.pos + dir * 2.4 + Vec3::Y * 1.2;
                let base = (ctx.eye - from).normalize_or(dir);
                for i in 0..LO::VOLLEY {
                    let a = (i as f32 - (LO::VOLLEY - 1) as f32 / 2.0) * LO::VOLLEY_SPREAD;
                    ctx.out.projectiles.push((from, ry(a) * base, LO::VOLLEY_DAMAGE));
                }
                s.lift = 0.5;
            }
            if stage >= 1 {
                s.charge_timer -= dt;
                if s.charge_timer <= 0.0 && e.can_see && dist > 5.0 {
                    s.charge_timer = LO::CHARGE_EVERY * if stage == 2 { 0.75 } else { 1.0 };
                    e.set_state(State::Windup);
                }
            }
        }
    }

    // Direção: gira devagar para o jogador (na investida, quase nada).
    let mut dh = want - s.heading;
    dh = dh.sin().atan2(dh.cos());
    s.heading += dh.clamp(-turn * dt, turn * dt);
    let fwd = Vec3::new(-s.heading.sin(), 0.0, -s.heading.cos());
    let k = 1.0 - (-(if e.state == State::Attack { 4.0 } else { 3.0 }) * dt).exp();
    e.vel = e.vel.lerp(fwd * speed, k);
    e.vel.y = 0.0;
    let before = e.pos;
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, LO::RADIUS, true);
    let lim = 20.0 - LO::RADIUS;
    e.pos.x = e.pos.x.clamp(-lim, lim);
    e.pos.z = e.pos.z.clamp(-lim, lim);
    let moved = (e.pos.x - before.x).hypot(e.pos.z - before.z);

    // Investida: acaba ao bater, ao atropelar ou ao percorrer a distância.
    let near = ctx.dist_to_player(e.pos) < LO::RADIUS + 0.5;
    if e.state == State::Attack {
        s.charge_left -= moved;
        let bumped = e.state_time > 0.4 && moved < LO::CHARGE_SPEED * dt * 0.25;
        if near {
            ctx.out.damage.push((LO::CHARGE_DAMAGE, e.pos));
            ctx.out.sparks.push((e.pos, palette::LARANJA, 14));
            e.set_state(State::Recover);
        } else if bumped || s.charge_left <= 0.0 {
            if bumped {
                ctx.out.sparks.push((e.pos + fwd * 2.0, palette::CREME, 10));
            }
            e.set_state(State::Recover);
        }
    } else if near && s.contact_timer <= 0.0 {
        s.contact_timer = LO::CONTACT_COOLDOWN;
        ctx.out.damage.push((LO::CONTACT_DAMAGE, e.pos));
    }

    // Animar.
    e.face_yaw(fwd, dt, 20.0);
    e.nodes[1].tf.rotation = ry(e.yaw_shown);
    s.roll += dt * (moved / dt.max(1e-4)) * 2.4;
    for w in s.wheels {
        e.nodes[w].tf.rotation = rx(-s.roll);
    }
    // Garfos: sobem ao jogar e descem; o caixote some enquanto está "no ar".
    let lift = s.lift;
    s.lift = (lift - dt).max(0.0);
    let up = if lift > 0.0 { 1.2 } else if s.volley_timer < 0.6 { ((0.6 - s.volley_timer) * 2.0).min(1.2) } else { 0.0 };
    e.nodes[s.forks].tf.translation.y = -0.55 + up;
    e.nodes[s.crate_n].vis = lift <= 0.0;
    // Giroflex: pisca rápido preparando a investida, devagar no resto.
    let fast = matches!(e.state, State::Windup | State::Attack);
    let on = (e.time * if fast { 10.0 } else { 2.0 }).floor() as i32 % 2 == 0;
    e.em(s.beacon, palette::CORAL, if on { 2.5 } else { 0.3 });
    // Motor: pulsa mais forte parado depois da investida (a hora de atirar nas costas).
    let k = if e.state == State::Recover { 2.6 + (e.time * 12.0).sin() * 0.6 } else { 1.6 };
    e.em(s.engine, palette::MAGENTA, k);
    let f = e.flash();
    e.em_rgb(s.hull, f * 1.2);
    let col = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, col);
}

// ---------------------------------------------------------------------------
// Vespa

fn wasp_build(b: &mut Build, rng: &mut Rng, swarm: u32) -> Brain {
    let body_g = b.geo("wasp.body", || meshes::tetrahedron(0.22));
    let tail_g = b.geo("wasp.tail", || meshes::octahedron(0.14));
    let sting_g = b.geo("wasp.sting", || meshes::cone(0.05, 0.22, 4).rotated_by(rx(FRAC_PI_2)));
    let wing_g = b.geo("wasp.wing", || meshes::boxy(0.34, 0.015, 0.14).translated_by(v3(0.17, 0.0, 0.0)));
    let hull = b.mat(MK::Toon, palette::VIOLETA, None);
    let wing_m = b.mat(MK::Toon, palette::LAVANDA, Some((palette::LAVANDA, 0.35)));
    let sting_m = b.mat(MK::Toon, palette::CREME, Some((palette::CREME, 0.4)));
    b.part(1, body_g, hull, Transform::from_rotation(rx(0.6) * ry(0.8)));
    b.part(1, tail_g, hull, at(0.0, 0.0, 0.24).with_scale(v3(1.0, 0.9, 1.6)));
    b.part(1, sting_g, sting_m, at(0.0, 0.0, 0.5).with_rotation(ry(PI)));
    let mut wings = [0; 2];
    for (i, side) in [-1.0f32, 1.0].into_iter().enumerate() {
        wings[i] = b.part(1, wing_g.clone(), wing_m, at(side * 0.06, 0.12, 0.05).with_rotation(ry(if side < 0.0 { PI } else { 0.0 })));
    }
    b.hit(false, Vec3::ZERO, Shape::Sphere(0.38), 1.0);
    Brain::Wasp(WaspB {
        swarm,
        dive_timer: WA::DIVE_EVERY[0] + rng.next() * (WA::DIVE_EVERY[1] - WA::DIVE_EVERY[0]) + rng.next() * 1.5,
        dive_dir: Vec3::NEG_Z,
        hit_player: false,
        wings,
        hull,
        tilt: 0.0,
    })
}

fn wasp_tick(e: &mut Enemy, w: &mut WaspB, dt: f32, ctx: &mut Ctx) {
    let eye = ctx.eye;
    let (angle, slot, diving) = match ctx.swarms.get(&w.swarm) {
        Some(s) => {
            let n = s.order.len().max(1);
            let i = s.order.iter().position(|&id| id == e.id).unwrap_or(0);
            (s.angle, i as f32 / n as f32 * TAU, s.diving)
        }
        None => (0.0, 0.0, 0),
    };

    match e.state {
        State::Chase => {
            // Ponto no anel em volta do jogador, com uma ondulação vertical própria.
            let a = angle + slot;
            let target = Vec3::new(
                eye.x + a.cos() * WA::ORBIT_RADIUS,
                WA::ORBIT_HEIGHT + (e.time * 2.3 + a * 3.0).sin() * 0.6 + 0.6,
                eye.z + a.sin() * WA::ORBIT_RADIUS,
            );
            let mut desired = target - e.pos;
            let d = desired.length();
            desired *= (WA::SPEED).min(d * 3.0) / d.max(1e-4);
            if e.detour_time > 0.0 {
                desired = e.detour_dir * (WA::SPEED * 0.7);
            }
            e.separate(&mut desired, ctx.others, WA::SEPARATION, 4.0, false);
            e.vel = e.vel.lerp(desired, 1.0 - (-5.0 * dt).exp());
            w.dive_timer -= dt;
            if w.dive_timer <= 0.0 && e.can_see && diving < WA::MAX_DIVING {
                e.set_state(State::Windup);
                if let Some(s) = ctx.swarms.get_mut(&w.swarm) {
                    s.diving += 1;
                }
            } else if w.dive_timer <= 0.0 {
                w.dive_timer = 0.4;
            }
            let v = e.vel;
            e.check_stuck(dt, v.length(), v.normalize_or_zero(), 0.0, ctx.rng);
        }
        State::Windup => {
            // Freia e treme: o aviso do mergulho.
            e.vel *= (-8.0 * dt).exp();
            if e.state_time >= WA::WINDUP {
                let mut dd = eye - e.pos;
                dd.y -= 0.3;
                w.dive_dir = dd.normalize_or_zero();
                w.hit_player = false;
                e.set_state(State::Attack);
            }
        }
        State::Attack => {
            e.vel = w.dive_dir * WA::DIVE_SPEED;
            if !w.hit_player && ctx.dist_to_player(e.pos) < 0.5 {
                w.hit_player = true;
                ctx.out.damage.push((WA::CONTACT_DAMAGE, e.pos));
                e.set_state(State::Recover);
            } else if e.state_time > 1.2 {
                e.set_state(State::Recover);
            }
        }
        _ => {
            // Recua para cima e para longe do jogador, depois volta ao anel.
            let mut away = e.pos - eye;
            away.y = 0.0;
            away = away.normalize_or_zero() * (WA::SPEED * 0.7);
            away.y = 3.0;
            e.vel = e.vel.lerp(away, 1.0 - (-6.0 * dt).exp());
            if e.state_time >= WA::RETREAT {
                w.dive_timer = ctx.range(WA::DIVE_EVERY);
                e.set_state(State::Chase);
            }
        }
    }

    let before = e.vel;
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, WA::RADIUS, false);
    const LIM: f32 = 19.3;
    e.pos.x = e.pos.x.clamp(-LIM, LIM);
    e.pos.z = e.pos.z.clamp(-LIM, LIM);
    e.pos.y = e.pos.y.clamp(0.4, 6.0);
    // Mergulho que bate em parede termina ali.
    if e.state == State::Attack && e.vel.distance_squared(before) > 1.0 {
        e.set_state(State::Recover);
    }

    // Animar.
    let look = if e.state == State::Attack {
        w.dive_dir
    } else if e.vel.length_squared() > 0.5 {
        e.vel
    } else {
        eye - e.pos
    };
    e.face_yaw(look, dt, 12.0);
    w.tilt = if e.state == State::Attack { -0.5 } else { 0.0 };
    e.nodes[1].tf.rotation = rx(w.tilt) * ry(e.yaw_shown);
    // Asas batendo, em degraus de 1/24 s.
    let t = (e.time * 24.0).floor() / 24.0;
    let flap = (t * 60.0).sin() * 0.9;
    e.nodes[w.wings[0]].tf.rotation = ry(PI) * rz(-flap);
    e.nodes[w.wings[1]].tf.rotation = rz(flap);

    if e.state == State::Windup {
        let s = 0.05;
        e.nodes[1].tf.translation = Vec3::new(ctx.rand() - 0.5, ctx.rand() - 0.5, ctx.rand() - 0.5) * s;
        let k = 0.6 + (e.state_time / WA::WINDUP) * 1.2;
        e.em(w.hull, palette::MAGENTA, k);
    } else {
        e.nodes[1].tf.translation = Vec3::ZERO;
        let f = e.flash();
        if f > 0.0 {
            e.em_rgb(w.hull, f * 1.5);
        } else if e.shielded {
            e.em(w.hull, palette::TURQUESA, 0.6);
        } else {
            e.em_rgb(w.hull, 0.0);
        }
    }
}

// ---------------------------------------------------------------------------
// Sentinela

/// Onde sai o feixe, no espaço do corpo (frente = -z).
const EMITTER: Vec3 = Vec3::new(0.0, 0.15, -1.0);
/// O dano do feixe entra em pulsos, não a cada quadro.
const BEAM_TICK: f32 = 0.25;

fn sentinel_build(b: &mut Build) -> Brain {
    let hull_g = b.geo("sentinel.hull", || meshes::boxy(1.4, 0.9, 1.3));
    let top_g = b.geo("sentinel.top", || meshes::boxy(0.9, 0.3, 0.8));
    let armor_g = b.geo("sentinel.armor", || meshes::boxy(1.75, 1.25, 0.22));
    let slit_g = b.geo("sentinel.slit", || meshes::boxy(0.5, 0.12, 0.08));
    let core_g = b.geo("sentinel.core", || meshes::octahedron(0.3));
    let cage_g = b.geo("sentinel.cage", || meshes::boxy(0.75, 0.75, 0.12));
    let leg_g = b.geo("sentinel.leg", || meshes::boxy(0.3, 1.0, 0.3).translated_by(v3(0.0, -0.5, 0.0)));
    let beam_g = b.geo("sentinel.beam", || meshes::boxy(1.0, 1.0, 1.0).translated_by(v3(0.0, 0.0, -0.5)));
    let hull = b.mat(MK::Toon, palette::BERINJELA, None);
    let armor = b.mat(MK::Toon, palette::LILAS, None);
    let core_m = b.mat(MK::Toon, palette::NOITE, Some((palette::MAGENTA, 2.0)));
    let beam_m = b.mat(MK::Basic, palette::MAGENTA, None);
    b.part(1, hull_g, hull, Transform::default());
    b.part(1, top_g, hull, at(0.0, 0.6, 0.0));
    b.part(1, armor_g, armor, at(0.0, 0.05, -0.76));
    b.part(1, slit_g, core_m, at(EMITTER.x, EMITTER.y, -0.9));
    // Núcleo nas costas, dentro de uma moldura: o alvo de quem flanqueia.
    b.part(1, cage_g, hull, at(0.0, 0.1, 0.68));
    b.part(1, core_g, core_m, at(0.0, 0.1, 0.85));
    let mut legs = [0; 4];
    for (i, leg) in legs.iter_mut().enumerate() {
        let x = if i % 2 == 1 { 0.62 } else { -0.62 };
        let z = if i < 2 { -0.45 } else { 0.45 };
        *leg = b.part(1, leg_g.clone(), armor, at(x, -0.25, z));
    }
    b.hit(true, v3(0.0, 0.05, -0.8), Shape::Box(v3(0.95, 0.725, 0.225)), SE::ARMOR_ZONE);
    b.hit(true, v3(0.0, 0.15, 0.0), Shape::Box(v3(0.725, 0.55, 0.6)), 1.0);
    b.hit(true, v3(0.0, 0.1, 0.88), Shape::Sphere(0.42), SE::CORE_ZONE);
    let beam = b.part(0, beam_g, beam_m, Transform::default());
    b.nodes[beam].vis = false;
    b.nodes[beam].sent_vis = true;
    b.bar(1.4, 1.4);
    Brain::Sentinel(SentinelB { aim: Vec3::NEG_Z, cooldown: 1.5, beam_acc: 0.0, gait: 0.0, legs, beam, hull, armor, core_m, beam_m })
}

/// Gira `v` (unitário) em direção a `to` (unitário) no máximo `max_angle` radianos.
fn turn_toward(v: &mut Vec3, to: Vec3, max_angle: f32) {
    let angle = v.angle_between(to);
    if angle < 1e-4 {
        return;
    }
    *v = v.lerp(to, (max_angle / angle).min(1.0)).normalize_or_zero();
}

fn sentinel_tick(e: &mut Enemy, s: &mut SentinelB, dt: f32, ctx: &mut Ctx) {
    let eye = ctx.eye;
    let mut flat = eye - e.pos;
    flat.y = 0.0;
    let dist = flat.length();
    flat /= dist.max(1e-4);
    s.cooldown -= dt;

    // Mirar: no aviso segue bem, no feixe segue devagar, fora disso só o corpo gira.
    let emitter = e.pos + ry(e.yaw_shown) * EMITTER;
    let want = (eye - emitter).normalize_or_zero();
    match e.state {
        State::Windup => turn_toward(&mut s.aim, want, 2.2 * dt),
        State::Attack => turn_toward(&mut s.aim, want, SE::BEAM_TRACK * dt),
        _ => s.aim = want,
    }

    match e.state {
        State::Windup => {
            if e.state_time >= SE::TELEGRAPH {
                s.beam_acc = 0.0;
                e.set_state(State::Attack);
            }
        }
        State::Attack => {
            // O feixe vai do emissor até a primeira parede; fere quem estiver nele.
            let len = ctx.cast_ray(emitter, s.aim, 40.0);
            let t = (eye - emitter).dot(s.aim).clamp(0.0, len);
            let closest = emitter + s.aim * t;
            if ctx.dist_to_player(closest) < SE::BEAM_WIDTH {
                s.beam_acc += dt;
                if s.beam_acc >= BEAM_TICK {
                    s.beam_acc -= BEAM_TICK;
                    ctx.out.damage.push((SE::BEAM_DPS * BEAM_TICK, emitter));
                }
            }
            if (e.time * 12.0).floor() != ((e.time - dt) * 12.0).floor() {
                ctx.out.sparks.push((emitter + s.aim * (len - 0.05), palette::MAGENTA, 3));
            }
            if e.state_time >= SE::BEAM_TIME {
                s.cooldown = SE::COOLDOWN;
                e.set_state(State::Recover);
            }
        }
        State::Recover => {
            if e.state_time > 0.6 {
                e.set_state(State::Chase);
            }
        }
        _ => {
            if e.state != State::Chase {
                e.set_state(State::Chase);
            }
            if e.can_see && dist < SE::ATTACK_RANGE && s.cooldown <= 0.0 {
                e.set_state(State::Windup);
            }
        }
    }

    // Anda só fora do ataque: aproxima até a distância preferida, recua se perto demais.
    let busy = e.state == State::Windup || e.state == State::Attack;
    let mut speed = 0.0;
    if !busy {
        if dist > SE::PREFERRED_RANGE {
            speed = SE::SPEED;
        } else if dist < SE::PREFERRED_RANGE - 3.0 {
            speed = -SE::SPEED * 0.7;
        }
    }
    let mut desired = flat * speed;
    if e.detour_time > 0.0 && speed > 0.0 {
        desired = e.detour_dir * SE::SPEED;
    }
    e.separate(&mut desired, ctx.others, 2.4, 2.0, true);
    desired.y = 0.0;
    e.vel = e.vel.lerp(desired, 1.0 - (-SE::ACCEL * dt).exp());
    e.vel.y = 0.0;
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, SE::RADIUS, true);
    const LIM: f32 = 18.8;
    e.pos.x = e.pos.x.clamp(-LIM, LIM);
    e.pos.z = e.pos.z.clamp(-LIM, LIM);
    e.pos.y = SE::HEIGHT;
    e.check_stuck(dt, speed.max(0.0), flat, 0.0, ctx.rng);

    // O corpo gira devagar na direção da mira (é o que deixa flanquear).
    let mut a = s.aim;
    a.y = 0.0;
    if a.length_squared() > 1e-6 {
        e.face_yaw(a, dt, SE::TURN_RATE);
    }

    // Passo pesado: patas em pares diagonais.
    let moving = e.vel.x.hypot(e.vel.z);
    s.gait += dt * moving * 2.4;
    for (i, &leg) in s.legs.iter().enumerate() {
        let ph = s.gait + if i == 0 || i == 3 { 0.0 } else { PI };
        e.nodes[leg].tf.rotation = rx(ph.sin() * 0.35 * moving.min(1.0));
    }
    e.nodes[1].tf.translation = Vec3::Y * (s.gait.sin().abs() * 0.05);
    e.nodes[1].tf.rotation = ry(e.yaw_shown);

    // Núcleo pulsa; pisca branco ao levar dano.
    let pulse = 1.6 + (e.time * 5.0).sin() * 0.6;
    let sh = e.shielded;
    e.em(s.core_m, if sh { palette::TURQUESA } else { palette::MAGENTA }, pulse + if e.state == State::Windup { 1.5 } else { 0.0 });
    let f = e.flash();
    e.em_rgb(s.hull, f * 1.2);
    if sh {
        e.em(s.armor, palette::TURQUESA, 0.4);
    } else {
        e.em_rgb(s.armor, 0.0);
    }

    // Feixe: fino e piscando no aviso, grosso no ataque. Larguras em degraus (12 fps).
    if e.state == State::Windup || e.state == State::Attack {
        let from = e.pos + ry(e.yaw_shown) * EMITTER;
        let len = ctx.cast_ray(from, s.aim, 40.0);
        let step = (e.time * 12.0).floor() as i32;
        let n = &mut e.nodes[s.beam];
        n.vis = true;
        n.tf.translation = from - e.pos;
        n.tf.rotation = Quat::from_rotation_arc(Vec3::NEG_Z, s.aim);
        let (w, col) = if e.state == State::Windup {
            (0.04, if step % 2 != 0 { palette::MAGENTA } else { palette::CREME })
        } else {
            (if step % 2 != 0 { 0.26 } else { 0.2 }, if step % 3 == 0 { palette::CREME } else { palette::MAGENTA })
        };
        n.tf.scale = Vec3::new(w, w, len);
        e.color(s.beam_m, col);
    } else {
        e.nodes[s.beam].vis = false;
    }
    let c = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, c);
}

// ---------------------------------------------------------------------------
// Guardião

fn guardian_build(b: &mut Build) -> Brain {
    let core_g = b.geo("guardian.core", || meshes::icosahedron(0.32, 0));
    let shell_g = b.geo("guardian.shell", || meshes::octahedron(0.5));
    let ring_g = b.geo("guardian.ring", || meshes::torus(0.85, 0.05, 4, 16));
    let fin_g = b.geo("guardian.fin", || meshes::boxy(0.12, 0.7, 0.3).translated_by(v3(0.0, -0.35, 0.0)));
    let link_g = b.geo("guardian.link", || meshes::boxy(1.0, 1.0, 1.0).translated_by(v3(0.0, 0.0, -0.5)));
    let hull = b.mat(MK::Toon, palette::AMEIXA, None);
    let core_m = b.mat(MK::Toon, palette::NOITE, Some((palette::TURQUESA, 2.2)));
    let link_m = b.mat(MK::Basic, palette::TURQUESA, None);
    b.part(1, shell_g, hull, Transform::from_scale(v3(1.0, 0.6, 1.0)));
    b.part(1, core_g, core_m, at(0.0, 0.25, 0.0));
    let ring = b.part(1, ring_g, core_m, Transform::from_rotation(rx(FRAC_PI_2)));
    let fins = b.group(1, Transform::default());
    for i in 0..3 {
        let a = i as f32 / 3.0 * TAU;
        b.part(fins, fin_g.clone(), hull, at(a.cos() * 0.35, -0.1, a.sin() * 0.35).with_rotation(ry(-a) * rz(0.35)));
    }
    b.hit(false, Vec3::ZERO, Shape::Sphere(GU::RADIUS + 0.1), 1.0);
    // Fios do escudo: um por aliado protegido.
    let links = (0..GU::MAX_LINKS)
        .map(|_| {
            let l = b.part(0, link_g.clone(), link_m, Transform::default());
            b.nodes[l].vis = false;
            b.nodes[l].sent_vis = true;
            l
        })
        .collect();
    b.bar(1.1, 1.0);
    Brain::Guardian(GuardianB { ring, fins, hull, core_m, links, protected: vec![] })
}

fn guardian_tick(e: &mut Enemy, g: &mut GuardianB, dt: f32, ctx: &mut Ctx) {
    let eye = ctx.eye;
    let mut away = e.pos - eye;
    away.y = 0.0;
    let dist = away.length();
    away /= dist.max(1e-4);

    // Ponto ideal: atrás do centro do grupo (do lado oposto ao jogador).
    let mut goal = Vec3::ZERO;
    let mut n = 0;
    for o in ctx.others {
        if o.id == e.id || !o.alive || o.kind == EnemyKind::Guardian {
            continue;
        }
        goal += o.pos;
        n += 1;
    }
    if n > 0 {
        goal /= n as f32;
        let mut back = goal - eye;
        back.y = 0.0;
        goal += back.normalize_or_zero() * 3.0;
    } else {
        goal = e.pos + away * 4.0;
    }
    goal.y = GU::HOVER + (e.time * 1.3).sin() * 0.4;

    let fleeing = dist < GU::KEEP_AWAY * 0.6;
    if fleeing != (e.state == State::Flee) {
        e.set_state(if fleeing { State::Flee } else { State::Chase });
    }

    let mut desired = goal - e.pos;
    let d = desired.length();
    let speed = GU::SPEED * if fleeing { 1.3 } else { 1.0 };
    desired *= speed.min(d * 1.5) / d.max(1e-4);
    // Perto demais do jogador: soma uma fuga direta.
    if dist < GU::KEEP_AWAY {
        let (ax, az) = (e.pos.x - eye.x, e.pos.z - eye.z);
        let l = ax.hypot(az).max(1e-4);
        let k = (GU::KEEP_AWAY - dist) / GU::KEEP_AWAY * speed * 1.5;
        desired.x += ax / l * k;
        desired.z += az / l * k;
    }
    if e.detour_time > 0.0 {
        desired = e.detour_dir * speed;
    }
    e.separate(&mut desired, ctx.others, 2.0, 2.0, false);
    e.vel = e.vel.lerp(desired, 1.0 - (-GU::ACCEL * dt).exp());
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, GU::RADIUS, false);
    const LIM: f32 = 18.5;
    e.pos.x = e.pos.x.clamp(-LIM, LIM);
    e.pos.z = e.pos.z.clamp(-LIM, LIM);
    e.pos.y = e.pos.y.clamp(1.5, 6.0);
    e.check_stuck(dt, desired.length(), desired.normalize_or_zero(), 0.5, ctx.rng);

    // Giros em degraus de 1/12 s.
    let t = (e.time * 12.0).floor() / 12.0;
    e.nodes[g.ring].tf.rotation = rx(FRAC_PI_2 + (t * 1.1).sin() * 0.25) * rz(t * 1.6);
    e.nodes[g.fins].tf.rotation = ry(-t * 0.8);
    e.nodes[1].tf.translation = Vec3::Y * ((t * 2.0).sin() * 0.08);

    let f = e.flash();
    e.em_rgb(g.hull, f * 1.2);
    e.em(g.core_m, palette::TURQUESA, 1.8 + (t * 4.0).sin() * 0.5);

    // Fios até os protegidos; piscam junto com o anel.
    let blink = ((e.time * 6.0).floor() as i32) % 4 != 0;
    let from = Vec3::Y * 0.25;
    for (i, &l) in g.links.iter().enumerate() {
        let node = &mut e.nodes[l];
        match g.protected.get(i) {
            Some(p) if blink => {
                let to = *p - e.pos;
                let v = to - from;
                let len = v.length();
                node.vis = len > 1e-3;
                node.tf.translation = from;
                node.tf.rotation = Quat::from_rotation_arc(Vec3::NEG_Z, v / len.max(1e-4));
                node.tf.scale = Vec3::new(0.04, 0.04, len);
            }
            _ => node.vis = false,
        }
    }
    let c = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, c);
}

// ---------------------------------------------------------------------------
// Espectro

fn specter_build(b: &mut Build, rng: &mut Rng) -> Brain {
    let body_g = b.geo("specter.body", || meshes::octahedron(0.4));
    let band_g = b.geo("specter.band", || meshes::boxy(0.5, 0.08, 0.08));
    let hood_g = b.geo("specter.hood", || meshes::cone(0.32, 0.5, 4));
    let tail_g = b.geo("specter.tail", || meshes::boxy(0.08, 0.6, 0.04).translated_by(v3(0.0, -0.3, 0.0)));
    let mark_g = b.geo("specter.mark", || meshes::ring(0.5, 0.75, 8).rotated_by(rx(-FRAC_PI_2)));
    let hull = b.mat(MK::Toon, palette::BERINJELA, None);
    let glow = b.mat(MK::Toon, palette::NOITE, Some((palette::PESSEGO, 2.2)));
    let mark_m = b.mat(MK::Basic, palette::PESSEGO, None);
    b.part(1, body_g, hull, Transform::from_scale(v3(0.8, 1.5, 0.6)));
    b.part(1, hood_g, hull, at(0.0, 0.6, 0.0).with_rotation(ry(FRAC_PI_4)));
    b.part(1, band_g, glow, at(0.0, 0.5, -0.2));
    // Fitas que balançam embaixo do corpo (o "manto").
    let mut tails = [0; 4];
    for (i, t) in tails.iter_mut().enumerate() {
        let m = if i % 2 == 1 { glow } else { hull };
        *t = b.part(1, tail_g.clone(), m, at((i as f32 - 1.5) * 0.14, -0.45, 0.05));
    }
    // O anel de aviso fica no mundo (não acompanha o corpo).
    let marker = b.world_part(mark_g, mark_m, Transform::default(), false);
    b.hit(false, Vec3::ZERO, Shape::Box(v3(0.35, 0.65, 0.35)), 1.0);
    b.bar(1.2, 0.7);
    Brain::Specter(SpecterB {
        blink_timer: SP::BLINK_EVERY[0] + rng.next() * (SP::BLINK_EVERY[1] - SP::BLINK_EVERY[0]),
        shots_left: 0,
        shot_timer: 0.0,
        target: Vec3::ZERO,
        tails,
        marker,
        hull,
        glow,
    })
}

fn specter_hide(e: &mut Enemy, hidden: bool) {
    e.hidden = hidden;
    e.nodes[0].vis = !hidden;
}

/// Flutua a uma distância média do jogador, andando de lado.
fn specter_drift(e: &mut Enemy, dt: f32, ctx: &mut Ctx, mult: f32) {
    let mut to = ctx.eye - e.pos;
    to.y = 0.0;
    let dist = to.length();
    to /= dist.max(1e-4);
    let mut desired = Vec3::new(-to.z, 0.0, to.x) * (SP::SPEED * 0.6 * (e.time * 0.7).sin());
    desired += to * ((dist - SP::PREFERRED_RANGE) * 0.8);
    if e.detour_time > 0.0 {
        desired = e.detour_dir * SP::SPEED;
    }
    desired = desired.clamp_length_max(SP::SPEED * mult);
    e.separate(&mut desired, ctx.others, 1.5, 2.0, true);
    e.vel = e.vel.lerp(desired, 1.0 - (-4.0 * dt).exp());
    e.vel.y = 0.0;
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, SP::RADIUS, false);
    e.pos.y = SP::HOVER + (e.time * 2.0).sin() * 0.12;
    e.check_stuck(dt, desired.length(), desired.normalize_or_zero(), 0.0, ctx.rng);
}

/// Ponto atrás do jogador (ou dos lados, se atrás tiver parede).
fn specter_pick(e: &Enemy, s: &mut SpecterB, ctx: &Ctx) -> bool {
    let eye = ctx.eye;
    let mut fwd = ctx.cam_rot * Vec3::NEG_Z;
    fwd.y = 0.0;
    if fwd.length_squared() < 1e-6 {
        fwd = Vec3::NEG_Z;
    }
    fwd = fwd.normalize();
    for a in [PI, PI * 0.75, -PI * 0.75, FRAC_PI_2, -FRAC_PI_2] {
        let dir = ry(a) * fwd;
        let free = ctx.cast_ray(eye, dir, SP::BEHIND + 1.0);
        let d = SP::BEHIND.min(free - 1.0);
        if d < 2.0 {
            continue;
        }
        let mut t = eye + dir * d;
        t.y = SP::HOVER;
        let r = SP::RADIUS;
        let blocked = ctx.boxes.iter().any(|b| {
            t.x > b.min.x - r && t.x < b.max.x + r && t.y > b.min.y - r && t.y < b.max.y + r && t.z > b.min.z - r && t.z < b.max.z + r
        });
        if blocked {
            continue;
        }
        s.target = t;
        let _ = e;
        return true;
    }
    false
}

fn specter_tick(e: &mut Enemy, s: &mut SpecterB, dt: f32, ctx: &mut Ctx) {
    let eye = ctx.eye;
    match e.state {
        State::Windup => {
            // 0..fade: some no lugar. fade..fade+warn: escondido, anel pisca no destino.
            e.vel = Vec3::ZERO;
            if e.state_time >= SP::FADE {
                specter_hide(e, true);
            }
            if e.state_time >= SP::FADE + SP::WARN {
                e.pos = s.target;
                specter_hide(e, false);
                e.nodes[s.marker].vis = false;
                s.shots_left = SP::BURST;
                s.shot_timer = SP::AIM_DELAY;
                ctx.out.sparks.push((e.pos, palette::PESSEGO, 10));
                e.set_state(State::Attack);
            }
        }
        State::Attack => {
            e.vel = Vec3::ZERO;
            s.shot_timer -= dt;
            if s.shot_timer <= 0.0 && s.shots_left > 0 {
                s.shots_left -= 1;
                s.shot_timer = SP::BURST_GAP;
                let from = e.pos + ry(e.yaw_shown) * v3(0.0, 0.5, -0.3);
                let mut dir = (eye - from).normalize_or_zero();
                dir.x += (ctx.rand() - 0.5) * 0.04;
                dir.y += (ctx.rand() - 0.5) * 0.04;
                ctx.out.projectiles.push((from, dir.normalize_or_zero(), SP::PROJECTILE_DAMAGE));
            }
            if s.shots_left == 0 && s.shot_timer <= 0.0 {
                e.set_state(State::Recover);
            }
        }
        State::Recover => {
            specter_drift(e, dt, ctx, 0.5);
            if e.state_time >= SP::RECOVER {
                s.blink_timer = ctx.range(SP::BLINK_EVERY);
                e.set_state(State::Chase);
            }
        }
        _ => {
            if e.state != State::Chase {
                e.set_state(State::Chase);
            }
            specter_drift(e, dt, ctx, 1.0);
            s.blink_timer -= dt;
            if s.blink_timer <= 0.0 && specter_pick(e, s, ctx) {
                let t = s.target;
                e.nodes[s.marker].tf.translation = Vec3::new(t.x, 0.03, t.z);
                e.set_state(State::Windup);
            } else if s.blink_timer <= 0.0 {
                s.blink_timer = 0.5;
            }
        }
    }

    // Animar.
    let step = (e.time * 12.0).floor() as i32;
    let mut look = eye - e.pos;
    look.y = 0.0;
    e.face_yaw(look, dt, if e.state == State::Attack { 20.0 } else { 6.0 });
    e.nodes[1].tf.rotation = ry(e.yaw_shown);
    let vl = e.vel.length();
    for (i, &t) in s.tails.iter().enumerate() {
        e.nodes[t].tf.rotation = rx((step as f32 / 12.0 * 6.0 + i as f32).sin() * 0.35 + (vl * 0.12).min(0.6));
    }
    if e.state == State::Windup {
        // Sumindo em degraus: o corpo afina e pisca.
        let p = (e.state_time / SP::FADE).min(1.0);
        e.nodes[1].tf.scale = Vec3::new((1.0 - (p * 4.0).floor() / 4.0).max(0.1), 1.0 + p * 0.3, 1.0);
        e.em(s.glow, if step % 2 != 0 { palette::CREME } else { palette::PESSEGO }, 2.2);
        if e.state_time >= SP::FADE {
            let w = (e.state_time - SP::FADE) / SP::WARN;
            let m = &mut e.nodes[s.marker];
            m.vis = step % 2 == 0;
            m.tf.scale = Vec3::splat(1.4 - w * 0.6);
        }
    } else {
        e.nodes[1].tf.scale = Vec3::ONE;
        let sh = e.shielded;
        e.em(s.glow, if sh { palette::TURQUESA } else { palette::PESSEGO }, if e.state == State::Attack { 3.0 } else { 2.2 });
    }
    let f = e.flash();
    e.em_rgb(s.hull, f * 1.2);
    let c = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, c);
}

// ---------------------------------------------------------------------------
// Prisma

fn prism_build(b: &mut Build, rng: &mut Rng) -> Brain {
    let half_g = b.geo("prism.half", || meshes::cone(0.55, 0.7, 4).translated_by(v3(0.0, 0.35, 0.0)));
    let core_g = b.geo("prism.core", || meshes::icosahedron(0.26, 0));
    let shard_g = b.geo("prism.shard", || meshes::octahedron(0.1));
    let shell = b.mat(MK::Toon, palette::ROSA, Some((palette::LAVANDA, 0.25)));
    let core_m = b.mat(MK::Toon, palette::NOITE, Some((palette::ROSA, 2.4)));
    let top = b.part(1, half_g.clone(), shell, Transform::default());
    let bottom = b.part(1, half_g, shell, Transform::from_rotation(rx(PI)));
    b.part(1, core_g, core_m, Transform::default());
    let shards = b.group(1, Transform::default());
    for i in 0..4 {
        let a = i as f32 / 4.0 * TAU;
        b.part(shards, shard_g.clone(), shell, at(a.cos() * 0.9, 0.0, a.sin() * 0.9));
    }
    b.hit(false, Vec3::ZERO, Shape::Sphere(PR::RADIUS + 0.05), 1.0);
    b.bar(1.1, 0.8);
    Brain::Prism(PrismB {
        closed_for: PR::CLOSED_TIME[0] + rng.next() * (PR::CLOSED_TIME[1] - PR::CLOSED_TIME[0]),
        shots_left: 0,
        shot_timer: 0.0,
        open: 0.0,
        top,
        bottom,
        shards,
        shell,
        core_m,
    })
}

fn prism_tick(e: &mut Enemy, p: &mut PrismB, dt: f32, ctx: &mut Ctx) {
    match e.state {
        State::Windup => {
            if e.state_time >= PR::OPENING {
                p.shots_left = PR::SHOTS;
                p.shot_timer = 0.2;
                e.set_state(State::Attack);
            }
        }
        State::Attack => {
            p.shot_timer -= dt;
            if p.shot_timer <= 0.0 && p.shots_left > 0 {
                p.shots_left -= 1;
                p.shot_timer = (PR::OPEN_TIME - 0.3) / PR::SHOTS as f32;
                let dir = (ctx.eye - e.pos).normalize_or_zero();
                ctx.out.projectiles.push((e.pos + dir * 0.5, dir, PR::PROJECTILE_DAMAGE));
            }
            if e.state_time >= PR::OPEN_TIME {
                e.set_state(State::Recover);
            }
        }
        State::Recover => {
            if e.state_time >= PR::CLOSING {
                p.closed_for = ctx.range(PR::CLOSED_TIME);
                e.set_state(State::Chase);
            }
        }
        _ => {
            if e.state != State::Chase {
                e.set_state(State::Chase);
            }
            p.closed_for -= dt;
            if p.closed_for <= 0.0 && e.can_see {
                e.set_state(State::Windup);
            }
        }
    }

    // Abertura em degraus: 0 → 1 no aviso, 1 → 0 ao fechar.
    p.open = match e.state {
        State::Windup => (e.state_time / PR::OPENING * 4.0).floor() / 4.0,
        State::Attack => 1.0,
        State::Recover => 1.0 - (e.state_time / PR::CLOSING * 3.0).floor() / 3.0,
        _ => 0.0,
    };

    // Flutua devagar mantendo distância; parado enquanto aberto.
    let mut to = ctx.eye - e.pos;
    to.y = 0.0;
    let dist = to.length();
    to /= dist.max(1e-4);
    let mut desired = to * ((dist - PR::PREFERRED_RANGE) * 0.5);
    desired = desired.clamp_length_max(if e.state == State::Chase { PR::SPEED } else { 0.0 });
    if e.detour_time > 0.0 && e.state == State::Chase {
        desired = e.detour_dir * PR::SPEED;
    }
    e.separate(&mut desired, ctx.others, 2.0, 1.5, true);
    e.vel = e.vel.lerp(desired, 1.0 - (-3.0 * dt).exp());
    e.vel.y = 0.0;
    e.pos += e.vel * dt;
    e.resolve_collisions(ctx.boxes, PR::RADIUS, false);
    e.pos.y = PR::HOVER + (e.time * 1.4).sin() * 0.15;
    e.check_stuck(dt, desired.length(), desired.normalize_or_zero(), 0.0, ctx.rng);

    // Animar.
    let t = (e.time * 12.0).floor() / 12.0;
    e.nodes[1].tf.rotation = ry(t * if p.open > 0.0 { 0.3 } else { 0.9 });
    e.nodes[p.shards].tf.rotation = ry(-t * 1.6);
    e.nodes[p.shards].tf.scale = Vec3::splat(1.0 + p.open * 0.4);
    e.nodes[p.top].tf.translation = Vec3::Y * (p.open * 0.45);
    e.nodes[p.bottom].tf.translation = Vec3::Y * (-p.open * 0.45);

    let f = e.flash();
    if f > 0.0 {
        // Fechado: pisca creme (tiro devolvido); aberto: branco (dano).
        if p.open < 0.5 {
            e.em(p.shell, palette::CREME, 1.2 * f);
        } else {
            e.em_rgb(p.shell, 1.2 * f);
        }
    } else if e.shielded {
        e.em(p.shell, palette::TURQUESA, 0.6);
    } else {
        e.em(p.shell, palette::LAVANDA, 0.25);
    }
    let warn = e.state == State::Windup && ((e.time * 12.0).floor() as i32) % 2 == 0;
    e.em(p.core_m, if warn { palette::CREME } else { palette::ROSA }, 2.0 + p.open * 1.5);
    let c = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, c);
}

// ---------------------------------------------------------------------------
// Colmeia

fn hive_build(b: &mut Build) -> Brain {
    let ring_g = b.geo("hive.ring", || meshes::cylinder(1.0, 1.0, 0.42, 6));
    let core_g = b.geo("hive.core", || meshes::icosahedron(0.42, 0));
    let stalk_g = b.geo("hive.stalk", || meshes::cylinder(0.14, 0.22, 1.0, 6).translated_by(v3(0.0, 0.5, 0.0)));
    let shell = b.mat(MK::Toon, palette::CORAL, None);
    let core_m = b.mat(MK::Toon, palette::NOITE, Some((palette::MAGENTA, 2.0)));
    b.part(1, stalk_g, shell, Transform::from_scale(v3(1.0, 0.4, 1.0)));
    // Favos: anéis hexagonais que afinam para cima, girados alternadamente.
    let mut rings = vec![];
    for (i, r) in [0.6, 0.85, 0.9, 0.8, 0.6].into_iter().enumerate() {
        let odd = i % 2 == 1;
        let tf = at(0.0, 0.55 + i as f32 * 0.36, 0.0)
            .with_scale(v3(r, if odd { 0.35 } else { 1.0 }, r))
            .with_rotation(ry(if odd { PI / 6.0 } else { 0.0 }));
        rings.push(b.part(1, ring_g.clone(), if odd { core_m } else { shell }, tf));
    }
    b.part(1, core_g, core_m, at(0.0, 2.45, 0.0));
    b.hit(false, v3(0.0, 1.25, 0.0), Shape::Box(v3(0.85, 1.0, 0.85)), 1.0);
    b.hit(false, v3(0.0, 2.45, 0.0), Shape::Sphere(0.5), 2.0);
    b.bar(3.2, 1.6);
    if let Some(bar) = &mut b.bar {
        bar.shown = true;
    }
    Brain::Hive(HiveB { charge: 0.0, rings, shell, core_m })
}

fn hive_tick(e: &mut Enemy, h: &mut HiveB, dt: f32, ctx: &mut Ctx) {
    // Respira; pulsa mais rápido quando vai soltar vespas.
    let rate = 2.0 + h.charge * 8.0;
    let s = 1.0 + (e.time * rate).sin() * 0.04 * (0.5 + h.charge);
    e.nodes[1].tf.scale = v3(1.0, s, 1.0);
    for (i, &r) in h.rings.iter().enumerate() {
        let spin = dt * if i % 2 == 1 { 0.6 } else { -0.3 };
        e.nodes[r].tf.rotation *= ry(spin);
    }
    let f = e.flash();
    e.em_rgb(h.shell, f * 1.2);
    let blink = h.charge > 0.8 && ((e.time * 10.0).floor() as i32) % 2 == 1;
    e.em(h.core_m, if blink { palette::CREME } else { palette::MAGENTA }, 1.6 + h.charge * 1.5);
    let c = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, c);
}

// ---------------------------------------------------------------------------
// Coração (chefe)

fn heart_build(b: &mut Build) -> Brain {
    let core_g = b.geo("heart.core", || meshes::icosahedron(1.1, 0));
    let plate_g = b.geo("heart.plate", || meshes::boxy(1.5, 1.5, 0.35));
    let shell = b.mat(MK::Toon, palette::AMEIXA, None);
    let core_m = b.mat(MK::Toon, palette::NOITE, Some((palette::MAGENTA, 2.0)));
    let core = b.part(1, core_g, core_m, Transform::default());
    let mut plates = vec![];
    for d in [Vec3::X, Vec3::NEG_X, Vec3::Y, Vec3::NEG_Y, Vec3::Z, Vec3::NEG_Z] {
        // A placa olha para fora (a face larga perpendicular à direção).
        let rot = Quat::from_rotation_arc(Vec3::Z, d);
        let n = b.part(1, plate_g.clone(), shell, Transform::from_translation(d * 1.45).with_rotation(rot));
        plates.push((n, d));
    }
    b.hit(false, Vec3::ZERO, Shape::Sphere(1.2), cc::heart::CORE_ZONE);
    b.hit(false, Vec3::ZERO, Shape::Sphere(1.95), cc::heart::SHELL_ZONE);
    b.bar(2.8, 3.0);
    if let Some(bar) = &mut b.bar {
        bar.shown = true;
    }
    Brain::Heart(HeartB {
        open: 0.0,
        cycle: 0.0,
        ring_timer: 2.0,
        burst_timer: 3.0,
        burst_left: 0,
        burst_gap: 0.0,
        spin: 0.0,
        plates,
        core,
        shell,
        core_m,
    })
}

fn heart_tick(e: &mut Enemy, h: &mut HeartB, dt: f32, ctx: &mut Ctx) {
    use cc::heart as HE;
    let frac = e.hp / e.max_hp;
    let ph = if frac > 2.0 / 3.0 { 1 } else if frac > 1.0 / 3.0 { 2 } else { 3 };
    h.cycle += dt;
    let period = HE::CLOSED_TIME + HE::OPEN_TIME;
    if h.cycle >= period {
        h.cycle -= period;
    }
    let want_open = h.cycle >= HE::CLOSED_TIME;
    h.open = (h.open + (if want_open { dt } else { -dt }) * 3.0).clamp(0.0, 1.0);
    // Casca aberta: a esfera de blindagem some e o núcleo fica exposto.
    e.hitboxes[1].shape = Shape::Sphere(if h.open > 0.5 { 0.01 } else { 1.95 });

    e.pos.y = HE::HOVER + ((e.time * 1.2).sin() * 3.0).round() * 0.08;
    h.spin += dt * (0.4 + ph as f32 * 0.25);
    e.nodes[1].tf.rotation = ry(h.spin);

    if !want_open {
        h.ring_timer -= dt;
        if h.ring_timer <= 0.0 {
            h.ring_timer = HE::RING_EVERY[ph - 1];
            // Anel horizontal, inclinado para chegar na altura do peito do jogador.
            let n = HE::RING_COUNT[ph - 1];
            let dx = ctx.eye.x - e.pos.x;
            let dz = ctx.eye.z - e.pos.z;
            let dist = dx.hypot(dz).max(4.0);
            let dy = (ctx.eye.y - 0.6 - e.pos.y) / dist;
            for i in 0..n {
                let a = h.spin + i as f32 / n as f32 * TAU;
                let dir = v3(a.cos(), dy, a.sin()).normalize();
                ctx.out.projectiles.push((e.pos + dir * 2.1, dir, HE::PROJECTILE_DAMAGE));
            }
        }
    }
    if ph >= 2 {
        h.burst_timer -= dt;
        if h.burst_timer <= 0.0 && h.burst_left == 0 {
            h.burst_timer = HE::BURST_EVERY * if ph == 3 { 0.7 } else { 1.0 };
            h.burst_left = HE::BURST;
            h.burst_gap = 0.0;
        }
        if h.burst_left > 0 {
            h.burst_gap -= dt;
            if h.burst_gap <= 0.0 {
                h.burst_gap = 0.18;
                h.burst_left -= 1;
                let target = ctx.eye - Vec3::Y * 0.5;
                let dir = (target - e.pos).normalize_or_zero();
                ctx.out.projectiles.push((e.pos + dir * 2.0, dir, HE::PROJECTILE_DAMAGE));
            }
        }
    }

    // Placas se afastam do núcleo quando abre (em degraus de 1/4).
    let o = (h.open * 4.0).round() / 4.0;
    for &(n, d) in &h.plates {
        e.nodes[n].tf.translation = d * (1.45 + o * 1.1);
    }
    let f = e.flash();
    e.em_rgb(h.shell, f * 1.2);
    let exposed = h.open > 0.5;
    let c = if exposed { if ((e.time * 6.0).floor() as i32) % 2 == 1 { palette::CREME } else { palette::CORAL } } else { palette::MAGENTA };
    e.em(h.core_m, c, if exposed { 2.6 } else { 1.6 });
    e.nodes[h.core].tf.scale = Vec3::splat(if exposed { 1.1 } else { 1.0 });
    let c = e.bar_color();
    e.update_bar(ctx.cam_rot, e.hp / e.max_hp, c);
}

// ---------------------------------------------------------------------------
// Projéteis inimigos

/// Poça do Faxineiro (vem de um conjunto fixo, como os projéteis).
struct Puddle {
    e: Entity,
    active: bool,
    pos: Vec3,
    age: f32,
    dirty: bool,
}

/// Tempo para a poça se espalhar e para secar no fim (s).
const PUDDLE_GROW: f32 = 0.25;
const PUDDLE_DRY: f32 = 1.0;
const MAX_PUDDLES: usize = 48;

impl Puddle {
    fn size(&self) -> f32 {
        (self.age / PUDDLE_GROW).min(1.0) * ((SW::PUDDLE_LIFE - self.age) / PUDDLE_DRY).min(1.0)
    }
}

struct Proj {
    e: Entity,
    active: bool,
    damage: f32,
    pos: Vec3,
    vel: Vec3,
    origin: Vec3,
    life: f32,
    dirty: bool,
}

// ---------------------------------------------------------------------------
// Conjunto

#[derive(Resource)]
pub struct Enemies {
    pub list: Vec<Enemy>,
    next_id: u64,
    next_swarm: u32,
    swarms: HashMap<u32, Swarm>,
    projs: Vec<Proj>,
    puddles: Vec<Puddle>,
    pub rng: Rng,
    assets: EnemyAssets,
    out: Out,
}

/// Cria o conjunto (vazio) e os projéteis guardados.
pub fn setup_enemies(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    mats: &mut Assets<WorldMaterial>,
    fx: &mut Assets<EffectMaterial>,
    light: &SceneLighting,
) {
    // Projéteis: núcleo creme + halo magenta + cauda laranja (aditivos).
    let core_g = meshes.add(meshes::icosahedron(0.09, 1));
    let glow_g = meshes.add(meshes::icosahedron(0.17, 1));
    let tail_g = meshes.add(meshes::cone(0.1, 0.6, 8).rotated_by(rx(-FRAC_PI_2)).translated_by(v3(0.0, 0.0, 0.3)));
    let core_m = mats.add(materials::make(light, MK::Basic, role::LIGHT, None, None));
    let glow_m = fx.add(EffectMaterial::new(role::DANGER, 0.8));
    let tail_m = fx.add(EffectMaterial::new(role::WARNING, 0.45));
    let projs = (0..cc::MAX_PROJECTILES)
        .map(|_| {
            let e = commands.spawn((Transform::default(), Visibility::Hidden)).id();
            let a = commands.spawn((Mesh3d(core_g.clone()), MeshMaterial3d(core_m.clone()), Transform::default())).id();
            let b = commands.spawn((Mesh3d(glow_g.clone()), MeshMaterial3d(glow_m.clone()), Transform::default())).id();
            let c = commands.spawn((Mesh3d(tail_g.clone()), MeshMaterial3d(tail_m.clone()), Transform::default())).id();
            commands.entity(e).add_children(&[a, b, c]);
            Proj { e, active: false, damage: 0.0, pos: Vec3::ZERO, vel: Vec3::ZERO, origin: Vec3::ZERO, life: 0.0, dirty: false }
        })
        .collect();
    let puddle_g = meshes.add(meshes::circle(1.0, 10).rotated_by(rx(-FRAC_PI_2)));
    let puddle_m = mats.add(materials::make(light, MK::Basic, palette::TURQUESA, None, None));
    let puddles = (0..MAX_PUDDLES)
        .map(|_| {
            let e = commands.spawn((Mesh3d(puddle_g.clone()), MeshMaterial3d(puddle_m.clone()), Transform::default(), Visibility::Hidden)).id();
            Puddle { e, active: false, pos: Vec3::ZERO, age: 0.0, dirty: false }
        })
        .collect();
    let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u32).unwrap_or(7);
    commands.insert_resource(Enemies {
        list: vec![],
        next_id: 1,
        next_swarm: 1,
        swarms: HashMap::new(),
        projs,
        puddles,
        rng: Rng::new(seed),
        assets: EnemyAssets { meshes: HashMap::new(), light: light.clone() },
        out: Out::default(),
    });
}

/// O que o combate precisa fazer depois dos tiros: abates e explosões.
pub struct Kill {
    pub pos: Vec3,
    pub scale: f32,
    pub colors: [u32; 3],
    pub by_player: bool,
}

impl Enemies {
    pub fn is_alive(&self, id: u64) -> bool {
        self.list.iter().any(|e| e.id == id && e.alive)
    }

    pub fn get(&self, id: u64) -> Option<&Enemy> {
        self.list.iter().find(|e| e.id == id)
    }

    pub fn get_mut(&mut self, id: u64) -> Option<&mut Enemy> {
        self.list.iter_mut().find(|e| e.id == id)
    }

    /// Luz da fase para os inimigos que nascerem daqui em diante.
    pub fn set_light(&mut self, light: &SceneLighting) {
        self.assets.light = light.clone();
    }

    /// Quanto falta para a colmeia soltar o próximo bando (0..1, o miolo pulsa).
    pub fn set_hive_charge(&mut self, id: u64, charge: f32) {
        if let Some(e) = self.get_mut(id)
            && let Brain::Hive(h) = &mut e.brain
        {
            h.charge = charge;
        }
    }

    #[allow(dead_code)]
    pub fn debug_dump(&self) {
        for e in &self.list {
            let n0 = &e.nodes[0];
            let n1 = &e.nodes[1];
            let hidden = e.nodes.iter().filter(|n| !n.vis).count();
            eprintln!("{:?} root {:?} s{:?} body {:?} s{:?} r{:?} hiddenNodes {}/{} hidden {}", e.kind, n0.tf.translation, n0.tf.scale, n1.tf.translation, n1.tf.scale, n1.tf.rotation, hidden, e.nodes.len(), e.hidden);
        }
    }

    #[allow(dead_code)]
    pub fn alive_count(&self) -> usize {
        self.list.iter().filter(|e| e.alive).count()
    }

    /// Cria um grupo de inimigos de um tipo. Vespas nascem em bando; os outros
    /// tipos com `count` > 1 viram unidades soltas. Os de chão nascem no piso.
    pub fn spawn_group(
        &mut self,
        commands: &mut Commands,
        meshes: &mut Assets<Mesh>,
        mats: &mut Assets<WorldMaterial>,
        kind: EnemyKind,
        at_pos: Vec3,
        count: u32,
        hp_mult: f32,
    ) -> Vec<u64> {
        let swarm = if kind == EnemyKind::Wasp {
            let id = self.next_swarm;
            self.next_swarm += 1;
            self.swarms.insert(id, Swarm { angle: self.rng.next() * TAU, order: vec![], diving: 0 });
            Some(id)
        } else {
            None
        };
        let mut ids = vec![];
        for _ in 0..count {
            let mut p = at_pos;
            if count > 1 {
                p += Vec3::new((self.rng.next() - 0.5) * 2.0, (self.rng.next() - 0.5) * 0.8, (self.rng.next() - 0.5) * 2.0);
            }
            let (max_hp, death_scale, debris) = match kind {
                EnemyKind::Drone => (DR::MAX_HP, 1.0, [palette::VINHO, role::DEEP, role::WARNING]),
                EnemyKind::Crawler => (CR::MAX_HP, 0.6, [palette::VINHO, palette::NOITE, palette::CORAL]),
                EnemyKind::Sweeper => (SW::MAX_HP, 0.7, [palette::CREME, palette::TURQUESA, palette::NOITE]),
                EnemyKind::Wasp => (WA::MAX_HP, 0.35, [palette::VIOLETA, palette::LAVANDA, palette::NOITE]),
                EnemyKind::Sentinel => (SE::MAX_HP, 1.8, [palette::BERINJELA, palette::LILAS, palette::MAGENTA]),
                EnemyKind::Guardian => (GU::MAX_HP, 1.2, [palette::TURQUESA, palette::NOITE, palette::CREME]),
                EnemyKind::Specter => (SP::MAX_HP, 0.7, [palette::PESSEGO, palette::NOITE, palette::CREME]),
                EnemyKind::Prism => (PR::MAX_HP, 1.1, [palette::ROSA, palette::LAVANDA, palette::CREME]),
                EnemyKind::Hive => (cc::hive::MAX_HP, 2.2, [palette::CORAL, palette::MAGENTA, palette::CREME]),
                EnemyKind::Heart => (cc::heart::MAX_HP, 3.2, [palette::CORAL, palette::MAGENTA, palette::CREME]),
                EnemyKind::Loader => (LO::MAX_HP, 2.6, [palette::LARANJA, palette::AMEIXA, palette::MAGENTA]),
            };
            match kind {
                EnemyKind::Crawler => p.y = CR::HEIGHT,
                EnemyKind::Sweeper => p.y = SW::HEIGHT,
                EnemyKind::Sentinel => p.y = SE::HEIGHT,
                EnemyKind::Guardian => p.y = p.y.max(GU::HOVER),
                EnemyKind::Specter => p.y = SP::HOVER,
                EnemyKind::Prism => p.y = p.y.max(PR::HOVER),
                EnemyKind::Hive => p.y = 0.0,
                EnemyKind::Heart => p.y = cc::heart::HOVER,
                EnemyKind::Loader => p.y = LO::HEIGHT,
                _ => {}
            }
            let root = commands.spawn((Transform::from_translation(p), Visibility::Inherited)).id();
            let mut b = Build {
                commands,
                meshes,
                mats,
                assets: &mut self.assets,
                nodes: vec![],
                emats: vec![],
                hitboxes: vec![],
                bar: None,
                detached: vec![],
            };
            b.push(root, Transform::from_translation(p), true);
            b.group(0, Transform::default());
            let rng = &mut self.rng;
            let brain = match kind {
                EnemyKind::Drone => drone_build(&mut b, rng),
                EnemyKind::Crawler => crawler_build(&mut b, rng),
                EnemyKind::Sweeper => sweeper_build(&mut b),
                EnemyKind::Wasp => wasp_build(&mut b, rng, swarm.unwrap_or(0)),
                EnemyKind::Sentinel => sentinel_build(&mut b),
                EnemyKind::Guardian => guardian_build(&mut b),
                EnemyKind::Specter => specter_build(&mut b, rng),
                EnemyKind::Prism => prism_build(&mut b, rng),
                EnemyKind::Hive => hive_build(&mut b),
                EnemyKind::Heart => heart_build(&mut b),
                EnemyKind::Loader => loader_build(&mut b),
            };
            let Build { nodes, emats, hitboxes, bar, detached, .. } = b;
            let id = self.next_id;
            self.next_id += 1;
            let hp = (max_hp * hp_mult).round();
            self.list.push(Enemy {
                id,
                kind,
                alive: true,
                hp,
                max_hp: hp,
                state: State::Chase,
                pos: p,
                vel: Vec3::ZERO,
                damage_taken_mult: 1.0,
                shielded: false,
                by_player: false,
                death_scale,
                debris,
                state_time: 0.0,
                time: 0.0,
                hit_flash: 0.0,
                can_see: false,
                sight_timer: self.rng.next() * 0.2,
                stuck_timer: 0.0,
                detour_time: 0.0,
                detour_dir: Vec3::ZERO,
                last_pos: p,
                yaw: 0.0,
                yaw_shown: 0.0,
                hidden: false,
                nodes,
                emats,
                hitboxes,
                bar,
                detached,
                brain,
            });
            ids.push(id);
        }
        ids
    }

    /// Raio contra todos os inimigos vivos, até `max`. Devolve (índice, distância, normal, zona),
    /// do mais perto ao mais longe.
    pub fn ray_hits(&self, o: Vec3, d: Vec3, max: f32) -> Vec<(usize, f32, Vec3, f32)> {
        let mut hits: Vec<(usize, f32, Vec3, f32)> = self
            .list
            .iter()
            .enumerate()
            .filter_map(|(i, e)| e.ray_hit(o, d, max).map(|(t, n, z)| (i, t, n, z)))
            .collect();
        hits.sort_by(|a, b| a.1.total_cmp(&b.1));
        hits
    }

    /// Alvos da assistência de mira: centro e raio de cada hitbox dos inimigos
    /// vivos e à mostra. Prisma fechado fica de fora (o tiro voltaria).
    pub fn aim_targets(&self) -> Vec<(Vec3, f32)> {
        let mut out = Vec::new();
        for e in &self.list {
            if !e.alive || e.hidden || e.reflects_shots() {
                continue;
            }
            let rot = ry(e.yaw_shown);
            let off = e.nodes[1].tf.translation;
            for h in &e.hitboxes {
                let c = if h.on_body { e.pos + rot * (off + h.center) } else { e.pos + h.center };
                let r = match h.shape {
                    Shape::Sphere(rad) => rad,
                    Shape::Box(half) => half.length() * 0.8,
                };
                out.push((c, r));
            }
        }
        out
    }

    pub fn fire_projectile(&mut self, from: Vec3, dir: Vec3, damage: f32) {
        let i = self.projs.iter().position(|p| !p.active).unwrap_or_else(|| {
            let mut best = 0;
            for (k, p) in self.projs.iter().enumerate() {
                if p.life < self.projs[best].life {
                    best = k;
                }
            }
            best
        });
        let p = &mut self.projs[i];
        p.active = true;
        p.life = 3.0;
        p.damage = damage;
        p.origin = from;
        p.pos = from;
        p.vel = dir * DR::PROJECTILE_SPEED;
        p.dirty = true;
    }

    /// Explosão de área (rastejador): fere o jogador com queda pela distância e
    /// os outros inimigos no raio (dano dobrado). Devolve o dano no jogador.
    pub fn explode(&mut self, center: Vec3, radius: f32, damage: f32, source: u64, eye: Vec3) -> f32 {
        let dp = dist_to_segment(center, eye - Vec3::Y * EYE_TO_CHEST, eye);
        let to_player = if dp < radius { (damage * (1.0 - dp / radius * 0.5)).round() } else { 0.0 };
        for i in 0..self.list.len() {
            let e = &self.list[i];
            if e.id == source || !e.alive {
                continue;
            }
            let d = e.pos.distance(center);
            if d < radius {
                let dmg = damage * 2.0 * (1.0 - d / radius * 0.5);
                let rng = &mut self.rng;
                self.list[i].take_damage(dmg, 1.0, true, rng);
            }
        }
        to_player
    }

    /// Tira os mortos do jogo. Devolve o que o combate precisa desenhar e contar.
    /// O rastejador que morre explode (pode matar outros): repete até acabar.
    pub fn collect_dead(&mut self, commands: &mut Commands) -> Vec<Kill> {
        let mut kills = vec![];
        let mut i = 0;
        while i < self.list.len() {
            if self.list[i].alive {
                i += 1;
                continue;
            }
            let mut e = self.list.remove(i);
            if let Brain::Crawler(c) = &mut e.brain {
                if !c.detonated {
                    c.detonated = true;
                    self.out.blasts.push((e.pos, CR::BLAST_RADIUS, CR::BLAST_DAMAGE, e.id));
                }
            }
            kills.push(Kill { pos: e.pos, scale: e.death_scale, colors: e.debris, by_player: e.by_player });
            commands.entity(e.nodes[0].e).despawn();
            for d in e.detached {
                commands.entity(d).despawn();
            }
        }
        kills
    }

    /// Explosões pedidas pelos inimigos (rastejadores) ainda não aplicadas.
    pub fn take_blasts(&mut self) -> Vec<(Vec3, f32, f32, u64)> {
        std::mem::take(&mut self.out.blasts)
    }

    /// Remove tudo (partida nova).
    pub fn clear(&mut self, commands: &mut Commands) {
        for e in self.list.drain(..) {
            commands.entity(e.nodes[0].e).despawn();
            for d in e.detached {
                commands.entity(d).despawn();
            }
        }
        self.swarms.clear();
        self.out = Out::default();
        for p in &mut self.puddles {
            p.active = false;
            p.dirty = true;
        }
        for p in &mut self.projs {
            p.active = false;
            p.dirty = true;
        }
    }

    /// Um quadro de IA. Devolve os pedidos (tiros, faíscas, dano no jogador).
    pub fn think(&mut self, dt: f32, eye: Vec3, cam_rot: Quat, boxes: &[Aabb]) -> Out {
        // Escudo do Guardião: aliados por perto recebem metade do dano.
        for e in &mut self.list {
            e.damage_taken_mult = 1.0;
            e.shielded = false;
        }
        let r2 = GU::SHIELD_RADIUS * GU::SHIELD_RADIUS;
        for g in 0..self.list.len() {
            if self.list[g].kind != EnemyKind::Guardian || !self.list[g].alive {
                continue;
            }
            let gp = self.list[g].pos;
            let mut protected = vec![];
            for o in 0..self.list.len() {
                let e = &mut self.list[o];
                if o == g || !e.alive || e.kind == EnemyKind::Guardian || e.pos.distance_squared(gp) > r2 {
                    continue;
                }
                e.damage_taken_mult = e.damage_taken_mult.min(GU::SHIELD_MULT);
                e.shielded = true;
                protected.push(e.pos);
            }
            protected.truncate(GU::MAX_LINKS);
            if let Brain::Guardian(b) = &mut self.list[g].brain {
                b.protected = protected;
            }
        }

        // Bandos: quem está vivo, quem está mergulhando, e o giro da órbita.
        for s in self.swarms.values_mut() {
            s.order.clear();
            s.diving = 0;
        }
        for e in &self.list {
            if let Brain::Wasp(w) = &e.brain
                && e.alive
                && let Some(s) = self.swarms.get_mut(&w.swarm)
            {
                s.order.push(e.id);
                if e.state == State::Windup || e.state == State::Attack {
                    s.diving += 1;
                }
            }
        }
        self.swarms.retain(|_, s| !s.order.is_empty());
        for s in self.swarms.values_mut() {
            s.angle += WA::ORBIT_SPIN * dt;
        }

        let others: Vec<Other> = self.list.iter().map(|e| Other { id: e.id, pos: e.pos, alive: e.alive, kind: e.kind }).collect();
        let mut out = std::mem::take(&mut self.out);
        {
            let mut ctx = Ctx { eye, cam_rot, boxes, others: &others, swarms: &mut self.swarms, rng: &mut self.rng, out: &mut out };
            for e in &mut self.list {
                if e.alive {
                    e.update(dt, &mut ctx);
                }
            }
        }
        // As explosões ficam guardadas para o combate aplicar; o resto volta agora.
        self.out.blasts = std::mem::take(&mut out.blasts);
        let projectiles = std::mem::take(&mut out.projectiles);
        for (from, dir, dmg) in &projectiles {
            self.fire_projectile(*from, *dir, *dmg);
        }
        out.projectiles = projectiles;
        for at_pos in std::mem::take(&mut out.puddles) {
            self.add_puddle(at_pos);
        }
        self.age_puddles(dt);
        out
    }

    /// Poça nova no chão abaixo de `at_pos`. Sem vaga, reaproveita a mais velha.
    fn add_puddle(&mut self, at_pos: Vec3) {
        let n_active = self.puddles.iter().filter(|p| p.active).count();
        let i = match self.puddles.iter().position(|p| !p.active) {
            Some(i) => i,
            None => (0..self.puddles.len()).max_by(|&a, &b| self.puddles[a].age.total_cmp(&self.puddles[b].age)).unwrap_or(0),
        };
        let p = &mut self.puddles[i];
        p.active = true;
        p.age = 0.0;
        p.pos = Vec3::new(at_pos.x, at_pos.y - SW::HEIGHT + 0.03 + n_active as f32 * 0.0004, at_pos.z);
        p.dirty = true;
    }

    fn age_puddles(&mut self, dt: f32) {
        for p in &mut self.puddles {
            if !p.active {
                continue;
            }
            p.age += dt;
            if p.age >= SW::PUDDLE_LIFE {
                p.active = false;
            }
            p.dirty = true;
        }
    }

    /// Multiplicador de velocidade do jogador com os pés em `feet` (1 = normal).
    pub fn slow_at(&self, feet: Vec3) -> f32 {
        for p in &self.puddles {
            if !p.active {
                continue;
            }
            let r = SW::PUDDLE_RADIUS * p.size();
            let (dx, dz) = (feet.x - p.pos.x, feet.z - p.pos.z);
            if (feet.y - p.pos.y).abs() < 0.4 && dx * dx + dz * dz < r * r {
                return SW::PUDDLE_SLOW;
            }
        }
        1.0
    }

    /// Move os projéteis. Devolve (dano no jogador e de onde veio) e os pontos
    /// onde bateram em parede ou no jogador, para as faíscas.
    pub fn update_projectiles(&mut self, dt: f32, eye: Vec3, boxes: &[Aabb]) -> (Vec<(f32, Vec3)>, Vec<(Vec3, Vec3, bool)>) {
        let chest = eye - Vec3::Y * EYE_TO_CHEST;
        let mut hits = vec![];
        let mut impacts = vec![];
        for p in &mut self.projs {
            if !p.active {
                continue;
            }
            p.dirty = true;
            p.life -= dt;
            if p.life <= 0.0 {
                p.active = false;
                continue;
            }
            // Sub-passos curtos para não atravessar paredes finas.
            let steps = ((p.vel.length() * dt) / 0.25).ceil().max(1.0) as u32;
            let h = dt / steps as f32;
            for _ in 0..steps {
                p.pos += p.vel * h;
                if dist_to_segment(p.pos, chest, eye) < cc::PLAYER_RADIUS {
                    hits.push((p.damage, p.origin));
                    impacts.push((p.pos, Vec3::ZERO, true));
                    p.active = false;
                    break;
                }
                if boxes.iter().any(|b| p.pos.cmpge(b.min).all() && p.pos.cmple(b.max).all()) || p.pos.y < 0.0 {
                    impacts.push((p.pos, -p.vel.normalize_or_zero(), false));
                    p.active = false;
                    break;
                }
            }
        }
        (hits, impacts)
    }
}

/// Copia o estado dos inimigos e projéteis para a cena.
pub fn sync_enemies(mut en: ResMut<Enemies>, mut q: Query<(&mut Transform, &mut Visibility)>, mut mats: ResMut<Assets<WorldMaterial>>) {
    let en = &mut *en;
    for e in &mut en.list {
        for n in &mut e.nodes {
            if n.tf != n.sent_tf || n.vis != n.sent_vis {
                if let Ok((mut tf, mut vis)) = q.get_mut(n.e) {
                    if n.tf != n.sent_tf {
                        *tf = n.tf;
                    }
                    if n.vis != n.sent_vis {
                        *vis = if n.vis { Visibility::Inherited } else { Visibility::Hidden };
                    }
                }
                n.sent_tf = n.tf;
                n.sent_vis = n.vis;
            }
        }
        for m in &mut e.emats {
            if m.emissive != m.sent_em || m.color != m.sent_color {
                if let Some(mut mm) = mats.get_mut(&m.h) {
                    mm.params.emissive = m.emissive.extend(0.0);
                    mm.params.color = m.color.extend(1.0);
                }
                m.sent_em = m.emissive;
                m.sent_color = m.color;
            }
        }
    }
    for p in &mut en.puddles {
        if !p.dirty {
            continue;
        }
        p.dirty = false;
        if let Ok((mut tf, mut vis)) = q.get_mut(p.e) {
            if p.active {
                *tf = Transform::from_translation(p.pos).with_scale(Vec3::splat((SW::PUDDLE_RADIUS * p.size()).max(0.001)));
                *vis = Visibility::Inherited;
            } else {
                *vis = Visibility::Hidden;
            }
        }
    }
    for p in &mut en.projs {
        if !p.dirty {
            continue;
        }
        p.dirty = false;
        if let Ok((mut tf, mut vis)) = q.get_mut(p.e) {
            if p.active {
                // A cauda (+Z) aponta para trás.
                let back = -p.vel.normalize_or_zero();
                *tf = Transform::from_translation(p.pos).with_rotation(Quat::from_rotation_arc(Vec3::Z, back));
                *vis = Visibility::Inherited;
            } else {
                *vis = Visibility::Hidden;
            }
        }
    }
}
