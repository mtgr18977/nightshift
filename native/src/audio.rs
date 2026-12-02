//! Som e música gerados na hora (porta de `audio/Sound.ts` e `audio/Music.ts`).
//!
//! Nenhum arquivo de áudio: um sintetizador roda na linha de áudio e toca as
//! mesmas "receitas" da web (osciladores quadrada/serra/triângulo/seno e ruído
//! filtrado, com envelopes exponenciais) e a música de cada fase, composta a
//! partir de uma semente fixa. O jogo só manda pedidos (`play`, `music`) por
//! uma fila; a síntese acontece em `SynthSource`.

use std::f32::consts::{PI, TAU};
use std::num::NonZero;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use bevy::audio::{AddAudioSource, ChannelCount, Decodable, Sample, SampleRate, Source};
use bevy::prelude::*;

const RATE: u32 = 44100;
const SR: f32 = RATE as f32;

// ---------------------------------------------------------------------------
// Pedidos do jogo

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sfx {
    Rifle,
    Scatter,
    ArcRelease,
    ArcReady,
    MortarLaunch,
    Explosion,
    EnemyDeath,
    EnemyShot,
    Reflect,
    Spawn,
    ReloadStart,
    ReloadEnd,
    Switch,
    Hit,
    Kill,
    Hurt,
    Step,
    Jump,
    Land,
    Heal,
    WaveStart,
    WaveClear,
    Tick,
    Objective,
    Victory,
    Defeat,
    Ui,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Intensity {
    Calma,
    Combate,
    Final,
}

/// O que a música deve estar fazendo.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct MusicState {
    /// Fase (0..5) ou nenhuma (silêncio).
    pub theme: Option<usize>,
    pub intensity: Intensity,
    /// Pausa: abaixa sem parar.
    pub ducked: bool,
}

/// Som de fundo de algumas arenas (em laço enquanto a partida roda).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Ambience {
    /// Refeitório: geladeira zumbindo, com o motor indo e voltando.
    Hum,
    /// Dormitórios: ventilação, um sopro que cresce e diminui.
    Vent,
    /// Mercado Noturno: lanternas estalando por cima de um zumbido de neon.
    Crackle,
}

enum Cmd {
    Play { name: Sfx, gain: f32, pan: f32, size: f32, seed: u32 },
    Music(MusicState),
    Ambience(Option<Ambience>, bool),
    Volumes { master: f32, sfx: f32, music: f32 },
}

/// Lado do jogo: fila de pedidos, quem ouve e o intervalo mínimo por som.
struct Front {
    queue: Arc<Mutex<Vec<Cmd>>>,
    listener: Transform,
    last: Vec<(Sfx, Instant)>,
    seed: u32,
    music: Option<MusicState>,
    ambience: Option<(Option<Ambience>, bool)>,
}

fn front() -> &'static Mutex<Front> {
    static F: OnceLock<Mutex<Front>> = OnceLock::new();
    F.get_or_init(|| Mutex::new(Front { queue: Arc::new(Mutex::new(vec![])), listener: Transform::IDENTITY, last: vec![], seed: 0x9e3779b9, music: None, ambience: None }))
}

fn push(cmd: Cmd) {
    let q = front().lock().unwrap().queue.clone();
    if let Ok(mut q) = q.lock() {
        // Se a linha de áudio não estiver rodando, não deixa a fila crescer sem fim.
        if q.len() < 256 {
            q.push(cmd);
        }
    }
}

/// Intervalo mínimo (s) entre duas vezes do mesmo som.
fn min_gap(name: Sfx) -> f32 {
    match name {
        Sfx::EnemyDeath => 0.04,
        Sfx::EnemyShot | Sfx::Reflect | Sfx::Explosion => 0.05,
        Sfx::Hit => 0.03,
        Sfx::Step => 0.12,
        Sfx::Spawn | Sfx::Hurt => 0.08,
        _ => 0.0,
    }
}

/// Distância (m) em que um som posicionado cai para metade do volume.
const HALF_DISTANCE: f32 = 10.0;

/// Toca um som sem posição.
pub fn play(name: Sfx) {
    play_with(name, None, 1.0, 1.0);
}

/// Toca um som no mundo: cai com a distância e vai para o lado certo.
pub fn play_at(name: Sfx, at: Vec3) {
    play_with(name, Some(at), 1.0, 1.0);
}

pub fn play_with(name: Sfx, at: Option<Vec3>, gain: f32, size: f32) {
    let mut f = front().lock().unwrap();
    let mut gain = gain;
    let mut pan = 0.0;
    if let Some(at) = at {
        let p = f.listener.compute_affine().inverse().transform_point3(at);
        let dist = p.length();
        gain *= 1.0 / (1.0 + (dist / HALF_DISTANCE).powi(2));
        pan = if dist > 0.5 { (p.x / dist).clamp(-1.0, 1.0) * 0.85 } else { 0.0 };
        if gain < 0.02 {
            return;
        }
    }
    let now = Instant::now();
    let gap = min_gap(name);
    if gap > 0.0 {
        if let Some((_, t)) = f.last.iter().find(|(n, _)| *n == name)
            && now.duration_since(*t).as_secs_f32() < gap
        {
            return;
        }
        f.last.retain(|(n, _)| *n != name);
        f.last.push((name, now));
    }
    f.seed = f.seed.wrapping_mul(1664525).wrapping_add(1013904223);
    let seed = f.seed;
    drop(f);
    push(Cmd::Play { name, gain, pan, size, seed });
}

/// Pede um estado de música (só manda se mudou).
pub fn music(state: MusicState) {
    let mut f = front().lock().unwrap();
    if f.music == Some(state) {
        return;
    }
    f.music = Some(state);
    drop(f);
    push(Cmd::Music(state));
}

/// Pede o som de fundo (None: silêncio); `ducked` abaixa na pausa. Só manda se mudou.
pub fn ambience(kind: Option<Ambience>, ducked: bool) {
    let mut f = front().lock().unwrap();
    if f.ambience == Some((kind, ducked)) {
        return;
    }
    f.ambience = Some((kind, ducked));
    drop(f);
    push(Cmd::Ambience(kind, ducked));
}

