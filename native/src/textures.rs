//! Texturas de pixel art geradas em código (porta de `src/game/world/textures.ts`).
//! Nenhuma imagem externa: cada textura é desenhada pixel a pixel na abertura.
//!
//! Retrô: textura pequena, filtro Nearest. Full HD: o mesmo desenho `HD_DETAIL`
//! vezes maior, com relevo de 1 pixel nas bordas, grão fino e filtro suave.
//! As texturas criadas por `add` ficam anotadas para `regenerate` redesenhar
//! quando o ajuste de resolução muda.

use std::sync::Mutex;

use bevy::asset::{AssetId, Assets, Handle, RenderAssetUsages};
use bevy::image::{Image, ImageAddressMode, ImageFilterMode, ImageSampler, ImageSamplerDescriptor};
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};

use crate::palette::{self, linear, to_srgb};
use crate::rng::Rng;

#[derive(Clone, Copy, PartialEq)]
pub enum Pattern {
    Panel,
    Brick,
    Grate,
    Tiles,
    Pipes,
}

#[derive(Clone, Copy)]
pub struct PanelOptions {
    pub base: u32,
    pub line: u32,
    pub divisions: i32,
    pub grime: f32,
    pub seed: u32,
    pub rivets: bool,
    pub hazard_stripe: bool,
    pub pattern: Pattern,
}

impl PanelOptions {
    pub fn new(base: u32, line: u32, divisions: i32, grime: f32, seed: u32) -> Self {
        Self { base, line, divisions, grime, seed, rivets: false, hazard_stripe: false, pattern: Pattern::Panel }
    }
    pub fn rivets(mut self) -> Self {
        self.rivets = true;
        self
    }
    pub fn hazard(mut self) -> Self {
        self.hazard_stripe = true;
        self
    }
    pub fn pattern(mut self, p: Pattern) -> Self {
        self.pattern = p;
        self
    }
}

/// Quantas vezes a textura cresce no Full HD.
const HD_DETAIL: i32 = 4;

fn hd() -> bool {
    crate::settings::get().full_hd
}

/// Como redesenhar uma textura.
#[derive(Clone, Copy)]
pub enum Recipe {
    Panel(PanelOptions),
    /// cor, semente
    Bevel(u32, u32),
    /// semente, cor de fundo, LEDs
    Rack(u32, u32, [u32; 4]),
}

impl Recipe {
    fn build(self) -> Image {
        match self {
            Recipe::Panel(o) => panel_texture(o),
            Recipe::Bevel(c, seed) => bevel_texture(c, seed),
            Recipe::Rack(seed, base, leds) => rack_texture(seed, base, leds),
        }
    }
}

fn registry() -> &'static Mutex<Vec<(AssetId<Image>, Recipe)>> {
    static R: Mutex<Vec<(AssetId<Image>, Recipe)>> = Mutex::new(Vec::new());
    &R
}

/// Cria a textura, guarda e anota a receita.
pub fn add(images: &mut Assets<Image>, recipe: Recipe) -> Handle<Image> {
    let h = images.add(recipe.build());
    let mut r = registry().lock().unwrap_or_else(|e| e.into_inner());
    // Esquece as que já foram descartadas (troca de fase).
    r.retain(|(id, _)| images.contains(*id));
    r.push((h.id(), recipe));
    h
}

/// Redesenha todas as texturas vivas com o nível de detalhe atual.
pub fn regenerate(images: &mut Assets<Image>) {
    let mut r = registry().lock().unwrap_or_else(|e| e.into_inner());
    r.retain(|(id, _)| images.contains(*id));
    for (id, recipe) in r.iter() {
        if let Some(mut img) = images.get_mut(*id) {
            *img = recipe.build();
        }
    }
}

type Rgb = [f32; 3];

