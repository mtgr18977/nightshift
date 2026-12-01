//! O que acontece quando a arma dispara (parte de `Combat.ts`): raios que param
//! na primeira parede, granadas em arco, explosão com dano no próprio jogador.
//! Os inimigos entram na próxima parte do port.

use bevy::prelude::*;

use crate::arena::{Aabb, Level};
use crate::combat_config::{EYE_TO_CHEST, PLAYER_MAX_HEALTH, mortar};
use crate::effects::Effects;
use crate::palette;
use crate::player::Player;
use crate::rng::Rng;
use crate::viewmodel::Muzzle;
use crate::weapon::{Arsenal, FireRequest, HitscanShot};

/// Vida do jogador e o que a HUD precisa para reagir.
#[derive(Resource)]
pub struct Health {
    pub health: f32,
    pub max: f32,
    /// Vinheta de dano (0..0,85).
    pub damage_level: f32,
}

impl Default for Health {
    fn default() -> Self {
        Self { health: PLAYER_MAX_HEALTH, max: PLAYER_MAX_HEALTH, damage_level: 0.0 }
    }
}

impl Health {
    pub fn take(&mut self, amount: f32) {
        if amount <= 0.0 {
            return;
        }
        self.health = (self.health - amount).max(0.0);
        self.damage_level = (self.damage_level + 0.25 + amount / 60.0).min(0.85);
    }
}

#[derive(Resource)]
pub struct CombatRng(Rng);

impl Default for CombatRng {
    fn default() -> Self {
        Self(Rng::new(0xc0ba7))
    }
}

/// Raio contra as caixas da fase e o chão. Devolve (distância, normal).
pub fn cast(colliders: &[Aabb], origin: Vec3, dir: Vec3, max: f32) -> Option<(f32, Vec3)> {
    let mut best: Option<(f32, Vec3)> = None;
    // Chão (y = 0).
    if dir.y < -1e-6 {
        let t = -origin.y / dir.y;
        if t >= 0.0 && t <= max {
            best = Some((t, Vec3::Y));
        }
    }
    for b in colliders {
        let mut tmin = 0.0f32;
        let mut tmax = max;
        let mut normal = Vec3::ZERO;
        let mut hit = true;
        for axis in 0..3 {
            let o = origin[axis];
            let d = dir[axis];
            let (lo, hi) = (b.min[axis], b.max[axis]);
            if d.abs() < 1e-8 {
                if o < lo || o > hi {
                    hit = false;
                    break;
                }
                continue;
            }
            let mut t1 = (lo - o) / d;
            let mut t2 = (hi - o) / d;
            let mut n = Vec3::ZERO;
            n[axis] = -1.0;
            if t1 > t2 {
                std::mem::swap(&mut t1, &mut t2);
                n[axis] = 1.0;
            }
            if t1 > tmin {
                tmin = t1;
                normal = n;
            }
            tmax = tmax.min(t2);
            if tmin > tmax {
                hit = false;
                break;
            }
        }
        if !hit || normal == Vec3::ZERO {
            continue; // começa dentro da caixa: ignora
        }
        if best.is_none_or(|(t, _)| tmin < t) {
            best = Some((tmin, normal));
        }
    }
    best
}

fn dist_to_segment(p: Vec3, a: Vec3, b: Vec3) -> f32 {
    let ab = b - a;
    let len2 = ab.length_squared();
    let t = if len2 > 0.0 { ((p - a).dot(ab) / len2).clamp(0.0, 1.0) } else { 0.0 };
    p.distance(a + ab * t)
}

