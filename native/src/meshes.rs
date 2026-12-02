//! Geometrias simples feitas à mão, com UV controlada (como o BoxGeometry do three.js).

use bevy::asset::RenderAssetUsages;
use bevy::mesh::{Indices, Mesh, PrimitiveTopology};
use bevy::prelude::*;

struct Builder {
    pos: Vec<[f32; 3]>,
    nor: Vec<[f32; 3]>,
    uv: Vec<[f32; 2]>,
    idx: Vec<u32>,
}

impl Builder {
    fn new() -> Self {
        Self { pos: vec![], nor: vec![], uv: vec![], idx: vec![] }
    }

    /// Quadrilátero: `o` canto inferior esquerdo, `u` e `v` lados, `n` normal.
    /// `uv_scale` multiplica a UV (repetição da textura nesta face).
    fn quad(&mut self, o: Vec3, u: Vec3, v: Vec3, n: Vec3, uv_scale: Vec2) {
        let base = self.pos.len() as u32;
        let corners = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)];
        for (a, b) in corners {
            let p = o + u * a + v * b;
            self.pos.push(p.to_array());
            self.nor.push(n.to_array());
            // v da textura cresce para baixo na imagem: topo da face = linha de cima.
            self.uv.push([a * uv_scale.x, 1.0 - b * uv_scale.y]);
        }
        // Sentido anti-horário visto de fora (face da frente no wgpu/Bevy).
        if u.cross(v).dot(n) >= 0.0 {
            self.idx.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        } else {
            self.idx.extend_from_slice(&[base, base + 2, base + 1, base, base + 3, base + 2]);
        }
    }

    fn build(self) -> Mesh {
        Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD)
            .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, self.pos)
            .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, self.nor)
            .with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, self.uv)
            .with_inserted_indices(Indices::U32(self.idx))
    }
}

/// Repetição da textura por face, na ordem do three.js: +x, -x, +y, -y, +z, -z.
pub type FaceUv = [Vec2; 6];

pub const UV_ONE: FaceUv = [Vec2::ONE; 6];

/// Igual ao `worldScaleUV` da Arena: ~1 painel a cada `unit` metros.
pub fn world_scale_uv(w: f32, h: f32, d: f32, unit: f32) -> FaceUv {
    [
        Vec2::new(d / unit, h / unit),
        Vec2::new(d / unit, h / unit),
        Vec2::new(w / unit, d / unit),
        Vec2::new(w / unit, d / unit),
        Vec2::new(w / unit, h / unit),
        Vec2::new(w / unit, h / unit),
    ]
}

/// Caixa centrada na origem.
pub fn cuboid(w: f32, h: f32, d: f32, uv: FaceUv) -> Mesh {
    let (x, y, z) = (w / 2.0, h / 2.0, d / 2.0);
    let mut b = Builder::new();
    // +x
    b.quad(Vec3::new(x, -y, z), Vec3::new(0.0, 0.0, -d), Vec3::new(0.0, h, 0.0), Vec3::X, uv[0]);
    // -x
    b.quad(Vec3::new(-x, -y, -z), Vec3::new(0.0, 0.0, d), Vec3::new(0.0, h, 0.0), Vec3::NEG_X, uv[1]);
    // +y
    b.quad(Vec3::new(-x, y, z), Vec3::new(w, 0.0, 0.0), Vec3::new(0.0, 0.0, -d), Vec3::Y, uv[2]);
    // -y
    b.quad(Vec3::new(-x, -y, -z), Vec3::new(w, 0.0, 0.0), Vec3::new(0.0, 0.0, d), Vec3::NEG_Y, uv[3]);
    // +z
    b.quad(Vec3::new(-x, -y, z), Vec3::new(w, 0.0, 0.0), Vec3::new(0.0, h, 0.0), Vec3::Z, uv[4]);
    // -z
    b.quad(Vec3::new(x, -y, -z), Vec3::new(-w, 0.0, 0.0), Vec3::new(0.0, h, 0.0), Vec3::NEG_Z, uv[5]);
    b.build()
}

