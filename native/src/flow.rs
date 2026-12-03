//! Em que tela o jogo está (porta do fluxo de `main.ts`, `Game.ts` e `Match.ts`):
//! logo da produtora → splash → menu → abertura (na Vigília) → partida ⇄ pausa.

use bevy::prelude::*;
use bevy::window::PrimaryWindow;

use crate::canvas::CanvasView;
use crate::game::{MatchState, Phase, Request, Requests};
use crate::i18n::t;
use crate::screens::{self, CUTSCENE_TOTAL, CutsceneArt, HOLD, OUTRO_TOTAL, STUDIO_END, SplashArt};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Screen {
    Studio,
    Splash,
    Menu,
    Cutscene,
    Playing,
    Paused,
}

#[derive(Resource)]
pub struct Flow {
    pub screen: Screen,
    /// Tempo na tela atual.
    pub t: f32,
    /// Saída em andamento (segundos que faltam) e para onde vai.
    leaving: f32,
    next: Screen,
    splash: SplashArt,
    cut: Option<CutsceneArt>,
    /// Abertura: desde quando algo está segurado (-1 = nada), fim esperando um toque.
    hold_since: f32,
    waiting: bool,
    armed: bool,
    /// A cena em curso é o encerramento do capítulo (volta à tela de resultado).
    outro: bool,
}

impl Default for Flow {
    fn default() -> Self {
        // Testes: NIGHT_SHIFT_SCREEN=splash|menu|cutscene|play começa direto ali.
        let screen = match std::env::var("NIGHT_SHIFT_SCREEN").as_deref() {
            Ok("studio") => Screen::Studio,
            Ok("splash") => Screen::Splash,
            Ok("menu") => Screen::Menu,
            Ok("cutscene") => Screen::Cutscene,
            Ok("play") => Screen::Playing,
            Ok("pause") => Screen::Paused,
            _ if std::env::var("NIGHT_SHIFT_SHOT").is_ok() => Screen::Playing,
            _ => Screen::Studio,
        };
        Self {
            screen,
            t: std::env::var("NIGHT_SHIFT_SCREEN_T").ok().and_then(|v| v.parse().ok()).unwrap_or(0.0),
            leaving: 0.0,
            next: screen,
            splash: SplashArt::default(),
            cut: None,
            hold_since: -1.0,
            waiting: false,
            armed: false,
            outro: false,
        }
    }
}

impl Flow {
    pub fn go(&mut self, s: Screen) {
        self.screen = s;
        self.next = s;
        self.t = 0.0;
        self.leaving = 0.0;
        self.hold_since = -1.0;
        self.waiting = false;
        self.armed = false;
        if s == Screen::Cutscene {
            self.cut = Some(CutsceneArt::new(&t().intro));
        }
        self.outro = false;
    }

    /// Toca o encerramento do capítulo; no fim, volta à tela de resultado.
    pub fn play_outro(&mut self) {
        self.go(Screen::Cutscene);
        self.cut = Some(CutsceneArt::new(&t().outro));
        self.outro = true;
    }

    fn leave(&mut self, to: Screen) {
        if self.leaving <= 0.0 {
            self.leaving = 0.35;
            self.next = to;
        }
    }

    /// A partida está rolando (não está em menu, pausa ou resultado).
    pub fn in_game(&self) -> bool {
        self.screen == Screen::Playing
    }
}

/// Algo foi apertado agora (tecla, mouse ou controle).
fn any_pressed(keys: &ButtonInput<KeyCode>, mouse: &ButtonInput<MouseButton>, pads: &Query<&Gamepad>) -> bool {
    keys.get_just_pressed().next().is_some() || mouse.get_just_pressed().next().is_some() || pads.iter().any(|p| p.get_just_pressed().next().is_some())
}

fn any_released(keys: &ButtonInput<KeyCode>, mouse: &ButtonInput<MouseButton>, pads: &Query<&Gamepad>) -> bool {
    keys.get_just_released().next().is_some() || mouse.get_just_pressed().next().is_some() || pads.iter().any(|p| p.get_just_released().next().is_some())
}

fn any_held(keys: &ButtonInput<KeyCode>, mouse: &ButtonInput<MouseButton>, pads: &Query<&Gamepad>) -> bool {
    keys.get_pressed().next().is_some() || mouse.get_pressed().next().is_some() || pads.iter().any(|p| p.get_pressed().next().is_some())
}

