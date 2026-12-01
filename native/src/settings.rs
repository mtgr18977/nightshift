//! Ajustes do jogador (porta de `src/game/settings/settings.ts`), salvos em
//! `settings.json` na pasta de dados do jogo. Se não der para gravar, valem
//! só enquanto o jogo estiver aberto.

use std::sync::{OnceLock, RwLock};

use serde::{Deserialize, Serialize};

use crate::i18n::{self, Lang};

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(default)]
pub struct Settings {
    /// "pt" ou "en".
    pub pt: bool,
    /// Multiplica a sensibilidade base do mouse.
    pub sensitivity: f32,
    pub invert_y: bool,
    /// Graus somados ao campo de visão do ritmo (Padrão 75, Rápido 90).
    pub fov_offset: f32,
    /// 0 grossos (150 linhas), 1 padrão (200), 2 finos (270).
    pub pixels: usize,
    /// 0 pequena, 1 média, 2 grande.
    pub crosshair: usize,
    pub show_fps: bool,
    pub fullscreen: bool,
    pub master: f32,
    pub sfx: f32,
    pub music: f32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            pt: i18n::system_lang() == Lang::Pt,
            sensitivity: 1.0,
            invert_y: false,
            fov_offset: 0.0,
            pixels: 1,
            crosshair: 1,
            show_fps: false,
            fullscreen: false,
            master: 0.8,
            sfx: 1.0,
            music: 0.6,
        }
    }
}

pub const PIXEL_OPTIONS: [f32; 3] = [150.0, 200.0, 270.0];
pub const SENSITIVITY: (f32, f32, f32) = (0.2, 3.0, 0.05);
pub const FOV_OFFSET: (f32, f32, f32) = (-15.0, 20.0, 1.0);
pub const VOLUME: (f32, f32, f32) = (0.0, 1.0, 0.05);

impl Settings {
    /// Aceita só valores conhecidos; o resto volta ao limite.
    fn sanitize(mut self) -> Self {
        self.sensitivity = self.sensitivity.clamp(SENSITIVITY.0, SENSITIVITY.1);
        self.fov_offset = self.fov_offset.clamp(FOV_OFFSET.0, FOV_OFFSET.1).round();
        self.pixels = self.pixels.min(2);
        self.crosshair = self.crosshair.min(2);
        for v in [&mut self.master, &mut self.sfx, &mut self.music] {
            *v = if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.8 };
        }
        self
    }

    pub fn lang(&self) -> Lang {
        if self.pt { Lang::Pt } else { Lang::En }
    }

    pub fn pixel_height(&self) -> f32 {
        PIXEL_OPTIONS[self.pixels.min(2)]
    }
}

fn cell() -> &'static RwLock<Settings> {
    static S: OnceLock<RwLock<Settings>> = OnceLock::new();
    S.get_or_init(|| RwLock::new(load()))
}

fn load() -> Settings {
    let from_file = crate::progress::data_dir()
        .and_then(|d| std::fs::read_to_string(d.join("settings.json")).ok())
        .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok());
    let mut s = from_file.unwrap_or_default().sanitize();
    // Testes: NIGHT_SHIFT_LANG manda no idioma.
    if let Ok(l) = std::env::var("NIGHT_SHIFT_LANG") {
        s.pt = l.to_lowercase().starts_with("pt");
    }
    s
}

/// Ajustes atuais.
pub fn get() -> Settings {
    *cell().read().unwrap_or_else(|e| e.into_inner())
}

/// Troca os ajustes, grava e aplica o que é global (idioma, volumes).
pub fn set(s: Settings) {
    let s = s.sanitize();
    *cell().write().unwrap_or_else(|e| e.into_inner()) = s;
    apply_globals(&s);
    if let Ok(text) = serde_json::to_string_pretty(&s) {
        crate::progress::write_file("settings.json", &text);
    }
}

/// Idioma e volumes (chamado na abertura e a cada troca).
pub fn apply_globals(s: &Settings) {
    i18n::set_lang(s.lang());
    crate::audio::set_volumes(s.master, s.sfx, s.music);
}

/// Volta tudo ao padrão, menos o idioma.
pub fn reset() {
    let pt = get().pt;
    set(Settings { pt, ..Settings::default() });
}
