//! Captura de tela para testes. Sem as variáveis abaixo, não faz nada.
//! - `NIGHT_SHIFT_SHOT=arquivo.png`: salva um quadro e fecha o jogo.
//! - `NIGHT_SHIFT_SHOT_FRAME=n`: em que quadro salvar (padrão 40).
//! - `NIGHT_SHIFT_WEAPON=0..3`: troca de arma no começo.
//! - `NIGHT_SHIFT_FIRE=n`: segura o gatilho a partir do quadro n.
//! - `NIGHT_SHIFT_TOGGLE_HD=n`: no quadro n troca a resolução (Retrô <-> Full HD).
//! Outros, em `game.rs` e `combat.rs`: `NIGHT_SHIFT_WAVE=n` (começa na onda n),
//! `NIGHT_SHIFT_SHOWCASE=1` (um de cada inimigo na frente), `NIGHT_SHIFT_FREEZE=1`
//! (inimigos parados) e `NIGHT_SHIFT_RESULT=victory|defeat` (tela de resultado).

use bevy::app::AppExit;
use bevy::prelude::*;
use bevy::render::view::screenshot::{Screenshot, save_to_disk};

use crate::weapon::Arsenal;

fn env_u32(name: &str) -> Option<u32> {
    std::env::var(name).ok().and_then(|v| v.parse().ok())
}

pub fn auto_screenshot(
    mut commands: Commands,
    mut frame: Local<u32>,
    mut exit: MessageWriter<AppExit>,
    mut arsenal: ResMut<Arsenal>,
) {
    let Ok(path) = std::env::var("NIGHT_SHIFT_SHOT") else { return };
    *frame += 1;
    let at = env_u32("NIGHT_SHIFT_SHOT_FRAME").unwrap_or(40);
    if *frame == 3
        && let Some(w) = env_u32("NIGHT_SHIFT_WEAPON")
    {
        arsenal.select(w as usize);
    }
    if env_u32("NIGHT_SHIFT_TOGGLE_HD") == Some(*frame) {
        let mut s = crate::settings::get();
        s.full_hd = !s.full_hd;
        crate::settings::set(s);
    }
    if let Some(f) = env_u32("NIGHT_SHIFT_FIRE") {
        arsenal.test_fire = *frame >= f;
    }
    if *frame == at {
        commands.spawn(Screenshot::primary_window()).observe(save_to_disk(path));
    }
    if *frame == at + 30 {
        exit.write(AppExit::Success);
    }
}