/// Volumes de 0 a 1 (curva quadrática aplicada aqui, como na web).
pub fn set_volumes(master: f32, sfx: f32, music: f32) {
    push(Cmd::Volumes { master: master * master, sfx: sfx * sfx, music: music * music });
}

// ---------------------------------------------------------------------------
// Ligação com o Bevy

#[derive(Asset, TypePath)]
pub struct SynthAsset {
    queue: Arc<Mutex<Vec<Cmd>>>,
}

impl Decodable for SynthAsset {
    type Decoder = SynthSource;
    fn decoder(&self) -> SynthSource {
        SynthSource { engine: Engine::new(self.queue.clone()), frame: [0.0; 2], ch: 2 }
    }
}

pub fn plugin(app: &mut App) {
    app.add_audio_source::<SynthAsset>().add_systems(Startup, start_audio);
}

fn start_audio(mut commands: Commands, mut assets: ResMut<Assets<SynthAsset>>) {
    let queue = front().lock().unwrap().queue.clone();
    let h = assets.add(SynthAsset { queue });
    commands.spawn(AudioPlayer::<SynthAsset>(h));
}

/// Quem ouve: a câmera do jogador.
pub fn update_listener(q: Single<&GlobalTransform, With<crate::player::Player>>) {
    front().lock().unwrap().listener = q.compute_transform();
}

// ---------------------------------------------------------------------------
// Síntese

#[derive(Clone, Copy, PartialEq)]
enum Wave {
    Square,
    Saw,
    Triangle,
    Sine,
}

#[derive(Clone, Copy, PartialEq)]
enum Filt {
    Low,
    High,
    Band,
}

/// Envelope da web: 0,0001 → `gain` em `attack` → 0,0001 no fim (rampas exponenciais).
#[derive(Clone, Copy)]
struct Env {
    gain: f32,
    attack: f32,
    dur: f32,
}

impl Env {
    fn at(&self, t: f32) -> f32 {
        const FLOOR: f32 = 0.0001;
        let g = self.gain.max(0.0002);
        if t < 0.0 || t > self.dur {
            0.0
        } else if t < self.attack {
            FLOOR * (g / FLOOR).powf(t / self.attack)
        } else {
            let d = (self.dur - self.attack).max(1e-4);
            g * (FLOOR / g).powf((t - self.attack) / d)
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    x1: f32,
    x2: f32,
    y1: f32,
    y2: f32,
}

impl Biquad {
    /// Coeficientes do Web Audio (Q em dB nos filtros passa-baixa e passa-alta).
    fn set(&mut self, kind: Filt, freq: f32, q: f32) {
        let f = freq.clamp(10.0, SR * 0.49);
        let w0 = TAU * f / SR;
        let (s, c) = w0.sin_cos();
        let (b0, b1, b2, a0, a1, a2);
        match kind {
            Filt::Low | Filt::High => {
                let alpha = s / (2.0 * 10f32.powf(q / 20.0));
                a0 = 1.0 + alpha;
                a1 = -2.0 * c;
                a2 = 1.0 - alpha;
                if kind == Filt::Low {
                    b0 = (1.0 - c) / 2.0;
                    b1 = 1.0 - c;
                    b2 = (1.0 - c) / 2.0;
                } else {
                    b0 = (1.0 + c) / 2.0;
                    b1 = -(1.0 + c);
                    b2 = (1.0 + c) / 2.0;
                }
            }
            Filt::Band => {
                let alpha = s / (2.0 * q.max(1e-4));
                a0 = 1.0 + alpha;
                a1 = -2.0 * c;
                a2 = 1.0 - alpha;
                b0 = alpha;
                b1 = 0.0;
                b2 = -alpha;
            }
        }
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = a1 / a0;
        self.a2 = a2 / a0;
    }

    fn run(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.b1 * self.x1 + self.b2 * self.x2 - self.a1 * self.y1 - self.a2 * self.y2;
        self.x2 = self.x1;
        self.x1 = x;
        self.y2 = self.y1;
        self.y1 = y;
        y
    }
}

/// Correção de serrilhado nas bordas das ondas quadrada e dente de serra.
fn poly_blep(t: f32, dt: f32) -> f32 {
    if t < dt {
        let t = t / dt;
        t + t - t * t - 1.0
    } else if t > 1.0 - dt {
        let t = (t - 1.0) / dt;
        t * t + t + t + 1.0
    } else {
        0.0
    }
}

fn osc(w: Wave, phase: f32, dt: f32) -> f32 {
    match w {
        Wave::Sine => (phase * TAU).sin(),
        Wave::Triangle => 1.0 - 4.0 * (phase - 0.5).abs(),
        Wave::Saw => 2.0 * phase - 1.0 - poly_blep(phase, dt),
        Wave::Square => {
            let mut v = if phase < 0.5 { 1.0 } else { -1.0 };
            v += poly_blep(phase, dt);
            v -= poly_blep((phase + 0.5) % 1.0, dt);
            v
        }
    }
}

enum Gen {
    Tone { wave: Wave, f0: f32, f1: f32, phase: f32, vibrato: bool },
    Noise { filt: Filt, f0: f32, f1: f32, q: f32, bq: Biquad, rng: u32 },
    /// Bumbo: seno de 150 a 45 Hz.
    Kick { phase: f32 },
}

/// Um nó tocando: gerador, envelope, início (s, relativo ao agora) e saída.
struct Node {
    src: Gen,
    env: Env,
    t: f32,
    gain: f32,
    pan_l: f32,
    pan_r: f32,
    /// Canal da música (ou None para efeitos).
    channel: Option<usize>,
    /// Envelope simples (decaimento exponencial) em vez do da web: bumbo e percussão.
    hit: bool,
}

impl Node {
    fn sample(&mut self, dt: f32) -> f32 {
        let t = self.t;
        self.t += dt;
        if t < 0.0 {
            return 0.0;
        }
        let dur = self.env.dur;
        let k = (t / dur).min(1.0);
        let e = if self.hit {
            if t > dur {
                0.0
            } else {
                self.env.gain * (0.0001f32 / self.env.gain).powf(k)
            }
        } else {
            self.env.at(t)
        };
        let v = match &mut self.src {
            Gen::Tone { wave, f0, f1, phase, vibrato } => {
                let mut f = if f1 == f0 { *f0 } else { *f0 * (f1.max(1.0) / *f0).powf(k) };
                if *vibrato && t > 0.08 {
                    f += (TAU * 6.0 * (t - 0.08)).sin() * f * 0.012;
                }
                let inc = f / SR;
                let s = osc(*wave, *phase, inc);
                *phase = (*phase + inc).fract();
                s
            }
            Gen::Noise { filt, f0, f1, q, bq, rng } => {
                // Coeficientes refeitos a cada 16 amostras (a frequência anda devagar).
                if ((t * SR) as u32).is_multiple_of(16) || bq.b0 == 0.0 {
                    let f = if f1 == f0 { *f0 } else { *f0 * (f1.max(20.0) / *f0).powf(k) };
                    bq.set(*filt, f, *q);
                }
                *rng ^= *rng << 13;
                *rng ^= *rng >> 17;
                *rng ^= *rng << 5;
                let n = (*rng as f32 / u32::MAX as f32) * 2.0 - 1.0;
                bq.run(n)
            }
            Gen::Kick { phase } => {
                let f = 150.0 * (45.0f32 / 150.0).powf((t / 0.15).min(1.0));
                *phase = (*phase + f / SR).fract();
                (*phase * TAU).sin()
            }
        };
        v * e
    }

    fn done(&self) -> bool {
        self.t > self.env.dur + 0.03
    }
}

/// Monta os nós de uma receita.
struct Voice<'a> {
    nodes: &'a mut Vec<Node>,
    gain: f32,
    pan: (f32, f32),
    rng: u32,
}

impl Voice<'_> {
    fn rand(&mut self) -> f32 {
        self.rng = self.rng.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.rng >> 8) as f32 / (1u32 << 24) as f32
    }

    fn jitter(&mut self, f: f32, amount: f32) -> f32 {
        f * (1.0 + (self.rand() * 2.0 - 1.0) * amount)
    }

    fn tone_a(&mut self, wave: Wave, f0: f32, f1: f32, dur: f32, gain: f32, at: f32, attack: f32) {
        self.nodes.push(Node {
            src: Gen::Tone { wave, f0, f1, phase: 0.0, vibrato: false },
            env: Env { gain, attack, dur },
            t: -at,
            gain: self.gain,
            pan_l: self.pan.0,
            pan_r: self.pan.1,
            channel: None,
            hit: false,
        });
    }

    fn tone(&mut self, wave: Wave, f0: f32, f1: f32, dur: f32, gain: f32, at: f32) {
        self.tone_a(wave, f0, f1, dur, gain, at, 0.004);
    }

    #[allow(clippy::too_many_arguments)]
    fn noise_a(&mut self, filt: Filt, f0: f32, f1: f32, dur: f32, gain: f32, at: f32, q: f32, attack: f32) {
        let rng = self.rng | 1;
        self.rand();
        self.nodes.push(Node {
            src: Gen::Noise { filt, f0, f1, q, bq: Biquad::default(), rng },
            env: Env { gain, attack, dur },
            t: -at,
            gain: self.gain,
            pan_l: self.pan.0,
            pan_r: self.pan.1,
            channel: None,
            hit: false,
        });
    }

    fn noise(&mut self, filt: Filt, f0: f32, f1: f32, dur: f32, gain: f32, at: f32) {
        self.noise_a(filt, f0, f1, dur, gain, at, 0.8, 0.004);
    }

    fn notes(&mut self, wave: Wave, freqs: &[f32], step: f32, dur: f32, gain: f32, at: f32) {
        for (i, f) in freqs.iter().enumerate() {
            self.tone(wave, *f, *f, dur, gain, at + i as f32 * step);
        }
    }
}

