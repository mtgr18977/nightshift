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
    /// Multiplica a velocidade base do analógico direito.
    pub pad_sensitivity: f32,
    /// Assistência de mira com controle: 0 desligada, 1 leve, 2 padrão.
    pub aim_assist: usize,
    /// Força da vibração do controle (0 desliga).
    pub vibration: f32,
    /// Graus somados ao campo de visão do ritmo (Padrão 75, Rápido 90).
    pub fov_offset: f32,
    /// Resolução: false = Retrô (pixel art), true = Full HD (1080 linhas, texturas detalhadas).
    pub full_hd: bool,
    /// 0 grossos (150 linhas), 1 padrão (200), 2 finos (270). Só vale no Retrô.
    pub pixels: usize,
    /// 0 pequena, 1 média, 2 grande.
    pub crosshair: usize,
    pub show_fps: bool,
    pub fullscreen: bool,
    pub master: f32,
    pub sfx: f32,
    pub music: f32,
    /// Cor das armas: 0 a de sempre, 1 a da caneca (liberada achando as 5 canecas de um capítulo).
    pub weapon_skin: usize,
    pub weapon_skin_unlocked: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            pt: i18n::system_lang() == Lang::Pt,
            sensitivity: 1.0,
            invert_y: false,
            pad_sensitivity: 1.0,
            aim_assist: 1,
            vibration: 0.75,
            fov_offset: 0.0,
            full_hd: false,
            pixels: 1,
            crosshair: 1,
            show_fps: false,
            fullscreen: false,
            master: 0.8,
            sfx: 1.0,
            music: 0.6,
            weapon_skin: 0,
            weapon_skin_unlocked: false,
        }
    }
}

pub const PIXEL_OPTIONS: [f32; 3] = [150.0, 200.0, 270.0];
/// Linhas internas no Full HD.
pub const FULL_HD_LINES: f32 = 1080.0;
pub const SENSITIVITY: (f32, f32, f32) = (0.2, 3.0, 0.05);
pub const FOV_OFFSET: (f32, f32, f32) = (-15.0, 20.0, 1.0);
pub const PAD_SENSITIVITY: (f32, f32, f32) = (0.3, 2.5, 0.05);
pub const VIBRATION: (f32, f32, f32) = (0.0, 1.0, 0.25);
pub const VOLUME: (f32, f32, f32) = (0.0, 1.0, 0.05);

impl Settings {
    /// Aceita só valores conhecidos; o resto volta ao limite.
    fn sanitize(mut self) -> Self {
        self.sensitivity = self.sensitivity.clamp(SENSITIVITY.0, SENSITIVITY.1);
        self.pad_sensitivity = if self.pad_sensitivity.is_finite() { self.pad_sensitivity.clamp(PAD_SENSITIVITY.0, PAD_SENSITIVITY.1) } else { 1.0 };
        self.aim_assist = self.aim_assist.min(2);
        self.vibration = if self.vibration.is_finite() { self.vibration.clamp(0.0, 1.0) } else { 0.75 };
        self.fov_offset = self.fov_offset.clamp(FOV_OFFSET.0, FOV_OFFSET.1).round();
        self.pixels = self.pixels.min(2);
        self.crosshair = self.crosshair.min(2);
        self.weapon_skin = if self.weapon_skin_unlocked { self.weapon_skin.min(1) } else { 0 };
        for v in [&mut self.master, &mut self.sfx, &mut self.music] {
            *v = if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.8 };
        }
        self
    }

    pub fn lang(&self) -> Lang {
        if self.pt { Lang::Pt } else { Lang::En }
    }

    pub fn pixel_height(&self) -> f32 {
        if self.full_hd { FULL_HD_LINES } else { PIXEL_OPTIONS[self.pixels.min(2)] }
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
    let (pt, weapon_skin_unlocked) = (get().pt, get().weapon_skin_unlocked);
    set(Settings { pt, weapon_skin_unlocked, ..Settings::default() });
}

/// Passo de um ajuste: tamanho dos pixels, mira, tela cheia e campo de visão
/// valem na hora, sem reabrir o jogo.
#[derive(bevy::prelude::Component)]
pub struct FpsText;

use bevy::prelude::*;
use bevy::window::{MonitorSelection, PrimaryWindow, WindowMode};

pub fn setup_fps(mut commands: Commands) {
    commands.spawn((
        FpsText,
        Text::new(""),
        TextFont { font_size: FontSize::Px(14.0), ..default() },
        TextColor(crate::hud::hex(crate::palette::LIMA)),
        Node { position_type: PositionType::Absolute, left: Val::Px(8.0), top: Val::Px(6.0), ..default() },
        GlobalZIndex(30),
        Visibility::Hidden,
    ));
}

/// Aplica o que mudou nos ajustes e cuida do medidor de FPS (F3 liga e desliga).
#[allow(clippy::too_many_arguments)]
pub fn apply_live(
    mut last: Local<Option<Settings>>,
    mut avg: Local<f32>,
    time: Res<Time>,
    keys: Res<ButtonInput<KeyCode>>,
    mut window: Single<&mut Window, With<PrimaryWindow>>,
    mut look: ResMut<crate::pixel::Look>,
    mut images: ResMut<Assets<Image>>,
    mut mats: ResMut<Assets<crate::materials::WorldMaterial>>,
    mut fov: ResMut<crate::pixel::Fov>,
    mut cross: Query<&mut Node, (With<crate::hud::Crosshair>, Without<FpsText>)>,
    mut fps: Single<(&mut Text, &mut Visibility), With<FpsText>>,
) {
    if keys.just_pressed(KeyCode::F3) {
        let mut s = get();
        s.show_fps = !s.show_fps;
        set(s);
    }
    let s = get();
    if *last != Some(s) {
        let first = last.is_none();
        let before = last.unwrap_or(s);
        *last = Some(s);
        if look.pixel_height != s.pixel_height() {
            look.pixel_height = s.pixel_height();
        }
        if look.full_hd != s.full_hd {
            look.full_hd = s.full_hd;
        }
        if !first && before.full_hd != s.full_hd {
            // Texturas no novo nível de detalhe e neblina em faixas (Retrô) ou contínua (Full HD).
            crate::textures::regenerate(&mut images);
            let steps = crate::materials::fog_steps();
            for (_, m) in mats.iter_mut() {
                m.params.fog.z = steps;
            }
        }
        if first || before.fov_offset != s.fov_offset {
            let want = crate::pace::pace().fov + s.fov_offset;
            if fov.0 != want {
                fov.0 = want;
            }
        }
        let size = [30.0, 40.0, 60.0][s.crosshair.min(2)];
        for mut n in &mut cross {
            n.width = Val::Px(size);
            n.height = Val::Px(size);
            n.margin = UiRect { left: Val::Px(-size / 2.0), top: Val::Px(-size / 2.0), ..default() };
        }
        let mode = if s.fullscreen { WindowMode::BorderlessFullscreen(MonitorSelection::Current) } else { WindowMode::Windowed };
        if window.mode != mode {
            window.mode = mode;
        }
    }
    let (text, vis) = &mut *fps;
    vis.set_if_neq(if s.show_fps { Visibility::Inherited } else { Visibility::Hidden });
    if s.show_fps {
        let dt = time.delta_secs().max(1e-4);
        *avg = if *avg <= 0.0 { 1.0 / dt } else { *avg * 0.92 + (1.0 / dt) * 0.08 };
        let v = format!("{} FPS", avg.round() as u32);
        if text.0 != v {
            text.0 = v;
        }
    }
}
