//! Jogador em primeira pessoa (porta de `src/game/player/Player.ts`).
//! Colisão: cilindro vertical contra as caixas da fase, resolvida eixo a eixo
//! (X, Z e depois Y), o que permite deslizar nas paredes e subir degraus.

use bevy::input::mouse::AccumulatedMouseMotion;
use bevy::prelude::*;
use bevy::window::{CursorGrabMode, CursorOptions, PrimaryWindow};

use crate::arena::{Aabb, Level};
use crate::config::player as P;

/// Maior deslocamento (m) por sub-passo de colisão: menor que a parede mais
/// fina das arenas (0,15 m) e que a folga de pouso (0,3 m).
const MAX_SUBSTEP: f32 = 0.1;
/// Teto de sub-passos por quadro (17,5 m/s a 20 FPS pede 9).
const MAX_SUBSTEPS: usize = 16;

#[derive(Component)]
pub struct Player {
    pub velocity: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub on_ground: bool,
    /// Embalo do pulo encadeado (ritmo Rápido).
    pub hop_boost: f32,
    ground_time: f32,
    /// Pulou neste quadro (som).
    pub jumped: bool,
    /// Metros andados desde o último passo (som de passo a cada 2,3 m).
    step_distance: f32,
    /// Corrida ligada pelo clique do analógico (vale até parar de andar para a frente).
    sprint_latched: bool,
    /// Tempo com o analógico direito no fim do curso (giro rápido).
    turn_held: f32,
}

impl Player {
    pub fn new(yaw: f32) -> Self {
        Self { velocity: Vec3::ZERO, yaw, pitch: 0.0, on_ground: true, hop_boost: 1.0, ground_time: 0.0, jumped: false, step_distance: 0.0, sprint_latched: false, turn_held: 0.0 }
    }
}

/// O mouse fica preso à janela durante o jogo (clique prende, Esc solta).
#[derive(Resource, Default)]
pub struct MouseLock(pub bool);

/// O cursor fica preso só com a partida rolando na tela (menus, pausa e
/// resultado soltam).
pub fn cursor_lock(
    mut lock: ResMut<MouseLock>,
    window: Single<&Window, With<PrimaryWindow>>,
    mut cursor: Single<&mut CursorOptions, With<PrimaryWindow>>,
    flow: Res<crate::flow::Flow>,
    m: Res<crate::game::MatchState>,
) {
    let want = window.focused && flow.screen == crate::flow::Screen::Playing && m.phase == crate::game::Phase::Playing;
    if want != lock.0 || (want && cursor.grab_mode == CursorGrabMode::None) {
        lock.0 = want;
        if want {
            cursor.grab_mode = CursorGrabMode::Locked;
            cursor.visible = false;
        } else {
            cursor.grab_mode = CursorGrabMode::None;
            cursor.visible = true;
        }
    }
}

/// Nos menus a câmera gira devagar pela arena.
pub fn menu_camera(time: Res<Time>, flow: Res<crate::flow::Flow>, mut q: Single<(&mut Player, &mut Transform)>) {
    if !matches!(flow.screen, crate::flow::Screen::Menu) {
        return;
    }
    let (pl, tf) = &mut *q;
    pl.yaw += time.delta_secs() * 0.06;
    pl.pitch = -0.05;
    tf.rotation = Quat::from_euler(EulerRot::YXZ, pl.yaw, pl.pitch, 0.0);
}

