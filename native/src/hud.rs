//! HUD em jogo (porta da parte de jogo de `HUD.ts` e `pixelFont.ts`): vida,
//! armas 1-4, munição, recarga, carga do lança-arco, mira, vinheta de dano,
//! onda e inimigos restantes, avisos, contagem entre ondas, marca de acerto e
//! tela de resultado.
//! O texto usa a mesma fonte bitmap 5×7 da versão web, com sombra de 2 px.

use bevy::asset::RenderAssetUsages;
use bevy::image::{ImageFilterMode, ImageSampler, ImageSamplerDescriptor};
use bevy::prelude::*;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};

use crate::combat::Health;
use crate::game::{Banner, HitMarker, MatchState, Phase};
use crate::i18n::t;
use crate::palette;
use crate::weapon::Arsenal;

// ---------------------------------------------------------------------------
// Fonte

const GLYPHS: &[(char, &str)] = &[
    ('A', ".###.#...##...#######...##...##...#"), ('B', "####.#...##...#####.#...##...#####."),
    ('C', ".###.#...##....#....#....#...#.###."), ('D', "####.#...##...##...##...##...#####."),
    ('E', "######....#....####.#....#....#####"), ('F', "######....#....####.#....#....#...."),
    ('G', ".###.#...##....#.####...##...#.####"), ('H', "#...##...##...#######...##...##...#"),
    ('I', ".###...#....#....#....#....#...###."), ('J', "..###...#....#....#....#.#..#..##.."),
    ('K', "#...##..#.#.#..##...#.#..#..#.#...#"), ('L', "#....#....#....#....#....#....#####"),
    ('M', "#...###.###.#.##.#.##...##...##...#"), ('N', "#...###..##.#.##..###...##...##...#"),
    ('O', ".###.#...##...##...##...##...#.###."), ('P', "####.#...##...#####.#....#....#...."),
    ('Q', ".###.#...##...##...##.#.##..#..##.#"), ('R', "####.#...##...#####.#.#..#..#.#...#"),
    ('S', ".#####....#.....###.....#....#####."), ('T', "#####..#....#....#....#....#....#.."),
    ('U', "#...##...##...##...##...##...#.###."), ('V', "#...##...##...##...##...#.#.#...#.."),
    ('W', "#...##...##...##.#.##.#.##.#.#.#.#."), ('X', "#...##...#.#.#...#...#.#.#...##...#"),
    ('Y', "#...##...#.#.#...#....#....#....#.."), ('Z', "#####....#...#...#...#...#....#####"),
    ('0', ".###.#...##..###.#.###..##...#.###."), ('1', "..#...##....#....#....#....#...###."),
    ('2', ".###.#...#....#...#...#...#...#####"), ('3', "####.....#....#.###.....#....#####."),
    ('4', "...#...##..#.#.#..#.#####...#....#."), ('5', "######....####.....#....##...#.###."),
    ('6', ".###.#....#....####.#...##...#.###."), ('7', "#####....#...#...#...#....#....#..."),
    ('8', ".###.#...##...#.###.#...##...#.###."), ('9', ".###.#...##...#.####....#....#.###."),
    (' ', "..................................."), ('/', "....#....#...#...#...#...#....#...."),
    (':', ".......#....#.........#....#......."), ('.', "..........................##...##.."),
    (',', ".....................##....#...#..."), ('!', "..#....#....#....#....#.........#.."),
    ('?', ".###.#...#....#...#...#.........#.."), ('-', "...............###................."),
    ('%', "##..###.#....#...#...#....#.###..##"), ('(', "...#...#...#....#....#.....#.....#."),
    (')', ".#.....#.....#....#....#...#...#..."), ('×', ".....#...#.#.#...#...#.#.#...#....."),
    ('+', ".......#....#..#####..#....#......."), ('\'', "..#....#...#......................."),
    ('·', ".................#................."),
    ('°', ".##..#..#..##......................"),
    // Botões do PlayStation e o menos do Switch.
    ('✕', "#...###.##.###...#...###.##.###...#"), ('○', "......###.#...##...##...#.###......"),
    ('□', ".....######...##...##...######....."), ('△', ".......#...#.#..#.#.#...######....."),
    ('−', "...............###................."),
];

const ACCENTED: &[(char, char, &str)] = &[
    ('Á', 'A', "acute"), ('À', 'A', "grave"), ('Â', 'A', "circ"), ('Ã', 'A', "tilde"), ('É', 'E', "acute"),
    ('Ê', 'E', "circ"), ('Í', 'I', "acute"), ('Ó', 'O', "acute"), ('Ô', 'O', "circ"), ('Õ', 'O', "tilde"),
    ('Ú', 'U', "acute"), ('Ç', 'C', "cedilla"),
];

const GW: usize = 5;
const GH: usize = 10;