/// Plano horizontal (piso) centrado na origem, virado para cima.
pub fn floor_plane(w: f32, d: f32, repeat: Vec2) -> Mesh {
    let mut b = Builder::new();
    b.quad(Vec3::new(-w / 2.0, 0.0, d / 2.0), Vec3::new(w, 0.0, 0.0), Vec3::new(0.0, 0.0, -d), Vec3::Y, repeat);
    b.build()
}

/// Cilindro (ou tronco de cone) com poucos lados, centrado na origem, eixo Y.
pub fn cylinder(r_top: f32, r_bottom: f32, h: f32, segments: u32) -> Mesh {
    let mut pos = vec![];
    let mut nor = vec![];
    let mut uv = vec![];
    let mut idx: Vec<u32> = vec![];
    let hy = h / 2.0;
    let slope = (r_bottom - r_top) / h;
    for i in 0..segments {
        let a0 = i as f32 / segments as f32 * std::f32::consts::TAU;
        let a1 = (i + 1) as f32 / segments as f32 * std::f32::consts::TAU;
        let base = pos.len() as u32;
        for (a, r, y) in [(a0, r_bottom, -hy), (a1, r_bottom, -hy), (a1, r_top, hy), (a0, r_top, hy)] {
            pos.push([a.sin() * r, y, a.cos() * r]);
        }
        let am = (a0 + a1) / 2.0;
        let n = Vec3::new(am.sin(), slope, am.cos()).normalize();
        for k in 0..4 {
            nor.push(n.to_array());
            uv.push([if k == 1 || k == 2 { 1.0 } else { 0.0 }, if k >= 2 { 0.0 } else { 1.0 }]);
        }
        idx.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        // tampas
        for (y, r, up) in [(hy, r_top, true), (-hy, r_bottom, false)] {
            let c = pos.len() as u32;
            pos.push([0.0, y, 0.0]);
            pos.push([a0.sin() * r, y, a0.cos() * r]);
            pos.push([a1.sin() * r, y, a1.cos() * r]);
            let nn = if up { [0.0, 1.0, 0.0] } else { [0.0, -1.0, 0.0] };
            for _ in 0..3 {
                nor.push(nn);
                uv.push([0.5, 0.5]);
            }
            if up {
                idx.extend_from_slice(&[c, c + 1, c + 2]);
            } else {
                idx.extend_from_slice(&[c, c + 2, c + 1]);
            }
        }
    }
    Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD)
        .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, pos)
        .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, nor)
        .with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, uv)
        .with_inserted_indices(Indices::U32(idx))
}

/// Esfera UV simples (planeta ao fundo).
pub fn sphere(r: f32, seg_w: u32, seg_h: u32) -> Mesh {
    let mut pos = vec![];
    let mut nor = vec![];
    let mut uv = vec![];
    let mut idx: Vec<u32> = vec![];
    for y in 0..=seg_h {
        let v = y as f32 / seg_h as f32;
        let theta = v * std::f32::consts::PI;
        for x in 0..=seg_w {
            let u = x as f32 / seg_w as f32;
            let phi = u * std::f32::consts::TAU;
            let n = Vec3::new(-phi.cos() * theta.sin(), theta.cos(), phi.sin() * theta.sin());
            pos.push((n * r).to_array());
            nor.push(n.to_array());
            uv.push([u, v]);
        }
    }
    let row = seg_w + 1;
    for y in 0..seg_h {
        for x in 0..seg_w {
            let a = y * row + x;
            let b = a + row;
            idx.extend_from_slice(&[a, b, a + 1, b, b + 1, a + 1]);
        }
    }
    Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD)
        .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, pos)
        .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, nor)
        .with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, uv)
        .with_inserted_indices(Indices::U32(idx))
}

fn raw(pos: Vec<[f32; 3]>, nor: Vec<[f32; 3]>, uv: Vec<[f32; 2]>, idx: Vec<u32>) -> Mesh {
    Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD)
        .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, pos)
        .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, nor)
        .with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, uv)
        .with_inserted_indices(Indices::U32(idx))
}

