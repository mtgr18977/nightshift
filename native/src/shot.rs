//! Captura de tela para testes: `NIGHT_SHIFT_SHOT=arquivo.png` salva um quadro
//! depois de alguns instantes e fecha o jogo. Sem a variável, não faz nada.

use bevy::app::AppExit;
use bevy::prelude::*;
use bevy::render::view::screenshot::{Screenshot, save_to_disk};

pub fn auto_screenshot(mut commands: Commands, mut frame: Local<u32>, mut exit: MessageWriter<AppExit>) {
    let Ok(path) = std::env::var("NIGHT_SHIFT_SHOT") else { return };
    *frame += 1;
    if *frame == 40 {
        commands.spawn(Screenshot::primary_window()).observe(save_to_disk(path));
    }
    if *frame == 70 {
        exit.write(AppExit::Success);
    }
}
