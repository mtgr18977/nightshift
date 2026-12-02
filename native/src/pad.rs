//! Controles de console: qual controle está em uso, de que família ele é
//! (Xbox, PlayStation, Switch), o nome de cada botão nessa família, a curva
//! dos analógicos, a vibração e a assistência de mira.
//!
//! O jogo lê os botões pela posição (o de baixo é sempre `South`), então no
//! controle do Switch o botão de pular aparece como B, e no PlayStation como ✕.
//! Testes: `NIGHT_SHIFT_PAD=xbox|ps|switch` finge um controle daquela família.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering::Relaxed};
use std::time::Duration;

use bevy::input::gamepad::{GamepadConnectionEvent, GamepadRumbleIntensity, GamepadRumbleRequest};
use bevy::prelude::*;

use crate::arena::Aabb;

// ---------------------------------------------------------------------------
// Controle ativo e família

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Family {
    /// Xbox, Steam Deck e genéricos.
    Xbox,
    PlayStation,
    Nintendo,
}

static FAMILY: AtomicU8 = AtomicU8::new(0);
static USING: AtomicBool = AtomicBool::new(false);
static CONNECTED: AtomicBool = AtomicBool::new(false);

pub fn family() -> Family {
    match FAMILY.load(Relaxed) {
        1 => Family::PlayStation,
        2 => Family::Nintendo,
        _ => Family::Xbox,
    }
}

/// O último aparelho usado foi um controle (avisos e telas mostram os botões dele).
pub fn using() -> bool {
    USING.load(Relaxed)
}

/// Há algum controle ligado.
pub fn connected() -> bool {
    CONNECTED.load(Relaxed)
}

fn family_of(p: &Gamepad) -> Family {
    // Testes: NIGHT_SHIFT_PAD=ps|switch|xbox força a família.
    if let Ok(v) = std::env::var("NIGHT_SHIFT_PAD") {
        return match v.as_str() {
            "ps" => Family::PlayStation,
            "switch" => Family::Nintendo,
            _ => Family::Xbox,
        };
    }
    match p.vendor_id() {
        Some(0x054c) => Family::PlayStation,
        Some(0x057e) => Family::Nintendo,
        _ => Family::Xbox,
    }
}

/// O controle que o jogador está usando agora (o último que mexeu).
#[derive(Resource, Default)]
pub struct ActivePad(pub Option<Entity>);

impl ActivePad {
    pub fn get<'a>(&self, pads: &'a Query<&Gamepad>) -> Option<&'a Gamepad> {
        self.0.and_then(|e| pads.get(e).ok())
    }
}

/// Acha o controle em uso, a família dele e se o jogador trocou para o
/// teclado e mouse. Um controle que desconecta no meio da partida pede pausa.
pub fn track(
    keys: Res<ButtonInput<KeyCode>>,
    mouse: Res<ButtonInput<MouseButton>>,
    pads: Query<(Entity, &Gamepad)>,
    mut connections: MessageReader<GamepadConnectionEvent>,
    mut active: ResMut<ActivePad>,
    mut lost: ResMut<PadLost>,
) {
    for ev in connections.read() {
        if ev.disconnected() && active.0 == Some(ev.gamepad) {
            active.0 = None;
            if using() {
                lost.0 = true;
            }
        }
    }
    CONNECTED.store(!pads.is_empty(), Relaxed);
    if let Ok(v) = std::env::var("NIGHT_SHIFT_PAD") {
        CONNECTED.store(true, Relaxed);
        USING.store(true, Relaxed);
        FAMILY.store(match v.as_str() { "ps" => 1, "switch" => 2, _ => 0 }, Relaxed);
    }
    let mut touched = None;
    for (e, p) in &pads {
        let moved = p.left_stick().length() > 0.5 || p.right_stick().length() > 0.5;
        if p.get_just_pressed().next().is_some() || moved {
            touched = Some((e, p));
        }
    }
    if let Some((e, p)) = touched {
        active.0 = Some(e);
        FAMILY.store(family_of(p) as u8, Relaxed);
        USING.store(true, Relaxed);
    } else if keys.get_just_pressed().next().is_some() || mouse.get_just_pressed().next().is_some() {
        USING.store(false, Relaxed);
    }
    if active.0.is_none_or(|e| pads.get(e).is_err())
        && let Some((e, p)) = pads.iter().next()
    {
        active.0 = Some(e);
        FAMILY.store(family_of(p) as u8, Relaxed);
    }
}

