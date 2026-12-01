//! Menus (porta de `MainMenu.ts` e das telas de pausa e resultado da web):
//! início, nova partida em 4 passos (fase, dificuldade, ritmo, jogar),
//! controles, pausa e resultado. Mouse, teclado e controle: setas/WASD/direcional
//! movem o foco, Enter/Espaço/A escolhem, Esc/B voltam.
//!
//! Cada página é montada de novo quando muda (são poucos nós); o foco só
//! troca cores.

use bevy::picking::hover::Hovered;
use bevy::prelude::*;

use crate::combat::Health;
use crate::flow::{Flow, Screen};
use crate::game::{LEVEL_BUILT, MatchConfig, MatchState, MatchStats, Phase, Request, Requests};
use crate::hud::{PixelText, hex, ptext, set_text};
use crate::i18n::t;
use crate::pace::{DifficultyId, PaceId};
use crate::palette;
use crate::progress::{LEVEL_IDS, Progress};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Page {
    #[default]
    Home,
    Level,
    Difficulty,
    Pace,
    Ready,
    Controls,
    Pause,
    Result,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Action {
    NewGame,
    Controls,
    Quit,
    Back,
    Next,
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

#[derive(Clone, Copy, PartialEq, Eq)]
enum Look {
    /// Botão cheio (ação principal).
    Primary,
    Plain,
    /// Opção de lista; `fast` pinta de laranja quando escolhida.
    Option { selected: bool, fast: bool },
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
    /// Botão que recebe o foco na próxima montagem.
    focus_action: Option<Action>,
}

impl MenuUi {
    fn open(&mut self, p: Page) {
        self.page = p;
        self.focus = 0;
        self.serial += 1;
    }
}

const DIFFS: [DifficultyId; 4] = [DifficultyId::Facil, DifficultyId::Normal, DifficultyId::Dificil, DifficultyId::Pesadelo];
const PACES: [PaceId; 2] = [PaceId::Padrao, PaceId::Rapido];

/// Página que deve estar na tela agora (ou nenhuma).
fn wanted(flow: &Flow, m: &MatchState, ui: &MenuUi) -> Option<Page> {
    match flow.screen {
        Screen::Menu => Some(ui.page),
        Screen::Paused => Some(if ui.page == Page::Controls { Page::Controls } else { Page::Pause }),
        Screen::Playing if m.phase != Phase::Playing && m.ended_for > 0.6 => Some(Page::Result),
        _ => None,
    }
}

fn level_open(progress: &Progress, i: usize) -> bool {
    LEVEL_BUILT[i] && progress.is_level_unlocked(i)
}

fn diff_open(progress: &Progress, i: usize) -> bool {
    i < 3 || progress.nightmare_unlocked() || std::env::var("NIGHT_SHIFT_UNLOCK").is_ok()
}

/// Começa a montar: escolhas da última partida deste perfil. Também troca a
/// fonte padrão (sem acentos) pela JetBrains Mono embutida.
pub fn setup_menu(mut commands: Commands, progress: Res<Progress>, mut fonts: ResMut<Assets<Font>>) {
    let _ = fonts.insert(&Handle::<Font>::default(), Font::from_bytes(include_bytes!("fonts/JetBrainsMono-Medium.ttf").to_vec()));
    let mut ui = MenuUi::default();
    if let Some(l) = progress.last_level().and_then(|id| LEVEL_IDS.iter().position(|x| *x == id)) {
        ui.level = l;
    }
    if !level_open(&progress, ui.level) {
        ui.level = 0;
    }
    ui.diff = progress.last_difficulty().and_then(|id| crate::progress::DIFF_IDS.iter().position(|x| *x == id)).unwrap_or(1);
    if !diff_open(&progress, ui.diff) {
        ui.diff = 1;
    }
    ui.pace = if progress.pace() == Some("rapido") { 1 } else { 0 };
    // Testes: NIGHT_SHIFT_MENU abre uma página direto.
    ui.page = match std::env::var("NIGHT_SHIFT_MENU").as_deref() {
        Ok("level") => Page::Level,
        Ok("difficulty") => Page::Difficulty,
        Ok("pace") => Page::Pace,
        Ok("ready") => Page::Ready,
        Ok("controls") => Page::Controls,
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
                width: Val::Px(520.0),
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
            let list = b.column(8.0);
            let ng = b.button(s.new_game, Action::NewGame, Look::Primary, true, &[]);
            let ct = b.button(s.controls, Action::Controls, Look::Plain, true, &[]);
            let qt = b.button(s.quit, Action::Quit, Look::Plain, true, &[]);
            b.commands.entity(list).add_children(&[ng, ct, qt]);
            kids.push(list);
        }
        Page::Level => {
            new_game_step(b, &mut kids, 0);
            let list = b.column(6.0);
            for (i, (name, lead)) in s.levels.iter().enumerate() {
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
                let label = format!("{} {}", i + 1, name);
                let e = b.button(&label, Action::PickLevel(i), Look::Option { selected: ui.level == i, fast: false }, open, &[tag, hint]);
                b.commands.entity(list).add_child(e);
            }
            kids.push(list);
            nav(b, &mut kids, s.next, Action::Next);
        }
        Page::Difficulty => {
            new_game_step(b, &mut kids, 1);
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
            new_game_step(b, &mut kids, 2);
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
            new_game_step(b, &mut kids, 3);
            let rows = [
                (s.level, format!("{} {}", ui.level + 1, s.levels[ui.level].0)),
                (s.difficulty, s.difficulties[ui.diff].0.to_string()),
                (s.steps[2], s.paces[ui.pace].0.to_string()),
            ];
            for (k, v) in rows {
                let row = b.commands.spawn(Node { justify_content: JustifyContent::SpaceBetween, width: Val::Percent(100.0), ..default() }).id();
                let l = b.text(k, 2, palette::LILAS);
                let r = b.text(&v, 2, if ui.pace == 1 && k == s.steps[2] { palette::LARANJA } else { palette::CREME });
                b.commands.entity(row).add_children(&[l, r]);
                kids.push(row);
            }
            let hint = b.hint(s.play_hint, palette::LILAS);
            kids.push(hint);
            nav(b, &mut kids, s.play, Action::Play);
        }
        Page::Controls => {
            let title = b.text(s.controls_title, 3, palette::CREME);
            kids.push(title);
            for (k, v) in s.control_rows {
                let row = b.commands.spawn(Node { column_gap: Val::Px(14.0), align_items: AlignItems::Center, width: Val::Percent(100.0), ..default() }).id();
                let key = b.hint(k, palette::LIMA);
                let cell = b.commands.spawn(Node { width: Val::Px(170.0), flex_shrink: 0.0, ..default() }).id();
                b.commands.entity(cell).add_child(key);
                let desc = b.hint(v, palette::CREME);
                b.commands.entity(row).add_children(&[cell, desc]);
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
            let c = b.button(s.controls, Action::Controls, Look::Plain, true, &[]);
            let mm = b.button(s.to_menu, Action::ToMenu, Look::Plain, true, &[]);
            b.commands.entity(list).add_children(&[r, rs, c, mm]);
            kids.push(list);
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
            let rows = [
                (s.level, format!("{} {}", cfg.level + 1, s.levels[cfg.level].0)),
                (s.difficulty, difficulty_label(cfg)),
                (m.result_goal.0, m.result_goal.1.clone()),
                (s.kills, stats.kills.to_string()),
                (s.accuracy, format!("{}% ({}/{})", acc, stats.shots_hit, stats.shots_fired)),
                (s.damage_taken, (health.taken.round() as i32).to_string()),
                (s.time, format!("{}:{:02}", secs / 60, secs % 60)),
            ];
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
            let next_open = victory && cfg.level + 1 < LEVEL_IDS.len() && LEVEL_BUILT[cfg.level + 1];
            if next_open {
                let e = b.button(s.next_level, Action::NextLevel, Look::Primary, true, &[]);
                b.commands.entity(list).add_child(e);
            }
            let again = b.button(s.play_again, Action::PlayAgain, if next_open { Look::Plain } else { Look::Primary }, true, &[]);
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
    mut motion: MessageReader<bevy::input::mouse::MouseMotion>,
    pads: Query<&Gamepad>,
    mut ui: ResMut<MenuUi>,
    flow: Res<Flow>,
    mut cfg: ResMut<MatchConfig>,
    mut progress: ResMut<Progress>,
    mut requests: ResMut<Requests>,
    (m, stats, health): (Res<MatchState>, Res<MatchStats>, Res<Health>),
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
    let dt = time.delta_secs();
    ui.stick_cool = (ui.stick_cool - dt).max(0.0);
    let mut step = 0i32;
    let up = [KeyCode::ArrowUp, KeyCode::KeyW, KeyCode::ArrowLeft, KeyCode::KeyA];
    let down = [KeyCode::ArrowDown, KeyCode::KeyS, KeyCode::ArrowRight, KeyCode::KeyD, KeyCode::Tab];
    if keys.any_just_pressed(up) {
        step = -1;
    }
    if keys.any_just_pressed(down) {
        step = 1;
    }
    let mut back = keys.just_pressed(KeyCode::Escape) || keys.just_pressed(KeyCode::Backspace);
    for p in &pads {
        if p.any_just_pressed([GamepadButton::DPadUp, GamepadButton::DPadLeft]) {
            step = -1;
        }
        if p.any_just_pressed([GamepadButton::DPadDown, GamepadButton::DPadRight]) {
            step = 1;
        }
        let y = p.get(GamepadAxis::LeftStickY).unwrap_or(0.0);
        if y.abs() > 0.6 && ui.stick_cool <= 0.0 {
            step = if y > 0.0 { -1 } else { 1 };
            ui.stick_cool = 0.22;
        } else if y.abs() < 0.3 {
            ui.stick_cool = 0.0;
        }
        if p.just_pressed(GamepadButton::South) {
            activate = Some(ui.focus);
        }
        if p.just_pressed(GamepadButton::East) {
            back = true;
        }
    }
    if keys.any_just_pressed([KeyCode::Enter, KeyCode::NumpadEnter, KeyCode::Space]) {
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

    let pad_start = pads.iter().any(|p| p.just_pressed(GamepadButton::Start));
    if page == Page::Pause && (back || pad_start) && flow.t > 0.2 {
        requests.0 = Some(Request::Resume);
        return;
    }
    if back && page != Page::Result {
        match page {
            Page::Home => {}
            Page::Level | Page::Controls if flow.screen == Screen::Menu => ui.open(Page::Home),
            Page::Controls => ui.open(Page::Pause),
            Page::Difficulty => ui.open(Page::Level),
            Page::Pace => ui.open(Page::Difficulty),
            Page::Ready => ui.open(Page::Pace),
            // A pausa fecha com Esc pelo fluxo.
            _ => {}
        }
        return;
    }
    let Some(i) = activate else { return };
    if !ui.items[i].enabled {
        return;
    }
    let action = ui.items[i].action;
    crate::audio::play(crate::audio::Sfx::Ui);
    match action {
        Action::NewGame => ui.open(Page::Level),
        Action::Controls => ui.open(Page::Controls),
        Action::Quit => requests.0 = Some(Request::Quit),
        Action::Back => match page {
            Page::Controls if flow.screen == Screen::Paused => ui.open(Page::Pause),
            Page::Level | Page::Controls => ui.open(Page::Home),
            Page::Difficulty => ui.open(Page::Level),
            Page::Pace => ui.open(Page::Difficulty),
            Page::Ready => ui.open(Page::Pace),
            _ => {}
        },
        Action::Next => match page {
            Page::Level => ui.open(Page::Difficulty),
            Page::Difficulty => ui.open(Page::Pace),
            Page::Pace => ui.open(Page::Ready),
            _ => {}
        },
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

/// Escolhe uma opção e passa o foco para "Próximo".
fn pick(ui: &mut MenuUi, f: impl FnOnce(&mut MenuUi)) {
    f(ui);
    ui.serial += 1;
    ui.focus_action = Some(Action::Next);
}

/// O último aparelho usado foi um controle (os avisos mostram o botão do controle).
static USING_PAD: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn using_pad() -> bool {
    USING_PAD.load(std::sync::atomic::Ordering::Relaxed)
}

pub fn track_input_device(keys: Res<ButtonInput<KeyCode>>, mouse: Res<ButtonInput<MouseButton>>, pads: Query<&Gamepad>) {
    use std::sync::atomic::Ordering::Relaxed;
    if pads.iter().any(|p| p.get_just_pressed().next().is_some()) {
        USING_PAD.store(true, Relaxed);
    } else if keys.get_just_pressed().next().is_some() || mouse.get_just_pressed().next().is_some() {
        USING_PAD.store(false, Relaxed);
    }
}