pub fn player_update(
    time: Res<Time>,
    keys: Res<ButtonInput<KeyCode>>,
    motion: Res<AccumulatedMouseMotion>,
    lock: Res<MouseLock>,
    gamepads: Query<&Gamepad>,
    active: Res<crate::pad::ActivePad>,
    enemies: Res<crate::enemies::Enemies>,
    level: Res<Level>,
    mut q: Query<(&mut Player, &mut Transform)>,
) {
    let dt = time.delta_secs().min(P::MAX_DELTA);
    let Ok((mut pl, mut tf)) = q.single_mut() else { return };
    let pad = active.get(&gamepads);
    let move_stick = pad.map(|g| crate::pad::shape(g.left_stick(), 0.16, 1.0)).unwrap_or(Vec2::ZERO);

    // --- olhar
    let st = crate::settings::get();
    let invert = if st.invert_y { -1.0 } else { 1.0 };
    if lock.0 {
        let d = motion.delta;
        let k = P::MOUSE_SENSITIVITY * st.sensitivity;
        pl.yaw -= d.x * k;
        pl.pitch -= d.y * k * invert;
    }
    if let Some(g) = pad {
        let raw = g.right_stick();
        let look = crate::pad::shape(raw, 0.12, 1.8);
        // No fim do curso, o giro acelera (até 1,8× em 0,35 s) para virar rápido.
        if raw.length() > 0.93 && look.x.abs() > 0.6 {
            pl.turn_held += dt;
        } else {
            pl.turn_held = 0.0;
        }
        let boost = 1.0 + 0.8 * ((pl.turn_held - 0.12) / 0.35).clamp(0.0, 1.0);
        let effort = look.length().max(move_stick.length() * 0.6);
        let assist = if crate::pad::using() {
            crate::pad::aim_assist(tf.translation, pl.yaw, pl.pitch, &enemies.aim_targets(), &level.colliders, effort, dt)
        } else {
            crate::pad::Assist { slow: 1.0, yaw: 0.0, pitch: 0.0 }
        };
        let speed = P::STICK_LOOK_SPEED * st.pad_sensitivity * assist.slow;
        pl.yaw -= look.x * speed * boost * dt;
        pl.pitch += look.y * speed * 0.7 * dt * invert;
        pl.yaw += assist.yaw;
        pl.pitch += assist.pitch;
    }
    pl.pitch = pl.pitch.clamp(-P::MAX_PITCH, P::MAX_PITCH);
    tf.rotation = Quat::from_euler(EulerRot::YXZ, pl.yaw, pl.pitch, 0.0);

    // --- intenção de movimento (plano XZ, relativa ao yaw)
    let forward = Vec3::new(-pl.yaw.sin(), 0.0, -pl.yaw.cos());
    let right = Vec3::new(-forward.z, 0.0, forward.x);
    let key = |a: KeyCode, b: KeyCode| if keys.pressed(a) || keys.pressed(b) { 1.0 } else { 0.0 };
    let mut f = key(KeyCode::KeyW, KeyCode::ArrowUp) - key(KeyCode::KeyS, KeyCode::ArrowDown);
    let mut r = key(KeyCode::KeyD, KeyCode::ArrowRight) - key(KeyCode::KeyA, KeyCode::ArrowLeft);
    let mut sprint = keys.pressed(KeyCode::ShiftLeft) || keys.pressed(KeyCode::ShiftRight);
    let pace = crate::pace::pace();
    let mut jump = keys.just_pressed(KeyCode::Space) || (pace.auto_hop && keys.pressed(KeyCode::Space));
    if let Some(g) = pad {
        if move_stick != Vec2::ZERO {
            f = move_stick.y;
            r = move_stick.x;
        }
        // Correr: segurar o gatilho esquerdo, ou clicar o analógico (fica ligado
        // até parar de andar para a frente).
        if g.just_pressed(GamepadButton::LeftThumb) {
            pl.sprint_latched = !pl.sprint_latched;
        }
        if f < 0.25 {
            pl.sprint_latched = false;
        }
        sprint |= pl.sprint_latched || g.pressed(GamepadButton::LeftTrigger2);
        jump |= g.just_pressed(GamepadButton::South) || (pace.auto_hop && g.pressed(GamepadButton::South));
    }
    let mut wish = forward * f + right * r;
    if wish.length_squared() > 1.0 {
        wish = wish.normalize();
    }
    let sprinting = sprint && f > 0.0;
    // Poça do Faxineiro deixa mais lento.
    let slow = enemies.slow_at(tf.translation - Vec3::Y * P::EYE_HEIGHT);
    wish *= if sprinting { pace.sprint_speed } else { pace.walk_speed } * pl.hop_boost * slow;

    // Embalo do pulo encadeado: some se ficar parado no chão.
    if pl.on_ground {
        pl.ground_time += dt;
        if pl.ground_time > 0.2 {
            pl.hop_boost = (pl.hop_boost - dt * 2.5).max(1.0);
        }
    }

    let has_wish = wish.length_squared() > 0.0;
    let accel = if pl.on_ground { pace.acceleration } else { pace.air_acceleration };
    if pl.on_ground || has_wish {
        let max_dv = accel * dt;
        let dvx = wish.x - pl.velocity.x;
        let dvz = wish.z - pl.velocity.z;
        let len = dvx.hypot(dvz);
        let k = if len > max_dv { max_dv / len } else { 1.0 };
        pl.velocity.x += dvx * k;
        pl.velocity.z += dvz * k;
    }

    // --- pulo e gravidade
    pl.jumped = false;
    if pl.on_ground && jump {
        // Pulo logo ao pousar, já em movimento: ganha embalo (até hop_max).
        if pace.hop_gain > 0.0 && pl.ground_time < 0.12 && has_wish {
            pl.hop_boost = (pl.hop_boost + pace.hop_gain).min(pace.hop_max);
        }
        pl.velocity.y = pace.jump_speed;
        pl.on_ground = false;
        pl.ground_time = 0.0;
        pl.jumped = true;
        crate::audio::play(crate::audio::Sfx::Jump);
    }

    // --- integra e resolve colisões, um eixo por vez
    let was_ground = pl.on_ground;
    let fall_speed = pl.velocity.y;
    // Em sub-passos curtos: com FPS baixo o deslocamento do quadro inteiro
    // passaria de uma parede fina ou de uma plataforma (igual à web).
    let mut pos = tf.translation;
    integrate(&mut pos, &mut pl, dt, pace.gravity, &level.colliders, level.player_bound);
    tf.translation = pos;

    // Pouso de uma queda de verdade e passos a cada 2,3 m no chão.
    use crate::audio::{Sfx, play_with};
    if !was_ground && pl.on_ground && fall_speed < -5.0 {
        play_with(Sfx::Land, None, (-fall_speed / 12.0).min(1.2), 1.0);
    }
    let h_speed = pl.velocity.x.hypot(pl.velocity.z);
    if pl.on_ground && h_speed > 1.5 {
        pl.step_distance += h_speed * dt;
        if pl.step_distance >= 2.3 {
            pl.step_distance -= 2.3;
            play_with(Sfx::Step, None, if sprinting { 1.2 } else { 0.9 }, 1.0);
        }
    } else if pl.on_ground {
        pl.step_distance = 2.3 * 0.6;
    }
}