pub(crate) fn glyph_rows(ch: char) -> [[bool; GW]; GH] {
    let mut rows = [[false; GW]; GH];
    let acc = ACCENTED.iter().find(|(c, _, _)| *c == ch);
    let base_ch = acc.map(|a| a.1).unwrap_or(ch);
    let base = GLYPHS.iter().find(|(c, _)| *c == base_ch).or_else(|| GLYPHS.iter().find(|(c, _)| *c == '?')).unwrap().1;
    let bytes: Vec<bool> = base.chars().map(|c| c == '#').collect();
    for r in 0..7 {
        for x in 0..GW {
            rows[r + 2][x] = bytes[r * GW + x];
        }
    }
    if let Some((_, _, kind)) = acc {
        let set = |rows: &mut [[bool; GW]; GH], r: usize, s: &str| {
            for (x, c) in s.chars().enumerate() {
                rows[r][x] = c == '#';
            }
        };
        match *kind {
            "cedilla" => set(&mut rows, 9, "..#.."),
            "acute" => {
                set(&mut rows, 0, "...#.");
                set(&mut rows, 1, "..#..");
            }
            "grave" => {
                set(&mut rows, 0, ".#...");
                set(&mut rows, 1, "..#..");
            }
            "tilde" => {
                set(&mut rows, 0, ".##.#");
                set(&mut rows, 1, "#..#.");
            }
            _ => {
                set(&mut rows, 0, "..#..");
                set(&mut rows, 1, ".#.#.");
            }
        }
    }
    rows
}

pub(crate) fn rgb(hex: u32) -> [u8; 3] {
    [((hex >> 16) & 255) as u8, ((hex >> 8) & 255) as u8, (hex & 255) as u8]
}

pub(crate) fn ui_image(w: u32, h: u32, data: Vec<u8>, smooth: bool) -> Image {
    let mut img = Image::new(
        Extent3d { width: w.max(1), height: h.max(1), depth_or_array_layers: 1 },
        TextureDimension::D2,
        data,
        TextureFormat::Rgba8UnormSrgb,
        RenderAssetUsages::RENDER_WORLD,
    );
    let f = if smooth { ImageFilterMode::Linear } else { ImageFilterMode::Nearest };
    img.sampler = ImageSampler::Descriptor(ImageSamplerDescriptor { mag_filter: f, min_filter: f, ..Default::default() });
    img
}

/// Texto na fonte pixel, cada pixel da fonte vira `scale`×`scale` px, com sombra
/// escura de 2 px para baixo e para a direita. Devolve a imagem e o tamanho.
pub(crate) fn text_image(text: &str, scale: u32, color: u32) -> (Image, Vec2) {
    let chars: Vec<char> = text.to_uppercase().chars().collect();
    let cols = (chars.len() * (GW + 1)).saturating_sub(1).max(1) as u32;
    let shadow = 2u32;
    let w = cols * scale + shadow;
    let h = GH as u32 * scale + shadow;
    let mut data = vec![0u8; (w * h * 4) as usize];
    let ink = rgb(palette::NOITE);
    let fg = rgb(color);
    let mut paint = |x0: u32, y0: u32, c: [u8; 3]| {
        for y in y0..(y0 + scale).min(h) {
            for x in x0..(x0 + scale).min(w) {
                let i = ((y * w + x) * 4) as usize;
                data[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
            }
        }
    };
    // Texto escuro (número da arma ativa) fica sem sombra, senão borra.
    let first = if color == palette::NOITE { 1 } else { 0 };
    for pass in first..2 {
        for (i, ch) in chars.iter().enumerate() {
            let rows = glyph_rows(*ch);
            for (y, row) in rows.iter().enumerate() {
                for (x, on) in row.iter().enumerate() {
                    if *on {
                        let px = (i * (GW + 1) + x) as u32 * scale;
                        let py = y as u32 * scale;
                        if pass == 0 {
                            paint(px + shadow, py + shadow, ink);
                        } else {
                            paint(px, py, fg);
                        }
                    }
                }
            }
        }
    }
    (ui_image(w, h, data, false), Vec2::new(w as f32, h as f32))
}

/// Marca a mira (o tamanho vem dos ajustes).
#[derive(Component)]
pub struct Crosshair;

/// Mira: quatro traços e um ponto (40×40), em lima com sombra de 1 px.
fn crosshair_image() -> Image {
    let s = 40u32;
    let mut data = vec![0u8; (s * s * 4) as usize];
    let mut rect = |x: i32, y: i32, w: i32, h: i32, c: [u8; 3]| {
        for yy in y..y + h {
            for xx in x..x + w {
                if xx >= 0 && yy >= 0 && (xx as u32) < s && (yy as u32) < s {
                    let i = ((yy as u32 * s + xx as u32) * 4) as usize;
                    data[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
                }
            }
        }
    };
    let c = 20;
    let shapes = [
        (c - 1, c - 12, 2, 7),
        (c - 1, c + 5, 2, 7),
        (c - 12, c - 1, 7, 2),
        (c + 5, c - 1, 7, 2),
        (c - 1, c - 1, 2, 2),
    ];
    for (x, y, w, h) in shapes {
        rect(x + 1, y + 1, w, h, rgb(palette::NOITE));
    }
    for (x, y, w, h) in shapes {
        rect(x, y, w, h, rgb(palette::role::PLAYER));
    }
    ui_image(s, s, data, false)
}

/// Vinheta: transparente até 45% do raio, magenta 70% na borda.
fn vignette_image() -> Image {
    let (w, h) = (96u32, 60u32);
    let mut data = vec![0u8; (w * h * 4) as usize];
    let c = rgb(palette::MAGENTA);
    for y in 0..h {
        for x in 0..w {
            let dx = (x as f32 + 0.5) / w as f32 * 2.0 - 1.0;
            let dy = (y as f32 + 0.5) / h as f32 * 2.0 - 1.0;
            // "ellipse at center" vai até o canto mais distante.
            let d = (dx * dx + dy * dy).sqrt() / std::f32::consts::SQRT_2;
            let a = ((d - 0.45) / 0.55).clamp(0.0, 1.0) * 0.7;
            let i = ((y * w + x) * 4) as usize;
            data[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], (a * 255.0) as u8]);
        }
    }
    ui_image(w, h, data, true)
}

