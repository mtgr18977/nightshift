//! Paleta fixa de 16 cores (igual a `src/game/render/palette.ts`).

pub const NOITE: u32 = 0x1b1029;
pub const BERINJELA: u32 = 0x3b1f4a;
pub const VINHO: u32 = 0x6b2d5c;
pub const AMEIXA: u32 = 0x5a4a6b;
pub const LILAS: u32 = 0x9a8aa8;
pub const CREME: u32 = 0xf4ead5;
pub const CORAL: u32 = 0xe8344e;
pub const LARANJA: u32 = 0xff6b3d;
pub const PESSEGO: u32 = 0xff9e7a;
pub const MAGENTA: u32 = 0xff3ea5;
pub const ROSA: u32 = 0xff8fd1;
pub const VIOLETA: u32 = 0x8b4dff;
pub const LAVANDA: u32 = 0xc59bff;
pub const TURQUESA: u32 = 0x1fc9b8;
pub const MENTA: u32 = 0x2fd67b;
pub const LIMA: u32 = 0xa6f04a;

/// As 16 cores em ordem (a primeira é a do contorno).
pub const LIST: [u32; 16] = [
    NOITE, BERINJELA, VINHO, AMEIXA, LILAS, CREME, CORAL, LARANJA, PESSEGO, MAGENTA, ROSA,
    VIOLETA, LAVANDA, TURQUESA, MENTA, LIMA,
];

/// Papéis das cores (CONFIG.colors na versão web).
pub mod role {
    use super::*;
    pub const SHADOW: u32 = BERINJELA;
    pub const DEEP: u32 = NOITE;
    pub const METAL: u32 = AMEIXA;
    pub const METAL_LIGHT: u32 = LILAS;
    pub const PLAYER: u32 = LIMA;
    pub const ACCENT: u32 = TURQUESA;
    pub const WARNING: u32 = LARANJA;
    pub const FOG: u32 = NOITE;
    pub const DANGER: u32 = MAGENTA;
    pub const LIGHT: u32 = CREME;
}

/// sRGB 0..1 (como está escrito no hexadecimal).
pub fn srgb(hex: u32) -> [f32; 3] {
    [
        ((hex >> 16) & 255) as f32 / 255.0,
        ((hex >> 8) & 255) as f32 / 255.0,
        (hex & 255) as f32 / 255.0,
    ]
}

fn to_linear(c: f32) -> f32 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

pub fn to_srgb(c: f32) -> f32 {
    if c <= 0.0031308 { c * 12.92 } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 }
}

/// Cor linear (como o three.js guarda internamente).
pub fn linear(hex: u32) -> [f32; 3] {
    let [r, g, b] = srgb(hex);
    [to_linear(r), to_linear(g), to_linear(b)]
}
