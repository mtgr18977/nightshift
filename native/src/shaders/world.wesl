// Material do cenário (equivale ao MeshToonMaterial + MeshBasicMaterial da versão web).
// Saída: rgb = cor linear; a = profundidade linear / far (o passe final usa para o contorno).
import bevy_pbr::render::forward_io::VertexOutput;
import bevy_pbr::render::view_transformations::position_world_to_view;
import bevy_pbr::render::mesh_view_bindings::view;

struct WorldParams {
    color: vec4<f32>,
    emissive: vec4<f32>,
    // x: iluminado (toon) 1 / sem luz 0, y: neblina 1/0, z: planeta 1/0,
    // w: 1 = o "alto" do hemisfério vem de extra.xyz (arma na mão)
    flags: vec4<f32>,
    // xyz: centro do planeta, ou direção do hemisfério (flags.w)
    extra: vec4<f32>,
    hemi_sky: vec4<f32>,
    hemi_ground: vec4<f32>,
    ambient: vec4<f32>,
    key_dir: vec4<f32>,
    key_color: vec4<f32>,
    // xyz: posição, w: alcance
    point_pos: array<vec4<f32>, 8>,
    // rgb: cor * intensidade, w: decaimento
    point_color: array<vec4<f32>, 8>,
    // rgb: cor da neblina
    fog_color: vec4<f32>,
    // x: perto, y: longe, z: faixas, w: far da câmera
    fog: vec4<f32>,
    // x: quantas luzes pontuais, y: quantas são fixas (o resto é clarão/explosão)
    counts: vec4<f32>,
    // Lanterna: posição + alcance, direção + cos do cone, cor + cos do miolo (decaimento em counts.z).
    spot_pos: vec4<f32>,
    spot_dir: vec4<f32>,
    spot_color: vec4<f32>,
}

@group(constants::MATERIAL_BIND_GROUP) @binding(0) var<uniform> p: WorldParams;
@group(constants::MATERIAL_BIND_GROUP) @binding(1) var map_texture: texture_2d<f32>;
@group(constants::MATERIAL_BIND_GROUP) @binding(2) var map_sampler: sampler;

const RECIPROCAL_PI: f32 = 0.3183098861837907;

// Mapa de 3 tons do toon (90, 170, 255), lido sem suavização.
fn toon_step(dot_nl: f32) -> f32 {
    let c = dot_nl * 0.5 + 0.5;
    if (c < 1.0 / 3.0) { return 90.0 / 255.0; }
    if (c < 2.0 / 3.0) { return 170.0 / 255.0; }
    return 1.0;
}

fn planet_color(local: vec3<f32>, n: vec3<f32>, v: vec3<f32>) -> vec3<f32> {
    let base = vec3<f32>(0.2581, 0.0742, 1.0);   // violeta (linear)
    let rim = vec3<f32>(1.0, 0.2747, 0.6375);    // rosa (linear)
    let bands = floor((0.5 + 0.5 * sin(local.y * 0.35 + sin(local.x * 0.08) * 2.0)) * 3.0) / 2.0;
    var col = mix(base * 0.6, base * 1.3, bands);
    let light_dir = normalize(vec3<f32>(0.6, 0.5, 0.6));
    let lit = clamp(dot(n, light_dir), 0.0, 1.0);
    col *= 0.2 + 0.8 * floor(lit * 3.0 + 0.5) / 3.0;
    let fres = step(0.72, 1.0 - max(dot(n, v), 0.0));
    return mix(col, rim, fres * 0.85);
}

@fragment
fn fragment(mesh: VertexOutput) -> @location(0) vec4<f32> {
    let world = mesh.world_position.xyz;
    let view_pos = position_world_to_view(world);
    let depth = -view_pos.z;
    let n = normalize(mesh.world_normal);
    let far = p.fog.w;

    if (p.flags.z > 0.5) {
        let view_dir_world = normalize(view.world_position - world);
        let col = planet_color(world - p.extra.xyz, n, view_dir_world);
        return vec4<f32>(col, clamp(depth / far, 0.0, 1.0));
    }

    var albedo = p.color.rgb;
    @if(VERTEX_UVS_A)
    {
        albedo *= textureSample(map_texture, map_sampler, mesh.uv).rgb;
    }

    var col = albedo;
    if (p.flags.x > 0.5) {
        // Luz indireta: hemisfério + ambiente.
        var up = vec3<f32>(0.0, 1.0, 0.0);
        if (p.flags.w > 0.5) { up = normalize(p.extra.xyz); }
        let hemi = mix(p.hemi_ground.rgb, p.hemi_sky.rgb, dot(n, up) * 0.5 + 0.5);
        var irradiance = (hemi + p.ambient.rgb) * albedo * RECIPROCAL_PI;
        // Luz direcional principal.
        irradiance += toon_step(dot(n, p.key_dir.xyz)) * p.key_color.rgb * albedo * RECIPROCAL_PI;
        // Luzes pontuais, com a mesma atenuação do three.js.
        let count = i32(p.counts.x);
        for (var i = 0; i < 8; i++) {
            if (i >= count) { break; }
            let to_light = p.point_pos[i].xyz - world;
            let d = length(to_light);
            let cutoff = p.point_pos[i].w;
            let decay = p.point_color[i].w;
            var falloff = 1.0 / max(pow(d, decay), 0.01);
            if (cutoff > 0.0) {
                let r = clamp(1.0 - pow(d / cutoff, 4.0), 0.0, 1.0);
                falloff *= r * r;
            }
            let l = to_light / max(d, 1e-4);
            irradiance += toon_step(dot(n, l)) * p.point_color[i].rgb * falloff * albedo * RECIPROCAL_PI;
        }
        // Lanterna (SpotLight do three.js).
        if (dot(p.spot_color.rgb, vec3<f32>(1.0)) > 0.0) {
            let to_light = p.spot_pos.xyz - world;
            let d = length(to_light);
            let l = to_light / max(d, 1e-4);
            let angle_cos = dot(-l, p.spot_dir.xyz);
            let spot = smoothstep(p.spot_dir.w, p.spot_color.w, angle_cos);
            var falloff = 1.0 / max(pow(d, p.counts.z), 0.01);
            let r = clamp(1.0 - pow(d / p.spot_pos.w, 4.0), 0.0, 1.0);
            falloff *= r * r;
            irradiance += toon_step(dot(n, l)) * p.spot_color.rgb * falloff * spot * albedo * RECIPROCAL_PI;
        }
        col = irradiance + p.emissive.rgb;
    }

    if (p.flags.y > 0.5) {
        var fog_factor = smoothstep(p.fog.x, p.fog.y, depth);
        let steps = p.fog.z;
        if (steps > 0.0) {
            let fc = floor(mesh.position.xy);
            let chk = ((fc.x + fc.y) % 2.0) * 0.5 + 0.25;
            fog_factor = clamp(floor(fog_factor * steps + chk) / steps, 0.0, 1.0);
        }
        col = mix(col, p.fog_color.rgb, fog_factor);
    }
    return vec4<f32>(col, clamp(depth / far, 0.0, 1.0));
}