/// Marca de dano direcional: trapézio coral com contorno escuro, a borda larga virada para fora.
fn hit_mark_image() -> Image {
    let (w, h) = (18i32, 5i32);
    let core = |x: i32, y: i32| (1..=3).contains(&y) && x >= 1 + 2 * (y - 1) && x < 17 - 2 * (y - 1);
    let mut data = vec![0u8; (w * h * 4) as usize];
    let (c, o) = (rgb(palette::CORAL), rgb(palette::NOITE));
    for y in 0..h {
        for x in 0..w {
            let px = if core(x, y) {
                Some(c)
            } else if (-1..=1).any(|dy| (-1..=1).any(|dx| core(x + dx, y + dy))) {
                Some(o)
            } else {
                None
            };
            if let Some(p) = px {
                let i = ((y * w + x) * 4) as usize;
                data[i..i + 4].copy_from_slice(&[p[0], p[1], p[2], 255]);
            }
        }
    }
    ui_image(w as u32, h as u32, data, false)
}

// ---------------------------------------------------------------------------
// Montagem

const BG: Color = Color::srgba(27.0 / 255.0, 16.0 / 255.0, 41.0 / 255.0, 0.88);

pub(crate) fn hex(c: u32) -> Color {
    let [r, g, b] = rgb(c);
    Color::srgb_u8(r, g, b)
}

/// Um texto da HUD: refeito só quando o texto ou a cor mudam.
#[derive(Component)]
pub struct PixelText {
    pub(crate) text: String,
    scale: u32,
    color: u32,
}

#[derive(Resource)]
pub struct HudNodes {
    health_fill: Entity,
    health_text: Entity,
    slots: Vec<(Entity, Entity)>,
    weapon_label: Entity,
    ammo_text: Entity,
    reserve_text: Entity,
    reload_box: Entity,
    reload_fill: Entity,
    charge_box: Entity,
    charge_fill: Entity,
    vignette: Entity,
    hit_marks: Vec<Entity>,
}

pub(crate) fn ptext(commands: &mut Commands, images: &mut Assets<Image>, text: &str, scale: u32, color: u32) -> Entity {
    let (img, size) = text_image(text, scale, color);
    commands
        .spawn((
            ImageNode::new(images.add(img)),
            Node { width: Val::Px(size.x), height: Val::Px(size.y), flex_shrink: 0.0, ..default() },
            PixelText { text: text.to_string(), scale, color },
        ))
        .id()
}

pub(crate) fn panel(node: Node) -> impl Bundle {
    (
        Node { border: UiRect::all(Val::Px(2.0)), padding: UiRect::axes(Val::Px(14.0), Val::Px(10.0)), position_type: PositionType::Absolute, ..node },
        BackgroundColor(BG),
        BorderColor::all(hex(palette::VINHO)),
    )
}

fn bar(commands: &mut Commands, height: f32, fill_color: u32, grow: bool) -> (Entity, Entity) {
    let fill = commands.spawn((Node { width: Val::Percent(100.0), height: Val::Percent(100.0), ..default() }, BackgroundColor(hex(fill_color)))).id();
    let track = commands
        .spawn((
            Node {
                height: Val::Px(height),
                flex_grow: if grow { 1.0 } else { 0.0 },
                width: if grow { Val::Auto } else { Val::Percent(100.0) },
                overflow: Overflow::clip(),
                ..default()
            },
            BackgroundColor(hex(palette::NOITE)),
        ))
        .id();
    commands.entity(track).add_child(fill);
    (track, fill)
}

