//! Telas desenhadas na tela 2D (porta de `StudioLogo.ts`, `Splash.ts` e
//! `Cutscene.ts`). Cada função desenha um quadro inteiro no tempo `t`.

use std::f32::consts::PI;

use crate::canvas::{Canvas, H, Lcg, W, bayer, rnd};
use crate::palette::*;

// ---------------------------------------------------------------------------
// Logo da produtora: Sassamaru Tiny Games
//
// Roteiro (segundos):
//   0.30–0.85  o mascote cai do alto, esticado
//   0.85–1.05  achata ao tocar o chão, poeira dos lados
//   1.05–1.40  pulinho e pouso
//   1.40–1.94  SASSAMARU, uma letra a cada 0.06 s, caindo 6 px
//   2.05–2.45  TINY GAMES, uma letra a cada 0.04 s
//   2.60–2.90  dois pulinhos de alegria
//   3.05       piscada
//   3.60–4.00  fade em degraus e segue para a splash

/// O Sassamaru, cãozinho preto e caramelo, sentado de frente. Cada letra é uma cor.
const MASCOT: [&str; 29] = [
    ".OOOOOO....OOOO....OOOOOO...",
    "OKKKKKKOOOOKKKKOOOOKKKKKKO..",
    "OKKKKKOOKKKKKKKKKKOOKKKKKO..",
    ".OKKKOKTTKKKKKKKKTTKOKKKO...",
    ".OKKOKKTKKKKKKKKKKTKKOKKO...",
    ".OKOKKKKKKKKKKKKKKKKKKOKO...",
    ".OKOKKKEEKKKKKKKKEEKKKOKO...",
    "..OKKKEwwEKKKKKKEEwwKKKO....",
    "..OKKEEwEETKKKKTEEwEEKKO....",
    "..OKKEEEEETtNNtTEEEEEKKO....",
    "..OKKTEEEttNkNNttEEETKKO....",
    "..OKKTTTTtttNNtttTTTTKKOO...",
    "..OKKKTTttttttttttTTKKKKKO..",
    "...OKKKTTttttttttTTKKKKKKKO.",
    "....OKKKTMMRRRRMMTKKKKOOKKKO",
    ".....OKKKKMRRRRMKKKKKKO.OKKO",
    "......OKKKKRRRRKKKKOKKO.OKKO",
    "....OOCCCCCKRRKCCCCCOO.OKKKO",
    "...OCCCCCCCTTTTCCCCCCCOOKKO.",
    "..OKKKKKKKTtwwtTKKKKKKKOOO..",
    "..OKKKKKKKTttttTKKKKKKKO....",
    ".OKKKKKKKTTttttTTKKKKKKKO...",
    ".OKKKKKKKTTttttTTKKKKKKKO...",
    "..OKKKKKKKTttttTKKKKKKKO....",
    "..OKKKKKKKTTttTTKKKKKKKO....",
    "...OKKTTTKKTTTTKKTTTKKO.....",
    "....OTttTTKKTTKKTttTTO......",
    "....OTTTTTKKKKKKTTTTTO......",
    ".....OTTTKKKKKKKKTTTO.......",
];

fn mascot_color(ch: char) -> Option<u32> {
    Some(match ch {
        'O' | 'E' | 'N' => NOITE,
        'K' => BERINJELA,
        'k' => AMEIXA,
        'T' => LARANJA,
        't' => PESSEGO,
        'w' => CREME,
        'M' => CORAL,
        'R' => ROSA,
        'C' => TURQUESA,
        _ => return None,
    })
}

/// Linha logo abaixo da última linha com brilho (piscada), como na web.
fn eye_mid() -> usize {
    MASCOT.iter().rposition(|r| r.contains('w')).unwrap_or(8) + 1
}

const GROUND: i32 = 100;
const MP: i32 = 3;
pub const STUDIO_END: f32 = 4.0;

pub fn studio(g: &mut Canvas, t: f32) {
    g.fill(0, 0, W, H, NOITE);
    studio_halo(g, t);
    studio_mascot(g, t);
    studio_dust(g, t);
    // SASSAMARU: cada letra cai 6 px em 3 degraus ao aparecer.
    if t >= 1.4 {
        let shown = ((t - 1.4) / 0.06).floor() as i32 + 1;
        letters(g, "SASSAMARU", 3, GROUND + 12, shown, |i| {
            let age = t - (1.4 + i as f32 * 0.06);
            if age >= 0.12 { 0 } else { 6 - (age / 0.04).floor() as i32 * 2 }
        }, CREME, CORAL);
    }
    if t >= 2.05 {
        let shown = ((t - 2.05) / 0.04).floor() as i32 + 1;
        letters(g, "TINY GAMES", 2, GROUND + 42, shown, |_| 0, LIMA, VINHO);
    }
    g.scanlines();
}

fn studio_halo(g: &mut Canvas, t: f32) {
    if t < 0.85 {
        return;
    }
    let r = (12 + ((t - 0.85) * 12.0).floor() as i32 * 8).min(58);
    let (cx, cy) = (W / 2, GROUND - 42);
    for y in -r..=r {
        for x in -r..=r {
            let d = ((x * x + y * y) as f32).sqrt() / r as f32;
            if d > 1.0 {
                continue;
            }
            let th = bayer(x + 64, y + 64);
            if d < 0.7 || th > (d - 0.7) / 0.3 {
                let c = if d < 0.75 && (d < 0.55 || th > (d - 0.55) / 0.2) { VINHO } else { BERINJELA };
                g.dot(cx + x, cy + y, c);
            }
        }
    }
}

