//! Menus (porta de `MainMenu.ts`, `SettingsScreen.ts` e das telas de pausa e
//! resultado da web): início, nova partida em 5 passos (capítulo, fase,
//! dificuldade, ritmo, jogar), perfis, ajustes, controles, pausa e resultado. Mouse, teclado e controle: setas/WASD/direcional
//! movem o foco, Enter/Espaço/A escolhem, Esc/B voltam.
//!
//! Cada página é montada de novo quando muda (são poucos nós); o foco só
//! troca cores.

use bevy::picking::hover::Hovered;
use bevy::prelude::*;

use crate::combat::Health;
use crate::flow::{Flow, Screen};
use crate::game::{MatchConfig, MatchState, MatchStats, Phase, Request, Requests};
use crate::hud::{PixelText, hex, ptext, set_text};
use crate::i18n::t;
use crate::pace::{DifficultyId, PaceId};
use crate::palette;
use crate::i18n::{chapter_name, fill, fill_ab, level_text};
use crate::levels;
use crate::progress::{Checkpoint, DIFF_IDS, LEVEL_IDS, Progress};
use crate::settings::{self, Settings};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Page {
    #[default]
    Home,
    Chapter,
    Level,
    Difficulty,
    Pace,
    Ready,
    Profiles,
    Settings,
    Controls,
    Pause,
    Result,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Action {
    Continue,
    Profiles,
    Settings,
    PickSlot(usize),
    Erase(usize),
    Rename(usize),
    Setting(Key),
    ResetSettings,
    SaveQuit,
    NewGame,
    Controls,
    Quit,
    Back,
    Next,
    PickChapter(usize),
    PickLevel(usize),
    PickDiff(usize),
    PickPace(usize),
    Play,
    Resume,
    Restart,
    ToMenu,
    PlayAgain,
    NextLevel,
}

/// Linhas da tela de ajustes.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Key {
    Lang,
    Master,
    Sfx,
    Music,
    Sensitivity,
    InvertY,
    PadSensitivity,
    AimAssist,
    Vibration,
    Fov,
    Resolution,
    Pixels,
    Crosshair,
    Fps,
    Fullscreen,
    WeaponSkin,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Look {
    /// Botão cheio (ação principal).
    Primary,
    Plain,
    /// Opção de lista; `fast` pinta de laranja quando escolhida.
    Option { selected: bool, fast: bool },
    /// Linha compacta de ajuste (nome à esquerda, valor à direita).
    Row,
}

struct Item {
    button: Entity,
    label: Entity,
    action: Action,
    enabled: bool,
    look: Look,
}

#[derive(Resource, Default)]
pub struct MenuUi {
    page: Page,
    /// Página montada agora e a "versão" do que ela mostra.
    built: Option<(Page, u32)>,
    root: Option<Entity>,
    items: Vec<Item>,
    focus: usize,
    /// Muda quando uma escolha muda (remonta a página).
    serial: u32,
    /// Escolhas da nova partida.
    level: usize,
    diff: usize,
    pace: usize,
    /// Repetição do analógico.
    stick_cool: f32,
    /// O analógico continua inclinado (repete mais rápido).
    stick_held: bool,
    /// Botão que recebe o foco na próxima montagem.
    focus_action: Option<Action>,
    /// Perfil com "Apagar" esperando confirmação.
    confirm_erase: Option<usize>,
    /// Perfil recebendo um nome pelo teclado, e o que já foi digitado.
    renaming: Option<(usize, String)>,
}

impl MenuUi {
    fn open(&mut self, p: Page) {
        self.page = p;
        self.focus = 0;
        self.serial += 1;
        self.confirm_erase = None;
        self.renaming = None;
    }

    /// Escolhas da última partida do perfil atual.
    fn load_choices(&mut self, progress: &Progress) {
        self.level = progress.last_level().and_then(|id| LEVEL_IDS.iter().position(|x| *x == id)).unwrap_or(0);
        if !level_open(progress, self.level) {
            self.level = 0;
        }
        self.diff = progress.last_difficulty().and_then(|id| DIFF_IDS.iter().position(|x| *x == id)).unwrap_or(1);
        if !diff_open(progress, self.diff) {
            self.diff = 1;
        }
        self.pace = if progress.pace() == Some("rapido") { 1 } else { 0 };
    }
}

/// "Fase 2-1 Estufa, onda 3, Normal + Rápido".
pub fn checkpoint_label(c: &Checkpoint) -> String {
    let s = t();
    let li = levels::index_of(&c.level).unwrap_or(0);
    let di = DIFF_IDS.iter().position(|x| *x == c.difficulty).unwrap_or(1);
    let mut d = s.difficulties[di].0.to_string();
    if c.pace == "rapido" {
        d = format!("{d} + {}", s.paces[1].0);
    }
    fill_ab(&fill(s.checkpoint, levels::def(li).code(), level_text(&c.level).0), c.waves_done + 1, d)
}

/// O jogo salvo do perfil, se a fase dele ainda está liberada.
fn usable_checkpoint(progress: &Progress) -> Option<&Checkpoint> {
    progress.checkpoint().filter(|c| LEVEL_IDS.iter().position(|x| *x == c.level).is_some_and(|i| level_open(progress, i)))
}

const KEYS: [Key; 16] = [
    Key::Lang,
    Key::Master,
    Key::Sfx,
    Key::Music,
    Key::Sensitivity,
    Key::InvertY,
    Key::PadSensitivity,
    Key::AimAssist,
    Key::Vibration,
    Key::Fov,
    Key::Resolution,
    Key::Pixels,
    Key::Crosshair,
    Key::Fps,
    Key::Fullscreen,
    Key::WeaponSkin,
];

fn key_label(k: Key) -> &'static str {
    let s = t();
    match k {
        Key::Lang => s.language,
        Key::Master => s.master,
        Key::Sfx => s.effects,
        Key::Music => s.music,
        Key::Sensitivity | Key::PadSensitivity => s.sensitivity,
        Key::InvertY => s.invert_y,
        Key::AimAssist => s.aim_assist,
        Key::Vibration => s.vibration,
        Key::Fov => s.fov,
        Key::Resolution => s.resolution,
        Key::Pixels => s.pixels,
        Key::Crosshair => s.crosshair,
        Key::Fps => s.fps,
        Key::Fullscreen => s.fullscreen,
        Key::WeaponSkin => s.weapon_skin,
    }
}

