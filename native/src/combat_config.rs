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

// ---------------------------------------------------------------------------
// Inimigos (mesmos números de `src/game/combat/config.ts`).

pub mod drone {
    pub const MAX_HP: f32 = 100.0;
    pub const RADIUS: f32 = 0.55;
    pub const SPEED: f32 = 4.2;
    pub const ACCEL: f32 = 6.0;
    pub const PREFERRED_RANGE: f32 = 9.0;
    pub const MIN_RANGE: f32 = 4.5;
    /// Acima dos olhos do jogador.
    pub const HOVER_OFFSET: f32 = 0.6;
    pub const MIN_Y: f32 = 0.9;
    pub const MAX_Y: f32 = 5.0;
    pub const ATTACK_RANGE: f32 = 16.0;
    /// Telegrafia antes do disparo.
    pub const ATTACK_WINDUP: f32 = 0.75;
    pub const ATTACK_COOLDOWN: f32 = 2.2;
    pub const PROJECTILE_SPEED: f32 = 15.0;
    pub const PROJECTILE_DAMAGE: f32 = 8.0;
    pub const SEPARATION: f32 = 1.8;
}

/// Rastejador: kamikaze de chão. Chega perto, pisca e explode.
pub mod crawler {
    pub const MAX_HP: f32 = 50.0;
    pub const RADIUS: f32 = 0.45;
    pub const HEIGHT: f32 = 0.42;
    pub const SPEED: f32 = 7.0;
    pub const ACCEL: f32 = 10.0;
    pub const ARM_RANGE: f32 = 2.2;
    pub const ARM_TIME: f32 = 0.6;
    pub const BLAST_RADIUS: f32 = 3.0;
    pub const BLAST_DAMAGE: f32 = 20.0;
    pub const SEPARATION: f32 = 1.3;
}

/// Faxineiro: robô de limpeza baixo que mira, corre em linha reta e deixa
/// poças que deixam o jogador lento.
pub mod sweeper {
    pub const MAX_HP: f32 = 70.0;
    pub const RADIUS: f32 = 0.5;
    pub const HEIGHT: f32 = 0.3;
    pub const AIM_TIME: f32 = 0.7;
    pub const RECOVER_TIME: f32 = 0.5;
    pub const RUN_SPEED: f32 = 8.0;
    pub const ACCEL: f32 = 6.0;
    pub const RUN_MAX: f32 = 14.0;
    pub const CONTACT_DAMAGE: f32 = 15.0;
    pub const PUDDLE_EVERY: f32 = 0.8;
    pub const PUDDLE_RADIUS: f32 = 0.9;
    pub const PUDDLE_LIFE: f32 = 7.0;
    pub const PUDDLE_SLOW: f32 = 0.55;
    pub const SEPARATION: f32 = 1.3;
}

/// Carregador (chefe do Mercado Noturno): empilhadeira. Frente blindada, motor nas costas.
pub mod loader {
    pub const MAX_HP: f32 = 1600.0;
    pub const RADIUS: f32 = 1.5;
    pub const HEIGHT: f32 = 0.9;
    pub const DRIVE_SPEED: f32 = 2.6;
    pub const TURN_RATE: f32 = 1.3;
    pub const CHARGE_TURN_RATE: f32 = 0.25;
    pub const FRONT_ZONE: f32 = 0.3;
    pub const ENGINE_ZONE: f32 = 2.0;
    pub const VOLLEY: u32 = 3;
    pub const VOLLEY_SPREAD: f32 = 0.18;
    pub const VOLLEY_EVERY: f32 = 3.2;
    pub const VOLLEY_DAMAGE: f32 = 14.0;
    pub const CHARGE_EVERY: f32 = 6.0;
    pub const CHARGE_WINDUP: f32 = 1.1;
    pub const CHARGE_SPEED: f32 = 11.0;
    pub const CHARGE_MAX: f32 = 18.0;
    pub const CHARGE_RECOVER: f32 = 1.6;
    pub const CHARGE_DAMAGE: f32 = 30.0;
    pub const CONTACT_DAMAGE: f32 = 8.0;
    pub const CONTACT_COOLDOWN: f32 = 1.0;
    pub const SWEEPERS_EVERY: f32 = 12.0;
}

/// Vespa: anda em bando de 5, orbita o jogador e mergulha.
pub mod wasp {
    pub const MAX_HP: f32 = 25.0;
    pub const RADIUS: f32 = 0.25;
    pub const SPEED: f32 = 9.0;
    pub const DIVE_SPEED: f32 = 13.0;
    pub const ORBIT_RADIUS: f32 = 7.0;
    pub const ORBIT_HEIGHT: f32 = 1.4;
    pub const ORBIT_SPIN: f32 = 0.7;
    pub const WINDUP: f32 = 0.35;
    pub const CONTACT_DAMAGE: f32 = 5.0;
    pub const RETREAT: f32 = 1.0;
    pub const DIVE_EVERY: [f32; 2] = [1.6, 3.2];
    pub const MAX_DIVING: usize = 2;
    pub const SEPARATION: f32 = 0.8;
    /// Vespas nascem em bandos deste tamanho.
    pub const BAND: u32 = 5;
}