fn studio_mascot(g: &mut Canvas, t: f32) {
    if t < 0.3 {
        return;
    }
    let cols = MASCOT[0].len() as i32;
    let rows = MASCOT.len() as i32;
    let (w0, h0) = ((cols * MP) as f32, (rows * MP) as f32);
    let (mut foot, mut sx, mut sy) = (GROUND, 1.0f32, 1.0f32);
    if t < 0.85 {
        let k = (t - 0.3) / 0.55;
        foot = rnd(-10.0 + (GROUND + 10) as f32 * k * k);
        sx = 0.83;
        sy = 1.2;
    } else if t < 1.05 {
        sx = 1.25;
        sy = 0.7;
    } else if t < 1.4 {
        let k = (t - 1.05) / 0.35;
        foot = rnd(GROUND as f32 - (k * PI).sin() * 14.0);
    } else if t < 1.5 {
        sx = 1.12;
        sy = 0.86;
    }
    // Sombra no chão, menor quando o mascote está no alto.
    let up = (GROUND - foot).max(0);
    let sw = (52 - (up / 3) * 2).max(8);
    let sx0 = rnd(W as f32 / 2.0 - sw as f32 / 2.0);
    g.fill(sx0, GROUND - 1, sw, 3, BERINJELA);
    g.fill(sx0 + 3, GROUND + 2, sw - 6, 1, BERINJELA);

    let w = rnd(w0 * sx / MP as f32) * MP;
    let h = rnd(h0 * sy / MP as f32) * MP;
    let blinking = t > 3.05 && t < 3.17;
    let hop = if t > 2.6 && t < 2.9 { rnd((((t - 2.6) / 0.15) * PI).sin().abs() * 2.0) * 2 } else { 0 };
    let x0 = rnd(W as f32 / 2.0 - w as f32 / 2.0);
    let y0 = foot - h - hop;
    let mid = eye_mid();
    // drawImage com ampliação "nearest": cada pixel de destino lê o pixel de origem.
    for dy in 0..h {
        let ry = (dy * rows / h) as usize;
        let row: Vec<char> = MASCOT[ry].chars().collect();
        for dx in 0..w {
            let rx = (dx * cols / w) as usize;
            let mut ch = row[rx];
            if blinking && (ch == 'E' || ch == 'w') {
                ch = if ry == mid { 'E' } else if ry < mid { 'K' } else { 'T' };
            }
            if let Some(c) = mascot_color(ch) {
                g.dot(x0 + dx, y0 + dy, c);
            }
        }
    }
}

fn studio_dust(g: &mut Canvas, t: f32) {
    for t0 in [0.85f32, 1.4] {
        let k = (t - t0) / 0.45;
        if !(0.0..=1.0).contains(&k) {
            continue;
        }
        let step = (k * 5.0).floor() as i32;
        let c = if step < 3 { LILAS } else { BERINJELA };
        let big = if t0 == 0.85 { 1.0 } else { 0.6 };
        for dir in [-1.0f32, 1.0] {
            for i in 0..3 {
                let dx = rnd((34.0 + step as f32 * 5.0 * big + i as f32 * 6.0) * dir);
                let dy = -rnd(i as f32 * 3.0 + step as f32 * 2.0 * big);
                let s = (3 - step / 2 - if i == 2 { 1 } else { 0 }).max(1);
                g.fill(W / 2 + dx, GROUND - 2 + dy, s, s, c);
            }
        }
    }
}