fn key_value(st: &Settings, k: Key) -> String {
    let s = t();
    let yes = |b: bool| if b { s.on } else { s.off }.to_string();
    let pct = |v: f32| format!("{}%", (v * 100.0).round() as i32);
    match k {
        Key::Lang => if st.pt { "Português" } else { "English" }.to_string(),
        Key::Master => pct(st.master),
        Key::Sfx => pct(st.sfx),
        Key::Music => pct(st.music),
        Key::Sensitivity | Key::PadSensitivity => {
            let n = if k == Key::Sensitivity { st.sensitivity } else { st.pad_sensitivity };
            let v = format!("{n:.2}");
            if st.pt { v.replace('.', ",") } else { v }
        }
        Key::AimAssist => s.aim_assist_options[st.aim_assist.min(2)].to_string(),
        Key::Vibration => if st.vibration <= 0.0 { s.off.to_string() } else { pct(st.vibration) },
        Key::InvertY => yes(st.invert_y),
        Key::Fov => {
            let base = crate::pace::pace().fov;
            let v = st.fov_offset.round() as i32;
            if v == 0 { format!("{}°", base.round() as i32) } else { format!("{}° ({v:+})", (base + st.fov_offset).round() as i32) }
        }
        Key::Resolution => s.resolution_options[st.full_hd as usize].to_string(),
        Key::Pixels => s.pixel_options[st.pixels.min(2)].to_string(),
        Key::Crosshair => s.crosshair_options[st.crosshair.min(2)].to_string(),
        Key::Fps => yes(st.show_fps),
        Key::Fullscreen => yes(st.fullscreen),
        Key::WeaponSkin => s.weapon_skin_options[st.weapon_skin.min(1)].to_string(),
    }
}

/// Botões do controle em uso para cada linha da tela de controles.
fn pad_row(i: usize) -> String {
    use crate::pad::{Btn, name};
    match i {
        0 => name(Btn::Ls).to_string(),
        1 => name(Btn::Rs).to_string(),
        2 => name(Btn::Rt).to_string(),
        3 => name(Btn::DPad).to_string(),
        4 => format!("{} {} / {}", name(Btn::Rb), name(Btn::Lb), name(Btn::North)),
        5 => name(Btn::West).to_string(),
        6 => format!("{} / {}", name(Btn::Lt), name(Btn::L3)),
        7 => name(Btn::South).to_string(),
        8 => name(Btn::West).to_string(),
        _ => format!("{} / {}", name(Btn::Start), name(Btn::Select)),
    }
}

/// Muda um ajuste um passo para `dir`. `wrap` dá a volta no fim (clique).
fn adjust(st: &mut Settings, k: Key, dir: i32, wrap: bool) {
    let slide = |v: &mut f32, (lo, hi, step): (f32, f32, f32)| {
        let n = ((hi - lo) / step).round() as i32;
        let i = ((*v - lo) / step).round() as i32 + dir;
        let i = if wrap { i.rem_euclid(n + 1) } else { i.clamp(0, n) };
        *v = lo + i as f32 * step;
    };
    let pick = |v: &mut usize, n: i32| {
        let i = *v as i32 + dir;
        *v = if wrap { i.rem_euclid(n) } else { i.clamp(0, n - 1) } as usize;
    };
    match k {
        Key::Lang => st.pt = !st.pt,
        Key::Master => slide(&mut st.master, settings::VOLUME),
        Key::Sfx => slide(&mut st.sfx, settings::VOLUME),
        Key::Music => slide(&mut st.music, settings::VOLUME),
        Key::Sensitivity => slide(&mut st.sensitivity, settings::SENSITIVITY),
        Key::InvertY => st.invert_y = !st.invert_y,
        Key::PadSensitivity => slide(&mut st.pad_sensitivity, settings::PAD_SENSITIVITY),
        Key::AimAssist => pick(&mut st.aim_assist, 3),
        Key::Vibration => slide(&mut st.vibration, settings::VIBRATION),
        Key::Fov => slide(&mut st.fov_offset, settings::FOV_OFFSET),
        Key::Resolution => st.full_hd = !st.full_hd,
        Key::Pixels => pick(&mut st.pixels, 3),
        Key::Crosshair => pick(&mut st.crosshair, 3),
        Key::Fps => st.show_fps = !st.show_fps,
        Key::Fullscreen => st.fullscreen = !st.fullscreen,
        Key::WeaponSkin => pick(&mut st.weapon_skin, 2),
    }
}

const DIFFS: [DifficultyId; 4] = [DifficultyId::Facil, DifficultyId::Normal, DifficultyId::Dificil, DifficultyId::Pesadelo];
const PACES: [PaceId; 2] = [PaceId::Padrao, PaceId::Rapido];

/// Página que deve estar na tela agora (ou nenhuma).
fn wanted(flow: &Flow, m: &MatchState, ui: &MenuUi) -> Option<Page> {
    match flow.screen {
        Screen::Menu => Some(ui.page),
        Screen::Paused => Some(if matches!(ui.page, Page::Controls | Page::Settings) { ui.page } else { Page::Pause }),
        Screen::Playing if m.phase != Phase::Playing && m.ended_for > 0.6 => Some(Page::Result),
        _ => None,
    }
}

fn level_open(progress: &Progress, i: usize) -> bool {
    i < LEVEL_IDS.len() && progress.is_level_unlocked(i)
}

fn diff_open(progress: &Progress, i: usize) -> bool {
    i < 3 || progress.nightmare_unlocked() || std::env::var("NIGHT_SHIFT_UNLOCK").is_ok()
}

/// Começa a montar: escolhas da última partida deste perfil. Também troca a
/// fonte padrão (sem acentos) pela JetBrains Mono embutida.
pub fn setup_menu(mut commands: Commands, progress: Res<Progress>, mut fonts: ResMut<Assets<Font>>) {
    let _ = fonts.insert(&Handle::<Font>::default(), Font::from_bytes(include_bytes!("fonts/JetBrainsMono-Medium.ttf").to_vec()));
    let mut ui = MenuUi::default();
    ui.load_choices(&progress);
    // Testes: NIGHT_SHIFT_MENU abre uma página direto.
    ui.page = match std::env::var("NIGHT_SHIFT_MENU").as_deref() {
        Ok("chapter") => Page::Chapter,
        Ok("level") => Page::Level,
        Ok("difficulty") => Page::Difficulty,
        Ok("pace") => Page::Pace,
        Ok("ready") => Page::Ready,
        Ok("controls") => Page::Controls,
        Ok("profiles") => Page::Profiles,
        Ok("settings") => Page::Settings,
        _ => Page::Home,
    };
    commands.insert_resource(ui);
}

// ---------------------------------------------------------------------------
// Montagem

struct Builder<'a, 'w, 's> {
    commands: &'a mut Commands<'w, 's>,
    images: &'a mut Assets<Image>,
    items: Vec<Item>,
}

