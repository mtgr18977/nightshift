// Passe final do pixel art (equivale ao PixelPipeline.ts da versão web):
// amplia a imagem pequena em escala inteira, desenha o contorno de 1 pixel,
// escurece as quinas, aplica ACES + gama + saturação e reduz cada pixel
// à paleta de 16 cores. Também desenha a mira.
import bevy_sprite_render::mesh2d::vertex_output::VertexOutput;

struct FinalParams {
    // xy: tamanho interno (pixels de arte), z: escala, w: far
    low: vec4<f32>,
    // x: dither, y: contorno, z: exposição, w: saturação
    look: vec4<f32>,
    // x: quinas, y: mira, z: Full HD (não reduz à paleta), w: livre
    extra: vec4<f32>,
    palette: array<vec4<f32>, 16>,
    // rgb: cor da mira (sRGB)
    crosshair: vec4<f32>,
}

@group(constants::MATERIAL_BIND_GROUP) @binding(0) var<uniform> p: FinalParams;
@group(constants::MATERIAL_BIND_GROUP) @binding(1) var scene_texture: texture_2d<f32>;
@group(constants::MATERIAL_BIND_GROUP) @binding(2) var scene_sampler: sampler;
@group(constants::MATERIAL_BIND_GROUP) @binding(3) var weapon_texture: texture_2d<f32>;
@group(constants::MATERIAL_BIND_GROUP) @binding(4) var weapon_sampler: sampler;

fn texel(cell: vec2<f32>) -> vec4<f32> {
    let size = p.low.xy;
    let c = clamp(cell, vec2<f32>(0.0), size - vec2<f32>(1.0));
    let w = textureLoad(weapon_texture, vec2<i32>(c), 0);
    // Pixel da arma: usa a cor e a profundidade dela.
    if (w.a < 0.99) { return w; }
    // Fora da arma o fundo é preto; o que sobra é brilho aditivo (clarão).
    let s = textureLoad(scene_texture, vec2<i32>(c), 0);
    return vec4<f32>(s.rgb + w.rgb, s.a);
}

fn lin_depth(cell: vec2<f32>) -> f32 {
    return texel(cell).a * p.low.w;
}

fn bayer2(a_in: vec2<f32>) -> f32 {
    let a = floor(a_in);
    return fract(dot(a, vec2<f32>(0.5, a.y * 0.75)));
}
fn bayer4(a: vec2<f32>) -> f32 {
    return bayer2(0.5 * a) * 0.25 + bayer2(a);
}

fn aces(x: vec3<f32>) -> vec3<f32> {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}

// Borda: algum vizinho está bem mais longe que este pixel.
fn edge_at(cell: vec2<f32>) -> bool {
    let far = p.low.w;
    let dc = lin_depth(cell);
    if (dc >= far * 0.99) { return false; }
    let limit = max(0.35, dc * 0.08);
    let dn = max(
        max(lin_depth(cell + vec2<f32>(1.0, 0.0)), lin_depth(cell - vec2<f32>(1.0, 0.0))),
        max(lin_depth(cell + vec2<f32>(0.0, 1.0)), lin_depth(cell - vec2<f32>(0.0, 1.0)))
    );
    return dn - dc > limit;
}

// Quina: a segunda diferença de 1/profundidade foge de zero.
fn crease_at(cell: vec2<f32>) -> bool {
    let far = p.low.w;
    let c = lin_depth(cell);
    if (c >= far * 0.99) { return false; }
    let ic = 1.0 / c;
    let l = 1.0 / lin_depth(cell - vec2<f32>(1.0, 0.0));
    let r = 1.0 / lin_depth(cell + vec2<f32>(1.0, 0.0));
    let d = 1.0 / lin_depth(cell - vec2<f32>(0.0, 1.0));
    let u = 1.0 / lin_depth(cell + vec2<f32>(0.0, 1.0));
    let lap = max(abs(l + r - 2.0 * ic), abs(d + u - 2.0 * ic)) / ic;
    return lap > 0.012 && lap < 0.5;
}

fn srgb_to_linear(c: vec3<f32>) -> vec3<f32> {
    let lo = c / 12.92;
    let hi = pow((c + vec3<f32>(0.055)) / 1.055, vec3<f32>(2.4));
    return select(hi, lo, c <= vec3<f32>(0.04045));
}

@fragment
fn fragment(mesh: VertexOutput) -> @location(0) vec4<f32> {
    let scale = p.low.z;
    let cell = floor(mesh.position.xy / scale);
    var col = texel(cell).rgb;

    let edge = p.look.y > 0.5 && edge_at(cell);
    let crease = !edge && p.extra.x > 0.5 && crease_at(cell);
    if (crease) { col *= 0.45; }

    col = pow(aces(col * p.look.z), vec3<f32>(1.0 / 2.2));
    let l0 = dot(col, vec3<f32>(0.299, 0.587, 0.114));
    col = clamp(mix(vec3<f32>(l0), col, p.look.w), vec3<f32>(0.0), vec3<f32>(1.0));
    col += (bayer4(cell) - 0.5) * p.look.x;

    let lum = vec3<f32>(0.299, 0.587, 0.114);
    var best = p.palette[0].rgb;
    var best_d = 1e9;
    for (var i = 0; i < 16; i++) {
        let c = p.palette[i].rgb;
        let d = col - c;
        let dl = dot(col, lum) - dot(c, lum);
        let dist = dot(d, d) + dl * dl * 1.5;
        if (dist < best_d) { best_d = dist; best = c; }
    }
    // Full HD: só puxa a cor para a paleta (a fase mantém o tom, a textura os detalhes).
    if (p.extra.z > 0.5) { best = mix(col, best, 0.45); }
    if (edge) { best = p.palette[0].rgb; }

    // Mira: cruz de 1 pixel de arte com um vão no meio.
    if (p.extra.y > 0.5) {
        let center = floor(p.low.xy * 0.5);
        let d = cell - center;
        let ax = abs(d.x);
        let ay = abs(d.y);
        if ((ay < 0.5 && ax >= 2.0 && ax <= 4.0) || (ax < 0.5 && ay >= 2.0 && ay <= 4.0)) {
            best = p.crosshair.rgb;
        }
    }
    return vec4<f32>(srgb_to_linear(best), 1.0);
}