use Filt::*;
use Wave::*;

fn recipe(v: &mut Voice, name: Sfx, size: f32) {
    match name {
        Sfx::Rifle => {
            let f = v.jitter(900.0, 0.06);
            v.tone(Square, f, 180.0, 0.09, 0.22, 0.0);
            v.noise(High, 3500.0, 3500.0, 0.035, 0.18, 0.0);
        }
        Sfx::Scatter => {
            v.noise(Low, 3000.0, 250.0, 0.3, 0.7, 0.0);
            v.tone(Sine, 130.0, 40.0, 0.18, 0.6, 0.0);
            v.tone(Square, 220.0, 70.0, 0.08, 0.12, 0.0);
        }
        Sfx::ArcRelease => {
            v.tone(Saw, 1900.0, 110.0, 0.38, 0.28, 0.0);
            v.tone(Square, 95.0, 45.0, 0.3, 0.18, 0.0);
            v.noise_a(Band, 4000.0, 600.0, 0.25, 0.3, 0.0, 2.0, 0.004);
        }
        Sfx::ArcReady => v.notes(Square, &[1320.0, 1760.0], 0.055, 0.06, 0.1, 0.0),
        Sfx::MortarLaunch => {
            v.tone(Sine, 240.0, 70.0, 0.2, 0.55, 0.0);
            v.noise(Low, 900.0, 200.0, 0.12, 0.25, 0.0);
        }
        Sfx::Explosion => {
            let d = 0.7 + 0.5 * size;
            v.noise_a(Low, 2200.0, 70.0, d, 0.85, 0.0, 0.7, 0.002);
            v.tone_a(Sine, 75.0, 26.0, d * 0.7, 0.75, 0.0, 0.002);
            v.noise_a(Band, 900.0, 300.0, 0.12, 0.3, 0.05, 1.5, 0.004);
        }
        Sfx::ReloadStart => {
            v.noise_a(Band, 2200.0, 2200.0, 0.03, 0.4, 0.0, 3.0, 0.004);
            v.tone(Square, 320.0, 260.0, 0.035, 0.15, 0.07);
        }
        Sfx::ReloadEnd => {
            v.tone(Square, 520.0, 480.0, 0.03, 0.16, 0.0);
            v.noise_a(Band, 3000.0, 3000.0, 0.025, 0.35, 0.07, 3.0, 0.004);
            v.tone(Square, 780.0, 760.0, 0.04, 0.16, 0.08);
        }
        Sfx::Switch => v.tone(Square, 600.0, 950.0, 0.05, 0.12, 0.0),
        Sfx::Hit => v.tone(Square, 1500.0, 1400.0, 0.03, 0.13, 0.0),
        Sfx::Kill => v.notes(Square, &[1200.0, 1800.0], 0.045, 0.05, 0.16, 0.0),
        Sfx::EnemyDeath => {
            let d = 0.25 + 0.35 * size;
            v.noise_a(Low, 1800.0, 90.0, d, 0.5, 0.0, 0.7, 0.002);
            let f = v.jitter(300.0, 0.15);
            v.tone(Square, f, 50.0, d * 0.8, 0.15, 0.0);
        }
        Sfx::EnemyShot => {
            let f = v.jitter(720.0, 0.1);
            v.tone(Square, f, 340.0, 0.13, 0.16, 0.0);
        }
        Sfx::Reflect => {
            v.tone(Triangle, 2400.0, 2300.0, 0.16, 0.14, 0.0);
            v.tone(Triangle, 3300.0, 3200.0, 0.1, 0.08, 0.02);
        }
        Sfx::Spawn => {
            v.tone_a(Sine, 180.0, 820.0, 0.28, 0.12, 0.0, 0.08);
            v.noise_a(Band, 600.0, 2400.0, 0.25, 0.06, 0.0, 4.0, 0.08);
        }
        Sfx::Hurt => {
            v.tone(Sine, 190.0, 55.0, 0.22, 0.6, 0.0);
            v.noise(Low, 700.0, 200.0, 0.15, 0.35, 0.0);
        }
        Sfx::Step => {
            let f = v.jitter(900.0, 0.2);
            v.noise(Low, f, 250.0, 0.06, 0.32, 0.0);
            let f = v.jitter(110.0, 0.1);
            v.tone(Sine, f, 70.0, 0.05, 0.12, 0.0);
        }
        Sfx::Jump => v.tone(Square, 250.0, 430.0, 0.08, 0.09, 0.0),
        Sfx::Land => {
            v.noise(Low, 600.0, 150.0, 0.09, 0.3, 0.0);
            v.tone(Sine, 95.0, 50.0, 0.09, 0.3, 0.0);
        }
        Sfx::Heal => v.notes(Square, &[523.0, 659.0, 784.0, 1046.0], 0.06, 0.07, 0.09, 0.0),
        Sfx::WaveStart => {
            v.notes(Square, &[440.0, 330.0, 440.0, 330.0], 0.14, 0.11, 0.16, 0.0);
            v.tone_a(Saw, 110.0, 110.0, 0.6, 0.06, 0.0, 0.05);
        }
        Sfx::WaveClear => {
            v.notes(Triangle, &[523.0, 659.0, 784.0], 0.07, 0.5, 0.11, 0.0);
            v.tone(Square, 1046.0, 1046.0, 0.35, 0.04, 0.21);
        }
        Sfx::Tick => v.tone(Square, 1000.0, 1000.0, 0.05, 0.14, 0.0),
        Sfx::Objective => v.notes(Triangle, &[784.0, 1046.0, 1318.0], 0.08, 0.25, 0.13, 0.0),
        Sfx::Victory => {
            v.notes(Square, &[523.0, 659.0, 784.0, 1046.0], 0.12, 0.14, 0.09, 0.0);
            v.notes(Triangle, &[523.0, 659.0, 784.0], 0.0, 1.1, 0.08, 0.5);
        }
        Sfx::Defeat => {
            v.tone(Saw, 330.0, 70.0, 1.1, 0.12, 0.0);
            v.notes(Triangle, &[392.0, 311.0, 262.0], 0.25, 0.3, 0.1, 0.0);
        }
        Sfx::Ui => v.tone(Square, 1400.0, 1300.0, 0.025, 0.08, 0.0),
    }
}