impl Builder<'_, '_, '_> {
    fn text(&mut self, text: &str, scale: u32, color: u32) -> Entity {
        ptext(self.commands, self.images, text, scale, color)
    }

    /// Texto corrido pequeno (descrições), na fonte do sistema de janelas.
    fn hint(&mut self, text: &str, color: u32) -> Entity {
        self.commands
            .spawn((
                Text::new(text),
                TextFont { font_size: FontSize::Px(15.0), ..default() },
                TextColor(hex(color)),
                Node { max_width: Val::Px(470.0), ..default() },
            ))
            .id()
    }

    fn column(&mut self, gap: f32) -> Entity {
        self.commands.spawn(Node { flex_direction: FlexDirection::Column, row_gap: Val::Px(gap), width: Val::Percent(100.0), ..default() }).id()
    }

    fn row(&mut self, gap: f32) -> Entity {
        self.commands.spawn(Node { column_gap: Val::Px(gap), width: Val::Percent(100.0), ..default() }).id()
    }

    fn button(&mut self, label: &str, action: Action, look: Look, enabled: bool, extra: &[Entity]) -> Entity {
        let label_e = self.text(label, 2, palette::CREME);
        let (pad, align) = match look {
            Look::Option { .. } => (UiRect::axes(Val::Px(12.0), Val::Px(9.0)), AlignItems::FlexStart),
            Look::Row => (UiRect::axes(Val::Px(12.0), Val::Px(5.0)), AlignItems::FlexStart),
            _ => (UiRect::axes(Val::Px(16.0), Val::Px(12.0)), AlignItems::Center),
        };
        let head = self.commands.spawn(Node { column_gap: Val::Px(10.0), align_items: AlignItems::Center, width: Val::Percent(100.0), ..default() }).id();
        self.commands.entity(head).add_child(label_e);
        let b = self
            .commands
            .spawn((
                Hovered::default(),
                Node {
                    flex_direction: FlexDirection::Column,
                    align_items: align,
                    row_gap: Val::Px(6.0),
                    padding: pad,
                    border: UiRect::all(Val::Px(2.0)),
                    flex_grow: 1.0,
                    flex_basis: Val::Px(0.0),
                    ..default()
                },
                BackgroundColor(Color::NONE),
                BorderColor::all(hex(palette::VINHO)),
            ))
            .id();
        self.commands.entity(b).add_child(head);
        if let Some((tags, rest)) = extra.split_first() {
            // O primeiro extra vai na linha do nome (etiquetas), o resto embaixo.
            let spacer = self.commands.spawn(Node { flex_grow: 1.0, ..default() }).id();
            self.commands.entity(head).add_children(&[spacer, *tags]);
            self.commands.entity(b).add_children(rest);
        }
        self.items.push(Item { button: b, label: label_e, action, enabled, look });
        b
    }

    /// Botão que não estica (largura do conteúdo).
    fn shrink(&mut self, e: Entity, width: f32) {
        self.commands.entity(e).insert(Node {
            flex_direction: FlexDirection::Column,
            align_items: AlignItems::Center,
            justify_content: JustifyContent::Center,
            padding: UiRect::axes(Val::Px(12.0), Val::Px(9.0)),
            border: UiRect::all(Val::Px(2.0)),
            width: Val::Px(width),
            flex_shrink: 0.0,
            ..default()
        });
    }

    fn heading(&mut self, text: &str) -> Entity {
        let e = self.text(text, 1, palette::LILAS);
        let wrap = self.commands.spawn(Node { margin: UiRect::top(Val::Px(6.0)), ..default() }).id();
        self.commands.entity(wrap).add_child(e);
        wrap
    }
}

