//! Balanceamento do combate (porta de `src/game/combat/config.ts`).

pub struct WeaponStats {
    pub mag_size: u32,
    pub reserve_max: f32,
    pub reserve_recharge: f32,
    pub fire_rate: f32,
    /// Recarga inteira (s). Ignorada quando `shell_time` existe.
    pub reload_time: f32,
    /// Recarga cartucho a cartucho (s por cartucho).
    pub shell_time: Option<f32>,
}

pub mod rifle {
    pub const DAMAGE: f32 = 25.0;
    pub const RANGE: f32 = 120.0;
    pub const SPREAD: f32 = 0.0035;
    pub const STATS: super::WeaponStats = super::WeaponStats {
        mag_size: 30,
        reserve_max: 150.0,
        reserve_recharge: 3.0,
        fire_rate: 8.0,
        reload_time: 1.6,
        shell_time: None,
    };
}

pub mod scatter {
    pub const PELLETS: u32 = 8;
    pub const DAMAGE: f32 = 13.0;
    pub const RANGE: f32 = 40.0;
    pub const SPREAD: f32 = 0.075;
    pub const FALLOFF_START: f32 = 6.0;
    pub const FALLOFF_END: f32 = 18.0;
    pub const FALLOFF_MIN: f32 = 0.3;
    pub const SHELL_TIME: f32 = 0.42;
    pub const STATS: super::WeaponStats = super::WeaponStats {
        mag_size: 6,
        reserve_max: 30.0,
        reserve_recharge: 0.6,
        fire_rate: 1.3,
        reload_time: SHELL_TIME * 6.0,
        shell_time: Some(SHELL_TIME),
    };
}

pub mod arc {
    pub const DAMAGE: f32 = 150.0;
    pub const CHARGE_TIME: f32 = 0.7;
    pub const PIERCE: u32 = 4;
    pub const RANGE: f32 = 160.0;
    pub const STATS: super::WeaponStats = super::WeaponStats {
        mag_size: 4,
        reserve_max: 16.0,
        reserve_recharge: 0.25,
        fire_rate: 1.1,
        reload_time: 2.0,
        shell_time: None,
    };
}

pub mod mortar {
    pub const DAMAGE: f32 = 90.0;
    pub const MIN_DAMAGE: f32 = 20.0;
    pub const RADIUS: f32 = 3.5;
    pub const SELF_DAMAGE: f32 = 0.35;
    pub const SPEED: f32 = 21.0;
    pub const GRAVITY: f32 = 14.0;
    pub const FUSE: f32 = 3.0;
    pub const MAX_GRENADES: usize = 8;
    pub const STATS: super::WeaponStats = super::WeaponStats {
        mag_size: 3,
        reserve_max: 12.0,
        reserve_recharge: 0.2,
        fire_rate: 1.1,
        reload_time: 1.9,
        shell_time: None,
    };
}

/// Troca de arma: abaixar a atual + subir a nova (s).
pub const SWITCH_TIME: f32 = 0.26;

pub mod effects {
    pub const MAX_SPARKS: usize = 220;
    pub const MAX_TRACERS: usize = 28;
    pub const MAX_FLASHES: usize = 24;
    pub const MAX_DEBRIS: usize = 160;
    pub const MAX_SMOKE: usize = 60;
    pub const MAX_RINGS: usize = 6;
}

pub const PLAYER_MAX_HEALTH: f32 = 100.0;
/// Comprimento da cápsula do jogador abaixo dos olhos.
pub const EYE_TO_CHEST: f32 = 1.25;
