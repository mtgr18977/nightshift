//! Ritmo da partida e dificuldade (porta de `src/game/pace.ts` e
//! `src/game/levels/difficulty.ts`). O ritmo é global, como `PACE` na web:
//! o jogador, as armas, os inimigos e as ondas leem `pace()` a cada quadro.

use std::sync::atomic::{AtomicU8, Ordering};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PaceId {
    Padrao,
    Rapido,
}

pub struct Pace {
    pub id: PaceId,
    pub walk_speed: f32,
    pub sprint_speed: f32,
    pub acceleration: f32,
    pub air_acceleration: f32,
    pub jump_speed: f32,
    pub gravity: f32,
    /// Segurar Espaço pula de novo ao tocar o chão.
    pub auto_hop: bool,
    /// Embalo ganho a cada pulo encadeado e o teto.
    pub hop_gain: f32,
    pub hop_max: f32,
    pub weapon_time: f32,
    pub enemy_time: f32,
    pub break_mult: f32,
    pub spawn_interval_mult: f32,
    pub fov: f32,
}

pub const PACES: [Pace; 2] = [
    Pace {
        id: PaceId::Padrao,
        walk_speed: 5.0,
        sprint_speed: 8.5,
        acceleration: 60.0,
        air_acceleration: 60.0,
        jump_speed: 6.2,
        gravity: 18.0,
        auto_hop: false,
        hop_gain: 0.0,
        hop_max: 1.0,
        weapon_time: 1.0,
        enemy_time: 1.0,
        break_mult: 1.0,
        spawn_interval_mult: 1.0,
        fov: 75.0,
    },
    Pace {
        id: PaceId::Rapido,
        walk_speed: 9.5,
        sprint_speed: 12.5,
        acceleration: 120.0,
        air_acceleration: 30.0,
        jump_speed: 7.2,
        gravity: 24.0,
        auto_hop: true,
        hop_gain: 0.07,
        hop_max: 1.4,
        weapon_time: 1.4,
        enemy_time: 1.3,
        break_mult: 0.4,
        spawn_interval_mult: 0.6,
        fov: 90.0,
    },
];

static PACE: AtomicU8 = AtomicU8::new(0);

pub fn pace() -> &'static Pace {
    &PACES[PACE.load(Ordering::Relaxed) as usize]
}

pub fn set_pace(id: PaceId) {
    PACE.store(if id == PaceId::Rapido { 1 } else { 0 }, Ordering::Relaxed);
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum DifficultyId {
    Facil,
    Normal,
    Dificil,
    Pesadelo,
}

pub struct Difficulty {
    pub id: DifficultyId,
    /// Multiplica a vida dos inimigos (e das colmeias).
    pub enemy_hp: f32,
    /// Multiplica o dano que o jogador recebe.
    pub damage_taken: f32,
    /// Multiplica quantos drones, rastejadores e vespas vêm por onda.
    pub enemy_count: f32,
    pub wave_heal: f32,
    pub break_seconds: f32,
}

pub const DIFFICULTIES: [Difficulty; 4] = [
    Difficulty { id: DifficultyId::Facil, enemy_hp: 0.75, damage_taken: 0.6, enemy_count: 0.8, wave_heal: 40.0, break_seconds: 10.0 },
    Difficulty { id: DifficultyId::Normal, enemy_hp: 1.0, damage_taken: 1.0, enemy_count: 1.0, wave_heal: 25.0, break_seconds: 8.0 },
    Difficulty { id: DifficultyId::Dificil, enemy_hp: 1.3, damage_taken: 1.35, enemy_count: 1.2, wave_heal: 15.0, break_seconds: 6.0 },
    Difficulty { id: DifficultyId::Pesadelo, enemy_hp: 1.6, damage_taken: 1.75, enemy_count: 1.4, wave_heal: 0.0, break_seconds: 5.0 },
];

pub fn difficulty(id: DifficultyId) -> &'static Difficulty {
    &DIFFICULTIES[id as usize]
}