// ---------------------------------------------------------------------------
// Música

struct Theme {
    root: i32,
    scale: &'static [i32],
    bpm: f32,
    chords: [i32; 4],
    seed: u32,
}

const MINOR: &[i32] = &[0, 2, 3, 5, 7, 8, 10];
const DORIAN: &[i32] = &[0, 2, 3, 5, 7, 9, 10];
const PHRYGIAN: &[i32] = &[0, 1, 3, 5, 7, 8, 10];
const HARMONIC: &[i32] = &[0, 2, 3, 5, 7, 8, 11];

/// Vigília, Estufa, Fundição, Arquivo, Núcleo; depois as variações da Vigília
/// no capítulo 1 (Refeitório, Dormitórios, Coliseu, Mercado) e o Carregador.
const THEMES: [Theme; 10] = [
    Theme { root: 57, scale: MINOR, bpm: 120.0, chords: [0, 5, 2, 6], seed: 11 },
    Theme { root: 50, scale: DORIAN, bpm: 108.0, chords: [0, 3, 0, 4], seed: 23 },
    Theme { root: 52, scale: PHRYGIAN, bpm: 132.0, chords: [0, 1, 0, 6], seed: 37 },
    Theme { root: 49, scale: HARMONIC, bpm: 96.0, chords: [0, 3, 4, 0], seed: 41 },
    Theme { root: 53, scale: MINOR, bpm: 140.0, chords: [0, 5, 6, 4], seed: 59 },
    Theme { root: 57, scale: DORIAN, bpm: 112.0, chords: [0, 5, 2, 6], seed: 11 },
    Theme { root: 55, scale: MINOR, bpm: 100.0, chords: [0, 5, 3, 6], seed: 11 },
    Theme { root: 59, scale: MINOR, bpm: 132.0, chords: [0, 5, 2, 6], seed: 11 },
    Theme { root: 57, scale: HARMONIC, bpm: 124.0, chords: [0, 5, 2, 4], seed: 11 },
    Theme { root: 50, scale: PHRYGIAN, bpm: 148.0, chords: [0, 1, 5, 1], seed: 73 },
];

