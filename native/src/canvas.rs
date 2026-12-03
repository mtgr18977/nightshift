//! Tela pequena de 320×180 desenhada pixel a pixel na CPU e ampliada sem
//! suavizar, como o `<canvas>` da web. Usada pelo logo da produtora, pela
//! splash e pela abertura: as três desenham só com retângulos e a fonte pixel.

use bevy::asset::RenderAssetUsages;
use bevy::prelude::*;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
use bevy::window::PrimaryWindow;

use crate::hud::{glyph_rows, hex, rgb, ui_image};
use crate::palette;

pub const W: i32 = 320;
pub const H: i32 = 180;

/// Matriz de Bayer 4×4 (pontilhado).
pub const BAYER: [u8; 16] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

pub fn bayer(x: i32, y: i32) -> f32 {
    BAYER[((y & 3) * 4 + (x & 3)) as usize] as f32 / 16.0
}

/// Gerador fixo da web (`rng(seed)`): mesmas estrelas, mesmas janelas.
pub struct Lcg(u32);

impl Lcg {
    pub fn new(seed: u32) -> Self {
        Self(seed)
    }
    pub fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.0 as f64 / 4294967296.0) as f32
    }
}

pub struct Canvas {
    pub px: Vec<u8>,
}

impl Default for Canvas {
    fn default() -> Self {
        Self { px: vec![255; (W * H * 4) as usize] }
    }
}

impl Canvas {
    #[inline]
    pub fn dot(&mut self, x: i32, y: i32, c: u32) {
        if x < 0 || y < 0 || x >= W || y >= H {
            return;
        }
        let [r, g, b] = rgb(c);
        let i = ((y * W + x) * 4) as usize;
        self.px[i] = r;
        self.px[i + 1] = g;
        self.px[i + 2] = b;
        self.px[i + 3] = 255;
    }

    /// Retângulo em coordenadas inteiras.
    pub fn fill(&mut self, x: i32, y: i32, w: i32, h: i32, c: u32) {
        let [r, g, b] = rgb(c);
        for yy in y.max(0)..(y + h).min(H) {
            for xx in x.max(0)..(x + w).min(W) {
                let i = ((yy * W + xx) * 4) as usize;
                self.px[i] = r;
                self.px[i + 1] = g;
                self.px[i + 2] = b;
                self.px[i + 3] = 255;
            }
        }
    }

    /// Retângulo com as medidas arredondadas (o `rect()` das cenas da web).
    pub fn rect(&mut self, x: f32, y: f32, w: f32, h: f32, c: u32) {
        self.fill(rnd(x), rnd(y), rnd(w), rnd(h), c);
    }

    /// Mistura uma cor por cima (as linhas de varredura).
    pub fn blend(&mut self, x: i32, y: i32, w: i32, h: i32, c: u32, a: f32) {
        let [r, g, b] = rgb(c);
        for yy in y.max(0)..(y + h).min(H) {
            for xx in x.max(0)..(x + w).min(W) {
                let i = ((yy * W + xx) * 4) as usize;
                for (k, v) in [r, g, b].into_iter().enumerate() {
                    let o = self.px[i + k] as f32;
                    self.px[i + k] = (o + (v as f32 - o) * a).round() as u8;
                }
            }
        }
    }

    /// Linhas de varredura bem leves, como na web.
    pub fn scanlines(&mut self) {
        for y in (1..H).step_by(2) {
            self.blend(0, y, W, 1, palette::NOITE, 0.18);
        }
    }

    /// Texto na fonte pixel (letras de 5×10 em células de 6), mostrando até `clip_w` px.
    pub fn text(&mut self, text: &str, scale: i32, x: i32, y: i32, c: u32, clip_w: i32) {
        for (i, ch) in text.to_uppercase().chars().enumerate() {
            let rows = glyph_rows(ch);
            for (r, row) in rows.iter().enumerate() {
                for (col, on) in row.iter().enumerate() {
                    let gx = (i as i32 * 6 + col as i32) * scale;
                    if *on && gx < clip_w {
                        self.fill(x + gx, y + r as i32 * scale, scale, scale, c);
                    }
                }
            }
        }
    }

