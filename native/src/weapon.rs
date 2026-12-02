//! Armas do jogador: munição, reserva que recarrega sozinha, cadência, recarga,
//! carga do lança-arco e troca de arma (porta de `Weapon.ts` e `Arsenal.ts`).
//! O modelo 3D e a animação ficam em `viewmodel.rs`; o efeito do tiro, em `combat.rs`.

use bevy::input::mouse::AccumulatedMouseScroll;
use bevy::prelude::*;

use crate::combat_config::{self as K, WeaponStats, arc, mortar, rifle, scatter};
use crate::palette;
use crate::player::MouseLock;
use crate::rng::Rng;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum WeaponKind {
    Rifle,
    Scatter,
    Arc,
    Mortar,
}

pub const ALL: [WeaponKind; 4] = [WeaponKind::Rifle, WeaponKind::Scatter, WeaponKind::Arc, WeaponKind::Mortar];

impl WeaponKind {
    pub fn stats(self) -> &'static WeaponStats {
        match self {
            WeaponKind::Rifle => &rifle::STATS,
            WeaponKind::Scatter => &scatter::STATS,
            WeaponKind::Arc => &arc::STATS,
            WeaponKind::Mortar => &mortar::STATS,
        }
    }
    /// Força do coice.
    fn kick(self) -> f32 {
        match self {
            WeaponKind::Rifle => 1.0,
            WeaponKind::Scatter => 1.4,
            WeaponKind::Arc => 1.6,
            WeaponKind::Mortar => 1.5,
        }
    }
    /// Cor do clarão do cano e do tiro.
    pub fn flash_color(self) -> u32 {
        match self {
            WeaponKind::Rifle => palette::role::PLAYER,
            WeaponKind::Scatter => palette::PESSEGO,
            WeaponKind::Arc => palette::TURQUESA,
            WeaponKind::Mortar => palette::ROSA,
        }
    }
}

/// Estado do gatilho neste quadro.
#[derive(Clone, Copy, Default)]
pub struct Trigger {
    pub held: bool,
    pub pressed: bool,
    pub released: bool,
}

/// Raio instantâneo (um ou vários, como as bolinhas do espalhador).
/// Dano, perfuração e queda pela distância valem quando houver inimigos.
#[allow(dead_code)]
#[derive(Clone, Copy, Debug)]
pub struct HitscanShot {
    pub pellets: u32,
    pub spread: f32,
    pub damage: f32,
    pub range: f32,
    pub pierce: u32,
    /// (início, fim, mínimo) da queda de dano pela distância.
    pub falloff: Option<(f32, f32, f32)>,
    pub color: u32,
    /// Feixe grosso e mais demorado (lança-arco).
    pub beam: bool,
}

#[derive(Clone, Copy, Debug)]
pub enum FireRequest {
    Hitscan(HitscanShot),
    Grenade { speed: f32 },
}

pub struct Weapon {
    pub kind: WeaponKind,
    pub ammo: u32,
    pub reserve: f32,
    pub reloading: bool,
    /// 0..1 durante a recarga (ou do cartucho atual).
    pub reload_progress: f32,
    /// 0..1 carga do lança-arco.
    pub charge: f32,
    /// 0 = guardada, 1 = em mãos.
    pub draw: f32,
    pub recoil: f32,
    pub flash_time: f32,
    pub flash_spin: f32,
    pub flash_scale: f32,
    pub time: f32,
    /// Espalhador: telha volta depois do tiro (1 → 0).
    pub pump_kick: f32,
    /// Morteiro: giro acumulado do tambor.
    pub drum_turn: f32,
    cooldown: f32,
    reload_time: f32,
}

impl Weapon {
    fn new(kind: WeaponKind) -> Self {
        let s = kind.stats();
        Self {
            kind,
            ammo: s.mag_size,
            reserve: s.reserve_max,
            reloading: false,
            reload_progress: 0.0,
            charge: 0.0,
            draw: 0.0,
            recoil: 0.0,
            flash_time: 0.0,
            flash_spin: 0.0,
            flash_scale: 1.0,
            time: 0.0,
            pump_kick: 0.0,
            drum_turn: 0.0,
            cooldown: 0.0,
            reload_time: 0.0,
        }
    }