pub fn setup_hud(mut commands: Commands, mut images: ResMut<Assets<Image>>) {
    let s = t();
    let root = commands
        .spawn((Node { width: Val::Percent(100.0), height: Val::Percent(100.0), position_type: PositionType::Absolute, ..default() }, crate::flow::HudRoot))
        .id();

    // Vinheta de dano (por baixo do resto).
    let vignette = commands
        .spawn((
            ImageNode { image: images.add(vignette_image()), color: Color::srgba(1.0, 1.0, 1.0, 0.0), ..default() },
            Node { width: Val::Percent(100.0), height: Val::Percent(100.0), position_type: PositionType::Absolute, ..default() },
        ))
        .id();
    commands.entity(root).add_child(vignette);

    // Marcas de dano direcional, numa elipse perto da borda.
    let mark = images.add(hit_mark_image());
    let hit_marks: Vec<Entity> = (0..crate::combat::HIT_MARKS)
        .map(|_| {
            let e = commands
                .spawn((
                    ImageNode { image: mark.clone(), color: Color::srgba(1.0, 1.0, 1.0, 0.0), ..default() },
                    Node {
                        width: Val::Px(72.0),
                        height: Val::Px(20.0),
                        position_type: PositionType::Absolute,
                        left: Val::Percent(50.0),
                        top: Val::Percent(50.0),
                        margin: UiRect { left: Val::Px(-36.0), top: Val::Px(-10.0), ..default() },
                        ..default()
                    },
                    UiTransform::IDENTITY,
                ))
                .id();
            commands.entity(root).add_child(e);
            e
        })
        .collect();

    // Mira no centro.
    let cross = commands
        .spawn((
            Crosshair,
            ImageNode::new(images.add(crosshair_image())),
            Node {
                width: Val::Px(40.0),
                height: Val::Px(40.0),
                position_type: PositionType::Absolute,
                left: Val::Percent(50.0),
                top: Val::Percent(50.0),
                margin: UiRect { left: Val::Px(-20.0), top: Val::Px(-20.0), ..default() },
                ..default()
            },
        ))
        .id();
    commands.entity(root).add_child(cross);

    // Vida, embaixo à esquerda.
    let health = commands
        .spawn(panel(Node {
            left: Val::Px(24.0),
            bottom: Val::Px(24.0),
            min_width: Val::Px(260.0),
            align_items: AlignItems::Center,
            column_gap: Val::Px(12.0),
            ..default()
        }))
        .id();
    let label = ptext(&mut commands, &mut images, s.health, 2, palette::LILAS);
    let (track, health_fill) = bar(&mut commands, 10.0, palette::role::PLAYER, true);
    let health_text = ptext(&mut commands, &mut images, "100", 3, palette::CREME);
    commands.entity(health).add_children(&[label, track, health_text]);
    commands.entity(root).add_child(health);

    // Armas e munição, embaixo à direita.
    let ammo = commands
        .spawn(panel(Node {
            right: Val::Px(24.0),
            bottom: Val::Px(24.0),
            min_width: Val::Px(200.0),
            flex_direction: FlexDirection::Column,
            align_items: AlignItems::FlexEnd,
            ..default()
        }))
        .id();
    let slots_row = commands
        .spawn(Node { justify_content: JustifyContent::FlexEnd, column_gap: Val::Px(4.0), margin: UiRect::bottom(Val::Px(6.0)), ..default() })
        .id();
    let mut slots = vec![];
    for i in 0..4 {
        let num = ptext(&mut commands, &mut images, &(i + 1).to_string(), 2, palette::LILAS);
        let slot = commands
            .spawn((
                Node { border: UiRect::all(Val::Px(2.0)), padding: UiRect::axes(Val::Px(5.0), Val::Px(3.0)), ..default() },
                BorderColor::all(hex(palette::VINHO)),
                BackgroundColor(Color::NONE),
            ))
            .id();
        commands.entity(slot).add_child(num);
        commands.entity(slots_row).add_child(slot);
        slots.push((slot, num));
    }
    let weapon_label = ptext(&mut commands, &mut images, s.weapons[0], 2, palette::LILAS);
    let ammo_row = commands.spawn(Node { justify_content: JustifyContent::FlexEnd, align_items: AlignItems::FlexEnd, column_gap: Val::Px(8.0), ..default() }).id();
    let ammo_text = ptext(&mut commands, &mut images, "30", 5, palette::role::PLAYER);
    let reserve_text = ptext(&mut commands, &mut images, "/ 150", 2, palette::LILAS);
    commands.entity(ammo_row).add_children(&[ammo_text, reserve_text]);

    let sub_bar = |commands: &mut Commands, images: &mut Assets<Image>, text: &str, color: u32| {
        let b = commands
            .spawn(Node { display: Display::None, flex_direction: FlexDirection::Column, row_gap: Val::Px(4.0), margin: UiRect::top(Val::Px(6.0)), width: Val::Percent(100.0), align_items: AlignItems::FlexEnd, ..default() })
            .id();
        let l = ptext(commands, images, text, 2, color);
        let (track, fill) = bar(commands, 4.0, color, false);
        commands.entity(b).add_children(&[l, track]);
        (b, fill)
    };
    let (reload_box, reload_fill) = sub_bar(&mut commands, &mut images, s.reloading, palette::role::WARNING);
    let (charge_box, charge_fill) = sub_bar(&mut commands, &mut images, s.charge, palette::TURQUESA);
    commands.entity(ammo).add_children(&[slots_row, weapon_label, ammo_row, reload_box, charge_box]);
    commands.entity(root).add_child(ammo);

    commands.insert_resource(HudNodes {
        health_fill,
        health_text,
        slots,
        weapon_label,
        ammo_text,
        reserve_text,
        reload_box,
        reload_fill,
        charge_box,
        charge_fill,
        vignette,
        hit_marks,
    });
}