/// Octaedro (OctahedronGeometry(r, 0)): 8 faces chapadas.
pub fn octahedron(r: f32) -> Mesh {
    let v = [Vec3::X, Vec3::NEG_X, Vec3::Y, Vec3::NEG_Y, Vec3::Z, Vec3::NEG_Z];
    let faces = [(0, 2, 4), (0, 4, 3), (0, 3, 5), (0, 5, 2), (1, 2, 5), (1, 5, 3), (1, 3, 4), (1, 4, 2)];
    let (mut pos, mut nor, mut uv, mut idx) = (vec![], vec![], vec![], vec![]);
    for (a, b, c) in faces {
        let (pa, pb, pc) = (v[a] * r, v[b] * r, v[c] * r);
        let mut n = (pb - pa).cross(pc - pa).normalize();
        let (pb, pc) = if n.dot(pa + pb + pc) < 0.0 {
            n = -n;
            (pc, pb)
        } else {
            (pb, pc)
        };
        let base = pos.len() as u32;
        for p in [pa, pb, pc] {
            pos.push(p.to_array());
            nor.push(n.to_array());
        }
        uv.extend_from_slice(&[[0.0, 1.0], [1.0, 1.0], [0.5, 0.0]]);
        idx.extend_from_slice(&[base, base + 1, base + 2]);
    }
    raw(pos, nor, uv, idx)
}

/// Toro no plano XY, em volta do eixo Z (como o TorusGeometry do three.js).
pub fn torus(radius: f32, tube: f32, radial: u32, tubular: u32) -> Mesh {
    let (mut pos, mut nor, mut uv, mut idx) = (vec![], vec![], vec![], vec![]);
    for j in 0..=radial {
        for i in 0..=tubular {
            let u = i as f32 / tubular as f32 * std::f32::consts::TAU;
            let v = j as f32 / radial as f32 * std::f32::consts::TAU;
            let p = Vec3::new((radius + tube * v.cos()) * u.cos(), (radius + tube * v.cos()) * u.sin(), tube * v.sin());
            let c = Vec3::new(radius * u.cos(), radius * u.sin(), 0.0);
            pos.push(p.to_array());
            nor.push((p - c).normalize().to_array());
            uv.push([i as f32 / tubular as f32, j as f32 / radial as f32]);
        }
    }
    let row = tubular + 1;
    for j in 1..=radial {
        for i in 1..=tubular {
            let a = row * j + i - 1;
            let b = row * (j - 1) + i - 1;
            let c = row * (j - 1) + i;
            let d = row * j + i;
            idx.extend_from_slice(&[a, b, d, b, c, d]);
        }
    }
    raw(pos, nor, uv, idx)
}

/// Disco no plano XY virado para +Z (CircleGeometry).
pub fn circle(r: f32, segments: u32) -> Mesh {
    let (mut pos, mut nor, mut uv, mut idx) = (vec![[0.0, 0.0, 0.0]], vec![[0.0, 0.0, 1.0]], vec![[0.5, 0.5]], vec![]);
    for i in 0..=segments {
        let a = i as f32 / segments as f32 * std::f32::consts::TAU;
        pos.push([a.cos() * r, a.sin() * r, 0.0]);
        nor.push([0.0, 0.0, 1.0]);
        uv.push([0.5 + a.cos() * 0.5, 0.5 - a.sin() * 0.5]);
    }
    for i in 1..=segments {
        idx.extend_from_slice(&[0, i, i + 1]);
    }
    raw(pos, nor, uv, idx)
}

/// Caixa com UV 0..1 em cada face (BoxGeometry).
pub fn boxy(w: f32, h: f32, d: f32) -> Mesh {
    cuboid(w, h, d, UV_ONE)
}