/// Letras da fonte do jogo, uma a uma, com sombra.
#[allow(clippy::too_many_arguments)]
fn letters(g: &mut Canvas, text: &str, scale: i32, y: i32, shown: i32, drop: impl Fn(usize) -> i32, color: u32, shadow: u32) {
    let chars: Vec<char> = text.chars().collect();
    let cw = 6 * scale;
    let total = chars.len() as i32 * cw - scale;
    let x0 = rnd(W as f32 / 2.0 - total as f32 / 2.0);
    for (i, ch) in chars.iter().enumerate() {
        if i as i32 >= shown || *ch == ' ' {
            continue;
        }
        let rows = crate::hud::glyph_rows(*ch);
        let yy = y - drop(i);
        for pass in 0..2 {
            for r in 2..9 {
                for c in 0..5 {
                    if !rows[r][c] {
                        continue;
                    }
                    let px = x0 + i as i32 * cw + c as i32 * scale;
                    let py = yy + (r as i32 - 2) * scale;
                    if pass == 0 {
                        g.fill(px + scale, py + scale, scale, scale, shadow);
                    } else {
                        g.fill(px, py, scale, scale, color);
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Splash do jogo

pub struct SplashArt {
    stars: Vec<(i32, i32, f32, bool)>,
    sky: Canvas,
}

impl Default for SplashArt {
    fn default() -> Self {
        let mut r = Lcg::new(1977);
        let stars = (0..90)
            .map(|_| {
                let x = (r.next() * W as f32).floor() as i32;
                let y = (r.next() * 120.0).floor() as i32;
                let p = r.next() * PI * 2.0;
                let big = r.next() < 0.12;
                (x, y, p, big)
            })
            .collect();
        // Céu em 5 faixas, com pontilhado de Bayer entre elas.
        let mut sky = Canvas::default();
        let bands = [NOITE, BERINJELA, VINHO, CORAL, LARANJA];
        for y in 0..H {
            let f = (y as f32 / 30.0).max(0.0);
            let i = (f.floor() as usize).min(bands.len() - 1);
            let frac = f - i as f32;
            let next = bands[(i + 1).min(bands.len() - 1)];
            for x in 0..W {
                let th = bayer(x, y);
                sky.dot(x, y, if frac > 0.55 && th < (frac - 0.55) * 2.2 { next } else { bands[i] });
            }
        }
        Self { stars, sky }
    }
}

pub fn splash(g: &mut Canvas, art: &SplashArt, t: f32, title: &str, press: &str) {
    g.px.copy_from_slice(&art.sky.px);
    for &(x, y, p, big) in &art.stars {
        let tw = (t * 2.2 + p).sin();
        if tw < -0.6 {
            continue;
        }
        let c = if tw > 0.7 { CREME } else { LILAS };
        g.dot(x, y, c);
        if big && tw > 0.3 {
            g.fill(x - 1, y, 3, 1, c);
            g.fill(x, y - 1, 1, 3, c);
        }
    }
    splash_planet(g, t);
    splash_station(g, t);
    splash_drone(g, t);
    // Título: nome com mais de uma palavra vai em duas linhas, para não cobrir o planeta.
    let lines: Vec<&str> = if title.chars().count() > 8 { title.split(' ').collect() } else { vec![title] };
    let tx = 18;
    let mut y = 28 + rnd((t * 1.4).sin() * 1.5);
    for line in lines {
        g.text(line, 4, tx + 2, y + 2, MAGENTA, i32::MAX);
        g.text(line, 4, tx + 1, y + 1, NOITE, i32::MAX);
        g.text(line, 4, tx, y, LIMA, i32::MAX);
        y += 40 + 4;
    }
    if (t * 2.0).floor() as i32 % 2 == 0 || t < 0.6 {
        let w = Canvas::text_width(press, 1);
        let px = rnd((W - w) as f32 / 2.0);
        g.fill(px - 4, 124, w + 8, 12, NOITE);
        g.text(press, 1, px, 125, CREME, i32::MAX);
    }
    g.scanlines();
}

fn splash_planet(g: &mut Canvas, t: f32) {
    let (cx, cy, r, tilt) = (236, 64, 34, 0.28f32);
    splash_ring(g, cx, cy, r, tilt, t, true);
    for y in -r..=r {
        for x in -r..=r {
            let d = x * x + y * y;
            if d > r * r {
                continue;
            }
            let band = ((((y + r) as f32 + ((x as f32 + t * 6.0) * 0.15).sin() * 2.0) / 7.0).floor() as i32).rem_euclid(3);
            let mut c = match band {
                0 => LARANJA,
                1 => PESSEGO,
                _ => CORAL,
            };
            let shade = (x as f32 * 0.8 + y as f32 * 0.6) / r as f32;
            let th = bayer(x + 64, y + 64);
            if shade > 0.25 + th * 0.5 {
                c = VINHO;
            }
            if shade > 0.7 + th * 0.3 {
                c = BERINJELA;
            }
            if d > (r - 1) * (r - 1) && shade < 0.0 {
                c = CREME;
            }
            g.dot(cx + x, cy + y, c);
        }
    }
    splash_ring(g, cx, cy, r, tilt, t, false);
}

#[allow(clippy::too_many_arguments)]
fn splash_ring(g: &mut Canvas, cx: i32, cy: i32, r: i32, tilt: f32, t: f32, back: bool) {
    let rx = r as f32 * 1.75;
    let ry = r as f32 * 1.75 * tilt;
    for i in 0..360 {
        let a = i as f32 / 360.0 * PI * 2.0;
        let sy = a.sin();
        if if back { sy > 0.0 } else { sy <= 0.0 } {
            continue;
        }
        let x = rnd(cx as f32 + a.cos() * rx);
        let y = rnd(cy as f32 + sy * ry);
        let lit = (((i as f32 - t * 60.0) / 12.0).floor() as i32) % 5 == 0;
        let c = if lit { LIMA } else if back { VINHO } else { LILAS };
        g.fill(x, y, 2, if back { 1 } else { 2 }, c);
    }
}

fn splash_station(g: &mut Canvas, t: f32) {
    let base = 152;
    g.fill(0, base, W, H - base, NOITE);
    let blocks: [(i32, i32, i32); 13] = [
        (0, 18, 10), (18, 26, 22), (44, 14, 8), (58, 40, 30), (98, 20, 16), (118, 12, 40), (130, 30, 20),
        (160, 22, 12), (182, 34, 26), (216, 16, 10), (232, 28, 18), (260, 20, 34), (280, 40, 14),
    ];
    for (x, w, h) in blocks {
        g.fill(x, base - h, w, h, NOITE);
    }
    g.fill(123, base - 62, 2, 22, NOITE);
    if (t * 3.0).sin() > 0.0 {
        g.fill(122, base - 64, 4, 3, MAGENTA);
    }
    let mut r = Lcg::new(42);
    for (x, w, h) in blocks {
        let mut wy = base - h + 3;
        while wy < base - 2 {
            let mut wx = x + 2;
            while wx < x + w - 2 {
                let v = r.next();
                if v >= 0.55 {
                    let on = (t * 0.7 + v * 40.0).sin() > -0.6;
                    g.fill(wx, wy, 2, 2, if on { if v > 0.9 { TURQUESA } else { LARANJA } } else { BERINJELA });
                }
                wx += 4;
            }
            wy += 4;
        }
    }
    g.fill(0, base, W, 1, VINHO);
    for i in -8..=8 {
        let x0 = (W / 2 + i * 22) as f32;
        let mut y = base + 2;
        while y < H {
            let k = (y - base) as f32 / (H - base) as f32;
            g.fill(rnd(W as f32 / 2.0 + (x0 - W as f32 / 2.0) * (1.0 + k * 3.0)), y, 1, 1, VINHO);
            y += 2;
        }
    }
    for j in 0..4 {
        let y = base + 3 + (((j as f32 + (t * 0.8) % 1.0) / 4.0).powi(2) * (H - base) as f32).floor() as i32;
        g.fill(0, y, W, 1, VINHO);
    }
}

fn splash_drone(g: &mut Canvas, t: f32) {
    let x = rnd((t * 22.0) % (W + 60) as f32 - 30.0);
    let y = rnd(100.0 + (t * 2.0).sin() * 4.0);
    let mut px = |dx: i32, dy: i32, w: i32, h: i32, c: u32| g.fill(x + dx, y + dy, w, h, c);
    px(-6, -1, 12, 3, NOITE);
    px(-3, -3, 6, 7, NOITE);
    px(-9, -2, 3, 1, NOITE);
    px(6, -2, 3, 1, NOITE);
    px(-1, 0, 2, 2, if (t * 8.0).sin() > 0.0 { LIMA } else { TURQUESA });
    for i in (0..14).step_by(2) {
        g.fill(x + rnd(t.sin() * i as f32 * 0.6), y + 5 + i, 1, 1, LIMA);
    }
}

// ---------------------------------------------------------------------------
// Abertura do capítulo 1 (6 cenas)

/// Duração de cada cena, em segundos.
pub const SCENES: [f32; 6] = [6.0, 7.0, 5.0, 7.0, 7.0, 4.0];
pub const CUTSCENE_TOTAL: f32 = 36.0;
/// Segundos segurando um botão para pular.
pub const HOLD: f32 = 5.0;

pub struct CutsceneArt {
    stars: Vec<(i32, i32, f32)>,
    /// Linhas de legenda já quebradas, uma lista por cena.
    lines: Vec<Vec<String>>,
}

impl CutsceneArt {
    pub fn new(captions: &[&str]) -> Self {
        let mut r = Lcg::new(312);
        let stars = (0..120)
            .map(|_| ((r.next() * W as f32).floor() as i32, (r.next() * H as f32).floor() as i32, r.next() * PI * 2.0))
            .collect();
        let lines = captions.iter().map(|l| wrap(&l.to_uppercase(), 44)).collect();
        Self { stars, lines }
    }
}

pub fn wrap(text: &str, max: usize) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    for word in text.split(' ') {
        if !cur.is_empty() && cur.chars().count() + 1 + word.chars().count() > max {
            out.push(std::mem::take(&mut cur));
            cur = word.to_string();
        } else if cur.is_empty() {
            cur = word.to_string();
        } else {
            cur.push(' ');
            cur.push_str(word);
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

/// Um quadro da abertura. `waiting`: fim, esperando um toque; `hold`: 0..1 da barra de pular.
pub fn cutscene(g: &mut Canvas, art: &CutsceneArt, t: f32, waiting: bool, hold: Option<f32>, press: &str) {
    let mut start = 0.0;
    let mut i = 0;
    while i < SCENES.len() - 1 && t >= start + SCENES[i] {
        start += SCENES[i];
        i += 1;
    }
    let local = t - start;
    let dur = SCENES[i];
    let p = (local / dur).min(1.0);
    match i {
        0 => outside(g, art, local, p),
        1 => greenhouse(g, art, local),
        2 => post(g, art, local, p),
        3 => heart(g, local, p),
        4 => foundry(g, local),
        _ => pov(g, local, p),
    }
    if let Some(rows) = art.lines.get(i) {
        caption(g, rows, local);
    }
    if waiting {
        if (t * 2.0).floor() as i32 % 2 == 0 {
            let w = Canvas::text_width(press, 1);
            let x = rnd((W - w) as f32 / 2.0);
            let y = H - 24;
            g.fill(x - 4, y - 2, w + 8, 13, NOITE);
            g.text(press, 1, x, y, CREME, i32::MAX);
        }
    } else {
        fade(g, local, if i == SCENES.len() - 1 { dur + 10.0 } else { dur });
        if let Some(k) = hold {
            let (x, y) = (W - 50, H - 9);
            g.fill(x - 1, y - 1, 42, 5, NOITE);
            g.fill(x, y, 40, 3, BERINJELA);
            g.fill(x, y, rnd(40.0 * k.min(1.0)), 3, LIMA);
        }
    }
    g.scanlines();
}

// ---------------------------------------------------------------------------
// Encerramento do capítulo 1 (4 cenas, porta de `Cutscene.ts`)

pub const OUTRO_SCENES: [f32; 4] = [5.0, 5.0, 6.0, 4.0];
pub const OUTRO_TOTAL: f32 = 20.0;

/// Um quadro do encerramento. `title` = cartão do próximo capítulo.
#[allow(clippy::too_many_arguments)]
pub fn outro(g: &mut Canvas, art: &CutsceneArt, t: f32, waiting: bool, hold: Option<f32>, press: &str, title: &str) {
    let mut start = 0.0;
    let mut i = 0;
    while i < OUTRO_SCENES.len() - 1 && t >= start + OUTRO_SCENES[i] {
        start += OUTRO_SCENES[i];
        i += 1;
    }
    let local = t - start;
    let dur = OUTRO_SCENES[i];
    let p = (local / dur).min(1.0);
    match i {
        0 => shaft(g, local, p),
        1 => lift_panel(g, local, p),
        2 => lift_doors(g, art, local, p),
        _ => next_card(g, art, local, title),
    }
    if let Some(rows) = art.lines.get(i).filter(|r| !r.is_empty()) {
        caption(g, rows, local);
    }
    if waiting {
        if (t * 2.0).floor() as i32 % 2 == 0 {
            let w = Canvas::text_width(press, 1);
            let x = rnd((W - w) as f32 / 2.0);
            let y = H - 24;
            g.fill(x - 4, y - 2, w + 8, 13, NOITE);
            g.text(press, 1, x, y, CREME, i32::MAX);
        }
    } else {
        fade(g, local, if i == OUTRO_SCENES.len() - 1 { dur + 10.0 } else { dur });
        if let Some(k) = hold {
            let (x, y) = (W - 50, H - 9);
            g.fill(x - 1, y - 1, 42, 5, NOITE);
            g.fill(x, y, 40, 3, BERINJELA);
            g.fill(x, y, rnd(40.0 * k.min(1.0)), 3, LIMA);
        }
    }
    g.scanlines();
}

/// 1. Elevador descendo pelo poço; as luzes do Mercado somem lá em cima.
fn shaft(g: &mut Canvas, t: f32, p: f32) {
    g.fill(0, 0, W, H, NOITE);
    let open = rnd(60.0 * (1.0 - p) + 6.0);
    let ox = W / 2 - open;
    g.fill(ox, 0, open * 2, rnd(14.0 * (1.0 - p)) + 2, BERINJELA);
    let colors = [MAGENTA, TURQUESA, LARANJA, LIMA, VIOLETA, ROSA];
    for (k, c) in colors.iter().enumerate() {
        if ((t * 1.5).floor() as i32 + k as i32) % 5 == 0 {
            continue;
        }
        g.fill(ox + 4 + rnd(k as f32 / 5.0 * (open * 2 - 10) as f32), rnd(4.0 * (1.0 - p)) + 1, 2, 2, *c);
    }
    // Parede do fundo: placas com rebites passando para cima, dois cabos e os trilhos.
    let scroll = (t * 60.0) % 24.0;
    g.fill(70, 18, W - 140, H, BERINJELA);
    let mut y = -24.0 + scroll;
    while y < H as f32 {
        g.fill(70, rnd(y), W - 140, 1, NOITE);
        for x in (78..W - 78).step_by(16) {
            g.fill(x, rnd(y) + 4, 1, 1, AMEIXA);
        }
        y += 24.0;
    }
    for x in [W / 2 - 40, W / 2 + 38] {
        g.fill(x, 0, 2, H - 40, NOITE);
    }
    for x in [92, W - 96] {
        g.fill(x, 0, 4, H, AMEIXA);
        g.fill(x + 1, 0, 1, H, LILAS);
    }
    // De tempos em tempos passa a porta de um andar, com a faixa laranja acesa.
    let door = (t * 60.0) % 150.0 - 60.0;
    if door < H as f32 {
        let y = rnd(door);
        g.fill(110, y, W - 220, 46, NOITE);
        g.fill(114, y + 4, W - 228, 38, VINHO);
        g.fill(W / 2, y + 4, 1, 38, NOITE);
        g.fill(110, y - 3, W - 220, 3, LARANJA);
    }
    // Paredes laterais com vigas.
    for side in [0, 1] {
        let x = if side == 1 { W - 70 } else { 0 };
        g.fill(x, 0, 70, H, BERINJELA);
        let mut y = -30.0 + (t * 60.0) % 30.0;
        while y < H as f32 {
            g.fill(x, rnd(y), 70, 4, VINHO);
            y += 30.0;
        }
        g.fill(if side == 1 { x } else { x + 66 }, 0, 4, H, AMEIXA);
    }
    // Teto da cabine e a lâmpada laranja balançando.
    g.fill(70, H - 40, W - 140, 40, AMEIXA);
    g.fill(70, H - 40, W - 140, 3, LILAS);
    let sway = rnd((t * 3.0).sin() * 2.0);
    g.fill(W / 2 - 1 + sway, H - 60, 2, 20, NOITE);
    g.fill(W / 2 - 4 + sway, H - 42, 8, 4, if (t * 4.0).floor() as i32 % 6 == 0 { PESSEGO } else { LARANJA });
}

/// 2. Painel do elevador: a luz desce de andar em andar até o cultivo.
fn lift_panel(g: &mut Canvas, t: f32, p: f32) {
    g.fill(0, 0, W, H, BERINJELA);
    for y in (0..H).step_by(12) {
        g.fill(0, y, W, 1, NOITE);
    }
    let x = W / 2 - 30;
    g.fill(x - 3, 17, 66, 122, NOITE);
    g.fill(x, 20, 60, 116, AMEIXA);
    let floors = 6;
    let at = ((p * 1.25 * floors as f32).floor() as i32).min(floors - 1);
    for k in 0..floors {
        let y = 28 + k * 17;
        let lit = k == at;
        let last = k == floors - 1;
        g.fill(x + 8, y, 10, 10, NOITE);
        g.fill(x + 9, y + 1, 8, 8, if lit { if last { LIMA } else { LARANJA } } else { VINHO });
        g.fill(x + 24, y + 4, 26, 2, if lit { CREME } else { LILAS });
    }
    // Seta para baixo piscando enquanto desce.
    if at < floors - 1 && (t * 3.0).floor() as i32 % 2 == 0 {
        for k in 0..4 {
            g.fill(x + 78 + k, 70 + k, 8 - k * 2, 1, LARANJA);
        }
    }
}

/// 3. A porta abre para o setor de cultivo: folhas e vespas.
fn lift_doors(g: &mut Canvas, art: &CutsceneArt, t: f32, p: f32) {
    greenhouse(g, art, t);
    for k in 0..5 {
        let kf = k as f32;
        let a = t * (1.6 + kf * 0.3) + kf * 1.7;
        let wx = rnd(W as f32 / 2.0 + a.cos() * (40.0 + kf * 14.0));
        let wy = rnd(60.0 + (a * 1.3).sin() * (14.0 + kf * 3.0));
        g.fill(wx, wy, 3, 2, VIOLETA);
        if (t * 20.0 + kf).floor() as i32 % 2 == 0 {
            g.fill(wx, wy - 1, 3, 1, LAVANDA);
        }
    }
    let k = (p / 0.45).min(1.0);
    let shut = rnd(W as f32 / 2.0 * (1.0 - k * k * (3.0 - 2.0 * k)));
    g.fill(0, 0, shut, H, AMEIXA);
    g.fill(W - shut, 0, shut, H, AMEIXA);
    if shut > 0 {
        g.fill(shut - 2, 0, 2, H, NOITE);
        g.fill(W - shut, 0, 2, H, NOITE);
    }
}

/// 4. Cartão do próximo capítulo.
fn next_card(g: &mut Canvas, art: &CutsceneArt, t: f32, title: &str) {
    starfield(g, art, t, 0.0);
    let text = title.to_uppercase();
    let w = Canvas::text_width(&text, 2);
    let h = 20;
    let x = rnd((W - w) as f32 / 2.0);
    let y = (H - h) / 2;
    g.fill(x - 8, y - 6, w + 16, h + 12, NOITE);
    g.fill(x - 8, y + h + 6, w + 16, 2, LIMA);
    g.text(&text, 2, x, y, CREME, i32::MAX);
}

fn fade(g: &mut Canvas, local: f32, dur: f32) {
    let edge = local.min(dur - local);
    if edge >= 0.4 {
        return;
    }
    let k = ((1.0 - edge / 0.4) * 4.0).floor() / 4.0;
    for y in 0..H {
        for x in 0..W {
            if bayer(x, y) < k {
                g.dot(x, y, NOITE);
            }
        }
    }
}

fn caption(g: &mut Canvas, rows: &[String], local: f32) {
    if local < 0.5 {
        return;
    }
    let mut chars = ((local - 0.5) * 24.0).floor() as i32;
    let total = rows.len() as i32 * 10 + (rows.len() as i32 - 1) * 3;
    let mut y = H - 14 - total;
    let wmax = rows.iter().map(|r| Canvas::text_width(r, 1)).max().unwrap_or(0);
    g.fill(rnd((W - wmax) as f32 / 2.0) - 5, y - 4, wmax + 10, total + 7, NOITE);
    for r in rows {
        let w = Canvas::text_width(r, 1);
        let n = r.chars().count() as i32;
        let show = chars.clamp(0, n);
        chars -= n;
        if show > 0 {
            g.text(r, 1, rnd((W - w) as f32 / 2.0), y, CREME, show * 6);
        }
        y += 13;
    }
}

fn starfield(g: &mut Canvas, art: &CutsceneArt, t: f32, drift: f32) {
    g.fill(0, 0, W, H, NOITE);
    for &(x, y, p) in &art.stars {
        let tw = (t * 2.0 + p).sin();
        if tw < -0.5 {
            continue;
        }
        let xx = ((x as f32 - t * drift + W as f32) % W as f32).round() as i32;
        g.dot(xx, y, if tw > 0.6 { CREME } else { AMEIXA });
    }
}

/// 1. A Sassamaru de fora, girando devagar sobre o planeta.
fn outside(g: &mut Canvas, art: &CutsceneArt, t: f32, p: f32) {
    starfield(g, art, t, 2.0);
    let (cx, cy, r) = (160.0f32, 330.0f32, 220.0f32);
    for y in 110..H {
        for x in 0..W {
            let dx = x as f32 - cx;
            let dy = y as f32 - cy;
            let d = (dx * dx + dy * dy).sqrt();
            if d > r {
                continue;
            }
            let band = (((d + (x as f32 * 0.05 + t * 0.3).sin() * 3.0) / 6.0).floor() as i32).rem_euclid(3);
            let mut c = match band {
                0 => CORAL,
                1 => LARANJA,
                _ => VINHO,
            };
            if dx / r > 0.15 + bayer(x, y) * 0.4 {
                c = BERINJELA;
            }
            if d > r - 2.0 {
                c = PESSEGO;
            }
            g.dot(x, y, c);
        }
    }
    let z = 1.0 + p * 0.25;
    let (sx, sy) = (160.0f32, 70.0f32);
    let (rx, ry) = (70.0 * z, 22.0 * z);
    let spin = t * 0.25;
    let ring = |g: &mut Canvas, front: bool| {
        for i in 0..240 {
            let a = i as f32 / 240.0 * PI * 2.0;
            let s = a.sin();
            if if front { s < 0.0 } else { s >= 0.0 } {
                continue;
            }
            let x = sx + a.cos() * rx;
            let y = sy + s * ry;
            let seg = (((a + spin) / (PI * 2.0)) * 24.0 + 48.0).floor() as i32 % 6;
            g.rect(x, y, 3.0, if front { 4.0 } else { 3.0 }, if front { LILAS } else { AMEIXA });
            if seg == 0 && front {
                g.rect(x + 1.0, y + 1.0, 1.0, 1.0, if (t * 3.0 + i as f32).sin() > 0.0 { LARANJA } else { PESSEGO });
            }
        }
    };
    ring(g, false);
    for k in 0..4 {
        let a = spin + k as f32 * PI / 2.0;
        let mut j = 0.0;
        while j < 1.0 {
            g.rect(sx + a.cos() * rx * j, sy + a.sin() * ry * j, 1.0, 1.0, AMEIXA);
            j += 0.05;
        }
    }
    g.rect(sx - 9.0 * z, sy - 8.0 * z, 18.0 * z, 16.0 * z, BERINJELA);
    g.rect(sx - 9.0 * z, sy - 8.0 * z, 18.0 * z, 2.0, LILAS);
    g.rect(sx - 1.0, sy - 22.0 * z, 2.0, 14.0 * z, AMEIXA);
    if (t * 3.0).sin() > 0.0 {
        g.rect(sx - 1.0, sy - 23.0 * z, 3.0, 2.0, MAGENTA);
    }
    for k in -2..=2 {
        g.rect(sx + k as f32 * 3.0 * z, sy, 2.0, 2.0, if (t + k as f32).sin() > -0.4 { LARANJA } else { VINHO });
    }
    ring(g, true);
}

/// 2. Estufa: canteiros, folhas balançando, regador pingando.
fn greenhouse(g: &mut Canvas, art: &CutsceneArt, t: f32) {
    starfield(g, art, t, 0.0);
    for x in (0..W).step_by(40) {
        g.fill(x, 0, 2, 120, AMEIXA);
    }
    for y in (0..120).step_by(30) {
        g.fill(0, y, W, 1, AMEIXA);
    }
    g.fill(0, 118, W, H - 118, BERINJELA);
    let mut r = Lcg::new(7);
    for row in 0..3 {
        let base = 112.0 + row as f32 * 22.0;
        let sc = 1.0 + row as f32 * 0.5;
        g.rect(0.0, base, W as f32, 6.0 + row as f32 * 2.0, VINHO);
        g.rect(0.0, base, W as f32, 1.0, CORAL);
        let step = (16.0 * sc).round() as usize;
        let leaf = (4.0 * sc).round() as i32;
        for x in (6..W).step_by(step) {
            let x = x as f32;
            let h = (14.0 + r.next() * 10.0) * sc;
            let sway = (t * 1.3 + x * 0.07 + row as f32).sin() * 2.0 * sc;
            let mut y = 0.0;
            while y < h {
                let bend = sway * (y / h) * (y / h);
                g.rect(x + bend, base - y, 1.0, 1.0, MENTA);
                let yi = y as i32;
                if yi > 3 && yi % leaf == 0 {
                    let side = if (yi / leaf) % 2 == 0 { 1.0 } else { -1.0 };
                    g.rect(x + bend + if side > 0.0 { 1.0 } else { -3.0 * sc }, base - y, 3.0 * sc, sc.max(1.0), if row == 2 { LIMA } else { MENTA });
                }
                y += 1.0;
            }
            if r.next() < 0.3 {
                g.rect(x + sway - 1.0, base - h - 2.0, 3.0, 3.0, CORAL);
            }
        }
    }
    g.fill(0, 14, W, 2, LILAS);
    for k in 0..8 {
        let x = 20 + k * 40;
        g.fill(x - 1, 16, 3, 2, LILAS);
        for d in 0..3 {
            let y = 18.0 + (t * 60.0 + d as f32 * 33.0 + k as f32 * 17.0) % 95.0;
            g.rect(x as f32, y, 1.0, 2.0, TURQUESA);
        }
    }
}

/// 3. Posto de guarda: cadeira vazia, caneca, rádio chiando.
fn post(g: &mut Canvas, art: &CutsceneArt, t: f32, p: f32) {
    let pan = (p * 16.0).round() as i32;
    g.fill(0, 0, W, H, BERINJELA);
    g.fill(30 - pan, 20, 120, 60, NOITE);
    for &(x, y, ph) in &art.stars {
        if x < 116 && y < 56 {
            g.fill(32 - pan + x, 22 + y, 1, 1, if (t * 2.0 + ph).sin() > 0.0 { CREME } else { AMEIXA });
        }
    }
    g.fill(28 - pan, 18, 124, 2, AMEIXA);
    g.fill(28 - pan, 80, 124, 2, AMEIXA);
    g.fill(89 - pan, 20, 2, 60, AMEIXA);
    g.fill(0, 118, W, 4, AMEIXA);
    g.fill(0, 122, W, H - 122, VINHO);
    let mx = 170 - pan;
    g.fill(mx, 70, 64, 44, NOITE);
    g.fill(mx + 3, 73, 58, 36, BERINJELA);
    for x in 0..58 {
        let y = 91 + rnd((x as f32 * 0.3 + t * 4.0).sin() * if x % 12 < 2 { 8.0 } else { 2.0 });
        g.fill(mx + 3 + x, y, 1, 1, LIMA);
    }
    g.fill(mx + 28, 114, 8, 4, NOITE);
    let cx = 120 - pan;
    g.fill(cx, 106, 10, 12, CORAL);
    g.fill(cx + 10, 109, 3, 6, CORAL);
    g.fill(cx + 1, 107, 8, 1, VINHO);
    for k in 0..5 {
        let age = (t * 0.8 + k as f32 * 0.2) % 1.0;
        g.rect(cx as f32 + 4.0 + (age * 6.0 + k as f32).sin() * 2.0, 104.0 - age * 22.0, 1.0, 1.0, if age < 0.6 { LILAS } else { AMEIXA });
    }
    let rx = 252 - pan;
    g.fill(rx, 96, 44, 22, NOITE);
    g.fill(rx + 30, 84, 1, 12, AMEIXA);
    g.fill(rx + 3, 99, 22, 16, AMEIXA);
    let mut r = Lcg::new((t * 20.0).floor() as u32);
    for _ in 0..40 {
        let a = (r.next() * 22.0).floor() as i32;
        let b = (r.next() * 16.0).floor() as i32;
        let c = if r.next() < 0.5 { LILAS } else { BERINJELA };
        g.fill(rx + 3 + a, 99 + b, 1, 1, c);
    }
    g.fill(rx + 30, 102, 4, 4, if (t * 6.0).sin() > 0.0 { MAGENTA } else { VINHO });
    g.fill(rx + 36, 104, 4, 4, LILAS);
    let ch = 56 - pan;
    let mut part = |x: i32, y: i32, w: i32, h: i32| {
        g.fill(x - 1, y - 1, w + 2, h + 2, AMEIXA);
        g.fill(x, y, w, h, NOITE);
    };
    part(ch + 21, 104, 4, 40);
    part(ch + 4, 144, 38, 3);
    part(ch + 6, 62, 34, 34);
    part(ch + 2, 98, 42, 6);
    g.fill(ch + 8, 64, 30, 2, BERINJELA);
    for wx in [ch + 3, ch + 21, ch + 39] {
        g.fill(wx, 148, 4, 3, AMEIXA);
    }
}

/// 4. O Coração bate cada vez mais rápido e muda de cor.
fn heart(g: &mut Canvas, t: f32, p: f32) {
    g.fill(0, 0, W, H, NOITE);
    let rate = 1.2 + p * p * 5.0;
    let phase = (t * rate) % 1.0;
    let beat = if phase < 0.15 { 1.0 - phase / 0.15 } else { 0.0 };
    let angry = p > 0.45;
    let core = if angry { CORAL } else { LAVANDA };
    let glow = if angry { MAGENTA } else { VIOLETA };
    let (cx, cy) = (160.0f32, 78.0f32);
    for k in 0..10 {
        let a = k as f32 / 10.0 * PI * 2.0 + 0.2;
        let mut d = 30.0;
        while d < 200.0 {
            let x = cx + a.cos() * d + (d * 0.08 + k as f32).sin() * 4.0;
            let y = cy + a.sin() * d * 0.7;
            let pulse = ((d - t * 80.0 * if angry { 2.0 } else { 1.0 }).floor() as i32).rem_euclid(24) < 3;
            g.rect(x, y, 2.0, 2.0, if pulse { glow } else { BERINJELA });
            d += 2.0;
        }
    }
    for k in 0..3 {
        let rr = 40.0 + k as f32 * 10.0;
        for i in 0..120 {
            let a = i as f32 / 120.0 * PI * 2.0 + t * if k % 2 == 1 { -0.4 } else { 0.3 };
            if i % 10 < 6 {
                g.rect(cx + a.cos() * rr, cy + a.sin() * rr * 0.35, 2.0, 1.0, AMEIXA);
            }
        }
    }
    let r = 22.0 + beat * 5.0;
    let ri = r.floor() as i32;
    for y in -ri..=ri {
        for x in -ri..=ri {
            let d = ((x * x + y * y) as f32).sqrt() / r;
            if d > 1.0 {
                continue;
            }
            let th = bayer(x + 64, y + 64);
            let mut c = if d < 0.45 + beat * 0.2 { CREME } else if d < 0.75 { core } else { glow };
            if d > 0.88 && th > 0.5 {
                c = VINHO;
            }
            g.dot(cx as i32 + x, cy as i32 + y, c);
        }
    }
    if (t * 2.0).floor() as i32 % 2 == 0 {
        g.fill(14, 14, 3, 3, CORAL);
    }
}

/// 5. Fundição: fornos acesos, esteira, drones saindo da linha.
fn foundry(g: &mut Canvas, t: f32) {
    g.fill(0, 0, W, H, NOITE);
    for k in 0..3 {
        let x = 30 + k * 100;
        g.fill(x, 30, 60, 70, BERINJELA);
        g.fill(x + 12, 50, 36, 34, VINHO);
        let heat = 0.5 + (t * 5.0 + k as f32 * 2.0).sin() * 0.5;
        for y in 0..30 {
            for xx in 0..32 {
                let v = (y as f32 / 30.0) * 0.9 + heat * 0.2 + bayer(xx, y + (t * 10.0).floor() as i32) * 0.25;
                let c = if v > 0.9 { CREME } else if v > 0.6 { PESSEGO } else if v > 0.35 { LARANJA } else { CORAL };
                g.dot(x + 14 + xx, 52 + y, c);
            }
        }
        g.fill(x + 26, 10, 8, 20, BERINJELA);
    }
    g.fill(0, 118, W, 10, AMEIXA);
    let mut x = -12;
    while x < W {
        g.rect(x as f32 + (t * 30.0) % 12.0, 120.0, 6.0, 2.0, LILAS);
        x += 12;
    }
    g.fill(0, 128, W, H - 128, BERINJELA);
    for k in 0..4 {
        let s = (t * 30.0 + k as f32 * 80.0) % (W + 40) as f32;
        let lift = if s > 220.0 { (s - 220.0) * 0.7 } else { 0.0 };
        let x = s - 20.0;
        let y = 110.0 - lift;
        g.rect(x - 6.0, y - 1.0, 12.0, 3.0, LILAS);
        g.rect(x - 3.0, y - 4.0, 6.0, 8.0, LILAS);
        g.rect(x - 9.0, y - 2.0, 3.0, 1.0, LILAS);
        g.rect(x + 6.0, y - 2.0, 3.0, 1.0, LILAS);
        g.rect(x - 1.0, y - 1.0, 2.0, 2.0, if lift > 0.0 { LIMA } else { VINHO });
    }
    for k in 0..6 {
        let x = 40.0 + k as f32 * 50.0 + (t * 3.0 + k as f32 * 1.7).sin() * 18.0;
        let y = 22.0 + (t * 4.0 + k as f32).cos() * 8.0 + (k % 2) as f32 * 6.0;
        g.rect(x, y, 3.0, 2.0, LIMA);
        if ((t * 20.0 + k as f32).floor() as i32) % 2 == 1 {
            g.rect(x - 1.0, y - 2.0, 5.0, 1.0, LILAS);
        }
    }
}

/// 6. De volta ao posto, em primeira pessoa: a arma sobe.
fn pov(g: &mut Canvas, t: f32, p: f32) {
    g.fill(0, 0, W, H, BERINJELA);
    let hy = 84;
    g.fill(0, hy, W, H - hy, NOITE);
    for i in -10..=10 {
        let mut y = hy;
        while y < H {
            let k = (y - hy) as f32 / (H - hy) as f32;
            g.rect(W as f32 / 2.0 + i as f32 * 14.0 * (0.2 + k * 3.0), y as f32, 1.0, 1.0, VINHO);
            y += 2;
        }
    }
    for j in 0..6 {
        let y = hy + (((j as f32 + (t * 0.3) % 1.0) / 6.0).powi(2) * (H - hy) as f32).floor() as i32;
        g.fill(0, y, W, 1, VINHO);
    }
    g.fill(0, hy - 1, W, 1, CORAL);
    for (x, w) in [(0, 34), (W - 34, 34), (46, 10), (W - 56, 10)] {
        let hh = hy + if w > 20 { 40 } else { 6 };
        g.fill(x, 0, w, hh, NOITE);
        g.fill(x + if x < W / 2 { w - 1 } else { 0 }, 0, 1, hh, AMEIXA);
    }
    for k in 0..4 {
        g.fill(87 + k * 46, 40, 6, 3, if (t * 6.0 + k as f32).sin() > 0.0 { CORAL } else { VINHO });
    }
    let up = (p * 1.8).min(1.0);
    let e = 1.0 - (1.0 - up).powi(3);
    let gy = rnd(H as f32 - e * 58.0 + (t * 3.0).sin());
    let mut r = 0;
    while gy + r < H {
        let x0 = rnd(184.0 + r as f32 * 0.9);
        let x1 = rnd(236.0 + r as f32 * 1.6);
        g.fill(x0, gy + r, x1 - x0, 1, if r < 2 { LILAS } else { AMEIXA });
        g.fill(x1 - 8 - r / 6, gy + r, 8 + r / 6, 1, BERINJELA);
        if (6..=8).contains(&r) {
            g.fill(x0 + 10, gy + r, x1 - x0 - 30, 1, LIMA);
        }
        if r > 24 {
            g.fill(x0 - 1, gy + r, 1, 1, LILAS);
        }
        r += 1;
    }
    g.fill(174, gy + 1, 12, 4, AMEIXA);
    g.fill(174, gy + 1, 12, 1, LILAS);
    g.fill(172, gy + 2, 2, 2, LIMA);
    if up >= 1.0 {
        g.fill(159, 86, 2, 6, CREME);
        g.fill(157, 88, 6, 2, CREME);
    }
}