/// O controle em uso desconectou durante a partida (o fluxo pausa e limpa).
#[derive(Resource, Default)]
pub struct PadLost(pub bool);

// ---------------------------------------------------------------------------
// Nomes dos botões

#[derive(Clone, Copy, PartialEq, Eq)]
#[allow(dead_code)]
pub enum Btn {
    South,
    East,
    West,
    North,
    Lb,
    Rb,
    Lt,
    Rt,
    L3,
    Start,
    Select,
    Ls,
    Rs,
    DPad,
}

/// Nome do botão no controle em uso, na fonte do jogo (✕ ○ □ △ têm desenho próprio).
pub fn name(b: Btn) -> &'static str {
    name_in(family(), b)
}

pub fn name_in(f: Family, b: Btn) -> &'static str {
    use Btn::*;
    use Family::*;
    match (f, b) {
        (_, Ls) => "LS",
        (_, Rs) => "RS",
        (_, L3) => "L3",
        (_, DPad) => "D-PAD",
        (Xbox, South) => "A",
        (Xbox, East) => "B",
        (Xbox, West) => "X",
        (Xbox, North) => "Y",
        (Xbox, Lb) => "LB",
        (Xbox, Rb) => "RB",
        (Xbox, Lt) => "LT",
        (Xbox, Rt) => "RT",
        (Xbox, Start) => "MENU",
        (Xbox, Select) => "VIEW",
        (PlayStation, South) => "✕",
        (PlayStation, East) => "○",
        (PlayStation, West) => "□",
        (PlayStation, North) => "△",
        (PlayStation, Lb) => "L1",
        (PlayStation, Rb) => "R1",
        (PlayStation, Lt) => "L2",
        (PlayStation, Rt) => "R2",
        (PlayStation, Start) => "OPTIONS",
        (PlayStation, Select) => "CREATE",
        (Nintendo, South) => "B",
        (Nintendo, East) => "A",
        (Nintendo, West) => "Y",
        (Nintendo, North) => "X",
        (Nintendo, Lb) => "L",
        (Nintendo, Rb) => "R",
        (Nintendo, Lt) => "ZL",
        (Nintendo, Rt) => "ZR",
        (Nintendo, Start) => "+",
        (Nintendo, Select) => "−",
    }
}

// ---------------------------------------------------------------------------
// Analógicos

/// Zona morta radial e curva de resposta (mais precisão perto do centro).
/// Devolve o vetor já corrigido, com comprimento de 0 a 1.
pub fn shape(v: Vec2, dead: f32, power: f32) -> Vec2 {
    let len = v.length();
    if len < dead {
        return Vec2::ZERO;
    }
    let t = ((len - dead) / (1.0 - dead - 0.04)).clamp(0.0, 1.0);
    v / len * t.powf(power)
}

// ---------------------------------------------------------------------------
// Vibração

static RUMBLE: Mutex<Vec<(f32, f32, f32)>> = Mutex::new(Vec::new());

/// Pede uma vibração: motor forte (grave), motor fraco (agudo), duração em segundos.
pub fn rumble(strong: f32, weak: f32, secs: f32) {
    if let Ok(mut q) = RUMBLE.lock()
        && q.len() < 16
    {
        q.push((strong, weak, secs));
    }
}