pub(crate) fn set_text(q: &mut Query<(&mut PixelText, &mut ImageNode, &mut Node)>, images: &mut Assets<Image>, e: Entity, text: &str, color: u32) {
    let Ok((mut pt, mut img, mut node)) = q.get_mut(e) else { return };
    if pt.text == text && pt.color == color {
        return;
    }
    let (new, size) = text_image(text, pt.scale, color);
    images.remove(&img.image);
    img.image = images.add(new);
    node.width = Val::Px(size.x);
    node.height = Val::Px(size.y);
    pt.text = text.to_string();
    pt.color = color;
}

#[allow(clippy::too_many_arguments)]
pub fn update_hud(
    time: Res<Time>,
    hud: Res<HudNodes>,
    arsenal: Res<Arsenal>,
    health: Res<Health>,
    mut images: ResMut<Assets<Image>>,
    mut texts: Query<(&mut PixelText, &mut ImageNode, &mut Node)>,
    mut nodes: Query<&mut Node, Without<PixelText>>,
    mut colors: Query<(&mut BackgroundColor, Option<&mut BorderColor>)>,
    mut vignette: Query<&mut ImageNode, Without<PixelText>>,
    (mut marks, player): (Query<&mut UiTransform>, Single<&Transform, With<crate::player::Player>>),
) {
    let s = t();
    // Vida.
    let pct = (health.health / health.max).clamp(0.0, 1.0);
    if let Ok(mut n) = nodes.get_mut(hud.health_fill) {
        n.width = Val::Percent(pct * 100.0);
    }
    if let Ok((mut bg, _)) = colors.get_mut(hud.health_fill) {
        // Vida baixa: magenta pulsando.
        let low = pct <= 0.3;
        let a = if low { 1.0 - 0.55 * (0.5 + 0.5 * (time.elapsed_secs() * std::f32::consts::PI / 0.8).sin()) } else { 1.0 };
        bg.0 = hex(if low { palette::MAGENTA } else { palette::role::PLAYER }).with_alpha(a);
    }
    set_text(&mut texts, &mut images, hud.health_text, &(health.health.max(0.0).ceil() as i32).to_string(), palette::CREME);

    // Armas.
    let w = arsenal.current();
    for (i, (slot, num)) in hud.slots.iter().enumerate() {
        let active = i == arsenal.slot();
        if let Ok((mut bg, border)) = colors.get_mut(*slot) {
            bg.0 = if active { hex(palette::role::PLAYER) } else { Color::NONE };
            if let Some(mut b) = border {
                *b = BorderColor::all(hex(if active { palette::role::PLAYER } else { palette::VINHO }));
            }
        }
        set_text(&mut texts, &mut images, *num, &(i + 1).to_string(), if active { palette::NOITE } else { palette::LILAS });
    }
    set_text(&mut texts, &mut images, hud.weapon_label, s.weapons[arsenal.slot()], palette::LILAS);
    let low = w.ammo <= (w.mag_size() as f32 * 0.25).ceil() as u32;
    set_text(&mut texts, &mut images, hud.ammo_text, &w.ammo.to_string(), if low { palette::role::WARNING } else { palette::role::PLAYER });
    set_text(&mut texts, &mut images, hud.reserve_text, &format!("/ {}", w.reserve.floor() as i32), palette::LILAS);

    if let Ok(mut n) = nodes.get_mut(hud.reload_box) {
        n.display = if w.reloading { Display::Flex } else { Display::None };
    }
    if let Ok(mut n) = nodes.get_mut(hud.reload_fill) {
        n.width = Val::Percent(w.reload_progress.min(1.0) * 100.0);
    }
    if let Ok(mut n) = nodes.get_mut(hud.charge_box) {
        n.display = if w.charge > 0.0 { Display::Flex } else { Display::None };
    }
    if let Ok(mut n) = nodes.get_mut(hud.charge_fill) {
        n.width = Val::Percent(w.charge.min(1.0) * 100.0);
    }
    if let Ok((mut bg, _)) = colors.get_mut(hud.charge_fill) {
        bg.0 = hex(if w.charge >= 1.0 { palette::CREME } else { palette::TURQUESA });
    }

    if let Ok(mut img) = vignette.get_mut(hud.vignette) {
        img.color = Color::srgba(1.0, 1.0, 1.0, health.damage_level);
    }

    // Dano direcional: o ângulo acompanha para onde o jogador olha agora.
    let f = player.rotation * Vec3::NEG_Z;
    let r = player.rotation * Vec3::X;
    let (f, r) = (Vec2::new(f.x, f.z).normalize_or_zero(), Vec2::new(r.x, r.z).normalize_or_zero());
    for (i, e) in hud.hit_marks.iter().enumerate() {
        let hit = health.hits.get(i);
        if let Ok(mut img) = vignette.get_mut(*e) {
            // Some em degraus, como o resto da HUD.
            let a = hit.map(|h| ((h.1 / crate::combat::HIT_MARK_LIFE * 4.0).ceil() / 4.0).min(1.0)).unwrap_or(0.0);
            img.color = Color::srgba(1.0, 1.0, 1.0, a * 0.9);
        }
        if let (Some((d, _)), Ok(mut tf)) = (hit, marks.get_mut(*e)) {
            let ang = d.dot(r).atan2(d.dot(f));
            tf.translation = Val2::new(Val::Vw(ang.sin() * 40.0), Val::Vh(-ang.cos() * 38.0));
            tf.rotation = Rot2::radians(ang);
        }
    }
}