/// Move o jogador `dt` segundos pela velocidade atual, com gravidade e colisões.
fn integrate(pos: &mut Vec3, pl: &mut Player, dt: f32, gravity: f32, colliders: &[Aabb], bound: f32) {
    // dt inválido estragaria a posição; acima do teto, os 16 sub-passos de 0,1 m
    // não cobririam o quadro e uma parede fina poderia ser atravessada.
    if !dt.is_finite() || dt <= 0.0 {
        return;
    }
    let dt = dt.min(P::MAX_DELTA);
    let travel = pl.velocity.x.hypot(pl.velocity.z).max(pl.velocity.y.abs()) * dt;
    let steps = ((travel / MAX_SUBSTEP).ceil() as usize).clamp(1, MAX_SUBSTEPS);
    let h = dt / steps as f32;
    for _ in 0..steps {
        pos.x += pl.velocity.x * h;
        resolve_horizontal(pos, pl, colliders, bound);
        pos.z += pl.velocity.z * h;
        resolve_horizontal(pos, pl, colliders, bound);
        // Gravidade integrada exata: a altura do pulo é a mesma em qualquer FPS.
        pos.y += pl.velocity.y * h - 0.5 * gravity * h * h;
        pl.velocity.y -= gravity * h;
        resolve_vertical(pos, pl, colliders);
    }
}