/// Sentinela: tanque lento. Frente blindada, núcleo exposto nas costas, feixe que varre.
pub mod sentinel {
    pub const MAX_HP: f32 = 400.0;
    pub const RADIUS: f32 = 0.95;
    pub const HEIGHT: f32 = 1.1;
    pub const SPEED: f32 = 1.8;
    pub const ACCEL: f32 = 3.0;
    pub const TURN_RATE: f32 = 1.1;
    pub const PREFERRED_RANGE: f32 = 9.0;
    pub const ATTACK_RANGE: f32 = 22.0;
    pub const TELEGRAPH: f32 = 1.5;
    pub const BEAM_TIME: f32 = 1.6;
    pub const BEAM_TRACK: f32 = 0.45;
    pub const BEAM_DPS: f32 = 30.0;
    pub const BEAM_WIDTH: f32 = 0.55;
    pub const COOLDOWN: f32 = 2.4;
    pub const ARMOR_ZONE: f32 = 0.25;
    pub const CORE_ZONE: f32 = 2.0;
}

/// Guardião: suporte voador. Protege aliados por perto e foge do jogador.
pub mod guardian {
    pub const MAX_HP: f32 = 150.0;
    pub const RADIUS: f32 = 0.6;
    pub const SPEED: f32 = 3.5;
    pub const ACCEL: f32 = 3.0;
    pub const SHIELD_RADIUS: f32 = 8.0;
    pub const SHIELD_MULT: f32 = 0.5;
    pub const KEEP_AWAY: f32 = 13.0;
    pub const HOVER: f32 = 3.2;
    pub const MAX_LINKS: usize = 12;
}

/// Espectro: some, reaparece atrás do jogador (com aviso no chão) e dá uma rajada.
pub mod specter {
    pub const MAX_HP: f32 = 80.0;
    pub const RADIUS: f32 = 0.4;
    pub const SPEED: f32 = 4.0;
    pub const HOVER: f32 = 1.3;
    pub const PREFERRED_RANGE: f32 = 8.0;
    pub const BLINK_EVERY: [f32; 2] = [4.0, 6.0];
    pub const FADE: f32 = 0.4;
    pub const WARN: f32 = 0.55;
    pub const BEHIND: f32 = 4.0;
    pub const BURST: u32 = 3;
    pub const BURST_GAP: f32 = 0.16;
    pub const AIM_DELAY: f32 = 0.25;
    pub const PROJECTILE_DAMAGE: f32 = 6.0;
    pub const RECOVER: f32 = 1.0;
}

/// Prisma: torre flutuante. Fechado, devolve os tiros; abre para disparar e fica exposto.
pub mod prism {
    pub const MAX_HP: f32 = 120.0;
    pub const RADIUS: f32 = 0.6;
    pub const HOVER: f32 = 2.2;
    pub const SPEED: f32 = 1.5;
    pub const PREFERRED_RANGE: f32 = 11.0;
    pub const CLOSED_TIME: [f32; 2] = [2.6, 3.6];
    pub const OPENING: f32 = 0.45;
    pub const OPEN_TIME: f32 = 1.6;
    pub const CLOSING: f32 = 0.3;
    pub const SHOTS: u32 = 3;
    pub const PROJECTILE_DAMAGE: f32 = 7.0;
    pub const REFLECT_DAMAGE: f32 = 4.0;
}

/// Colmeia (Estufa): parada; solta vespas (quem solta é a partida).
pub mod hive {
    pub const MAX_HP: f32 = 300.0;
}

/// Coração (chefe do Núcleo).
pub mod heart {
    pub const MAX_HP: f32 = 2400.0;
    pub const HOVER: f32 = 4.2;
    /// Casca fechada (dano ×0,2) e aberta (núcleo exposto, ×1,5), em segundos.
    pub const CLOSED_TIME: f32 = 4.0;
    pub const OPEN_TIME: f32 = 3.0;
    pub const SHELL_ZONE: f32 = 0.2;
    pub const CORE_ZONE: f32 = 1.5;
    /// Anel de projéteis: quantos e de quanto em quanto tempo, por fase.
    pub const RING_COUNT: [u32; 3] = [10, 14, 18];
    pub const RING_EVERY: [f32; 3] = [3.2, 2.6, 2.0];
    /// Rajada mirada (fases 2 e 3).
    pub const BURST: u32 = 3;
    pub const BURST_EVERY: f32 = 1.8;
    pub const PROJECTILE_DAMAGE: f32 = 9.0;
}

pub const MAX_PROJECTILES: usize = 64;
/// Raio da cápsula do jogador (projéteis).
pub const PLAYER_RADIUS: f32 = 0.45;
/// O giro dos inimigos aparece em degraus (sprite de 8 lados).
pub const ENEMY_YAW_STEPS: f32 = 8.0;