// ---------------------------------------------------------------------------
// Partida: onda, avisos, contagem, marca de acerto, resultado

/// Marca de acerto: quatro traços em diagonal em volta da mira (branca, tingida na hora).
fn hitmarker_image() -> Image {
    let s = 28i32;
    let c = s / 2;
    let mut data = vec![0u8; (s * s * 4) as usize];
    for (sx, sy) in [(-1, -1), (1, -1), (-1, 1), (1, 1)] {
        for k in 4..=10 {
            for (dx, dy, v) in [(1, 1, 0u8), (0, 0, 255), (1, 0, 255)] {
                let x = c + sx * k + dx;
                let y = c + sy * k + dy;
                if x >= 0 && y >= 0 && x < s && y < s {
                    let i = ((y * s + x) * 4) as usize;
                    if v == 0 && data[i + 3] == 255 {
                        continue;
                    }
                    data[i..i + 4].copy_from_slice(&[v, v, v, 255]);
                }
            }
        }
    }
    ui_image(s as u32, s as u32, data, false)
}

#[derive(Resource)]
pub struct MatchHud {
    objective_box: Entity,
    objective: Entity,
    detail: Entity,
    banner_box: Entity,
    banner_main: Entity,
    banner_sub: Entity,
    countdown_box: Entity,
    countdown_num: Entity,
    hitmarker: Entity,
    prompt_box: Entity,
    prompt_text: Entity,
    prompt_fill: Entity,
    minimap: Entity,
    minimap_img: Handle<Image>,
    title_box: Entity,
    title_text: Entity,
}

const MINIMAP: u32 = 120;

/// Linha que ocupa a largura toda, com o conteúdo centrado, a `top` % do alto.
fn centered(commands: &mut Commands, top: f32) -> Entity {
    commands
        .spawn(Node {
            position_type: PositionType::Absolute,
            top: Val::Percent(top),
            width: Val::Percent(100.0),
            flex_direction: FlexDirection::Column,
            align_items: AlignItems::Center,
            row_gap: Val::Px(8.0),
            display: Display::None,
            ..default()
        })
        .id()
}

