//! Parâmetros de jogo, copiados de `src/game/config.ts` e `src/game/pace.ts`
//! da versão web (ritmo Padrão). A versão web é o gabarito: se um número mudar
//! lá, muda aqui também.

pub mod render {
    /// Altura interna aproximada da imagem (linhas). A tela é um múltiplo inteiro disto.
    pub const PIXEL_HEIGHT: f32 = 200.0;
    pub const DITHER: f32 = 0.0;
    pub const OUTLINE: bool = true;
    pub const EXPOSURE: f32 = 1.05;
    pub const SATURATION: f32 = 1.25;
    pub const FOG_STEPS: f32 = 4.0;
    pub const CREASE_OUTLINE: bool = true;
}

pub mod camera {
    /// Campo de visão vertical (graus).
    pub const FOV: f32 = 75.0;
    pub const NEAR: f32 = 0.05;
    pub const FAR: f32 = 200.0;
}

pub mod player {
    pub const EYE_HEIGHT: f32 = 1.65;
    pub const RADIUS: f32 = 0.35;
    pub const WALK_SPEED: f32 = 5.0;
    pub const SPRINT_SPEED: f32 = 8.5;
    pub const ACCELERATION: f32 = 60.0;
    pub const AIR_ACCELERATION: f32 = 60.0;
    pub const JUMP_SPEED: f32 = 6.2;
    pub const STEP_HEIGHT: f32 = 0.5;
    pub const GRAVITY: f32 = 18.0;
    /// Sensibilidade do mouse (rad por pixel).
    pub const MOUSE_SENSITIVITY: f32 = 0.0022;
    /// Velocidade de giro do analógico direito (rad/s).
    pub const STICK_LOOK_SPEED: f32 = 3.2;
    pub const MAX_PITCH: f32 = std::f32::consts::FRAC_PI_2 - 0.05;
    /// dt máximo por quadro (s).
    pub const MAX_DELTA: f32 = 0.05;
}

pub mod arena {
    pub const SIZE: f32 = 40.0;
    pub const WALL_HEIGHT: f32 = 7.0;
    pub const WALL_THICKNESS: f32 = 1.0;
    pub const SEED: u32 = 1337;
    pub const CRATE_COUNT: usize = 18;
    pub const SPAWN_CLEAR_RADIUS: f32 = 4.0;
}