    pub fn stats(&self) -> &'static WeaponStats {
        self.kind.stats()
    }

    pub fn mag_size(&self) -> u32 {
        self.stats().mag_size
    }

    fn can_fire(&self) -> bool {
        self.cooldown <= 0.0 && self.ammo > 0 && (!self.reloading || self.stats().shell_time.is_some())
    }

    fn tick_reserve(&mut self, dt: f32) {
        let s = self.stats();
        if self.reserve < s.reserve_max {
            self.reserve = (self.reserve + s.reserve_recharge * dt).min(s.reserve_max);
        }
    }

    fn start_reload(&mut self) -> bool {
        if self.reloading || self.ammo >= self.mag_size() || self.reserve.floor() <= 0.0 {
            return false;
        }
        self.reloading = true;
        self.reload_time = 0.0;
        self.reload_progress = 0.0;
        self.charge = 0.0;
        crate::audio::play(crate::audio::Sfx::ReloadStart);
        true
    }

    fn cancel_reload(&mut self) {
        self.reloading = false;
        self.reload_time = 0.0;
        self.reload_progress = 0.0;
        self.charge = 0.0;
    }

    fn end_reload(&mut self) {
        crate::audio::play(crate::audio::Sfx::ReloadEnd);
        self.reloading = false;
        self.reload_progress = 0.0;
        self.reload_time = 0.0;
    }

    fn tick_reload(&mut self, dt: f32) {
        self.reload_time += dt;
        let s = self.stats();
        if let Some(shell) = s.shell_time {
            // Um cartucho por vez, até encher ou acabar a reserva.
            self.reload_progress = (self.reload_time / shell).min(1.0);
            if self.reload_time >= shell {
                self.reload_time -= shell;
                if self.reserve.floor() > 0.0 {
                    self.ammo += 1;
                    self.reserve -= 1.0;
                }
                if self.ammo >= self.mag_size() || self.reserve.floor() <= 0.0 {
                    self.end_reload();
                }
            }
            return;
        }
        self.reload_progress = (self.reload_time / s.reload_time).min(1.0);
        if self.reload_time >= s.reload_time {
            let take = (self.mag_size() - self.ammo).min(self.reserve.floor() as u32);
            self.ammo += take;
            self.reserve -= take as f32;
            self.end_reload();
        }
    }

    fn update(&mut self, dt: f32, trigger: Trigger, want_reload: bool, ready: bool, rng: &mut Rng) -> Option<FireRequest> {
        self.time += dt;
        self.cooldown = (self.cooldown - dt).max(0.0);
        self.tick_reserve(dt);
        if self.reloading {
            self.tick_reload(dt);
        }
        if want_reload && ready {
            self.start_reload();
        }
        let shot = if ready { self.handle_trigger(dt, trigger, rng) } else {
            self.charge = 0.0;
            None
        };
        self.recoil = (self.recoil - dt * 7.0).max(0.0);
        self.flash_time = (self.flash_time - dt).max(0.0);
        self.pump_kick = (self.pump_kick - dt * 2.6).max(0.0);
        shot
    }

    fn handle_trigger(&mut self, dt: f32, t: Trigger, rng: &mut Rng) -> Option<FireRequest> {
        if self.kind == WeaponKind::Arc {
            // Segure para carregar e solte para disparar; soltar cedo cancela.
            if self.reloading || self.cooldown > 0.0 {
                self.charge = 0.0;
                return None;
            }
            if self.ammo == 0 {
                self.charge = 0.0;
                if t.pressed || t.held {
                    self.start_reload();
                }
                return None;
            }
            if t.held {
                self.charge = (self.charge + dt / arc::CHARGE_TIME).min(1.0);
                return None;
            }
            if t.released && self.charge >= 1.0 {
                self.charge = 0.0;
                return Some(self.fire(rng));
            }
            self.charge = (self.charge - dt * 3.0).max(0.0);
            return None;
        }
        if !t.held {
            return None;
        }
        if self.ammo == 0 {
            if t.pressed || !self.reloading {
                self.start_reload();
            }
            return None;
        }
        if !self.can_fire() {
            return None;
        }
        Some(self.fire(rng))
    }

    fn fire(&mut self, rng: &mut Rng) -> FireRequest {
        if self.reloading && self.stats().shell_time.is_some() {
            self.cancel_reload();
        }
        self.ammo -= 1;
        self.cooldown = 1.0 / self.stats().fire_rate;
        self.recoil = self.kind.kick();
        self.flash_time = 0.05;
        self.flash_spin = rng.next_f64() as f32 * std::f32::consts::PI;
        self.flash_scale = 0.8 + rng.next_f64() as f32 * 0.5;
        let shot = self.shot();
        if self.ammo == 0 {
            self.start_reload();
        }
        shot
    }

    fn shot(&mut self) -> FireRequest {
        match self.kind {
            WeaponKind::Rifle => FireRequest::Hitscan(HitscanShot {
                pellets: 1,
                spread: rifle::SPREAD,
                damage: rifle::DAMAGE,
                range: rifle::RANGE,
                pierce: 1,
                falloff: None,
                color: self.kind.flash_color(),
                beam: false,
            }),
            WeaponKind::Scatter => {
                self.pump_kick = 1.0;
                FireRequest::Hitscan(HitscanShot {
                    pellets: scatter::PELLETS,
                    spread: scatter::SPREAD,
                    damage: scatter::DAMAGE,
                    range: scatter::RANGE,
                    pierce: 1,
                    falloff: Some((scatter::FALLOFF_START, scatter::FALLOFF_END, scatter::FALLOFF_MIN)),
                    color: self.kind.flash_color(),
                    beam: false,
                })
            }
            WeaponKind::Arc => FireRequest::Hitscan(HitscanShot {
                pellets: 1,
                spread: 0.0,
                damage: arc::DAMAGE,
                range: arc::RANGE,
                pierce: arc::PIERCE,
                falloff: None,
                color: self.kind.flash_color(),
                beam: true,
            }),
            WeaponKind::Mortar => {
                self.drum_turn += std::f32::consts::TAU / 3.0;
                FireRequest::Grenade { speed: mortar::SPEED }
            }
        }
    }

    /// Quanto abaixar/inclinar durante a recarga (0..1, suavizado).
    pub fn reload_pose(&self) -> f32 {
        if !self.reloading {
            return 0.0;
        }
        if self.kind == WeaponKind::Scatter {
            // Recarga por cartucho: só inclina de leve, dá para atirar no meio.
            return 0.45;
        }
        let p = self.reload_progress;
        let env = if p < 0.2 { p / 0.2 } else if p > 0.8 { (1.0 - p) / 0.2 } else { 1.0 };
        env * env * (3.0 - 2.0 * env)
    }

    fn reset(&mut self) {
        let s = self.stats();
        self.ammo = s.mag_size;
        self.reserve = s.reserve_max;
        self.cancel_reload();
        self.cooldown = 0.0;
        self.recoil = 0.0;
        self.flash_time = 0.0;
    }
}