pub fn setup_match_hud(mut commands: Commands, mut images: ResMut<Assets<Image>>) {
    let s = t();
    let root = commands
        .spawn((Node { width: Val::Percent(100.0), height: Val::Percent(100.0), position_type: PositionType::Absolute, ..default() }, GlobalZIndex(1), crate::flow::HudRoot))
        .id();

    // Onda e inimigos restantes, no alto ao centro.
    let objective_box = centered(&mut commands, 0.0);
    commands.entity(objective_box).insert(Node {
        position_type: PositionType::Absolute,
        top: Val::Px(20.0),
        width: Val::Percent(100.0),
        justify_content: JustifyContent::Center,
        display: Display::None,
        ..default()
    });
    let objective_panel = commands
        .spawn(panel(Node { position_type: PositionType::Relative, flex_direction: FlexDirection::Column, align_items: AlignItems::Center, row_gap: Val::Px(6.0), ..default() }))
        .id();
    let objective = ptext(&mut commands, &mut images, "ONDA 1/5", 3, palette::LIMA);
    let detail = ptext(&mut commands, &mut images, "", 2, palette::CREME);
    commands.entity(objective_panel).add_children(&[objective, detail]);
    commands.entity(objective_box).add_child(objective_panel);

    // Aviso grande.
    let banner_box = centered(&mut commands, 28.0);
    let banner_main = ptext(&mut commands, &mut images, "", 6, palette::LIMA);
    let banner_sub = ptext(&mut commands, &mut images, "", 2, palette::CREME);
    commands.entity(banner_box).add_children(&[banner_main, banner_sub]);

    // Contagem entre ondas.
    let countdown_box = centered(&mut commands, 42.0);
    let cd_label = ptext(&mut commands, &mut images, s.next_wave_in, 2, palette::CREME);
    let countdown_num = ptext(&mut commands, &mut images, "8", 10, palette::LIMA);
    commands.entity(countdown_box).add_children(&[cd_label, countdown_num]);

    // Marca de acerto.
    let hitmarker = commands
        .spawn((
            ImageNode::new(images.add(hitmarker_image())),
            Node {
                width: Val::Px(28.0),
                height: Val::Px(28.0),
                position_type: PositionType::Absolute,
                left: Val::Percent(50.0),
                top: Val::Percent(50.0),
                margin: UiRect { left: Val::Px(-14.0), top: Val::Px(-14.0), ..default() },
                ..default()
            },
            Visibility::Hidden,
        ))
        .id();

    // Aviso de interação ("segure E") com barra.
    let prompt_box = commands
        .spawn(Node {
            position_type: PositionType::Absolute,
            top: Val::Percent(58.0),
            left: Val::Percent(50.0),
            width: Val::Px(220.0),
            margin: UiRect::left(Val::Px(-110.0)),
            flex_direction: FlexDirection::Column,
            align_items: AlignItems::Center,
            row_gap: Val::Px(6.0),
            display: Display::None,
            ..default()
        })
        .id();
    let prompt_text = ptext(&mut commands, &mut images, "", 2, palette::CREME);
    let (prompt_track, prompt_fill) = bar(&mut commands, 8.0, palette::role::PLAYER, false);
    commands.entity(prompt_box).add_children(&[prompt_text, prompt_track]);

    // Minimapa do labirinto (Arquivo), no canto de cima à direita.
    let minimap_img = images.add(ui_image(MINIMAP, MINIMAP, vec![0; (MINIMAP * MINIMAP * 4) as usize], false));
    let minimap = commands
        .spawn((
            ImageNode::new(minimap_img.clone()),
            Node {
                position_type: PositionType::Absolute,
                top: Val::Px(20.0),
                right: Val::Px(20.0),
                width: Val::Px(180.0),
                height: Val::Px(180.0),
                border: UiRect::all(Val::Px(2.0)),
                display: Display::None,
                ..default()
            },
            BorderColor::all(hex(palette::VINHO)),
        ))
        .id();

    // Cartão de título da arena, no canto de baixo à esquerda (acima da vida).
    let title_box = commands
        .spawn(panel(Node { position_type: PositionType::Absolute, left: Val::Px(24.0), bottom: Val::Px(92.0), display: Display::None, ..default() }))
        .id();
    let title_text = ptext(&mut commands, &mut images, "", 3, palette::LIMA);
    commands.entity(title_box).add_child(title_text);

    commands.entity(root).add_children(&[objective_box, banner_box, countdown_box, hitmarker, prompt_box, minimap, title_box]);
    commands.insert_resource(MatchHud {
        objective_box,
        objective,
        detail,
        banner_box,
        banner_main,
        banner_sub,
        countdown_box,
        countdown_num,
        hitmarker,
        prompt_box,
        prompt_text,
        prompt_fill,
        minimap,
        minimap_img,
        title_box,
        title_text,
    });
}

