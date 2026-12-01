// Brilho aditivo (traçantes, clarões, anéis): soma cor e não mexe no alfa,
// que guarda a profundidade para o contorno do passe final.
import bevy_pbr::render::forward_io::VertexOutput;

struct EffectParams {
    // rgb: cor linear, a: opacidade
    color: vec4<f32>,
}

@group(constants::MATERIAL_BIND_GROUP) @binding(0) var<uniform> e: EffectParams;

@fragment
fn fragment(mesh: VertexOutput) -> @location(0) vec4<f32> {
    return vec4<f32>(e.color.rgb * e.color.a, 0.0);
}
