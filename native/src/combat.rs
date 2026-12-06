//! Combate (porta de `Combat.ts`): raios que param na primeira parede e
//! atravessam inimigos, granadas em arco, explosões, e a vez dos inimigos
//! (pensar, atirar, explodir, morrer).

use bevy::prelude::*;

use crate::arena::{Aabb, Level};
use crate::combat_config::{EYE_TO_CHEST, PLAYER_MAX_HEALTH, mortar, prism};
use crate::effects::Effects;
use crate::enemies::Enemies;
use crate::game::{HitMarker, MatchStats};
use crate::palette::{self, role};
use crate::player::Player;
use crate::rng::Rng;
use crate::viewmodel::Muzzle;
use crate::weapon::{Arsenal, FireRequest, HitscanShot};

/// Marcas de dano direcional ao mesmo tempo e quanto cada uma dura (s).
pub const HIT_MARKS: usize = 4;
pub const HIT_MARK_LIFE: f32 = 1.2;

/// Vida do jogador e o que a HUD precisa para reagir.
#[derive(Resource)]
pub struct Health {
    pub health: f32,
    pub max: f32,
    /// Vinheta de dano (0..0,85).
    pub damage_level: f32,
    /// Dano recebido na partida (tela de resultado).
    pub taken: f32,
    /// Multiplicador de dano da dificuldade.
    pub mult: f32,
    /// Marcas de dano direcional: de onde veio (x, z no mundo, a partir dos olhos) e vida (s).
    pub hits: Vec<(Vec2, f32)>,
}

impl Default for Health {
    fn default() -> Self {
        Self { health: PLAYER_MAX_HEALTH, max: PLAYER_MAX_HEALTH, damage_level: 0.0, taken: 0.0, mult: 1.0, hits: vec![] }
    }
}

impl Health {
    pub fn take(&mut self, amount: f32) {
        // NaN mataria na hora (f32::max ignora NaN) e estragaria o dano somado.
        if !amount.is_finite() || amount <= 0.0 {
            return;
        }
        if self.health <= 0.0 {
            return;
        }
        let amount = amount * self.mult;
        crate::audio::play_with(crate::audio::Sfx::Hurt, None, (0.5 + amount / 40.0).min(1.0), 1.0);
        crate::pad::rumble((0.35 + amount / 40.0).min(1.0), 0.25, 0.2);
        self.taken += amount;
        self.health = (self.health - amount).max(0.0);
        self.damage_level = (self.damage_level + 0.25 + amount / 60.0).min(0.85);
    }
}

impl Health {
    /// Dano vindo de um ponto do mundo: além do dano, marca de que lado veio.
    pub fn take_from(&mut self, amount: f32, from: Vec3, eye: Vec3) {
        if !amount.is_finite() || amount <= 0.0 || self.health <= 0.0 {
            return;
        }
        self.take(amount);
        let d = Vec2::new(from.x - eye.x, from.z - eye.z);
        if d.length_squared() < 0.01 {
            return;
        }
        let d = d.normalize();
        // Perto de uma marca que já existe (menos de 30°): só renova a marca.
        if let Some(h) = self.hits.iter_mut().find(|(o, _)| o.dot(d) > 0.866) {
            *h = (d, HIT_MARK_LIFE);
            return;
        }
        if self.hits.len() >= HIT_MARKS {
            self.hits.remove(0);
        }
        self.hits.push((d, HIT_MARK_LIFE));
    }