fn lerp3(a: Rgb, b: Rgb, t: f32) -> Rgb {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

fn scale3(a: Rgb, k: f32) -> Rgb {
    [a[0] * k, a[1] * k, a[2] * k]
}

/// Tom mais claro ou mais escuro "à mão": sombra puxa para o violeta, realce para o pêssego.
fn hue_shift(base: Rgb, k: f32) -> Rgb {
    let c = scale3(base, k);
    if k < 1.0 {
        let cool = scale3(linear(palette::VIOLETA), k * 0.6);
        lerp3(c, cool, (0.35f32).min((1.0 - k) * 1.2))
    } else if k > 1.0 {
        let max = c[0].max(c[1]).max(c[2]);
        let min = c[0].min(c[1]).min(c[2]);
        let l = (max + min) / 2.0;
        let warm = scale3(linear(palette::PESSEGO), (l * 2.2).min(1.0));
        lerp3(c, warm, (0.18f32).min((k - 1.0) * 0.45))
    } else {
        c
    }
}

/// Linear -> bytes sRGB (como `Color.getHexString()` do three.js).
fn to_bytes(c: Rgb) -> [u8; 4] {
    let q = |v: f32| (to_srgb(v.clamp(0.0, 1.0)) * 255.0).round().clamp(0.0, 255.0) as u8;
    [q(c[0]), q(c[1]), q(c[2]), 255]
}

fn hex_bytes(hex: u32) -> [u8; 4] {
    [((hex >> 16) & 255) as u8, ((hex >> 8) & 255) as u8, (hex & 255) as u8, 255]
}

/// Tela de desenho: `size` pixels de arte por lado; no Full HD cada pixel de
/// arte vira `k`×`k` pixels de verdade.
struct Canvas {
    size: i32,
    k: i32,
    px: Vec<[u8; 4]>,
}

impl Canvas {
    fn new(size: i32) -> Self {
        let k = if hd() { HD_DETAIL } else { 1 };
        let n = size * k;
        Self { size, k, px: vec![[0, 0, 0, 255]; (n * n) as usize] }
    }
    /// Lado em pixels de verdade.
    fn n(&self) -> i32 {
        self.size * self.k
    }
    /// Igual a `ctx.fillRect`: recorta nas bordas, coordenadas inteiras (em pixels de arte).
    fn rect(&mut self, x: i32, y: i32, w: i32, h: i32, c: [u8; 4]) {
        let n = self.n();
        let x0 = (x * self.k).max(0);
        let y0 = (y * self.k).max(0);
        let x1 = ((x + w) * self.k).min(n);
        let y1 = ((y + h) * self.k).min(n);
        for yy in y0..y1 {
            for xx in x0..x1 {
                self.px[(yy * n + xx) as usize] = c;
            }
        }
    }

    /// Acabamento do Full HD (igual ao `finishHd` da web): onde a cor muda,
    /// 1 pixel mais claro do lado da luz e 1 mais escuro do outro, mais um
    /// grão pequeno e fixo de brilho.
    fn finish_hd(&mut self, wrap: bool, grain: f32) {
        if self.k == 1 {
            return;
        }
        let n = self.n();
        let src = self.px.clone();
        let lum = |x: i32, y: i32| {
            let (x, y) = if wrap { (x.rem_euclid(n), y.rem_euclid(n)) } else { (x.clamp(0, n - 1), y.clamp(0, n - 1)) };
            let p = src[(y * n + x) as usize];
            p[0] as f32 * 0.299 + p[1] as f32 * 0.587 + p[2] as f32 * 0.114
        };
        let mut seed: f64 = 7.0;
        let mut rnd = || {
            let v = seed * 1103515245.0 + 12345.0;
            seed = ((v.rem_euclid(4294967296.0) as u64 as u32) & 0x7fffffff) as f64;
            (seed / 2147483647.0) as f32
        };
        for y in 0..n {
            for x in 0..n {
                let relief = (lum(x + 1, y + 1) - lum(x - 1, y - 1)).clamp(-80.0, 80.0);
                let k = 1.0 + relief / 200.0 + (rnd() - 0.5) * grain;
                let i = (y * n + x) as usize;
                for c in 0..3 {
                    self.px[i][c] = (src[i][c] as f32 * k).round().clamp(0.0, 255.0) as u8;
                }
            }
        }
    }
}

/// Amostragem: Nearest no Retrô; suave e anisotrópica no Full HD.
fn sampler(repeat: bool, smooth: bool) -> ImageSampler {
    let mode = if repeat { ImageAddressMode::Repeat } else { ImageAddressMode::ClampToEdge };
    let f = if smooth { ImageFilterMode::Linear } else { ImageFilterMode::Nearest };
    ImageSampler::Descriptor(ImageSamplerDescriptor {
        address_mode_u: mode,
        address_mode_v: mode,
        address_mode_w: mode,
        mag_filter: f,
        min_filter: f,
        mipmap_filter: f,
        anisotropy_clamp: if smooth { 8 } else { 1 },
        ..Default::default()
    })
}

/// Textura de painel metálico (32×32 por padrão), cores chapadas e linhas de 1 pixel.
fn panel_texture(opts: PanelOptions) -> Image {
    let size = 32;
    let mut rng = Rng::new(opts.seed);
    let mut cv = Canvas::new(size);
    let base = linear(opts.base);
    let shade = |k: f32| to_bytes(hue_shift(base, k));
    let line = hex_bytes(opts.line);

    cv.rect(0, 0, size, size, hex_bytes(opts.base));
    let cell = size / opts.divisions;

    match opts.pattern {
        Pattern::Panel => {
            for y in 0..opts.divisions {
                for x in 0..opts.divisions {
                    let k = [0.9, 1.0, 1.0, 1.12][(rng.next() * 4.0).floor() as usize];
                    cv.rect(x * cell, y * cell, cell, cell, shade(k));
                }
            }
            let spots = (size as f32 * size as f32 * 0.05 * opts.grime).floor() as i32;
            for _ in 0..spots {
                let x = (rng.next() * size as f32).floor() as i32;
                let y = (rng.next() * size as f32).floor() as i32;
                cv.rect(x, y, 1, 1, shade(0.72));
                if rng.next() < 0.5 {
                    cv.rect((x + 1) % size, y, 1, 1, shade(0.72));
                }
                if rng.next() < 0.3 {
                    cv.rect(x, (y + 1) % size, 1, 1, shade(0.72));
                }
            }
            for i in 0..opts.divisions {
                let p = i * cell;
                cv.rect(p, 0, 1, size, line);
                cv.rect(0, p, size, 1, line);
                cv.rect(p + 1, 0, 1, size, shade(1.35));
                cv.rect(0, p + 1, size, 1, shade(1.35));
            }
            if opts.rivets {
                let o = 2.max((cell as f32 * 0.15).floor() as i32);
                for y in 0..opts.divisions {
                    for x in 0..opts.divisions {
                        for (dx, dy) in [(o, o), (cell - o, o), (o, cell - o), (cell - o, cell - o)] {
                            cv.rect(x * cell + dx, y * cell + dy, 1, 1, shade(1.6));
                        }
                    }
                }
            }
        }
        Pattern::Brick => {
            let (bw, bh) = (8, 4);
            cv.rect(0, 0, size, size, line);
            for row in 0..size / bh {
                let off = if row % 2 == 1 { bw / 2 } else { 0 };
                for col in -1..(size / bw + 1) {
                    let x = col * bw + off;
                    let y = row * bh;
                    let k = [0.85, 1.0, 1.0, 1.1][(rng.next() * 4.0).floor() as usize];
                    cv.rect(x, y, bw - 1, bh - 1, shade(k));
                    cv.rect(x, y, bw - 1, 1, shade(k * 1.25));
                    cv.rect(x, y + bh - 2, bw - 1, 1, shade(k * 0.8));
                }
            }
            grime(&mut cv, &mut rng, &shade, 0.7, (size as f32 * size as f32 * 0.03 * opts.grime).floor() as i32);
        }
        Pattern::Grate => {
            cv.rect(0, 0, size, size, shade(1.0));
            let step = 4.max((size as f32 / (opts.divisions as f32 * 2.0)).floor() as i32);
            let mut y = 0;
            while y < size {
                let mut x = 0;
                while x < size {
                    cv.rect(x + 1, y + 1, step - 2, step - 2, line);
                    cv.rect(x + 1, y + step - 2, step - 2, 1, shade(0.6));
                    x += step;
                }
                cv.rect(0, y, size, 1, shade(1.3));
                y += step;
            }
            grime(&mut cv, &mut rng, &shade, 0.75, (size as f32 * size as f32 * 0.02 * opts.grime).floor() as i32);
        }
        Pattern::Tiles => {
            // Ladrilhos de 4 px com rejunte e alguns quebrados.
            let t = 4;
            cv.rect(0, 0, size, size, line);
            let mut y = 0;
            while y < size {
                let mut x = 0;
                while x < size {
                    let k = [0.9, 1.0, 1.0, 1.08][(rng.next() * 4.0).floor() as usize];
                    cv.rect(x, y, t - 1, t - 1, shade(k));
                    cv.rect(x, y, 1, 1, shade(k * 1.3));
                    if rng.next() < 0.05 * (1.0 + opts.grime) {
                        cv.rect(x + 1, y + 1, 2, 1, shade(0.55));
                    }
                    x += t;
                }
                y += t;
            }
        }
        Pattern::Pipes => {
            cv.rect(0, 0, size, size, line);
            let w = 6;
            let mut x = 0;
            while x < size {
                cv.rect(x, 0, w, size, shade(0.85));
                cv.rect(x + 1, 0, w - 3, size, shade(1.0));
                cv.rect(x + 2, 0, 1, size, shade(1.35));
                cv.rect(x + w - 1, 0, 1, size, shade(0.6));
                let off = (rng.next() * 12.0).floor() as i32;
                let mut y = off;
                while y < size {
                    cv.rect(x - 1, y, w + 2, 2, shade(0.7));
                    cv.rect(x - 1, y, w + 2, 1, shade(1.2));
                    y += 12;
                }
                x += w + 2;
            }
            grime(&mut cv, &mut rng, &shade, 0.65, (size as f32 * size as f32 * 0.02 * opts.grime).floor() as i32);
        }
    }

    if opts.hazard_stripe {
        let h = 3.max((size as f32 * 0.12).round() as i32);
        for y in size - h..size {
            for x in 0..size {
                let c = if ((x + y) >> 1) % 2 == 0 { palette::CORAL } else { palette::NOITE };
                cv.rect(x, y, 1, 1, hex_bytes(c));
            }
        }
    }

    finish(cv)
}

fn grime(cv: &mut Canvas, rng: &mut Rng, shade: &dyn Fn(f32) -> [u8; 4], k: f32, n: i32) {
    let size = cv.size;
    for _ in 0..n {
        let x = (rng.next() * size as f32).floor() as i32;
        let y = (rng.next() * size as f32).floor() as i32;
        let w = 1 + if rng.next() < 0.4 { 1 } else { 0 };
        cv.rect(x, y, w, 1, shade(k));
    }
}

fn srgb_byte_to_linear(b: u8) -> f32 {
    let c = b as f32 / 255.0;
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

/// Monta a imagem com mipmaps (média em espaço linear) e amostragem sem suavização.
fn finish(mut cv: Canvas) -> Image {
    cv.finish_hd(true, 0.07);
    let n0 = cv.n();
    let mut data: Vec<u8> = cv.px.iter().flatten().copied().collect();
    let mut level: Vec<[f32; 3]> = cv
        .px
        .iter()
        .map(|p| [srgb_byte_to_linear(p[0]), srgb_byte_to_linear(p[1]), srgb_byte_to_linear(p[2])])
        .collect();
    let mut s = n0 as usize;
    let mut levels = 1;
    while s > 1 {
        let n = s / 2;
        let mut next = vec![[0.0f32; 3]; n * n];
        for y in 0..n {
            for x in 0..n {
                let mut acc = [0.0f32; 3];
                for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                    let p = level[(2 * y + dy) * s + 2 * x + dx];
                    for c in 0..3 {
                        acc[c] += p[c] * 0.25;
                    }
                }
                next[y * n + x] = acc;
                data.extend_from_slice(&to_bytes(acc));
            }
        }
        level = next;
        s = n;
        levels += 1;
    }

    let base_len = (n0 * n0 * 4) as usize;
    let mut image = Image::new(
        Extent3d { width: n0 as u32, height: n0 as u32, depth_or_array_layers: 1 },
        TextureDimension::D2,
        data[..base_len].to_vec(),
        TextureFormat::Rgba8UnormSrgb,
        RenderAssetUsages::RENDER_WORLD,
    );
    // Os níveis menores vão logo depois do nível 0, na mesma ordem que o wgpu espera.
    image.data = Some(data);
    image.texture_descriptor.mip_level_count = levels;
    image.sampler = sampler(true, cv.k > 1);
    image
}

/// Bisel de 1 pixel para as peças da arma (makeBevelTexture): borda clara em
/// cima e à esquerda, escura embaixo e à direita, e dois riscos de desgaste.
fn bevel_texture(base: u32, seed: u32) -> Image {
    let size = 10;
    let mut rng = crate::rng::Rng::new(seed);
    let mut cv = Canvas::new(size);
    let c = linear(base);
    let fill = |cv: &mut Canvas, k: f32, x: i32, y: i32, w: i32, h: i32| cv.rect(x, y, w, h, to_bytes(hue_shift(c, k)));
    fill(&mut cv, 1.0, 0, 0, size, size);
    fill(&mut cv, 1.7, 0, 0, size, 1);
    fill(&mut cv, 1.4, 0, 0, 1, size);
    fill(&mut cv, 0.45, 0, size - 1, size, 1);
    fill(&mut cv, 0.6, size - 1, 0, 1, size);
    for _ in 0..2 {
        let x = 2 + (rng.next_f64() * (size - 5) as f64).floor() as i32;
        let y = 2 + (rng.next_f64() * (size - 4) as f64).floor() as i32;
        fill(&mut cv, 0.78, x, y, 2, 1);
        fill(&mut cv, 1.2, x, y + 1, 2, 1);
    }
    cv.finish_hd(false, 0.025);
    let n = cv.n() as u32;
    let data: Vec<u8> = cv.px.iter().flatten().copied().collect();
    let mut image = Image::new(
        Extent3d { width: n, height: n, depth_or_array_layers: 1 },
        TextureDimension::D2,
        data,
        TextureFormat::Rgba8UnormSrgb,
        RenderAssetUsages::RENDER_WORLD,
    );
    image.sampler = sampler(false, cv.k > 1);
    image
}

/// Frente de rack de servidor (Arquivo): fundo grafite, baias e LEDs de 1 px.
fn rack_texture(seed: u32, base: u32, leds: [u32; 4]) -> Image {
    let size = 32;
    let mut cv = Canvas::new(size);
    cv.rect(0, 0, size, size, hex_bytes(base));
    let line = hex_bytes(palette::NOITE);
    let mut y = 0;
    while y < size {
        cv.rect(0, y, size, 1, line);
        y += 4;
    }
    cv.rect(0, 0, 1, size, line);
    cv.rect(16, 0, 1, size, line);
    // Mesmo gerador da web, com a conta em ponto flutuante como no JavaScript.
    let mut s = seed as f64;
    let mut rnd = || {
        let v = s * 1103515245.0 + 12345.0;
        s = ((v.rem_euclid(4294967296.0) as u64 as u32) & 0x7fffffff) as f64;
        (s / 2147483647.0) as f32
    };
    for _ in 0..40 {
        let c = leds[(rnd() * 4.0).floor() as usize % 4];
        let x = 2 + (rnd() * 28.0).floor() as i32;
        let y = 2 + (rnd() * 7.0).floor() as i32 * 4;
        cv.rect(x, y, 1, 1, hex_bytes(c));
    }
    finish(cv)
}