/// Manda as vibrações pedidas para o controle em uso (se a vibração estiver ligada).
pub fn send_rumble(active: Res<ActivePad>, flow: Res<crate::flow::Flow>, mut out: MessageWriter<GamepadRumbleRequest>, mut was_playing: Local<bool>) {
    let list = std::mem::take(&mut *RUMBLE.lock().unwrap_or_else(|e| e.into_inner()));
    let Some(gamepad) = active.0 else { return };
    let playing = flow.screen == crate::flow::Screen::Playing;
    if *was_playing && !playing {
        out.write(GamepadRumbleRequest::Stop { gamepad });
    }
    *was_playing = playing;
    let k = crate::settings::get().vibration;
    if k <= 0.0 || !using() || !playing {
        return;
    }
    for (strong, weak, secs) in list {
        out.write(GamepadRumbleRequest::Add {
            gamepad,
            duration: Duration::from_secs_f32(secs),
            intensity: GamepadRumbleIntensity { strong_motor: (strong * k).min(1.0), weak_motor: (weak * k).min(1.0) },
        });
    }
}

// ---------------------------------------------------------------------------
// Assistência de mira

/// Quanto a mira "gruda" (0 desligada, 1 leve, 2 padrão).
fn assist_params(level: usize) -> Option<(f32, f32)> {
    // (fricção máxima, puxão por segundo)
    match level {
        1 => Some((0.35, 2.2)),
        2 => Some((0.55, 4.0)),
        _ => None,
    }
}

fn wrap_angle(a: f32) -> f32 {
    let tau = std::f32::consts::TAU;
    (a + std::f32::consts::PI).rem_euclid(tau) - std::f32::consts::PI
}

/// Resultado da assistência neste quadro.
pub struct Assist {
    /// Multiplica a velocidade do giro (1 = sem freio).
    pub slow: f32,
    /// Correção de yaw e pitch (rad) para somar.
    pub yaw: f32,
    pub pitch: f32,
}

/// Fricção perto do alvo e um puxão suave na direção dele, só enquanto o
/// jogador mexe os analógicos (parado, a mira não anda sozinha).
/// `effort` é o quanto o jogador está mexendo (0 a 1).
pub fn aim_assist(eye: Vec3, yaw: f32, pitch: f32, targets: &[(Vec3, f32)], colliders: &[Aabb], effort: f32, dt: f32) -> Assist {
    let none = Assist { slow: 1.0, yaw: 0.0, pitch: 0.0 };
    let Some((friction, pull)) = assist_params(crate::settings::get().aim_assist) else { return none };
    // O melhor alvo: o menor ângulo em relação ao tamanho dele na tela.
    let mut best: Option<(f32, f32, f32, f32)> = None; // (razão, dyaw, dpitch, cone)
    for &(c, r) in targets {
        let to = c - eye;
        let dist = to.length();
        if !(0.5..=38.0).contains(&dist) {
            continue;
        }
        let dir = to / dist;
        let dyaw = wrap_angle((-dir.x).atan2(-dir.z) - yaw);
        let dpitch = dir.y.clamp(-1.0, 1.0).asin() - pitch;
        let ang = dyaw.hypot(dpitch);
        let cone = (r / dist).atan() + 0.03;
        let outer = cone * 2.2 + 0.04;
        if ang > outer {
            continue;
        }
        let ratio = ang / outer;
        if best.is_some_and(|b| b.0 <= ratio) {
            continue;
        }
        // Atrás de parede não conta.
        if crate::combat::cast(colliders, eye, dir, dist).is_some_and(|(t, _)| t < dist - r) {
            continue;
        }
        best = Some((ratio, dyaw, dpitch, cone));
    }
    let Some((ratio, dyaw, dpitch, cone)) = best else { return none };
    let slow = 1.0 - friction * (1.0 - ratio);
    // Puxa só até a borda do alvo, nunca trava no centro.
    let k = (pull * effort * dt).min(1.0);
    let ang = dyaw.hypot(dpitch).max(1e-5);
    let gap = (ang - cone * 0.35).max(0.0);
    let step = gap * k;
    Assist { slow, yaw: dyaw / ang * step, pitch: dpitch / ang * step }
}