    /// Cura até o máximo. Devolve quanto curou.
    pub fn heal(&mut self, amount: f32) -> f32 {
        // NaN curaria tudo (f32::min ignora NaN).
        if !amount.is_finite() || amount <= 0.0 {
            return 0.0;
        }
        let before = self.health;
        self.health = (self.health + amount).min(self.max);
        self.health - before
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

/// Multiplicador de dano pela distância (1 sem queda).
fn falloff(shot: &HitscanShot, dist: f32) -> f32 {
    let Some((start, end, min)) = shot.falloff else { return 1.0 };
    if dist <= start {
        1.0
    } else if dist >= end {
        min
    } else {
        1.0 + (min - 1.0) * ((dist - start) / (end - start))
    }
}

/// Tiro instantâneo: um raio por bolinha, do centro da tela. Cada raio para na
/// primeira parede e atravessa até `pierce` inimigos. Devolve (dano total, matou).
#[allow(clippy::too_many_arguments)]
fn shoot(shot: &HitscanShot, eye: Vec3, rot: Quat, muzzle: Vec3, level: &Level, fx: &mut Effects, rng: &mut Rng, en: &mut Enemies) -> (f32, bool) {
    let aim = rot * Vec3::NEG_Z;
    let right = aim.cross(if aim.y.abs() > 0.99 { Vec3::X } else { Vec3::Y }).normalize();
    let up = right.cross(aim);
    let mut total = 0.0;
    let mut any_kill = false;
    let mut reflected = false;
    for _ in 0..shot.pellets {
        // Ponto aleatório num disco: espalha por igual no cone.
        let r = shot.spread * (rng.next_f64() as f32).sqrt();
        let a = rng.next_f64() as f32 * std::f32::consts::TAU;
        let dir = (aim + right * a.cos() * r + up * a.sin() * r).normalize();
        let wall = cast(&level.colliders, eye, dir, shot.range);
        let wall_dist = wall.map(|(t, _)| t).unwrap_or(shot.range);
        let mut end_dist = wall_dist;
        let mut stopped = false;
        let mut struck = 0u32;
        for (i, t, n, zone) in en.ray_hits(eye, dir, wall_dist) {
            let point = eye + dir * t;
            if en.list[i].reflects_shots() {
                // Prisma fechado: sem dano; um projétil volta (só um por disparo).
                if !reflected {
                    crate::audio::play_at(crate::audio::Sfx::Reflect, point);
                    en.list[i].on_shot_reflected();
                    let back = (eye - point).normalize_or_zero();
                    fx.sparks_at(point, back, palette::ROSA, 6, 5.0);
                    fx.impact_flash(point, palette::CREME, 0.14);
                    let from = point + back * 0.4;
                    en.fire_projectile(from, back, prism::REFLECT_DAMAGE);
                    fx.impact_flash(from, role::DANGER, 0.2);
                }
                reflected = true;
                end_dist = t;
                stopped = true;
                break;
            }
            struck += 1;
            let dmg = shot.damage * falloff(shot, t);
            let e = &mut en.list[i];
            let armored = zone < 1.0 || e.damage_taken_mult < 1.0;
            let killed = e.take_damage(dmg, zone, true, &mut en.rng);
            total += dmg * zone;
            any_kill |= killed;
            let few = shot.pellets > 1;
            let spark = if armored { role::LIGHT } else if zone > 1.0 { role::DANGER } else { role::WARNING };
            fx.sparks_at(point, n, spark, if few { 4 } else if armored { 6 } else { 12 }, 7.0);
            let flash = if armored { palette::TURQUESA } else if shot.beam { shot.color } else { role::LIGHT };
            fx.impact_flash(point, flash, if shot.beam { 0.35 } else if zone > 1.0 { 0.2 } else { 0.12 });
            if struck >= shot.pierce {
                end_dist = t;
                stopped = true;
                break;
            }
        }
        let end = eye + dir * end_dist;
        if shot.beam {
            fx.tracer(muzzle, end, shot.color, 4.0, 0.22);
        } else {
            fx.tracer(muzzle, end, shot.color, if shot.pellets > 1 { 0.8 } else { 1.0 }, 0.07);
        }
        if !stopped && let Some((_, n)) = wall {
            fx.sparks_at(end, n, shot.color, if shot.pellets > 1 { 3 } else { 8 }, 5.0);
            fx.impact_flash(end + n * 0.02, shot.color, if shot.beam { 0.4 } else { 0.1 });
        }
    }
    (total, any_kill)
}

/// Explosão perto do jogador: tremor mais forte quanto mais perto (some aos 14 m).
fn blast_rumble(dist: f32, size: f32) {
    let k = (1.0 - dist / 14.0).clamp(0.0, 1.0) * size;
    if k > 0.05 {
        crate::pad::rumble(0.8 * k, 0.4 * k, 0.15 + 0.2 * k);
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
    mut en: ResMut<Enemies>,
    mut stats: ResMut<MatchStats>,
    mut marker: ResMut<HitMarker>,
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

    use crate::audio::{Sfx, play, play_with};
    for (kind, shot) in std::mem::take(&mut arsenal.shots) {
        stats.shots_fired += 1;
        let (strong, weak, secs) = match kind {
            crate::weapon::WeaponKind::Scatter => (0.45, 0.35, 0.12),
            crate::weapon::WeaponKind::Arc => (0.7, 0.5, 0.22),
            crate::weapon::WeaponKind::Mortar => (0.4, 0.2, 0.12),
            _ => (0.0, 0.28, 0.06),
        };
        crate::pad::rumble(strong, weak, secs);
        play(match kind {
            crate::weapon::WeaponKind::Scatter => Sfx::Scatter,
            crate::weapon::WeaponKind::Arc => Sfx::ArcRelease,
            crate::weapon::WeaponKind::Mortar => Sfx::MortarLaunch,
            _ => Sfx::Rifle,
        });
        match shot {
            FireRequest::Hitscan(h) => {
                let (total, kill) = shoot(&h, eye, rot, muzzle, &level, &mut fx, &mut rng.0, &mut en);
                if total > 0.0 {
                    stats.shots_hit += 1;
                    marker.show(kill);
                    play(if kill { Sfx::Kill } else { Sfx::Hit });
                }
            }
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
    let enemies = &*en;
    let (blasts, trail) = fx.update_grenades(dt, |from, dir, dist| {
        // Parede ou inimigo, o que vier primeiro. Recua um pouco do ponto de impacto.
        let wall = cast(colliders, from, dir, dist).map(|(t, _)| t);
        let foe = enemies.ray_hits(from, dir, dist).first().map(|h| h.1);
        let t = match (wall, foe) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        };
        t.map(|t| from + dir * t - dir * 0.15)
    });
    if emit {
        for p in trail {
            fx.sparks_at(p, Vec3::Y, palette::ROSA, 1, 0.6);
        }
    }
    for p in blasts {
        fx.explosion(p, 1.4, &[palette::ROSA, palette::MAGENTA, palette::CREME]);
        play_with(Sfx::Explosion, Some(p), 1.0, 1.2);
        blast_rumble(p.distance(eye), 1.0);
        // Dano no jogador: cápsula entre o peito e os olhos.
        let d = dist_to_segment(p, eye - Vec3::Y * EYE_TO_CHEST, eye);
        if d < mortar::RADIUS {
            let dmg = mortar::DAMAGE + (mortar::MIN_DAMAGE - mortar::DAMAGE) * (d / mortar::RADIUS);
            health.take_from((dmg * mortar::SELF_DAMAGE).round(), p, eye);
        }
        let mut total = 0.0;
        let mut any_kill = false;
        for i in 0..en.list.len() {
            let d = en.list[i].pos.distance(p);
            if !en.list[i].alive || d >= mortar::RADIUS {
                continue;
            }
            let dmg = mortar::DAMAGE + (mortar::MIN_DAMAGE - mortar::DAMAGE) * (d / mortar::RADIUS);
            total += dmg;
            let en = &mut *en;
            any_kill |= en.list[i].take_damage(dmg, 1.0, true, &mut en.rng);
        }
        if total > 0.0 {
            stats.shots_hit += 1;
            marker.show(any_kill);
            play(if any_kill { Sfx::Kill } else { Sfx::Hit });
        }
    }

    health.damage_level = (health.damage_level - dt * 1.5).max(0.0);
    for h in &mut health.hits {
        h.1 -= dt;
    }
    health.hits.retain(|h| h.1 > 0.0);
}

/// A vez dos inimigos: pensam e atacam, explodem, morrem, e os projéteis voam.
#[allow(clippy::too_many_arguments)]
pub fn enemies_update(
    mut commands: Commands,
    time: Res<Time>,
    level: Res<Level>,
    mut en: ResMut<Enemies>,
    mut fx: ResMut<Effects>,
    mut health: ResMut<Health>,
    mut stats: ResMut<MatchStats>,
    player: Single<&Transform, With<Player>>,
) {
    let mut dt = time.delta_secs().min(crate::config::player::MAX_DELTA) * crate::pace::pace().enemy_time;
    // Testes: NIGHT_SHIFT_FREEZE=1 deixa os inimigos parados (para fotos).
    if std::env::var("NIGHT_SHIFT_FREEZE").is_ok() {
        dt = 0.0;
    }
    let eye = player.translation;
    let out = en.think(dt, eye, player.rotation, &level.colliders);
    for (p, color, n) in out.sparks {
        fx.sparks_at(p, Vec3::Y, color, n, 3.0);
    }
    for (amount, from) in out.damage {
        health.take_from(amount, from, eye);
    }
    use crate::audio::{Sfx, play_at, play_with};
    for (from, _, _) in out.projectiles {
        fx.impact_flash(from, role::DANGER, 0.2);
        play_at(Sfx::EnemyShot, from);
    }
    // Mortos e explosões em cadeia (rastejador que morre explode e pode matar outros).
    loop {
        for k in en.collect_dead(&mut commands) {
            fx.explosion(k.pos, k.scale, &k.colors);
            play_with(Sfx::EnemyDeath, Some(k.pos), 1.0, k.scale);
            if k.by_player {
                stats.kills += 1;
            }
        }
        let blasts = en.take_blasts();
        if blasts.is_empty() {
            break;
        }
        for (c, r, d, src) in blasts {
            fx.explosion(c, r * 0.5, &[role::DANGER, role::WARNING, role::LIGHT]);
            play_with(Sfx::Explosion, Some(c), 1.0, r / 4.0);
            blast_rumble(c.distance(eye), (r / 4.0).clamp(0.5, 1.5));
            let hurt = en.explode(c, r, d, src, eye);
            health.take_from(hurt, c, eye);
        }
    }
    let (hits, impacts) = en.update_projectiles(dt, eye, &level.colliders);
    for (dmg, from) in hits {
        health.take_from(dmg, from, eye);
    }
    for (p, n, on_player) in impacts {
        if on_player {
            fx.impact_flash(p, role::DANGER, 0.25);
        } else {
            fx.sparks_at(p, n, role::DANGER, 8, 4.0);
            fx.impact_flash(p, role::WARNING, 0.2);
        }
    }
}

#[cfg(test)]
mod health_tests {
    use super::Health;

    #[test]
    fn dano_e_cura_que_nao_sao_numeros_sao_ignorados() {
        let mut h = Health { health: 60.0, ..Default::default() };
        h.take(f32::NAN);
        h.take(f32::INFINITY);
        assert_eq!(h.health, 60.0);
        assert_eq!(h.taken, 0.0);
        assert_eq!(h.heal(f32::NAN), 0.0);
        assert_eq!(h.health, 60.0);
    }
}