fn resolve_horizontal(pos: &mut Vec3, pl: &mut Player, colliders: &[Aabb], bound: f32) {
    let rad = P::RADIUS;
    let head = pos.y + 0.1;
    let step_tolerance = 0.05;
    for b in colliders {
        let feet = pos.y - P::EYE_HEIGHT;
        if b.max.y <= feet + step_tolerance || b.min.y >= head {
            continue;
        }
        // Degrau: borda baixa o bastante sobe sozinha, em vez de bloquear.
        let rise = b.max.y - feet;
        // Sem espaço para a cabeça em cima do degrau: ele bloqueia como parede.
        if rise <= P::STEP_HEIGHT && b.min.y <= feet + 0.1 && headroom_at(*pos, b.max.y, colliders) {
            let cxs = pos.x.clamp(b.min.x, b.max.x);
            let czs = pos.z.clamp(b.min.z, b.max.z);
            let ddx = pos.x - cxs;
            let ddz = pos.z - czs;
            if ddx * ddx + ddz * ddz < rad * rad * 0.8 {
                pos.y = b.max.y + P::EYE_HEIGHT;
                if pl.velocity.y < 0.0 {
                    pl.velocity.y = 0.0;
                }
                continue;
            }
            if ddx * ddx + ddz * ddz < rad * rad {
                continue;
            }
        }

        let cx = pos.x.clamp(b.min.x, b.max.x);
        let cz = pos.z.clamp(b.min.z, b.max.z);
        let mut dx = pos.x - cx;
        let mut dz = pos.z - cz;
        let d2 = dx * dx + dz * dz;
        if d2 >= rad * rad {
            continue;
        }
        if d2 > 1e-8 {
            let d = d2.sqrt();
            let push = rad - d;
            dx /= d;
            dz /= d;
            pos.x += dx * push;
            pos.z += dz * push;
            let vn = pl.velocity.x * dx + pl.velocity.z * dz;
            if vn < 0.0 {
                pl.velocity.x -= vn * dx;
                pl.velocity.z -= vn * dz;
            }
        } else {
            // Centro dentro da caixa: sai pela face mais próxima.
            let mut exits = [
                (pos.x - b.min.x, -1.0, 0.0),
                (b.max.x - pos.x, 1.0, 0.0),
                (pos.z - b.min.z, 0.0, -1.0),
                (b.max.z - pos.z, 0.0, 1.0),
            ];
            exits.sort_by(|a, c| a.0.total_cmp(&c.0));
            let (d, ex, ez) = exits[0];
            pos.x += ex * (d + rad);
            pos.z += ez * (d + rad);
        }
    }
    let lim = bound - rad;
    pos.x = pos.x.clamp(-lim, lim);
    pos.z = pos.z.clamp(-lim, lim);
}

/// Cabe o jogador em pé com os pés em `feet` (nenhuma caixa entre os pés e a cabeça)?
fn headroom_at(pos: Vec3, feet: f32, colliders: &[Aabb]) -> bool {
    let r2 = P::RADIUS * P::RADIUS * 0.8;
    let head = feet + P::EYE_HEIGHT + 0.1;
    !colliders.iter().any(|b| {
        if b.min.y >= head || b.max.y <= feet + 0.05 {
            return false;
        }
        let dx = pos.x - pos.x.clamp(b.min.x, b.max.x);
        let dz = pos.z - pos.z.clamp(b.min.z, b.max.z);
        dx * dx + dz * dz < r2
    })
}