/// Poliedro projetado na esfera (PolyhedronGeometry do three.js): cada face é
/// dividida em `detail + 1` partes por lado. Com detail 0 as faces são chapadas;
/// com mais detalhe as normais apontam para fora do centro, como no three.js.
fn polyhedron(verts: &[Vec3], faces: &[[usize; 3]], r: f32, detail: u32) -> Mesh {
    let (mut pos, mut nor, mut uv, mut idx) = (vec![], vec![], vec![], vec![]);
    let n = detail + 1;
    for f in faces {
        let (a, b, c) = (verts[f[0]], verts[f[1]], verts[f[2]]);
        // Grade triangular da face, linha a linha (mesma ordem do three.js).
        let mut grid: Vec<Vec<Vec3>> = vec![];
        for i in 0..=n {
            let aj = a.lerp(c, i as f32 / n as f32);
            let bj = b.lerp(c, i as f32 / n as f32);
            let rows = n - i;
            let mut row = vec![];
            for j in 0..=rows {
                row.push(if j == 0 && i == n { aj } else { aj.lerp(bj, j as f32 / rows.max(1) as f32) });
            }
            grid.push(row);
        }
        let mut tri = |p: [Vec3; 3]| {
            let p = p.map(|v| v.normalize() * r);
            let flat = (p[1] - p[0]).cross(p[2] - p[0]).normalize_or_zero();
            let outward = flat.dot(p[0] + p[1] + p[2]) >= 0.0;
            let order = if outward { [0, 1, 2] } else { [0, 2, 1] };
            let base = pos.len() as u32;
            for k in order {
                pos.push(p[k].to_array());
                let nn = if detail == 0 { if outward { flat } else { -flat } } else { p[k].normalize() };
                nor.push(nn.to_array());
            }
            uv.extend_from_slice(&[[0.0, 1.0], [1.0, 1.0], [0.5, 0.0]]);
            idx.extend_from_slice(&[base, base + 1, base + 2]);
        };
        for i in 0..n as usize {
            let cols = 2 * (n as usize - i) - 1;
            for j in 0..cols {
                let k = j / 2;
                if j % 2 == 0 {
                    tri([grid[i][k + 1], grid[i + 1][k], grid[i][k]]);
                } else {
                    tri([grid[i][k + 1], grid[i + 1][k + 1], grid[i + 1][k]]);
                }
            }
        }
    }
    raw(pos, nor, uv, idx)
}

/// IcosahedronGeometry(r, detail).
pub fn icosahedron(r: f32, detail: u32) -> Mesh {
    let t = (1.0 + 5f32.sqrt()) / 2.0;
    let v = [
        Vec3::new(-1.0, t, 0.0), Vec3::new(1.0, t, 0.0), Vec3::new(-1.0, -t, 0.0), Vec3::new(1.0, -t, 0.0),
        Vec3::new(0.0, -1.0, t), Vec3::new(0.0, 1.0, t), Vec3::new(0.0, -1.0, -t), Vec3::new(0.0, 1.0, -t),
        Vec3::new(t, 0.0, -1.0), Vec3::new(t, 0.0, 1.0), Vec3::new(-t, 0.0, -1.0), Vec3::new(-t, 0.0, 1.0),
    ];
    let f = [
        [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
        [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ];
    polyhedron(&v, &f, r, detail)
}

/// TetrahedronGeometry(r, 0).
pub fn tetrahedron(r: f32) -> Mesh {
    let v = [Vec3::new(1.0, 1.0, 1.0), Vec3::new(-1.0, -1.0, 1.0), Vec3::new(-1.0, 1.0, -1.0), Vec3::new(1.0, -1.0, -1.0)];
    let f = [[2, 1, 0], [0, 3, 2], [1, 3, 0], [2, 3, 1]];
    polyhedron(&v, &f, r, 0)
}

/// Cone (ConeGeometry): ponta em +Y, base em -Y.
pub fn cone(r: f32, h: f32, segments: u32) -> Mesh {
    cylinder(0.0, r, h, segments)
}

/// Anel chapado (RingGeometry) no plano XY, virado para +Z.
pub fn ring(inner: f32, outer: f32, segments: u32) -> Mesh {
    let (mut pos, mut nor, mut uv, mut idx) = (vec![], vec![], vec![], vec![]);
    for i in 0..=segments {
        let a = i as f32 / segments as f32 * std::f32::consts::TAU;
        for r in [inner, outer] {
            pos.push([a.cos() * r, a.sin() * r, 0.0]);
            nor.push([0.0, 0.0, 1.0]);
            uv.push([0.5 + a.cos() * r / outer * 0.5, 0.5 - a.sin() * r / outer * 0.5]);
        }
    }
    for i in 0..segments {
        let a = i * 2;
        idx.extend_from_slice(&[a, a + 1, a + 3, a, a + 3, a + 2]);
    }
    raw(pos, nor, uv, idx)
}
