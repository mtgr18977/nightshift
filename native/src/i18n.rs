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
}

const PT: Strings = Strings {
    health: "VIDA",
    reloading: "RECARREGANDO",
    charge: "CARGA",
    weapons: ["RIFLE DE ENERGIA", "ESPALHADOR", "LANÇA-ARCO", "MORTEIRO DE PLASMA"],
};

const EN: Strings = Strings {
    health: "HEALTH",
    reloading: "RELOADING",
    charge: "CHARGE",
    weapons: ["ENERGY RIFLE", "SCATTERGUN", "ARC LANCE", "PLASMA MORTAR"],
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