fn resolve_vertical(pos: &mut Vec3, pl: &mut Player, colliders: &[Aabb]) {
    let rad = P::RADIUS;
    let mut ground_y: f32 = 0.0;
    let mut ceiling_y = f32::INFINITY;
    let feet = pos.y - P::EYE_HEIGHT;
    let head = pos.y + 0.1;
    for b in colliders {
        let cx = pos.x.clamp(b.min.x, b.max.x);
        let cz = pos.z.clamp(b.min.z, b.max.z);
        let dx = pos.x - cx;
        let dz = pos.z - cz;
        if dx * dx + dz * dz >= rad * rad * 0.8 {
            continue;
        }
        if b.max.y <= feet + 0.3 && b.max.y > ground_y {
            ground_y = b.max.y;
        }
        if b.min.y >= head - 0.3 && b.min.y < ceiling_y {
            ceiling_y = b.min.y;
        }
    }
    if pl.velocity.y > 0.0 && head > ceiling_y {
        pos.y = ceiling_y - 0.1;
        pl.velocity.y = 0.0;
    }
    if pos.y - P::EYE_HEIGHT <= ground_y {
        pos.y = ground_y + P::EYE_HEIGHT;
        pl.velocity.y = 0.0;
        pl.on_ground = true;
    } else {
        if !pl.on_ground {
            pl.ground_time = 0.0;
        }
        pl.on_ground = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FPS: [f32; 4] = [144.0, 60.0, 30.0, 20.0];
    const EYE: f32 = P::EYE_HEIGHT;

    fn aabb(min: [f32; 3], max: [f32; 3]) -> Aabb {
        Aabb { min: Vec3::from(min), max: Vec3::from(max) }
    }

    #[test]
    fn nao_atravessa_parede_fina_em_nenhum_fps() {
        let wall = [aabb([0.0, 0.0, -5.0], [0.15, 3.0, 5.0])];
        for fps in FPS {
            let mut pl = Player::new(0.0);
            let mut pos = Vec3::new(-1.2, EYE, 0.0);
            for _ in 0..(fps * 0.5) as usize {
                pl.velocity.x = 17.5;
                integrate(&mut pos, &mut pl, 1.0 / fps, 24.0, &wall, 40.0);
            }
            assert!(pos.x < 0.0, "{fps} FPS: atravessou (x = {})", pos.x);
        }
    }

    #[test]
    fn pousa_em_plataforma_fina_em_nenhum_fps() {
        let slab = [aabb([-2.0, 2.8, -2.0], [2.0, 3.0, 2.0])];
        for fps in FPS {
            let mut pl = Player::new(0.0);
            pl.on_ground = false;
            let mut pos = Vec3::new(0.0, 3.0 + 4.0 + EYE, 0.0);
            for _ in 0..(fps * 1.5) as usize {
                integrate(&mut pos, &mut pl, 1.0 / fps, 18.0, &slab, 40.0);
            }
            assert!((pos.y - EYE - 3.0).abs() < 0.01, "{fps} FPS: pés em {}", pos.y - EYE);
            assert!(pl.on_ground);
        }
    }

    #[test]
    fn pulo_tem_a_mesma_altura_em_qualquer_fps() {
        for fps in FPS {
            let mut pl = Player::new(0.0);
            pl.velocity.y = 6.2;
            pl.on_ground = false;
            let mut pos = Vec3::new(0.0, EYE, 0.0);
            let mut apex: f32 = 0.0;
            for _ in 0..(fps * 1.5) as usize {
                integrate(&mut pos, &mut pl, 1.0 / fps, 18.0, &[], 40.0);
                apex = apex.max(pos.y - EYE);
            }
            assert!((apex - 6.2 * 6.2 / 36.0).abs() < 0.01, "{fps} FPS: pulo de {apex}");
        }
    }

    #[test]
    fn nao_atravessa_parede_num_quadro_longo() {
        let wall = [aabb([0.0, 0.0, -5.0], [0.15, 3.0, 5.0])];
        let mut pl = Player::new(0.0);
        let mut pos = Vec3::new(-0.6, EYE, 0.0);
        pl.velocity.x = 17.5;
        integrate(&mut pos, &mut pl, 1.0, 24.0, &wall, 40.0);
        assert!(pos.x < 0.0, "atravessou (x = {})", pos.x);
    }

    #[test]
    fn dt_invalido_nao_estraga_a_posicao() {
        let mut pl = Player::new(0.0);
        pl.velocity.x = 5.0;
        let mut pos = Vec3::new(0.0, EYE, 0.0);
        for dt in [f32::NAN, f32::INFINITY, -1.0, 0.0] {
            integrate(&mut pos, &mut pl, dt, 18.0, &[], 40.0);
        }
        assert_eq!(pos, Vec3::new(0.0, EYE, 0.0));
    }

    #[test]
    fn sobe_degrau_baixo_e_nao_sobe_com_teto_em_cima() {
        let step = aabb([0.0, 0.0, -2.0], [4.0, 0.4, 2.0]);
        let ceiling = aabb([0.0, 2.0, -2.0], [4.0, 2.5, 2.0]);
        for (colliders, expected) in [(vec![step], 0.4), (vec![step, ceiling], 0.0)] {
            let mut pl = Player::new(0.0);
            let mut pos = Vec3::new(-1.0, EYE, 0.0);
            for _ in 0..30 {
                pl.velocity.x = 5.0;
                integrate(&mut pos, &mut pl, 1.0 / 60.0, 18.0, &colliders, 40.0);
            }
            assert!((pos.y - EYE - expected).abs() < 0.01, "pés em {} (esperado {expected})", pos.y - EYE);
            if expected == 0.0 {
                assert!(pos.x < 0.0, "entrou embaixo do teto (x = {})", pos.x);
            }
        }
    }
}