fn shoot(shot: &HitscanShot, eye: Vec3, rot: Quat, muzzle: Vec3, level: &Level, fx: &mut Effects, rng: &mut Rng) {
    let aim = rot * Vec3::NEG_Z;
    let right = aim.cross(if aim.y.abs() > 0.99 { Vec3::X } else { Vec3::Y }).normalize();
    let up = right.cross(aim);
    for _ in 0..shot.pellets {
        // Ponto aleatório num disco: espalha por igual no cone.
        let r = shot.spread * (rng.next_f64() as f32).sqrt();
        let a = rng.next_f64() as f32 * std::f32::consts::TAU;
        let dir = (aim + right * a.cos() * r + up * a.sin() * r).normalize();
        let wall = cast(&level.colliders, eye, dir, shot.range);
        let end_dist = wall.map(|(t, _)| t).unwrap_or(shot.range);
        let end = eye + dir * end_dist;
        if shot.beam {
            fx.tracer(muzzle, end, shot.color, 4.0, 0.22);
        } else {
            fx.tracer(muzzle, end, shot.color, if shot.pellets > 1 { 0.8 } else { 1.0 }, 0.07);
        }
        if let Some((_, n)) = wall {
            fx.sparks_at(end, n, shot.color, if shot.pellets > 1 { 3 } else { 8 }, 5.0);
            fx.impact_flash(end + n * 0.02, shot.color, if shot.beam { 0.4 } else { 0.1 });
        }
    }
}

/// Dispara o que saiu das armas, move as granadas e aplica as explosões.
#[allow(clippy::too_many_arguments)]
pub fn combat_update(
    time: Res<Time>,
    level: Res<Level>,
    mut arsenal: ResMut<Arsenal>,
    mut fx: ResMut<Effects>,
    mut health: ResMut<Health>,
    mut rng: ResMut<CombatRng>,
    mut trail_timer: Local<f32>,
    player: Single<(&Player, &Transform)>,
    muzzles: Query<(&Muzzle, &GlobalTransform)>,
) {
    let dt = time.delta_secs().min(crate::config::player::MAX_DELTA);
    let (_, ptf) = *player;
    let eye = ptf.translation;
    let rot = ptf.rotation;
    let slot = arsenal.slot();
    let muzzle = muzzles.iter().find(|(m, _)| m.slot == slot).map(|(_, g)| g.translation()).unwrap_or(eye);

    for (_, shot) in std::mem::take(&mut arsenal.shots) {
        match shot {
            FireRequest::Hitscan(h) => shoot(&h, eye, rot, muzzle, &level, &mut fx, &mut rng.0),
            FireRequest::Grenade { speed } => {
                let mut dir = rot * Vec3::NEG_Z;
                dir.y += 0.12;
                let dir = dir.normalize();
                // Cano encostado na parede: a granada sai dos olhos.
                let from = if level.colliders.iter().any(|b| muzzle.cmpge(b.min).all() && muzzle.cmple(b.max).all()) { eye } else { muzzle };
                fx.launch_grenade(from, dir, speed);
            }
        }
    }

    *trail_timer -= dt;
    let emit = *trail_timer <= 0.0;
    if emit {
        *trail_timer = 1.0 / 24.0;
    }
    let colliders = &level.colliders;
    let (blasts, trail) = fx.update_grenades(dt, |from, dir, dist| {
        cast(colliders, from, dir, dist).map(|(t, _)| from + dir * t - dir * 0.15)
    });
    if emit {
        for p in trail {
            fx.sparks_at(p, Vec3::Y, palette::ROSA, 1, 0.6);
        }
    }
    for p in blasts {
        fx.explosion(p, 1.4, &[palette::ROSA, palette::MAGENTA, palette::CREME]);
        // Dano no jogador: cápsula entre o peito e os olhos.
        let d = dist_to_segment(p, eye - Vec3::Y * EYE_TO_CHEST, eye);
        if d < mortar::RADIUS {
            let dmg = mortar::DAMAGE + (mortar::MIN_DAMAGE - mortar::DAMAGE) * (d / mortar::RADIUS);
            health.take((dmg * mortar::SELF_DAMAGE).round());
        }
    }

    health.damage_level = (health.damage_level - dt * 1.5).max(0.0);
}

/// Sem vida: volta ao ponto de partida com tudo cheio (as telas de derrota vêm depois).
pub fn respawn_when_dead(
    level: Res<Level>,
    mut health: ResMut<Health>,
    mut arsenal: ResMut<Arsenal>,
    mut player: Single<(&mut Player, &mut Transform)>,
) {
    if health.health > 0.0 {
        return;
    }
    let (ref mut pl, ref mut tf) = *player;
    tf.translation = level.spawn_point;
    pl.velocity = Vec3::ZERO;
    pl.yaw = level.spawn_yaw;
    pl.pitch = 0.0;
    health.health = health.max;
    arsenal.reset();
}