// Canais: pad, baixo, arpejo, melodia, bumbo, caixa, chimbal.
const PAD: usize = 0;
const BASS: usize = 1;
const ARP: usize = 2;
const LEAD: usize = 3;
const KICK: usize = 4;
const SNARE: usize = 5;
const HAT: usize = 6;

fn layers(i: Intensity) -> [f32; 7] {
    match i {
        Intensity::Calma => [0.55, 0.55, 0.3, 0.0, 0.0, 0.0, 0.35],
        Intensity::Combate => [0.3, 1.0, 0.6, 0.0, 1.0, 0.8, 0.7],
        Intensity::Final => [0.3, 1.0, 0.7, 0.9, 1.0, 1.0, 0.9],
    }
}

/// mulberry32, igual à web (mesma música para a mesma fase).
struct Mulberry(u32);

impl Mulberry {
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        ((t ^ (t >> 14)) as f64 / 4294967296.0) as f32
    }
}

fn midi_hz(m: i32) -> f32 {
    440.0 * 2f32.powf((m - 69) as f32 / 12.0)
}

fn degree(t: &Theme, d: i32, octave: i32) -> i32 {
    let n = t.scale.len() as i32;
    let o = d.div_euclid(n);
    let i = d.rem_euclid(n) as usize;
    t.root + t.scale[i] + 12 * (o + octave)
}

struct Patterns {
    lead: Vec<Option<i32>>,
    bass: Vec<Option<i32>>,
    arp: Vec<i32>,
    kick: Vec<bool>,
    snare: Vec<bool>,
    hat: Vec<bool>,
    chord_notes: Vec<[i32; 3]>,
}

fn js_round(v: f32) -> i32 {
    (v + 0.5).floor() as i32
}

fn compose(t: &Theme) -> Patterns {
    let mut r = Mulberry(t.seed);
    let chord_notes: Vec<[i32; 3]> = t.chords.iter().map(|&c| [degree(t, c, 0), degree(t, c + 2, 0), degree(t, c + 4, 0)]).collect();
    let shape = [Some(0), None, Some(0), None, Some(12), None, Some(0), Some(7), Some(0), None, Some(0), None, Some(12), Some(7), Some(0), None];
    let mut bass = vec![];
    for cn in &chord_notes {
        for s in shape {
            bass.push(s.map(|s| cn[0] - 24 + s));
        }
    }
    let order = if r.next() < 0.5 { [0, 1, 2, 1] } else { [0, 2, 1, 2] };
    let mut arp = vec![];
    for cn in &chord_notes {
        for s in 0..16 {
            arp.push(cn[order[s % 4]] + 12);
        }
    }
    let mut motif = vec![];
    let mut d = 4;
    for s in 0..32 {
        let on_beat = s % 4 == 0;
        if !on_beat && r.next() < 0.45 {
            motif.push(None);
            continue;
        }
        d += js_round((r.next() - 0.5) * 4.0);
        d = d.clamp(0, 9);
        motif.push(Some(d));
    }
    let mut lead = vec![];
    for bar in 0..4 {
        for s in 0..16 {
            let m = motif[(bar % 2) * 16 + s];
            let shift = if bar >= 2 { t.chords[bar] - t.chords[bar - 2] } else { 0 };
            lead.push(m.map(|m| degree(t, m + shift, 1)));
        }
    }
    let (mut kick, mut snare, mut hat) = (vec![], vec![], vec![]);
    for bar in 0..4 {
        for s in 0..16 {
            kick.push(s % 8 == 0 || (bar == 3 && s == 14) || (s == 10 && r.next() < 0.5));
            snare.push(s % 8 == 4 || (bar == 3 && s >= 13));
            hat.push(s % 2 == 0 || r.next() < 0.25);
        }
    }
    Patterns { lead, bass, arp, kick, snare, hat, chord_notes }
}

struct Sequencer {
    theme: usize,
    pat: Patterns,
    step: usize,
    /// Segundos até o próximo passo.
    next_in: f32,
    intensity: Intensity,
    playing: bool,
    ducked: bool,
    /// Volume do barramento da música (alvo e atual) e dos canais.
    bus: f32,
    bus_target: f32,
    ch: [f32; 7],
    ch_target: [f32; 7],
    /// Filtros do baixo e do pad.
    bass_lp: [Biquad; 2],
    pad_lp: [Biquad; 2],
    rng: u32,
}

impl Sequencer {
    fn new() -> Self {
        let mut bass_lp = [Biquad::default(); 2];
        let mut pad_lp = [Biquad::default(); 2];
        for b in &mut bass_lp {
            b.set(Filt::Low, 900.0, 1.0);
        }
        for b in &mut pad_lp {
            b.set(Filt::Low, 1600.0, 1.0);
        }
        Self {
            theme: 0,
            pat: compose(&THEMES[0]),
            step: 0,
            next_in: 0.1,
            intensity: Intensity::Calma,
            playing: false,
            ducked: false,
            bus: 0.0,
            bus_target: 0.0,
            ch: layers(Intensity::Calma),
            ch_target: layers(Intensity::Calma),
            bass_lp,
            pad_lp,
            rng: 0x1234567,
        }
    }

    fn set(&mut self, s: MusicState, music_vol: f32) {
        match s.theme {
            None => {
                self.playing = false;
            }
            Some(th) => {
                if th != self.theme || !self.playing {
                    self.theme = th.min(THEMES.len() - 1);
                    self.pat = compose(&THEMES[self.theme]);
                    self.step = 0;
                    self.next_in = 0.1;
                }
                self.playing = true;
            }
        }
        self.intensity = s.intensity;
        self.ducked = s.ducked;
        self.ch_target = layers(s.intensity);
        self.update_bus(music_vol);
    }

    fn update_bus(&mut self, music_vol: f32) {
        self.bus_target = if self.playing { music_vol * if self.ducked { 0.35 } else { 1.0 } } else { 0.0 };
    }