    pub fn text_width(text: &str, scale: i32) -> i32 {
        ((text.chars().count() as i32 * 6 - 1).max(1)) * scale
    }
}

pub fn rnd(v: f32) -> i32 {
    // Math.round da web: metade sobe.
    (v + 0.5).floor() as i32
}

/// A tela 2D ligada à interface (por cima de tudo).
#[derive(Resource)]
pub struct CanvasView {
    pub canvas: Canvas,
    pub image: Handle<Image>,
    pub root: Entity,
    pub node: Entity,
    pub visible: bool,
    /// Escurece a tela inteira (0..1), para as saídas em degraus.
    pub fade: f32,
    /// Durante a saída, o fundo continua opaco (só o desenho some): o logo da
    /// produtora passa para a splash sem mostrar o que está atrás.
    pub keep_bg: bool,
}

pub fn setup_canvas(mut commands: Commands, mut images: ResMut<Assets<Image>>) {
    let mut img = Image::new(
        Extent3d { width: W as u32, height: H as u32, depth_or_array_layers: 1 },
        TextureDimension::D2,
        vec![0; (W * H * 4) as usize],
        TextureFormat::Rgba8UnormSrgb,
        RenderAssetUsages::default(),
    );
    img.sampler = ui_image(1, 1, vec![0, 0, 0, 0], false).sampler;
    let image = images.add(img);
    let root = commands
        .spawn((
            Node {
                position_type: PositionType::Absolute,
                width: Val::Percent(100.0),
                height: Val::Percent(100.0),
                justify_content: JustifyContent::Center,
                align_items: AlignItems::Center,
                ..default()
            },
            BackgroundColor(hex(palette::NOITE)),
            GlobalZIndex(20),
            Visibility::Hidden,
        ))
        .id();
    let node = commands.spawn((ImageNode::new(image.clone()), Node { width: Val::Px(320.0), height: Val::Px(180.0), ..default() })).id();
    commands.entity(root).add_child(node);
    commands.insert_resource(CanvasView { canvas: Canvas::default(), image, root, node, visible: false, fade: 0.0, keep_bg: false });
}

/// Envia o quadro desenhado e ajusta o tamanho à janela (16:9, sem cortar).
pub fn present_canvas(
    mut view: ResMut<CanvasView>,
    mut images: ResMut<Assets<Image>>,
    window: Single<&Window, With<PrimaryWindow>>,
    mut vis: Query<&mut Visibility>,
    mut nodes: Query<&mut Node>,
    mut tint: Query<&mut ImageNode>,
    mut bg: Query<&mut BackgroundColor>,
) {
    let v = &mut *view;
    if let Ok(mut vv) = vis.get_mut(v.root) {
        vv.set_if_neq(if v.visible { Visibility::Inherited } else { Visibility::Hidden });
    }
    if !v.visible {
        return;
    }
    let w = window.width();
    let h = window.height();
    let k = (w / W as f32).min(h / H as f32);
    if let Ok(mut n) = nodes.get_mut(v.node) {
        n.width = Val::Px((W as f32 * k).floor());
        n.height = Val::Px((H as f32 * k).floor());
    }
    // Saída em 4 degraus, deixando ver o que está atrás.
    let a = 1.0 - (v.fade.clamp(0.0, 1.0) * 4.0).floor() / 4.0;
    if let Ok(mut t) = tint.get_mut(v.node) {
        t.color = Color::srgba(1.0, 1.0, 1.0, a);
    }
    if let Ok(mut b) = bg.get_mut(v.root) {
        b.0 = hex(palette::NOITE).with_alpha(if v.keep_bg { 1.0 } else { a });
    }
    if let Some(mut img) = images.get_mut(&v.image) {
        img.data = Some(v.canvas.px.clone());
    }
}