/// Desenha o minimapa (mesmo desenho da web: 120×120, 2 m de corredor em volta).
fn draw_minimap(img: &mut Image, z: &crate::levels::Maze, m: &MatchState, x: &crate::levels::MapExtras, p: Vec3, yaw: f32, t: f32) {
    let w = MINIMAP as i32;
    let Some(data) = img.data.as_mut() else { return };
    let span = z.cols as f32 * z.cell + 4.0;
    let k = w as f32 / span;
    let px = |v: f32| ((v - z.origin.x + 2.0) * k).round() as i32;
    let pz = |v: f32| ((v - z.origin.y + 2.0) * k).round() as i32;
    let mut rect = |x0: i32, y0: i32, rw: i32, rh: i32, c: u32| {
        let c = rgb(c);
        for yy in y0.max(0)..(y0 + rh).min(w) {
            for xx in x0.max(0)..(x0 + rw).min(w) {
                let i = ((yy * w + xx) * 4) as usize;
                data[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
            }
        }
    };
    rect(0, 0, w, w, palette::NOITE);
    let cs = (z.cell * k).ceil() as i32;
    for (i, seen) in m.visited.iter().enumerate() {
        if !*seen {
            continue;
        }
        let (c, r) = (i % z.cols, i / z.cols);
        rect(px(z.origin.x + c as f32 * z.cell), pz(z.origin.y + r as f32 * z.cell), cs, cs, palette::AMEIXA);
    }
    for (i, seen) in m.visited.iter().enumerate() {
        if !*seen {
            continue;
        }
        let (c, r) = (i % z.cols, i / z.cols);
        let wl = z.walls[i];
        let x0 = px(z.origin.x + c as f32 * z.cell);
        let z0 = pz(z.origin.y + r as f32 * z.cell);
        if wl[0] {
            rect(x0, z0, cs, 1, palette::LAVANDA);
        }
        if wl[1] {
            rect(x0 + cs - 1, z0, 1, cs, palette::LAVANDA);
        }
        if wl[2] {
            rect(x0, z0 + cs - 1, cs, 1, palette::LAVANDA);
        }
        if wl[3] {
            rect(x0, z0, 1, cs, palette::LAVANDA);
        }
    }
    let blink = (t * 4.0).floor() as i32 % 2 == 0;
    let returning = x.exit_state == 1;
    let taken = m.objective_save().0;
    for (i, c) in x.core_spots.iter().enumerate() {
        if !taken.get(i).is_some_and(|v| *v > 0.5) {
            rect(px(c.x) - 2, pz(c.z) - 2, 4, 4, palette::TURQUESA);
        }
    }
    if let Some(e) = x.exit_spot
        && returning
        && blink
    {
        rect(px(e.x) - 3, pz(e.z) - 3, 6, 6, palette::LIMA);
    }
    let (ppx, ppz) = (px(p.x), pz(p.z));
    rect(ppx - 2, ppz - 2, 4, 4, palette::LARANJA);
    rect((ppx as f32 - yaw.sin() * 5.0).round() as i32 - 1, (ppz as f32 - yaw.cos() * 5.0).round() as i32 - 1, 2, 2, palette::CREME);
}

fn show(nodes: &mut Query<&mut Node, Without<PixelText>>, e: Entity, on: bool) {
    if let Ok(mut n) = nodes.get_mut(e) {
        let d = if on { Display::Flex } else { Display::None };
        if n.display != d {
            n.display = d;
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub fn update_match_hud(
    time: Res<Time>,
    hud: Res<MatchHud>,
    m: Res<MatchState>,
    banner: Res<Banner>,
    marker: Res<HitMarker>,
    mut images: ResMut<Assets<Image>>,
    mut texts: Query<(&mut PixelText, &mut ImageNode, &mut Node)>,
    mut nodes: Query<&mut Node, Without<PixelText>>,
    mut marks: Query<(&mut ImageNode, &mut Visibility), Without<PixelText>>,
    (level, player): (Res<crate::arena::Level>, Single<(&Transform, &crate::player::Player)>),
) {
    let s = t();
    let playing = m.phase == Phase::Playing;

    show(&mut nodes, hud.objective_box, playing);
    if playing {
        set_text(&mut texts, &mut images, hud.objective, &m.objective_text, palette::LIMA);
        set_text(&mut texts, &mut images, hud.detail, &m.detail_text, palette::CREME);
    }

    // Aviso de interação.
    show(&mut nodes, hud.prompt_box, playing && m.prompt.is_some());
    if let Some((text, progress)) = &m.prompt {
        let pad = s.valve_prompt_pad.replace("{b}", crate::pad::name(crate::pad::Btn::West));
        let text = if crate::menu::using_pad() { pad.as_str() } else { text.as_str() };
        set_text(&mut texts, &mut images, hud.prompt_text, text, palette::CREME);
        if let Ok(mut n) = nodes.get_mut(hud.prompt_fill) {
            n.width = Val::Percent((progress * 100.0).clamp(0.0, 100.0));
        }
    }

    // Minimapa: labirinto visitado, núcleos, saída e o jogador.
    let maze_on = playing && level.extras.maze.is_some();
    show(&mut nodes, hud.minimap, maze_on);
    if maze_on
        && let Some(z) = &level.extras.maze
        && let Some(mut img) = images.get_mut(&hud.minimap_img)
    {
        let (tf, pl) = *player;
        draw_minimap(&mut img, z, &m, &level.extras, tf.translation, pl.yaw, time.elapsed_secs());
    }

    let title_on = playing && m.title_card.1 > 0.0;
    show(&mut nodes, hud.title_box, title_on);
    if title_on {
        set_text(&mut texts, &mut images, hud.title_text, &m.title_card.0, palette::LIMA);
    }

    let banner_on = playing && banner.timer > 0.0;
    show(&mut nodes, hud.banner_box, banner_on);
    if banner_on {
        set_text(&mut texts, &mut images, hud.banner_main, &banner.main, palette::LIMA);
        set_text(&mut texts, &mut images, hud.banner_sub, &banner.sub, palette::CREME);
    }

    // Contagem: só depois que o aviso de onda concluída sai da tela.
    let cd_on = playing && m.in_break && banner.timer <= 0.0;
    show(&mut nodes, hud.countdown_box, cd_on);
    if cd_on {
        let n = m.break_remaining.ceil().max(1.0) as i32;
        let pulse = n <= 3 && (time.elapsed_secs() * 4.0).sin() > 0.0;
        let color = if n <= 3 { if pulse { palette::CREME } else { palette::role::WARNING } } else { palette::LIMA };
        set_text(&mut texts, &mut images, hud.countdown_num, &n.to_string(), color);
    }

    if let Ok((mut img, mut vis)) = marks.get_mut(hud.hitmarker) {
        let on = playing && marker.timer > 0.0;
        vis.set_if_neq(if on { Visibility::Inherited } else { Visibility::Hidden });
        img.color = hex(if marker.kill { palette::MAGENTA } else { palette::CREME });
    }
}