    fn tone(&self, nodes: &mut Vec<Node>, ch: usize, wave: Wave, hz: f32, at: f32, dur: f32, gain: f32, attack: f32, vibrato: bool) {
        nodes.push(Node {
            src: Gen::Tone { wave, f0: hz, f1: hz, phase: 0.0, vibrato },
            env: Env { gain, attack, dur },
            t: -at,
            gain: 1.0,
            pan_l: 1.0,
            pan_r: 1.0,
            channel: Some(ch),
            hit: false,
        });
    }

    fn play_step(&mut self, nodes: &mut Vec<Node>, s: usize, at: f32, dur: f32) {
        let bar = s / 16;
        if s.is_multiple_of(16) {
            for n in self.pat.chord_notes[bar] {
                self.tone(nodes, PAD, Triangle, midi_hz(n), at, dur * 15.0, 0.08, 0.08, false);
            }
        }
        if let Some(b) = self.pat.bass[s] {
            self.tone(nodes, BASS, Square, midi_hz(b), at, dur * 1.6, 0.22, 0.005, false);
        }
        self.tone(nodes, ARP, Square, midi_hz(self.pat.arp[s]), at, dur * 0.7, 0.05, 0.005, false);
        if let Some(l) = self.pat.lead[s] {
            self.tone(nodes, LEAD, Square, midi_hz(l), at, dur * 1.8, 0.09, 0.01, true);
        }
        let mk = |src: Gen, ch: usize, dur: f32, gain: f32| Node {
            src,
            env: Env { gain, attack: 0.0, dur },
            t: -at,
            gain: 1.0,
            pan_l: 1.0,
            pan_r: 1.0,
            channel: Some(ch),
            hit: true,
        };
        if self.pat.kick[s] {
            nodes.push(mk(Gen::Kick { phase: 0.0 }, KICK, 0.18, 0.5));
        }
        self.rng = self.rng.wrapping_mul(1664525).wrapping_add(1013904223) | 1;
        if self.pat.snare[s] {
            nodes.push(mk(Gen::Noise { filt: Filt::Band, f0: 1800.0, f1: 1800.0, q: 1.0, bq: Biquad::default(), rng: self.rng }, SNARE, 0.12, 0.35));
        }
        if self.pat.hat[s] {
            let g = if s % 4 == 2 { 0.16 } else { 0.1 };
            nodes.push(mk(Gen::Noise { filt: Filt::High, f0: 7000.0, f1: 7000.0, q: 1.0, bq: Biquad::default(), rng: self.rng.rotate_left(7) | 1 }, HAT, 0.03, g));
        }
    }

    /// Agenda os passos que começam neste bloco.
    fn advance(&mut self, nodes: &mut Vec<Node>, block: f32) {
        if !self.playing {
            return;
        }
        let bpm = THEMES[self.theme].bpm * if self.intensity == Intensity::Final { 1.08 } else { 1.0 };
        let step_dur = 60.0 / bpm / 4.0;
        while self.next_in < block {
            let at = self.next_in;
            self.play_step(nodes, self.step, at, step_dur);
            self.step = (self.step + 1) % 64;
            self.next_in += step_dur;
        }
        self.next_in -= block;
    }
}

// ---------------------------------------------------------------------------
// Som de fundo

struct Amb {
    kind: Option<Ambience>,
    gain: f32,
    target: f32,
    t: f32,
    phase: [f32; 2],
    lp: Biquad,
    bp: Biquad,
    rng: u32,
    clicks: Vec<Node>,
    next_click: f32,
}

impl Amb {
    fn new() -> Self {
        Self { kind: None, gain: 0.0, target: 0.0, t: 0.0, phase: [0.0; 2], lp: Biquad::default(), bp: Biquad::default(), rng: 0x2545f491, clicks: vec![], next_click: 0.3 }
    }

    fn rand(&mut self) -> f32 {
        self.rng = self.rng.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.rng >> 8) as f32 / (1u32 << 24) as f32
    }

    fn set(&mut self, kind: Option<Ambience>, ducked: bool) {
        match kind {
            None => self.target = 0.0,
            Some(k) => {
                if self.kind != Some(k) {
                    // Troca de fundo: o novo entra do zero.
                    self.kind = Some(k);
                    self.gain = 0.0;
                    self.lp = Biquad::default();
                    self.bp = Biquad::default();
                    self.lp.set(Filt::Low, if k == Ambience::Hum { 300.0 } else { 400.0 }, 0.0);
                    self.clicks.clear();
                }
                self.target = if ducked { 0.35 } else { 1.0 };
            }
        }
    }

    /// Começo de um bloco: filtro do sopro e estalos novos.
    fn block(&mut self, block: f32) {
        let Some(kind) = self.kind else { return };
        if self.target == 0.0 && self.gain < 1e-4 {
            self.kind = None;
            self.clicks.clear();
            return;
        }
        match kind {
            Ambience::Vent => {
                let f = 500.0 + 200.0 * (TAU * 0.12 * self.t).sin();
                self.bp.set(Filt::Band, f, 0.6);
            }
            Ambience::Crackle => {
                while self.next_click < block {
                    let at = self.next_click;
                    let n = 1 + (self.rand() * 4.0) as usize;
                    let x = (self.rand() * 1.6 - 0.8 + 1.0) * 0.5;
                    let (pl, pr) = ((x * PI / 2.0).cos(), (x * PI / 2.0).sin());
                    for _ in 0..n {
                        let off = self.rand() * 0.08;
                        let dur = 0.012 + self.rand() * 0.018;
                        let gain = 0.04 + self.rand() * 0.06;
                        let rng = self.rng | 1;
                        self.clicks.push(Node {
                            src: Gen::Noise { filt: Filt::High, f0: 2500.0, f1: 2500.0, q: 0.0, bq: Biquad::default(), rng },
                            env: Env { gain, attack: 0.0, dur },
                            t: -(at + off),
                            gain: 1.0,
                            pan_l: pl,
                            pan_r: pr,
                            channel: None,
                            hit: true,
                        });
                    }
                    self.next_click += 0.15 + self.rand() * 0.9;
                }
                self.next_click -= block;
            }
            Ambience::Hum => {}
        }
    }

    fn sample(&mut self, dt: f32, k: f32) -> (f32, f32) {
        let Some(kind) = self.kind else { return (0.0, 0.0) };
        self.gain += (self.target - self.gain) * k;
        self.t += dt;
        let t = self.t;
        let mut tone = |w: Wave, i: usize, hz: f32| {
            let inc = hz / SR;
            let v = osc(w, self.phase[i], inc);
            self.phase[i] = (self.phase[i] + inc).fract();
            v
        };
        let (l, r) = match kind {
            Ambience::Hum => {
                let v = tone(Saw, 0, 55.0) * 0.6 + tone(Square, 1, 110.0) * 0.3;
                let v = self.lp.run(v) * (0.03 + 0.0075 * (TAU * 0.25 * t).sin());
                (v, v)
            }
            Ambience::Vent => {
                self.rng ^= self.rng << 13;
                self.rng ^= self.rng >> 17;
                self.rng ^= self.rng << 5;
                let n = (self.rng as f32 / u32::MAX as f32) * 2.0 - 1.0;
                let v = self.bp.run(n) * (0.06 + 0.018 * (TAU * 0.12 * t + PI / 2.0).sin());
                (v, v)
            }
            Ambience::Crackle => {
                let v = self.lp.run(tone(Square, 0, 120.0)) * 0.012;
                let (mut l, mut r) = (v, v);
                for c in &mut self.clicks {
                    let x = c.sample(dt);
                    l += x * c.pan_l;
                    r += x * c.pan_r;
                }
                (l, r)
            }
        };
        (l * self.gain, r * self.gain)
    }
}

