//! Textos do jogo em português e inglês (porta de `src/game/i18n`).
//! O idioma vem do sistema; o seletor nos ajustes entra com os menus.

use std::sync::OnceLock;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Lang {
    Pt,
    En,
}

pub struct Strings {
    pub health: &'static str,
    pub reloading: &'static str,
    pub charge: &'static str,
    pub weapons: [&'static str; 4],
    /// Modelos com `{n}` e `{t}` (use `fill`).
    pub wave: &'static str,
    pub wave_of: &'static str,
    pub enemies_left: &'static str,
    pub next_wave_in: &'static str,
    pub last_wave: &'static str,
    pub wave_cleared: &'static str,
    pub healed_and_ammo: &'static str,
    pub ammo_restocked: &'static str,
    pub health_gained: &'static str,
    pub station_defended: &'static str,
    pub you_fell: &'static str,
    pub level: &'static str,
    pub level_name: &'static str,
    pub difficulty: &'static str,
    pub normal: &'static str,
    pub waves_cleared: &'static str,
    pub kills: &'static str,
    pub accuracy: &'static str,
    pub damage_taken: &'static str,
    pub time: &'static str,
    pub play_again: &'static str,
}

/// Troca `{n}` e `{t}` no modelo.
pub fn fill(template: &str, n: impl std::fmt::Display, t: impl std::fmt::Display) -> String {
    template.replace("{n}", &n.to_string()).replace("{t}", &t.to_string())
}

const PT: Strings = Strings {
    health: "VIDA",
    reloading: "RECARREGANDO",
    charge: "CARGA",
    weapons: ["RIFLE DE ENERGIA", "ESPALHADOR", "LANÇA-ARCO", "MORTEIRO DE PLASMA"],
    wave: "ONDA {n}",
    wave_of: "ONDA {n}/{t}",
    enemies_left: "{n} inimigos restantes",
    next_wave_in: "PRÓXIMA ONDA EM",
    last_wave: "Última onda",
    wave_cleared: "ONDA CONCLUÍDA",
    healed_and_ammo: "+{n} de vida - munição reposta",
    ammo_restocked: "Munição reposta",
    health_gained: "+{n} DE VIDA",
    station_defended: "ESTAÇÃO DEFENDIDA",
    you_fell: "VOCÊ CAIU",
    level: "Fase",
    level_name: "Vigília",
    difficulty: "Dificuldade",
    normal: "Normal",
    waves_cleared: "Ondas concluídas",
    kills: "Inimigos abatidos",
    accuracy: "Precisão",
    damage_taken: "Dano recebido",
    time: "Tempo",
    play_again: "Jogar novamente",
};

const EN: Strings = Strings {
    health: "HEALTH",
    reloading: "RELOADING",
    charge: "CHARGE",
    weapons: ["ENERGY RIFLE", "SCATTERGUN", "ARC LANCE", "PLASMA MORTAR"],
    wave: "WAVE {n}",
    wave_of: "WAVE {n}/{t}",
    enemies_left: "{n} enemies left",
    next_wave_in: "NEXT WAVE IN",
    last_wave: "Final wave",
    wave_cleared: "WAVE CLEARED",
    healed_and_ammo: "+{n} health - ammo restocked",
    ammo_restocked: "Ammo restocked",
    health_gained: "+{n} HEALTH",
    station_defended: "STATION DEFENDED",
    you_fell: "YOU FELL",
    level: "Level",
    level_name: "Vigil",
    difficulty: "Difficulty",
    normal: "Normal",
    waves_cleared: "Waves cleared",
    kills: "Kills",
    accuracy: "Accuracy",
    damage_taken: "Damage taken",
    time: "Time",
    play_again: "Play again",
};

static LANG: OnceLock<Lang> = OnceLock::new();

/// Português quando o sistema está em português; inglês nos outros casos.
pub fn lang() -> Lang {
    *LANG.get_or_init(|| {
        let forced = std::env::var("NIGHT_SHIFT_LANG").ok();
        let tag = forced.or_else(sys_locale::get_locale).unwrap_or_default().to_lowercase();
        if tag.starts_with("pt") { Lang::Pt } else { Lang::En }
    })
}

pub fn t() -> &'static Strings {
    match lang() {
        Lang::Pt => &PT,
        Lang::En => &EN,
    }
}