/// Monta a página `p` e devolve a raiz.
#[allow(clippy::too_many_arguments)]
fn build(
    b: &mut Builder,
    p: Page,
    ui: &MenuUi,
    progress: &Progress,
    cfg: &MatchConfig,
    m: &MatchState,
    stats: &MatchStats,
    health: &Health,
) -> Entity {
    let s = t();
    let in_menu = !matches!(p, Page::Pause | Page::Result);
    let root = b
        .commands
        .spawn((
            Node {
                position_type: PositionType::Absolute,
                width: Val::Percent(100.0),
                height: Val::Percent(100.0),
                justify_content: JustifyContent::Center,
                align_items: AlignItems::Center,
                flex_direction: FlexDirection::Column,
                row_gap: Val::Px(18.0),
                ..default()
            },
            BackgroundColor(hex(palette::NOITE).with_alpha(if in_menu { 0.72 } else { 0.78 })),
            GlobalZIndex(10),
        ))
        .id();
    if p == Page::Home {
        let title = b.text(s.title, 9, palette::LIMA);
        b.commands.entity(root).add_child(title);
    }
    let panel = b
        .commands
        .spawn((
            Node {
                flex_direction: FlexDirection::Column,
                row_gap: Val::Px(10.0),
                padding: UiRect::axes(Val::Px(24.0), Val::Px(20.0)),
                border: UiRect::all(Val::Px(2.0)),
                // Os ajustes vão em duas colunas (não cabem numa só em 800 px).
                width: Val::Px(if p == Page::Settings { 900.0 } else { 520.0 }),
                max_width: Val::Percent(94.0),
                ..default()
            },
            BackgroundColor(hex(palette::NOITE).with_alpha(0.92)),
            BorderColor::all(hex(palette::VINHO)),
        ))
        .id();
    b.commands.entity(root).add_child(panel);
    let mut kids: Vec<Entity> = vec![];

    match p {
        Page::Home => {
            let chip_tag = b.text(&fill(s.levels_cleared, format!("{}/{}", progress.cleared_count(), LEVEL_IDS.len()), ""), 1, palette::LIMA);
            let chip_label = progress.name().map(str::to_string).unwrap_or_else(|| fill(s.profile, progress.slot() + 1, ""));
            let chip = b.button(&chip_label, Action::Profiles, Look::Row, true, &[chip_tag]);
            kids.push(chip);
            let list = b.column(8.0);
            let saved = usable_checkpoint(progress);
            if let Some(c) = saved {
                let tag = b.text("", 1, palette::LILAS);
                let hint = b.hint(&checkpoint_label(c), palette::NOITE);
                let e = b.button(s.continue_, Action::Continue, Look::Primary, true, &[tag, hint]);
                b.commands.entity(list).add_child(e);
            }
            let ng = b.button(s.new_game, Action::NewGame, if saved.is_some() { Look::Plain } else { Look::Primary }, true, &[]);
            let pf = b.button(s.profiles, Action::Profiles, Look::Plain, true, &[]);
            let row = b.row(8.0);
            let st = b.button(s.settings, Action::Settings, Look::Plain, true, &[]);
            let ct = b.button(s.controls, Action::Controls, Look::Plain, true, &[]);
            b.commands.entity(row).add_children(&[st, ct]);
            let qt = b.button(s.quit, Action::Quit, Look::Plain, true, &[]);
            b.commands.entity(list).add_children(&[ng, pf, row, qt]);
            kids.push(list);
            let hint = b.hint(s.autosave_hint, palette::LILAS);
            kids.push(hint);
        }
        Page::Profiles => {
            let title = b.text(s.profiles_title, 3, palette::CREME);
            kids.push(title);
            let hint = b.hint(s.profiles_hint, palette::LILAS);
            kids.push(hint);
            let list = b.column(6.0);
            for sm in progress.summaries() {
                let active = sm.slot == progress.slot();
                let head = if sm.empty { s.empty.to_string() } else { fill(s.cleared_of, sm.cleared, LEVEL_IDS.len()) };
                let tag_text = if active { format!("{head}   {}", s.in_use) } else { head };
                let tag = b.text(&tag_text, 1, if active { palette::LIMA } else { palette::LILAS });
                let detail = match (&sm.checkpoint, sm.empty) {
                    (Some(c), _) => fill(s.saved, checkpoint_label(c), crate::progress::when(c.saved_at)),
                    (None, true) => s.none.to_string(),
                    (None, false) => match sm.touched_at {
                        Some(ts) => format!("{} - {}", s.no_run, crate::progress::when(ts)),
                        None => s.no_run.to_string(),
                    },
                };
                let hint = b.hint(&detail, palette::LILAS);
                let row = b.row(6.0);
                let typing = ui.renaming.as_ref().filter(|(slot, _)| *slot == sm.slot).map(|(_, txt)| txt.clone());
                let label = match (&typing, &sm.name) {
                    // Digitando: o texto com um cursor no fim.
                    (Some(txt), _) => format!("{txt}_"),
                    (None, Some(n)) => n.clone(),
                    (None, None) => fill(s.profile, sm.slot + 1, ""),
                };
                let e = b.button(&label, Action::PickSlot(sm.slot), Look::Option { selected: active, fast: false }, true, &[tag, hint]);
                b.commands.entity(row).add_child(e);
                let rn = b.button(if typing.is_some() { s.confirm } else { s.rename }, Action::Rename(sm.slot), Look::Plain, true, &[]);
                b.shrink(rn, 120.0);
                b.commands.entity(row).add_child(rn);
                if !sm.empty {
                    let confirming = ui.confirm_erase == Some(sm.slot);
                    let er = b.button(if confirming { s.confirm } else { s.erase }, Action::Erase(sm.slot), Look::Plain, true, &[]);
                    b.shrink(er, 140.0);
                    b.commands.entity(row).add_child(er);
                }
                b.commands.entity(list).add_child(row);
            }
            kids.push(list);
            let back = b.button(s.back, Action::Back, Look::Plain, true, &[]);
            kids.push(back);
        }
        Page::Settings => {
            let title = b.text(s.settings_title, 3, palette::CREME);
            kids.push(title);
            let st = settings::get();
            let cols = b.row(24.0);
            let left = b.column(4.0);
            let right = b.column(4.0);
            for c in [left, right] {
                b.commands.entity(c).entry::<Node>().and_modify(|mut n| {
                    n.flex_grow = 1.0;
                    n.flex_basis = Val::Px(0.0);
                    n.width = Val::Auto;
                });
            }
            b.commands.entity(cols).entry::<Node>().and_modify(|mut n| {
                n.width = Val::Percent(100.0);
                n.align_items = AlignItems::FlexStart;
            });
            b.commands.entity(cols).add_children(&[left, right]);
            let mut list = left;
            for k in KEYS {
                // O tamanho dos pixels só vale no Retrô.
                if k == Key::Pixels && st.full_hd {
                    continue;
                }
                // Cor das armas: só aparece depois de achar as 5 canecas de um capítulo.
                if k == Key::WeaponSkin && !st.weapon_skin_unlocked {
                    continue;
                }
                if k == Key::Fov {
                    list = right;
                }
                let head = match k {
                    Key::Master => Some(s.sound),
                    Key::Sensitivity => Some(s.mouse),
                    Key::PadSensitivity => Some(s.controller),
                    Key::Fov => Some(s.image),
                    _ => None,
                };
                if let Some(h) = head {
                    let e = b.heading(h);
                    b.commands.entity(list).add_child(e);
                }
                let v = b.text(&key_value(&st, k), 2, palette::LIMA);
                let mut extra = vec![v];
                if k == Key::Fps {
                    extra.push(b.hint(s.fps_hint, palette::LILAS));
                }
                if k == Key::Fov {
                    extra.push(b.hint(s.fov_hint, palette::LILAS));
                }
                let e = b.button(key_label(k), Action::Setting(k), Look::Row, true, &extra);
                b.commands.entity(list).add_child(e);
            }
            kids.push(cols);
            let row = b.row(8.0);
            let back = b.button(s.back, Action::Back, Look::Primary, true, &[]);
            let reset = b.button(s.reset, Action::ResetSettings, Look::Plain, true, &[]);
            b.commands.entity(row).add_children(&[back, reset]);
            kids.push(row);
        }
        Page::Chapter => {
            new_game_step(b, &mut kids, 0);
            let list = b.column(6.0);
            let current = levels::def(ui.level).chapter;
            for (ci, ch) in levels::chapters().iter().enumerate() {
                let open = level_open(progress, ch.levels[0]);
                let cleared = ch.levels.iter().all(|&i| !progress.cleared_on(LEVEL_IDS[i]).is_empty());
                let tag_text = if !open {
                    s.locked
                } else if cleared {
                    s.chapter_cleared
                } else {
                    ""
                };
                let tag = b.text(tag_text, 1, if open { palette::LIMA } else { palette::LILAS });
                let names: Vec<&str> = ch.levels.iter().map(|&i| level_text(&levels::def(i).id).0).collect();
                let hint = b.hint(&names.join(" · "), palette::LILAS);
                let label = format!("{} {}", ci + 1, chapter_name(&ch.id));
                let e = b.button(&label, Action::PickChapter(ci), Look::Option { selected: current == ci, fast: false }, open, &[tag, hint]);
                b.commands.entity(list).add_child(e);
            }
            kids.push(list);
            nav(b, &mut kids, s.next, Action::Next);
        }
        Page::Level => {
            new_game_step(b, &mut kids, 1);
            let list = b.column(6.0);
            let chapter = &levels::chapters()[levels::def(ui.level).chapter];
            for &i in &chapter.levels {
                let d = levels::def(i);
                let (name, lead) = level_text(&d.id);
                let open = level_open(progress, i);
                let cleared = !progress.cleared_on(LEVEL_IDS[i]).is_empty();
                let tag_text = if !open {
                    s.locked
                } else if cleared {
                    s.cleared
                } else {
                    ""
                };
                let tag = b.text(tag_text, 1, if open { palette::LIMA } else { palette::LILAS });
                let hint = b.hint(lead, palette::LILAS);
                let label = format!("{} {}", d.code(), name);
                let e = b.button(&label, Action::PickLevel(i), Look::Option { selected: ui.level == i, fast: false }, open, &[tag, hint]);
                b.commands.entity(list).add_child(e);
            }
            kids.push(list);
            nav(b, &mut kids, s.next, Action::Next);
        }
        Page::Difficulty => {
            new_game_step(b, &mut kids, 2);
            let list = b.column(6.0);
            for (i, (name, lead)) in s.difficulties.iter().enumerate() {
                let open = diff_open(progress, i);
                let tag = b.text(if open { "" } else { s.locked }, 1, palette::LILAS);
                let hint = b.hint(if open { lead } else { s.nightmare_locked }, palette::LILAS);
                let e = b.button(name, Action::PickDiff(i), Look::Option { selected: ui.diff == i, fast: false }, open, &[tag, hint]);
                b.commands.entity(list).add_child(e);
            }
            kids.push(list);
            nav(b, &mut kids, s.next, Action::Next);
        }
        Page::Pace => {
            new_game_step(b, &mut kids, 3);
            let list = b.column(6.0);
            for (i, (name, lead)) in s.paces.iter().enumerate() {
                let tag = b.text("", 1, palette::LILAS);
                let hint = b.hint(lead, palette::LILAS);
                let e = b.button(name, Action::PickPace(i), Look::Option { selected: ui.pace == i, fast: i == 1 }, true, &[tag, hint]);
                b.commands.entity(list).add_child(e);
            }
            kids.push(list);
            nav(b, &mut kids, s.next, Action::Next);
        }
        Page::Ready => {
            new_game_step(b, &mut kids, 4);
            let d = levels::def(ui.level);
            let rows = [
                (s.steps[0], format!("{} {}", d.chapter + 1, chapter_name(&levels::chapters()[d.chapter].id))),
                (s.level, format!("{} {}", d.code(), level_text(&d.id).0)),
                (s.difficulty, s.difficulties[ui.diff].0.to_string()),
                (s.steps[3], s.paces[ui.pace].0.to_string()),
            ];
            for (k, v) in rows {
                let row = b.commands.spawn(Node { justify_content: JustifyContent::SpaceBetween, width: Val::Percent(100.0), ..default() }).id();
                let l = b.text(k, 2, palette::LILAS);
                let r = b.text(&v, 2, if ui.pace == 1 && k == s.steps[3] { palette::LARANJA } else { palette::CREME });
                b.commands.entity(row).add_children(&[l, r]);
                kids.push(row);
            }
            let hint = b.hint(s.play_hint, palette::LILAS);
            kids.push(hint);
            if let Some(c) = progress.checkpoint() {
                let warn = b.hint(&fill(s.replaces_save, checkpoint_label(c), ""), palette::LARANJA);
                kids.push(warn);
            }
            nav(b, &mut kids, s.play, Action::Play);
        }
        Page::Controls => {
            let title = b.text(s.controls_title, 3, palette::CREME);
            kids.push(title);
            // Com um controle ligado, uma coluna com os botões dele.
            let pad = crate::pad::connected();
            for (i, (k, v)) in s.control_rows.iter().enumerate() {
                let row = b.commands.spawn(Node { column_gap: Val::Px(14.0), align_items: AlignItems::Center, width: Val::Percent(100.0), ..default() }).id();
                let key = b.hint(k, palette::LIMA);
                let cell = b.commands.spawn(Node { width: Val::Px(170.0), flex_shrink: 0.0, ..default() }).id();
                b.commands.entity(cell).add_child(key);
                let mut cells = vec![cell];
                if pad {
                    let btn = b.hint(&pad_row(i), palette::LARANJA);
                    let pcell = b.commands.spawn(Node { width: Val::Px(130.0), flex_shrink: 0.0, ..default() }).id();
                    b.commands.entity(pcell).add_child(btn);
                    cells.push(pcell);
                }
                let desc = b.hint(v, palette::CREME);
                cells.push(desc);
                b.commands.entity(row).add_children(&cells);
                kids.push(row);
            }
            let back = b.button(s.back, Action::Back, Look::Plain, true, &[]);
            kids.push(back);
        }
        Page::Pause => {
            let title = b.text(s.paused, 4, palette::CREME);
            kids.push(title);
            let list = b.column(8.0);
            let r = b.button(s.resume, Action::Resume, Look::Primary, true, &[]);
            let rs = b.button(s.restart, Action::Restart, Look::Plain, true, &[]);
            let sq = b.button(s.save_quit, Action::SaveQuit, Look::Plain, true, &[]);
            let row = b.row(8.0);
            let st = b.button(s.settings, Action::Settings, Look::Plain, true, &[]);
            let c = b.button(s.controls, Action::Controls, Look::Plain, true, &[]);
            b.commands.entity(row).add_children(&[st, c]);
            let mm = b.button(s.to_menu, Action::ToMenu, Look::Plain, true, &[]);
            b.commands.entity(list).add_children(&[r, rs, sq, row, mm]);
            kids.push(list);
            let hint = b.hint(s.pause_hint, palette::LILAS);
            kids.push(hint);
        }
        Page::Result => {
            let victory = m.phase == Phase::Victory;
            let title = if m.result_title.is_empty() { if victory { s.station_defended } else { s.you_fell } } else { m.result_title };
            let te = b.text(title, 4, if victory { palette::LIMA } else { palette::MAGENTA });
            let wrap = b.commands.spawn(Node { justify_content: JustifyContent::Center, width: Val::Percent(100.0), margin: UiRect::bottom(Val::Px(8.0)), ..default() }).id();
            b.commands.entity(wrap).add_child(te);
            kids.push(wrap);
            let acc = if stats.shots_fired > 0 { (stats.shots_hit as f32 / stats.shots_fired as f32 * 100.0).round() as u32 } else { 0 };
            let secs = stats.time.floor() as u32;
            let arena_rows = [
                (s.level, format!("{} {}", levels::def(cfg.level).code(), level_text(&levels::def(cfg.level).id).0)),
                (s.difficulty, difficulty_label(cfg)),
                (m.result_goal.0, m.result_goal.1.clone()),
                (s.kills, stats.kills.to_string()),
                (s.accuracy, format!("{}% ({}/{})", acc, stats.shots_hit, stats.shots_fired)),
                (s.damage_taken, (health.taken.round() as i32).to_string()),
                (s.time, format!("{}:{:02}", secs / 60, secs % 60)),
            ];
            // Fim de capítulo jogado em sequência: o resumo do capítulo inteiro.
            let rows: Vec<(&str, String)> = match (&m.chapter_rows, victory) {
                (Some(r), true) => r.clone(),
                _ => arena_rows.to_vec(),
            };
            for (k, v) in rows {
                let row = b.commands.spawn(Node { justify_content: JustifyContent::SpaceBetween, column_gap: Val::Px(24.0), width: Val::Percent(100.0), ..default() }).id();
                let l = b.text(k, 2, palette::LILAS);
                let r = b.text(&v, 2, palette::CREME);
                b.commands.entity(row).add_children(&[l, r]);
                kids.push(row);
            }
            if m.nightmare_just_unlocked {
                let n = b.hint(s.nightmare_unlocked, palette::LARANJA);
                kids.push(n);
            }
            let list = b.column(8.0);
            b.commands.entity(list).insert(Node { flex_direction: FlexDirection::Column, row_gap: Val::Px(8.0), width: Val::Percent(100.0), margin: UiRect::top(Val::Px(12.0)), ..default() });
            let next_open = victory && cfg.level + 1 < LEVEL_IDS.len();
            if next_open {
                let e = b.button(s.next_level, Action::NextLevel, Look::Primary, true, &[]);
                b.commands.entity(list).add_child(e);
            }
            let back_to_save = !victory && progress.checkpoint().is_some_and(|c| c.level == LEVEL_IDS[cfg.level]);
            if back_to_save {
                let e = b.button(s.to_checkpoint, Action::Continue, Look::Primary, true, &[]);
                b.commands.entity(list).add_child(e);
            }
            let again = b.button(s.play_again, Action::PlayAgain, if next_open || back_to_save { Look::Plain } else { Look::Primary }, true, &[]);
            let menu = b.button(s.to_menu, Action::ToMenu, Look::Plain, true, &[]);
            b.commands.entity(list).add_children(&[again, menu]);
            kids.push(list);
        }
    }
    b.commands.entity(panel).add_children(&kids);
    root
}