// ---------------------------------------------------------------------------
// Motor (linha de áudio)

const MAX_VOICES: usize = 32;
const BLOCK: usize = 256;

struct Engine {
    queue: Arc<Mutex<Vec<Cmd>>>,
    sfx_nodes: Vec<Node>,
    /// Quantos nós pertencem a cada som (para limitar as vozes).
    voices: Vec<(f32, usize)>,
    music_nodes: Vec<Node>,
    seq: Sequencer,
    amb: Amb,
    master: f32,
    sfx_vol: f32,
    music_vol: f32,
    comp_env: f32,
    buf: Vec<[f32; 2]>,
    pos: usize,
}

impl Engine {
    fn new(queue: Arc<Mutex<Vec<Cmd>>>) -> Self {
        Self {
            queue,
            sfx_nodes: vec![],
            voices: vec![],
            music_nodes: vec![],
            seq: Sequencer::new(),
            amb: Amb::new(),
            master: 0.64,
            sfx_vol: 1.0,
            music_vol: 0.36,
            comp_env: 0.0,
            buf: vec![[0.0; 2]; BLOCK],
            pos: BLOCK,
        }
    }

    fn commands(&mut self) {
        let cmds: Vec<Cmd> = match self.queue.try_lock() {
            Ok(mut q) => std::mem::take(&mut *q),
            Err(_) => return,
        };
        for c in cmds {
            match c {
                Cmd::Play { name, gain, pan, size, seed } => {
                    // Vozes simultâneas: acima do limite o som novo é descartado.
                    self.voices.retain(|(end, _)| *end > 0.0);
                    if self.voices.len() >= MAX_VOICES {
                        continue;
                    }
                    let x = (pan + 1.0) * 0.5;
                    let before = self.sfx_nodes.len();
                    let mut v = Voice { nodes: &mut self.sfx_nodes, gain, pan: ((x * PI / 2.0).cos(), (x * PI / 2.0).sin()), rng: seed };
                    if pan == 0.0 {
                        v.pan = (1.0, 1.0);
                    }
                    recipe(&mut v, name, size);
                    let end = self.sfx_nodes[before..].iter().map(|n| n.env.dur - n.t).fold(0.0, f32::max);
                    self.voices.push((end, self.sfx_nodes.len() - before));
                }
                Cmd::Music(s) => self.seq.set(s, self.music_vol),
                Cmd::Ambience(k, ducked) => self.amb.set(k, ducked),
                Cmd::Volumes { master, sfx, music } => {
                    self.master = master;
                    self.sfx_vol = sfx;
                    self.music_vol = music;
                    self.seq.update_bus(music);
                }
            }
        }
    }

    fn render(&mut self) {
        self.commands();
        let dt = 1.0 / SR;
        let block = BLOCK as f32 * dt;
        self.seq.advance(&mut self.music_nodes, block);
        self.amb.block(block);
        let k_amb = 1.0 - (-dt / 0.5).exp();
        for (end, _) in &mut self.voices {
            *end -= block;
        }
        // Suavização dos ganhos da música (setTargetAtTime da web).
        let k_ch = 1.0 - (-dt / 0.6).exp();
        let bus_tau = if self.seq.bus_target < self.seq.bus { 0.15 } else { 0.2 };
        let k_bus = 1.0 - (-dt / bus_tau).exp();
        // Limiar do compressor (-14 dB) e proporção 6:1.
        let thresh = 10f32.powf(-14.0 / 20.0);
        let att = 1.0 - (-dt / 0.003).exp();
        let rel = 1.0 - (-dt / 0.25).exp();
        for i in 0..BLOCK {
            let (mut l, mut r) = (0.0, 0.0);
            for n in &mut self.sfx_nodes {
                let v = n.sample(dt) * n.gain;
                l += v * n.pan_l;
                r += v * n.pan_r;
            }
            let (al, ar) = self.amb.sample(dt, k_amb);
            l = (l + al) * self.sfx_vol;
            r = (r + ar) * self.sfx_vol;
            // Música: canais com ganho e filtros, depois o barramento.
            let mut ch = [0.0f32; 7];
            for n in &mut self.music_nodes {
                if let Some(c) = n.channel {
                    ch[c] += n.sample(dt);
                }
            }
            for c in 0..7 {
                self.seq.ch[c] += (self.seq.ch_target[c] - self.seq.ch[c]) * k_ch;
            }
            self.seq.bus += (self.seq.bus_target - self.seq.bus) * k_bus;
            let bass = self.seq.bass_lp[0].run(ch[BASS] * self.seq.ch[BASS]);
            let pad = self.seq.pad_lp[0].run(ch[PAD] * self.seq.ch[PAD]);
            let mut m = bass + pad;
            for c in [ARP, LEAD, KICK, SNARE, HAT] {
                m += ch[c] * self.seq.ch[c];
            }
            m *= self.seq.bus;
            l = (l + m) * self.master;
            r = (r + m) * self.master;
            // Compressor simples no fim: muitos sons juntos não estouram.
            let peak = l.abs().max(r.abs());
            let k = if peak > self.comp_env { att } else { rel };
            self.comp_env += (peak - self.comp_env) * k;
            let g = if self.comp_env > thresh { (thresh * (self.comp_env / thresh).powf(1.0 / 6.0)) / self.comp_env } else { 1.0 };
            self.buf[i] = [(l * g).clamp(-1.0, 1.0), (r * g).clamp(-1.0, 1.0)];
        }
        self.sfx_nodes.retain(|n| !n.done());
        self.music_nodes.retain(|n| !n.done());
        self.amb.clicks.retain(|n| !n.done());
        self.pos = 0;
    }
}

