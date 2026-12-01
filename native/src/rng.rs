//! Gerador com semente (mulberry32), idêntico a `src/game/world/random.ts`:
//! a mesma semente gera a mesma arena nas duas versões.

pub struct Rng(u32);

impl Rng {
    pub fn new(seed: u32) -> Self {
        Rng(seed)
    }

    /// Número em [0, 1).
    pub fn next(&mut self) -> f32 {
        self.next_f64() as f32
    }

    pub fn next_f64(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }

    pub fn range(&mut self, min: f32, max: f32) -> f32 {
        (min as f64 + self.next_f64() * (max as f64 - min as f64)) as f32
    }
}