/// As 4 armas e a troca entre elas (1-4, roda do mouse, Q; no controle, setas e Y).
#[derive(Resource)]
pub struct Arsenal {
    pub weapons: Vec<Weapon>,
    index: usize,
    previous: usize,
    pending: Option<usize>,
    firing: bool,
    was_firing: bool,
    reload_queued: bool,
    rng: Rng,
    /// Gatilho preso pelos testes automáticos (`shot.rs`).
    pub test_fire: bool,
    /// Ignora o gatilho até soltar (o clique que fechou um menu não atira).
    pub hold_fire: bool,
    /// Tiros que saíram neste quadro (o combate consome).
    pub shots: Vec<(WeaponKind, FireRequest)>,
}

impl Default for Arsenal {
    fn default() -> Self {
        let mut weapons: Vec<Weapon> = ALL.iter().map(|k| Weapon::new(*k)).collect();
        weapons[0].draw = 1.0;
        Self {
            weapons,
            index: 0,
            previous: 0,
            pending: None,
            firing: false,
            was_firing: false,
            reload_queued: false,
            rng: Rng::new(0x5eed),
            test_fire: false,
            hold_fire: true,
            shots: vec![],
        }
    }
}

impl Arsenal {
    pub fn current(&self) -> &Weapon {
        &self.weapons[self.index]
    }
    pub fn slot(&self) -> usize {
        self.index
    }
    /// Arma que vai entrar, ou a atual se não houver troca.
    pub fn selected(&self) -> usize {
        self.pending.unwrap_or(self.index)
    }
    fn switching(&self) -> bool {
        self.pending.is_some() || self.weapons[self.index].draw < 1.0
    }

    pub fn select(&mut self, i: usize) {
        if i >= self.weapons.len() || i == self.selected() {
            return;
        }
        if i == self.index {
            // Desistiu da troca: a arma atual volta a subir.
            self.pending = None;
            return;
        }
        self.pending = Some(i);
        self.weapons[self.index].cancel_reload();
        crate::audio::play(crate::audio::Sfx::Switch);
    }

    pub fn cycle(&mut self, dir: i32) {
        let n = self.weapons.len() as i32;
        let next = ((self.selected() as i32 + dir.signum()) % n + n) % n;
        self.select(next as usize);
    }

    pub fn swap_last(&mut self) {
        let target = if self.previous == self.selected() { self.index } else { self.previous };
        self.select(target);
    }

    /// Reabastece a reserva de todas as armas (fração do máximo de cada).
    #[allow(dead_code)]
    pub fn refill(&mut self, fraction: f32) {
        for w in &mut self.weapons {
            let max = w.stats().reserve_max;
            w.reserve = (w.reserve + (max * fraction).ceil()).min(max);
        }
    }

    pub fn reset(&mut self) {
        for w in &mut self.weapons {
            w.reset();
            w.draw = 0.0;
        }
        self.index = 0;
        self.previous = 0;
        self.pending = None;
        self.weapons[0].draw = 1.0;
        self.firing = false;
        self.was_firing = false;
    }