pub struct SynthSource {
    engine: Engine,
    frame: [f32; 2],
    ch: usize,
}

impl Iterator for SynthSource {
    type Item = Sample;
    fn next(&mut self) -> Option<Sample> {
        if self.ch >= 2 {
            if self.engine.pos >= BLOCK {
                self.engine.render();
            }
            self.frame = self.engine.buf[self.engine.pos];
            self.engine.pos += 1;
            self.ch = 0;
        }
        let v = self.frame[self.ch];
        self.ch += 1;
        Some(v)
    }
}

impl Source for SynthSource {
    fn current_span_len(&self) -> Option<usize> {
        None
    }
    fn channels(&self) -> ChannelCount {
        NonZero::new(2).unwrap()
    }
    fn sample_rate(&self) -> SampleRate {
        NonZero::new(RATE).unwrap()
    }
    fn total_duration(&self) -> Option<std::time::Duration> {
        None
    }
}

/// Testes: todos os sons em sequência e depois a música da Vigília em cada intensidade.
pub fn test_render(path: &str) {
    use Sfx::*;
    let all = [
        Rifle, Scatter, ArcRelease, ArcReady, MortarLaunch, Explosion, EnemyDeath, EnemyShot, Reflect, Spawn, ReloadStart, ReloadEnd, Switch, Hit, Kill, Hurt,
        Step, Jump, Land, Heal, WaveStart, WaveClear, Tick, Objective, Victory, Defeat, Ui,
    ];
    let script: Vec<(f32, Sfx)> = all.iter().enumerate().map(|(i, s)| (0.2 + i as f32 * 0.9, *s)).collect();
    let started = Instant::now();
    render_wav(path, 26.0, &script, None);
    let lvl = std::env::var("NIGHT_SHIFT_AUDIO_LEVEL").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    let music_path = path.replace(".wav", "-music.wav");
    render_wav(&music_path, 24.0, &[], Some(MusicState { theme: Some(lvl), intensity: Intensity::Final, ducked: false }));
    // Os 3 sons de fundo, 6 s cada.
    for (name, k) in [("hum", Ambience::Hum), ("vent", Ambience::Vent), ("crackle", Ambience::Crackle)] {
        let queue = Arc::new(Mutex::new(vec![]));
        let mut eng = Engine::new(queue);
        eng.amb.set(Some(k), false);
        write_wav(&path.replace(".wav", &format!("-{name}.wav")), &mut eng, 6.0, &[]);
    }
    println!("render: {:.2}s para 50s de áudio", started.elapsed().as_secs_f32());
}

/// Grava alguns segundos do sintetizador num .wav.
fn render_wav(path: &str, secs: f32, script: &[(f32, Sfx)], music: Option<MusicState>) {
    let queue = Arc::new(Mutex::new(vec![]));
    let mut eng = Engine::new(queue.clone());
    if let Some(m) = music {
        eng.seq.set(m, eng.music_vol);
    }
    write_wav(path, &mut eng, secs, script);
}

fn write_wav(path: &str, eng: &mut Engine, secs: f32, script: &[(f32, Sfx)]) {
    let queue = eng.queue.clone();
    let total = (secs * SR) as usize / BLOCK;
    let mut out: Vec<i16> = vec![];
    let mut next = 0;
    for b in 0..total {
        let t = (b * BLOCK) as f32 / SR;
        while next < script.len() && script[next].0 <= t {
            queue.lock().unwrap().push(Cmd::Play { name: script[next].1, gain: 1.0, pan: 0.0, size: 1.0, seed: 77 + next as u32 });
            next += 1;
        }
        eng.render();
        for f in &eng.buf {
            out.push((f[0] * 32767.0) as i16);
            out.push((f[1] * 32767.0) as i16);
        }
    }
    let data_len = (out.len() * 2) as u32;
    let mut bytes = vec![];
    bytes.extend_from_slice(b"RIFF");
    bytes.extend_from_slice(&(36 + data_len).to_le_bytes());
    bytes.extend_from_slice(b"WAVEfmt ");
    bytes.extend_from_slice(&16u32.to_le_bytes());
    bytes.extend_from_slice(&1u16.to_le_bytes());
    bytes.extend_from_slice(&2u16.to_le_bytes());
    bytes.extend_from_slice(&RATE.to_le_bytes());
    bytes.extend_from_slice(&(RATE * 4).to_le_bytes());
    bytes.extend_from_slice(&4u16.to_le_bytes());
    bytes.extend_from_slice(&16u16.to_le_bytes());
    bytes.extend_from_slice(b"data");
    bytes.extend_from_slice(&data_len.to_le_bytes());
    for s in out {
        bytes.extend_from_slice(&s.to_le_bytes());
    }
    let _ = std::fs::write(path, bytes);
}