/// "Normal" ou "Normal + Rápido" quando o ritmo não é o Padrão.
fn difficulty_label(cfg: &MatchConfig) -> String {
    let s = t();
    let d = s.difficulties[cfg.difficulty as usize].0;
    if cfg.pace == crate::pace::PaceId::Padrao { d.to_string() } else { format!("{d} + {}", s.paces[cfg.pace as usize].0) }
}

fn new_game_step(b: &mut Builder, kids: &mut Vec<Entity>, step: usize) {
    let s = t();
    let title = b.text(s.new_game_title, 3, palette::CREME);
    kids.push(title);
    let stepper = b.row(4.0);
    for (i, name) in s.steps.iter().enumerate() {
        let (c, line) = if i == step {
            (palette::LIMA, palette::LIMA)
        } else if i < step {
            (palette::CREME, palette::LILAS)
        } else {
            (palette::LILAS, palette::VINHO)
        };
        let label = b.text(name, 1, c);
        let cell = b
            .commands
            .spawn((
                Node { flex_grow: 1.0, flex_basis: Val::Px(0.0), justify_content: JustifyContent::Center, padding: UiRect::axes(Val::Px(2.0), Val::Px(6.0)), border: UiRect::bottom(Val::Px(3.0)), ..default() },
                BorderColor::all(hex(line)),
            ))
            .id();
        b.commands.entity(cell).add_child(label);
        b.commands.entity(stepper).add_child(cell);
    }
    kids.push(stepper);
}