#[allow(clippy::too_many_arguments)]
pub fn flow_update(
    time: Res<Time>,
    keys: Res<ButtonInput<KeyCode>>,
    mouse: Res<ButtonInput<MouseButton>>,
    pads: Query<&Gamepad>,
    window: Single<&Window, With<PrimaryWindow>>,
    mut flow: ResMut<Flow>,
    mut view: ResMut<CanvasView>,
    mut m: ResMut<MatchState>,
    mut requests: ResMut<Requests>,
    mut lost: ResMut<crate::pad::PadLost>,
) {
    let dt = time.delta_secs().min(0.1);
    let f = &mut *flow;
    f.t += dt;
    let s = t();
    match f.screen {
        Screen::Studio | Screen::Splash => {
            view.visible = true;
            let closing = f.leaving > 0.0;
            if f.screen == Screen::Studio {
                screens::studio(&mut view.canvas, f.t.min(STUDIO_END));
                if !closing && (f.t >= STUDIO_END || any_released(&keys, &mouse, &pads)) {
                    f.leave(Screen::Splash);
                }
            } else {
                screens::splash(&mut view.canvas, &f.splash, f.t, s.title, s.press);
                if !closing && any_released(&keys, &mouse, &pads) {
                    f.leave(Screen::Menu);
                }
            }
        }
        Screen::Cutscene => {
            view.visible = true;
            if f.cut.is_none() {
                f.cut = Some(CutsceneArt::new(&s.intro));
            }
            let total = if f.outro { OUTRO_TOTAL } else { CUTSCENE_TOTAL };
            let held = any_held(&keys, &mouse, &pads);
            if held && f.hold_since < 0.0 {
                f.hold_since = f.t;
            }
            if !held {
                f.hold_since = -1.0;
                if f.waiting {
                    f.armed = true;
                }
            }
            // Fim: a última cena fica parada esperando um toque novo.
            if f.waiting && f.armed && any_pressed(&keys, &mouse, &pads) && !keys.just_pressed(KeyCode::Escape) {
                view.visible = false;
                if f.outro {
                    f.go(Screen::Playing);
                } else {
                    requests.0 = Some(Request::Start);
                }
                return;
            }
            let hold_k = if f.hold_since >= 0.0 && !f.waiting { Some((f.t - f.hold_since) / HOLD) } else { None };
            if !f.waiting && (hold_k.is_some_and(|k| k >= 1.0) || f.t >= total - 0.5) {
                f.waiting = true;
                f.armed = !held;
                f.t = f.t.max(total - 0.5);
                f.hold_since = -1.0;
            }
            if let Some(art) = &f.cut {
                if f.outro {
                    screens::outro(&mut view.canvas, art, f.t, f.waiting, hold_k, s.press, s.outro_title);
                } else {
                    screens::cutscene(&mut view.canvas, art, f.t, f.waiting, hold_k, s.press);
                }
            }
        }
        Screen::Menu => {
            view.visible = false;
        }
        Screen::Playing => {
            view.visible = false;
            let pad_pause = pads.iter().any(|p| p.any_just_pressed([GamepadButton::Start, GamepadButton::Select])) || std::mem::take(&mut lost.0);
            // Perder o foco pausa (menos nos testes, que rodam sem foco).
            let unfocused = !window.focused && !crate::game::test_start();
            if m.phase == Phase::Playing && (keys.just_pressed(KeyCode::Escape) || pad_pause || unfocused) {
                f.go(Screen::Paused);
            }
            // Última arena do capítulo: o encerramento toca por cima da tela de resultado.
            if m.phase == Phase::Victory && m.ended_for >= 1.5 && m.outro.take().is_some() {
                f.play_outro();
            }
        }
        Screen::Paused => {
            // A pausa é uma página do menu (Esc e Start voltam por lá).
            view.visible = false;
        }
    }
    // Saída em degraus das telas desenhadas.
    if f.leaving > 0.0 {
        f.leaving -= dt;
        view.fade = 1.0 - (f.leaving / 0.35).max(0.0);
        view.keep_bg = f.next == Screen::Splash;
        if f.leaving <= 0.0 {
            let next = f.next;
            f.go(next);
            view.fade = 0.0;
            if !matches!(next, Screen::Studio | Screen::Splash | Screen::Cutscene) {
                view.visible = false;
            }
        }
    } else {
        view.fade = 0.0;
        view.keep_bg = false;
    }
}

/// Condição de execução: a partida está rolando.
pub fn playing(flow: Res<Flow>, m: Res<MatchState>) -> bool {
    flow.screen == Screen::Playing && m.phase == Phase::Playing
}

/// Raiz da HUD da partida (some nos menus).
#[derive(Component)]
pub struct HudRoot;

pub fn hud_visibility(flow: Res<Flow>, mut q: Query<&mut Visibility, With<HudRoot>>) {
    let on = matches!(flow.screen, Screen::Playing | Screen::Paused);
    for mut v in &mut q {
        v.set_if_neq(if on { Visibility::Inherited } else { Visibility::Hidden });
    }
}