    /// Volta ao jogo salvo: arma na mão e munição de cada uma.
    pub fn restore(&mut self, weapon: usize, ammo: &[crate::progress::WeaponSave]) {
        self.reset();
        for (w, a) in self.weapons.iter_mut().zip(ammo) {
            let st = w.stats();
            w.ammo = a.ammo.min(st.mag_size);
            w.reserve = a.reserve.clamp(0.0, st.reserve_max);
        }
        let i = weapon.min(self.weapons.len() - 1);
        self.weapons[0].draw = 0.0;
        self.weapons[i].draw = 1.0;
        self.index = i;
        self.previous = i;
    }

    fn update(&mut self, dt: f32) {
        let speed = dt / (K::SWITCH_TIME / 2.0);
        if let Some(next) = self.pending {
            let cur = &mut self.weapons[self.index];
            cur.draw = (cur.draw - speed).max(0.0);
            if cur.draw <= 0.0 {
                self.previous = self.index;
                self.index = next;
                self.pending = None;
                self.weapons[self.index].draw = 0.0;
            }
        } else {
            let cur = &mut self.weapons[self.index];
            if cur.draw < 1.0 {
                cur.draw = (cur.draw + speed).min(1.0);
            }
        }

        let trigger = Trigger { held: self.firing, pressed: self.firing && !self.was_firing, released: !self.firing && self.was_firing };
        self.was_firing = self.firing;
        let ready = !self.switching();
        let want_reload = std::mem::take(&mut self.reload_queued);
        let index = self.index;
        for (i, w) in self.weapons.iter_mut().enumerate() {
            if i == index {
                if let Some(shot) = w.update(dt, trigger, want_reload, ready, &mut self.rng) {
                    self.shots.push((w.kind, shot));
                }
            } else {
                w.tick_reserve(dt);
                w.recoil = 0.0;
                w.flash_time = 0.0;
            }
        }
    }
}

/// Lê mouse, teclado e controle e avança as armas.
pub fn arsenal_update(
    time: Res<Time>,
    keys: Res<ButtonInput<KeyCode>>,
    mouse: Res<ButtonInput<MouseButton>>,
    scroll: Res<AccumulatedMouseScroll>,
    lock: Res<MouseLock>,
    gamepads: Query<&Gamepad>,
    active: Res<crate::pad::ActivePad>,
    m: Res<crate::game::MatchState>,
    mut arsenal: ResMut<Arsenal>,
) {
    let dt = time.delta_secs().min(crate::config::player::MAX_DELTA) * crate::pace::pace().weapon_time;
    let pad = active.get(&gamepads);
    let mut firing = lock.0 && mouse.pressed(MouseButton::Left);
    if lock.0 {
        if keys.just_pressed(KeyCode::KeyR) {
            arsenal.reload_queued = true;
        }
        if keys.just_pressed(KeyCode::KeyQ) {
            arsenal.swap_last();
        }
        for (i, k) in [KeyCode::Digit1, KeyCode::Digit2, KeyCode::Digit3, KeyCode::Digit4].iter().enumerate() {
            if keys.just_pressed(*k) {
                arsenal.select(i);
            }
        }
        if scroll.delta.y != 0.0 {
            // Roda para baixo = próxima arma (como na versão web).
            arsenal.cycle(if scroll.delta.y < 0.0 { 1 } else { -1 });
        }
    }
    if let Some(g) = pad {
        firing |= g.pressed(GamepadButton::RightTrigger2);
        // Perto de uma válvula, o mesmo botão segura para abrir (sem recarregar).
        if g.just_pressed(GamepadButton::West) && m.prompt.is_none() {
            arsenal.reload_queued = true;
        }
        if g.just_pressed(GamepadButton::RightTrigger) {
            arsenal.cycle(1);
        }
        if g.just_pressed(GamepadButton::LeftTrigger) {
            arsenal.cycle(-1);
        }
        if g.just_pressed(GamepadButton::North) {
            arsenal.swap_last();
        }
        // Direcional: cada direção é uma arma (como as teclas 1 a 4).
        for (i, b) in [GamepadButton::DPadUp, GamepadButton::DPadRight, GamepadButton::DPadDown, GamepadButton::DPadLeft].iter().enumerate() {
            if g.just_pressed(*b) {
                arsenal.select(i);
            }
        }
    }
    if !firing {
        arsenal.hold_fire = false;
    }
    arsenal.firing = (firing && !arsenal.hold_fire) || arsenal.test_fire;
    let before = arsenal.current().charge;
    arsenal.update(dt);
    // Lança-arco: bipe quando a carga chega a 100%.
    if arsenal.current().charge >= 1.0 && before < 1.0 {
        crate::audio::play(crate::audio::Sfx::ArcReady);
        crate::pad::rumble(0.0, 0.25, 0.05);
    }
}