fn nav(b: &mut Builder, kids: &mut Vec<Entity>, next_label: &str, next_action: Action) {
    let s = t();
    let row = b.row(8.0);
    let back = b.button(s.back, Action::Back, Look::Plain, true, &[]);
    let next = b.button(next_label, next_action, Look::Primary, true, &[]);
    b.commands.entity(row).add_children(&[back, next]);
    kids.push(row);
}

// ---------------------------------------------------------------------------
// Atualização

#[allow(clippy::too_many_arguments)]
pub fn menu_update(
    mut commands: Commands,
    (time, keys, mouse): (Res<Time>, Res<ButtonInput<KeyCode>>, Res<ButtonInput<MouseButton>>),
    (mut motion, mut typed): (MessageReader<bevy::input::mouse::MouseMotion>, MessageReader<bevy::input::keyboard::KeyboardInput>),
    pads: Query<&Gamepad>,
    mut ui: ResMut<MenuUi>,
    flow: Res<Flow>,
    mut cfg: ResMut<MatchConfig>,
    mut progress: ResMut<Progress>,
    mut requests: ResMut<Requests>,
    (mut m, stats, health): (ResMut<MatchState>, Res<MatchStats>, Res<Health>),
    mut images: ResMut<Assets<Image>>,
    hovered: Query<&Hovered>,
    mut looks: Query<(&mut BackgroundColor, &mut BorderColor)>,
    mut texts: Query<(&mut PixelText, &mut ImageNode, &mut Node)>,
) {
    let ui = &mut *ui;
    let want = wanted(&flow, &m, ui);
    let key = want.map(|p| (p, ui.serial));
    if key != ui.built {
        if let Some(r) = ui.root.take() {
            commands.entity(r).despawn();
        }
        ui.items.clear();
        if let Some(p) = want {
            let mut b = Builder { commands: &mut commands, images: &mut images, items: vec![] };
            let root = build(&mut b, p, ui, &progress, &cfg, &m, &stats, &health);
            ui.items = b.items;
            ui.root = Some(root);
            // Foco inicial: a opção escolhida, ou o primeiro botão que dá para usar.
            let wanted_action = ui.focus_action.take();
            let sel = wanted_action
                .and_then(|a| ui.items.iter().position(|i| i.action == a))
                .or_else(|| ui.items.iter().position(|i| matches!(i.look, Look::Option { selected: true, .. })));
            let first = ui.items.iter().position(|i| i.enabled).unwrap_or(0);
            ui.focus = sel.unwrap_or(if ui.focus < ui.items.len() && ui.items[ui.focus].enabled { ui.focus } else { first });
        }
        ui.built = key;
        // Hover dos nós novos só aparece no quadro seguinte.
        return;
    }
    let Some(page) = want else { return };
    if ui.items.is_empty() {
        return;
    }

    // Entrada: mouse (passar por cima foca, clicar escolhe), teclado e controle.
    let moved = motion.read().count() > 0;
    let mut activate = None;
    for (i, it) in ui.items.iter().enumerate() {
        if hovered.get(it.button).is_ok_and(|h| h.0) {
            if moved && it.enabled {
                ui.focus = i;
            }
            if mouse.just_pressed(MouseButton::Left) && it.enabled {
                activate = Some(i);
            }
        }
    }
    // Nome do perfil: o teclado escreve; Enter confirma, Esc cancela. O mouse continua valendo.
    let typing = ui.renaming.is_some();
    if let Some((slot, txt)) = ui.renaming.as_mut() {
        use bevy::input::keyboard::Key as K;
        let slot = *slot;
        let mut changed = false;
        let mut done = None;
        for ev in typed.read() {
            if !ev.state.is_pressed() {
                continue;
            }
            match &ev.logical_key {
                K::Character(c) => {
                    for ch in c.chars().filter_map(crate::progress::name_char) {
                        if txt.chars().count() < crate::progress::PROFILE_NAME_MAX {
                            txt.push(ch);
                            changed = true;
                        }
                    }
                }
                K::Space if txt.chars().count() < crate::progress::PROFILE_NAME_MAX => {
                    txt.push(' ');
                    changed = true;
                }
                K::Backspace => changed |= txt.pop().is_some(),
                K::Enter => done = Some(true),
                K::Escape => done = Some(false),
                _ => {}
            }
        }
        match done {
            Some(save) => {
                if save {
                    progress.rename(slot, txt);
                }
                ui.renaming = None;
                ui.focus_action = Some(Action::Rename(slot));
                ui.serial += 1;
                return;
            }
            None if changed => {
                ui.focus_action = Some(Action::Rename(slot));
                ui.serial += 1;
            }
            None => {}
        }
        if activate.is_none() {
            return;
        }
    } else {
        typed.clear();
    }
    let dt = time.delta_secs();
    ui.stick_cool = (ui.stick_cool - dt).max(0.0);
    let mut step = 0i32;
    // Nos ajustes, esquerda e direita mudam o valor em vez de andar no foco.
    let sideways = page == Page::Settings;
    let mut side = 0i32;
    let (up, down): (&[KeyCode], &[KeyCode]) = if sideways {
        (&[KeyCode::ArrowUp, KeyCode::KeyW], &[KeyCode::ArrowDown, KeyCode::KeyS, KeyCode::Tab])
    } else {
        (&[KeyCode::ArrowUp, KeyCode::KeyW, KeyCode::ArrowLeft, KeyCode::KeyA], &[KeyCode::ArrowDown, KeyCode::KeyS, KeyCode::ArrowRight, KeyCode::KeyD, KeyCode::Tab])
    };
    if keys.any_just_pressed(up.iter().copied()) {
        step = -1;
    }
    if keys.any_just_pressed(down.iter().copied()) {
        step = 1;
    }
    if sideways {
        if keys.any_just_pressed([KeyCode::ArrowLeft, KeyCode::KeyA]) {
            side = -1;
        }
        if keys.any_just_pressed([KeyCode::ArrowRight, KeyCode::KeyD]) {
            side = 1;
        }
    }
    let mut right_click = None;
    for (i, it) in ui.items.iter().enumerate() {
        if mouse.just_pressed(MouseButton::Right) && it.enabled && hovered.get(it.button).is_ok_and(|h| h.0) {
            right_click = Some(i);
        }
    }
    let mut back = !typing && (keys.just_pressed(KeyCode::Escape) || keys.just_pressed(KeyCode::Backspace));
    for p in &pads {
        if p.just_pressed(GamepadButton::DPadUp) || (!sideways && p.just_pressed(GamepadButton::DPadLeft)) {
            step = -1;
        }
        if p.just_pressed(GamepadButton::DPadDown) || (!sideways && p.just_pressed(GamepadButton::DPadRight)) {
            step = 1;
        }
        if sideways {
            if p.just_pressed(GamepadButton::DPadLeft) {
                side = -1;
            }
            if p.just_pressed(GamepadButton::DPadRight) {
                side = 1;
            }
        }
        // Analógico: um passo por inclinação, repetindo se ficar inclinado.
        let v = p.left_stick();
        let along = if sideways { v.y } else if v.x.abs() > v.y.abs() { -v.x } else { v.y };
        if v.length() > 0.6 && ui.stick_cool <= 0.0 {
            if sideways && v.x.abs() > v.y.abs() {
                side = if v.x > 0.0 { 1 } else { -1 };
            } else {
                step = if along > 0.0 { -1 } else { 1 };
            }
            ui.stick_cool = if ui.stick_held { 0.12 } else { 0.32 };
            ui.stick_held = true;
        } else if v.length() < 0.3 {
            ui.stick_cool = 0.0;
            ui.stick_held = false;
        }
        if p.just_pressed(GamepadButton::South) {
            activate = Some(ui.focus);
        }
        if p.just_pressed(GamepadButton::East) {
            back = true;
        }
    }
    if !typing && keys.any_just_pressed([KeyCode::Enter, KeyCode::NumpadEnter, KeyCode::Space]) {
        activate = Some(ui.focus);
    }
    if step != 0 {
        let n = ui.items.len() as i32;
        let mut f = ui.focus as i32;
        for _ in 0..n {
            f = (f + step).rem_euclid(n);
            if ui.items[f as usize].enabled {
                break;
            }
        }
        ui.focus = f as usize;
    }

    // Cores do foco.
    let focus = ui.focus;
    for (i, it) in ui.items.iter().enumerate() {
        let on = i == focus;
        let (bg, border, fg) = match it.look {
            Look::Primary if on => (palette::CREME.into(), palette::CREME, palette::NOITE),
            Look::Primary => (Some(palette::LIMA), palette::LIMA, palette::NOITE),
            Look::Option { selected: true, fast } => {
                let c = if fast { palette::LARANJA } else { palette::LIMA };
                (None, if on { palette::CREME } else { c }, c)
            }
            _ if !it.enabled => (None, palette::AMEIXA, palette::AMEIXA),
            _ if on => (None, palette::LIMA, palette::LIMA),
            _ => (None, palette::VINHO, palette::CREME),
        };
        if let Ok((mut b, mut bc)) = looks.get_mut(it.button) {
            let want_bg = match (bg, it.look, on) {
                (Some(c), _, _) => hex(c),
                (None, Look::Option { selected: true, fast }, _) => hex(if fast { palette::LARANJA } else { palette::LIMA }).with_alpha(0.14),
                (None, _, true) => hex(palette::LIMA).with_alpha(0.12),
                _ => Color::NONE,
            };
            b.set_if_neq(BackgroundColor(want_bg));
            bc.set_if_neq(BorderColor::all(hex(border)));
        }
        let label = texts.get(it.label).map(|(t, _, _)| t.text.clone()).unwrap_or_default();
        set_text(&mut texts, &mut images, it.label, &label, fg);
    }

    let pad_start = pads.iter().any(|p| p.any_just_pressed([GamepadButton::Start, GamepadButton::Select]));
    if page == Page::Pause && (back || pad_start) && flow.t > 0.2 {
        requests.0 = Some(Request::Resume);
        return;
    }
    if back && page != Page::Result {
        match page {
            Page::Home => {}
            Page::Chapter | Page::Controls | Page::Profiles | Page::Settings if flow.screen == Screen::Menu => ui.open(Page::Home),
            Page::Controls | Page::Settings => ui.open(Page::Pause),
            Page::Level => ui.open(Page::Chapter),
            Page::Difficulty => ui.open(Page::Level),
            Page::Pace => ui.open(Page::Difficulty),
            Page::Ready => ui.open(Page::Pace),
            // A pausa fecha com Esc pelo fluxo.
            _ => {}
        }
        return;
    }
    // Ajustes: esquerda/direita e clique direito mudam o valor da linha.
    let side_target = if side != 0 { Some((ui.focus, side, false)) } else { right_click.map(|i| (i, -1, true)) };
    if let Some((i, dir, wrap)) = side_target
        && let Action::Setting(k) = ui.items[i].action
    {
        change_setting(ui, k, dir, wrap);
        return;
    }
    let Some(i) = activate else { return };
    if !ui.items[i].enabled {
        return;
    }
    let action = ui.items[i].action;
    if let Action::Setting(k) = action {
        change_setting(ui, k, 1, true);
        return;
    }
    crate::audio::play(crate::audio::Sfx::Ui);
    match action {
        Action::Continue => {
            if let Some(c) = progress.checkpoint().cloned() {
                let level = LEVEL_IDS.iter().position(|x| *x == c.level).unwrap_or(0);
                let diff = DIFF_IDS.iter().position(|x| *x == c.difficulty).unwrap_or(1);
                let pace = if c.pace == "rapido" { 1 } else { 0 };
                *cfg = MatchConfig { level, difficulty: DIFFS[diff], pace: PACES[pace] };
                ui.level = level;
                ui.diff = diff;
                ui.pace = pace;
                m.continue_from = Some(c);
                ui.page = Page::Home;
                requests.0 = Some(Request::Continue);
            }
        }
        Action::Profiles => ui.open(Page::Profiles),
        Action::Settings => ui.open(Page::Settings),
        Action::PickSlot(slot) => {
            if slot != progress.slot() {
                progress.load(slot);
                ui.load_choices(&progress);
            }
            ui.open(Page::Home);
        }
        Action::Rename(slot) => {
            match ui.renaming.take() {
                // Segundo clique (Confirmar): grava o que foi digitado.
                Some((s, txt)) if s == slot => progress.rename(slot, &txt),
                _ => ui.renaming = Some((slot, progress.profile_name(slot).unwrap_or_default())),
            }
            ui.confirm_erase = None;
            ui.focus_action = Some(Action::Rename(slot));
            ui.serial += 1;
        }
        Action::Erase(slot) => {
            if ui.confirm_erase == Some(slot) {
                progress.erase(slot);
                if slot == progress.slot() {
                    progress.load(slot);
                    ui.load_choices(&progress);
                }
                ui.confirm_erase = None;
                ui.focus_action = Some(Action::PickSlot(slot));
            } else {
                ui.confirm_erase = Some(slot);
                ui.focus_action = Some(Action::Erase(slot));
            }
            ui.serial += 1;
        }
        Action::ResetSettings => {
            settings::reset();
            ui.serial += 1;
            ui.focus_action = Some(Action::ResetSettings);
        }
        Action::SaveQuit => {
            ui.open(Page::Home);
            requests.0 = Some(Request::SaveQuit);
        }
        Action::Setting(_) => {}
        Action::NewGame => ui.open(Page::Chapter),
        Action::Controls => ui.open(Page::Controls),
        Action::Quit => requests.0 = Some(Request::Quit),
        Action::Back => match page {
            Page::Controls | Page::Settings if flow.screen == Screen::Paused => ui.open(Page::Pause),
            Page::Chapter | Page::Controls | Page::Profiles | Page::Settings => ui.open(Page::Home),
            Page::Level => ui.open(Page::Chapter),
            Page::Difficulty => ui.open(Page::Level),
            Page::Pace => ui.open(Page::Difficulty),
            Page::Ready => ui.open(Page::Pace),
            _ => {}
        },
        Action::Next => match page {
            Page::Chapter => ui.open(Page::Level),
            Page::Level => ui.open(Page::Difficulty),
            Page::Difficulty => ui.open(Page::Pace),
            Page::Pace => ui.open(Page::Ready),
            _ => {}
        },
        Action::PickChapter(c) => pick(ui, |u| {
            if levels::def(u.level).chapter != c {
                u.level = levels::chapters()[c].levels[0];
            }
        }),
        Action::PickLevel(l) => pick(ui, |u| u.level = l),
        Action::PickDiff(d) => pick(ui, |u| u.diff = d),
        Action::PickPace(p) => pick(ui, |u| u.pace = p),
        Action::Play => {
            *cfg = MatchConfig { level: ui.level, difficulty: DIFFS[ui.diff], pace: PACES[ui.pace] };
            progress.remember(LEVEL_IDS[ui.level], crate::progress::DIFF_IDS[ui.diff]);
            progress.set_pace(if ui.pace == 1 { "rapido" } else { "padrao" });
            ui.page = Page::Home;
            requests.0 = Some(Request::Play);
        }
        Action::Resume => requests.0 = Some(Request::Resume),
        Action::Restart | Action::PlayAgain => {
            ui.page = Page::Home;
            requests.0 = Some(Request::Start);
        }
        Action::NextLevel => {
            cfg.level += 1;
            ui.level = cfg.level;
            progress.remember(LEVEL_IDS[cfg.level], crate::progress::DIFF_IDS[cfg.difficulty as usize]);
            ui.page = Page::Home;
            requests.0 = Some(Request::Play);
        }
        Action::ToMenu => {
            ui.open(Page::Home);
            requests.0 = Some(Request::ToMenu);
        }
    }
}

/// Muda um ajuste, grava e remonta a tela com o foco na mesma linha.
fn change_setting(ui: &mut MenuUi, k: Key, dir: i32, wrap: bool) {
    let mut st = settings::get();
    adjust(&mut st, k, dir, wrap);
    settings::set(st);
    crate::audio::play(crate::audio::Sfx::Ui);
    ui.serial += 1;
    ui.focus_action = Some(Action::Setting(k));
}

/// Escolhe uma opção e passa o foco para "Próximo".
fn pick(ui: &mut MenuUi, f: impl FnOnce(&mut MenuUi)) {
    f(ui);
    ui.serial += 1;
    ui.focus_action = Some(Action::Next);
}

/// O último aparelho usado foi um controle (os avisos mostram o botão do controle).
pub fn using_pad() -> bool {
    crate::pad::using()
}
