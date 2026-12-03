//! Progresso salvo em 3 perfis (porta de `src/game/levels/progress.ts`).
//! Cada perfil é um arquivo JSON na pasta de dados do sistema, em `NightShift/`:
//! Mac `~/Library/Application Support/NightShift`, Windows `%APPDATA%\NightShift`,
//! Linux `~/.local/share/NightShift`. Se não der para gravar, o jogo segue só na memória.
//!
//! Regras:
//!  - Fase 1 sempre liberada; cada fase vencida (em qualquer dificuldade) libera a próxima.
//!  - Pesadelo libera quando todas as fases foram vencidas no Difícil (ou no Pesadelo).
//!  - Cada perfil guarda também um ponto salvo da partida em andamento (Continuar).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use bevy::prelude::*;
use serde::{Deserialize, Serialize};

pub const SLOT_COUNT: usize = 3;
/// Arenas na ordem da campanha (de `data/chapters.json`).
pub static LEVEL_IDS: std::sync::LazyLock<Vec<&'static str>> = std::sync::LazyLock::new(|| crate::levels::levels().iter().map(|l| l.id.as_str()).collect());
pub const DIFF_IDS: [&str; 4] = ["facil", "normal", "dificil", "pesadelo"];

#[derive(Serialize, Deserialize, Clone, Copy, Default, Debug)]
pub struct WeaponSave {
    pub ammo: u32,
    pub reserve: f32,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct StatsSave {
    pub kills: u32,
    pub shots_fired: u32,
    pub shots_hit: u32,
    pub damage_taken: f32,
    pub time_seconds: f32,
}

/// Partida em andamento: o que o Continuar recupera.
#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Checkpoint {
    pub level: String,
    pub difficulty: String,
    pub pace: String,
    /// Ondas já concluídas (a próxima começa depois de uma contagem).
    pub waves_done: u32,
    pub health: f32,
    /// Onde o jogador estava (olhos) e para onde olhava.
    pub pos: [f32; 3],
    pub yaw: f32,
    pub weapon: usize,
    pub ammo: Vec<WeaponSave>,
    pub stats: StatsSave,
    /// Estado do objetivo da fase (colmeias, válvulas, núcleos, chefe).
    #[serde(default)]
    pub objective: Vec<f32>,
    /// Quando foi salvo (segundos desde 1970).
    pub saved_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
struct Data {
    /// Por fase, as dificuldades em que ela já foi vencida.
    cleared: BTreeMap<String, Vec<String>>,
    last_level: Option<String>,
    last_difficulty: Option<String>,
    pace: Option<String>,
    checkpoint: Option<Checkpoint>,
    touched_at: Option<u64>,
    /// Nome que o jogador deu ao perfil (None = "Perfil N").
    #[serde(default)]
    name: Option<String>,
    /// Arenas cuja caneca já foi achada.
    #[serde(default)]
    mugs: Vec<String>,
    /// Capítulo jogado arena após arena (para o resumo no fim).
    #[serde(default)]
    run: Option<ChapterRun>,
    /// Melhor tempo de cada capítulo, por dificuldade (s).
    #[serde(default)]
    chapter_best: BTreeMap<String, BTreeMap<String, f32>>,
}

/// Soma de um capítulo jogado em sequência, desde a primeira arena.
#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct ChapterRun {
    pub chapter: String,
    pub difficulty: String,
    /// Próxima arena esperada (0..).
    pub next: usize,
    pub time: f32,
    pub kills: u32,
    pub shots_fired: u32,
    pub shots_hit: u32,
    pub damage_taken: f32,
}

/// Capítulo completo: a soma, o recorde e se este é um recorde novo.
pub struct ChapterDone {
    pub run: ChapterRun,
    pub best: f32,
    pub record: bool,
}

/// Resumo de um perfil para a tela de perfis.
pub struct SlotSummary {
    pub slot: usize,
    pub name: Option<String>,
    pub empty: bool,
    pub cleared: usize,
    pub checkpoint: Option<Checkpoint>,
    pub touched_at: Option<u64>,
}

/// Tamanho máximo do nome de um perfil.
pub const PROFILE_NAME_MAX: usize = 12;

/// Um caractere que a fonte do jogo desenha, já em maiúscula (None = não entra no nome).
pub fn name_char(c: char) -> Option<char> {
    let up = c.to_uppercase().next()?;
    (up.is_ascii_uppercase() || up.is_ascii_digit() || "ÁÀÂÃÉÊÍÓÔÕÚÇ .'-".contains(up)).then_some(up)
}

/// Nome de perfil só com o que a fonte desenha, espaços simples e até 12 caracteres (igual à web).
pub fn clean_profile_name(raw: &str) -> String {
    let only: String = raw.chars().filter_map(name_char).collect();
    let words: Vec<&str> = only.split(' ').filter(|w| !w.is_empty()).collect();
    words.join(" ").chars().take(PROFILE_NAME_MAX).collect::<String>().trim().to_string()
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Pasta de dados do jogo (criada na hora de gravar).
pub fn data_dir() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("NIGHT_SHIFT_DATA") {
        return Some(PathBuf::from(p));
    }
    dirs::data_dir().map(|d| d.join("NightShift"))
}

fn file_for(slot: usize) -> Option<PathBuf> {
    data_dir().map(|d| d.join(format!("profile{}.json", slot + 1)))
}

fn read(slot: usize) -> Option<Data> {
    let raw = std::fs::read_to_string(file_for(slot)?).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn write_file(name: &str, text: &str) {
    let Some(dir) = data_dir() else { return };
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    // Grava num arquivo ao lado e troca, para não deixar um JSON pela metade.
    let tmp = dir.join(format!("{name}.tmp"));
    if std::fs::write(&tmp, text).is_ok() {
        let _ = std::fs::rename(&tmp, dir.join(name));
    }
}

#[derive(Resource)]
pub struct Progress {
    data: Data,
    slot: usize,
}

impl Default for Progress {
    fn default() -> Self {
        let slot = data_dir()
            .and_then(|d| std::fs::read_to_string(d.join("slot.txt")).ok())
            .and_then(|s| s.trim().parse::<usize>().ok())
            .filter(|s| *s < SLOT_COUNT)
            .unwrap_or(0);
        let mut p = Self { data: Data::default(), slot: 0 };
        p.load(slot);
        p
    }
}

impl Progress {
    pub fn slot(&self) -> usize {
        self.slot
    }

    /// Troca de perfil: recarrega tudo daquele perfil.
    pub fn load(&mut self, slot: usize) {
        self.slot = slot;
        self.data = read(slot).unwrap_or_default();
        write_file("slot.txt", &slot.to_string());
    }

    pub fn summaries(&self) -> Vec<SlotSummary> {
        (0..SLOT_COUNT)
            .map(|slot| {
                let d = if slot == self.slot { Some(self.data.clone()) } else { read(slot) };
                let cleared = d.as_ref().map(|d| LEVEL_IDS.iter().filter(|id| d.cleared.get(**id).is_some_and(|c| !c.is_empty())).count()).unwrap_or(0);
                let empty = d.as_ref().is_none_or(|d| cleared == 0 && d.checkpoint.is_none() && d.touched_at.is_none() && d.name.is_none());
                SlotSummary {
                    slot,
                    name: d.as_ref().and_then(|d| d.name.clone()),
                    empty,
                    cleared,
                    checkpoint: d.as_ref().and_then(|d| d.checkpoint.clone()),
                    touched_at: d.as_ref().and_then(|d| d.touched_at),
                }
            })
            .collect()
    }

    /// Nome do perfil em uso (None = sem nome).
    pub fn name(&self) -> Option<&str> {
        self.data.name.as_deref()
    }

    /// Nome de um perfil (o em uso ou outro). Vazio volta para "Perfil N".
    pub fn profile_name(&self, slot: usize) -> Option<String> {
        if slot == self.slot { self.data.name.clone() } else { read(slot).and_then(|d| d.name) }
    }

    /// Dá nome a um perfil (o em uso ou outro). Nome vazio volta para "Perfil N".
    pub fn rename(&mut self, slot: usize, raw: &str) {
        let name = clean_profile_name(raw);
        let name = if name.is_empty() { None } else { Some(name) };
        if slot == self.slot {
            self.data.name = name;
            self.save();
        } else {
            let mut d = read(slot).unwrap_or_default();
            d.name = name;
            if let Ok(text) = serde_json::to_string_pretty(&d) {
                write_file(&format!("profile{}.json", slot + 1), &text);
            }
        }
    }

    /// Apaga um perfil inteiro (progresso e ponto salvo).
    pub fn erase(&mut self, slot: usize) {
        if let Some(f) = file_for(slot) {
            let _ = std::fs::remove_file(f);
        }
        if slot == self.slot {
            self.data = Data::default();
        }
    }

    pub fn cleared_count(&self) -> usize {
        LEVEL_IDS.iter().filter(|id| !self.cleared_on(id).is_empty()).count()
    }

    pub fn is_level_unlocked(&self, i: usize) -> bool {
        if std::env::var("NIGHT_SHIFT_UNLOCK").is_ok() {
            return true;
        }
        i == 0 || (i < LEVEL_IDS.len() && !self.cleared_on(LEVEL_IDS[i - 1]).is_empty())
    }

    pub fn cleared_on(&self, id: &str) -> &[String] {
        self.data.cleared.get(id).map(|v| v.as_slice()).unwrap_or(&[])
    }

    pub fn nightmare_unlocked(&self) -> bool {
        LEVEL_IDS.iter().all(|id| self.cleared_on(id).iter().any(|d| d == "dificil" || d == "pesadelo"))
    }

    /// Registra a vitória (e apaga o ponto salvo). Devolve true se isto acabou de liberar o Pesadelo.
    pub fn record_clear(&mut self, id: &str, difficulty: &str) -> bool {
        let before = self.nightmare_unlocked();
        let list = self.data.cleared.entry(id.to_string()).or_default();
        if !list.iter().any(|d| d == difficulty) {
            list.push(difficulty.to_string());
        }
        self.data.checkpoint = None;
        self.save();
        !before && self.nightmare_unlocked()
    }

    pub fn has_mug(&self, id: &str) -> bool {
        self.data.mugs.iter().any(|m| m == id)
    }
    /// Guarda a caneca achada. Devolve quantas das `ids` já foram achadas.
    pub fn add_mug(&mut self, id: &str, ids: &[&str]) -> usize {
        if !self.has_mug(id) {
            self.data.mugs.push(id.to_string());
        }
        self.save();
        self.mug_count(ids)
    }
    pub fn mug_count(&self, ids: &[&str]) -> usize {
        ids.iter().filter(|id| self.has_mug(id)).count()
    }

    /// Arena `arena` (0..) do capítulo vencida: soma ao capítulo se veio em
    /// sequência desde a primeira. Na última, devolve o capítulo completo (e
    /// guarda o recorde); antes disso, None. `t` = (tempo, abates, tiros, acertos, dano).
    pub fn record_arena(&mut self, chapter: &str, arena: usize, last: usize, difficulty: &str, t: (f32, u32, u32, u32, f32)) -> Option<ChapterDone> {
        let mut run = if arena == 0 {
            Some(ChapterRun { chapter: chapter.to_string(), difficulty: difficulty.to_string(), ..default() })
        } else {
            self.data.run.take().filter(|r| r.chapter == chapter && r.difficulty == difficulty && r.next == arena)
        };
        let Some(r) = run.as_mut() else {
            self.data.run = None;
            self.save();
            return None;
        };
        r.next = arena + 1;
        r.time += t.0;
        r.kills += t.1;
        r.shots_fired += t.2;
        r.shots_hit += t.3;
        r.damage_taken += t.4;
        if arena < last {
            self.data.run = run;
            self.save();
            return None;
        }
        let r = run.unwrap_or_default();
        self.data.run = None;
        let by = self.data.chapter_best.entry(chapter.to_string()).or_default();
        let before = by.get(difficulty).copied();
        let record = before.is_none_or(|b| r.time < b);
        if record {
            by.insert(difficulty.to_string(), r.time);
        }
        let best = by.get(difficulty).copied().unwrap_or(r.time);
        self.save();
        Some(ChapterDone { run: r, best, record })
    }

    pub fn last_level(&self) -> Option<&str> {
        self.data.last_level.as_deref()
    }
    pub fn last_difficulty(&self) -> Option<&str> {
        self.data.last_difficulty.as_deref()
    }
    pub fn remember(&mut self, level: &str, difficulty: &str) {
        self.data.last_level = Some(level.to_string());
        self.data.last_difficulty = Some(difficulty.to_string());
        self.save();
    }

    pub fn pace(&self) -> Option<&str> {
        self.data.pace.as_deref()
    }
    pub fn set_pace(&mut self, id: &str) {
        self.data.pace = Some(id.to_string());
        self.save();
    }

    pub fn checkpoint(&self) -> Option<&Checkpoint> {
        self.data.checkpoint.as_ref()
    }
    pub fn save_checkpoint(&mut self, c: Checkpoint) {
        self.data.checkpoint = Some(c);
        self.save();
    }
    pub fn clear_checkpoint(&mut self) {
        if self.data.checkpoint.take().is_some() {
            self.save();
        }
    }

    fn save(&mut self) {
        self.data.touched_at = Some(now());
        if let Ok(text) = serde_json::to_string_pretty(&self.data) {
            write_file(&format!("profile{}.json", self.slot + 1), &text);
        }
    }
}

/// "hoje 14:05", "ontem 09:30" ou a data, no fuso do sistema (aproximado pelo horário local).
pub fn when(ts: u64) -> String {
    let pt = crate::i18n::lang() == crate::i18n::Lang::Pt;
    let off = local_offset_secs();
    let local = ts as i64 + off;
    let today = (now() as i64 + off).div_euclid(86400);
    let day = local.div_euclid(86400);
    let secs = local.rem_euclid(86400);
    let hm = format!("{:02}:{:02}", secs / 3600, (secs % 3600) / 60);
    if day == today {
        format!("{} {hm}", if pt { "hoje" } else { "today" })
    } else if day == today - 1 {
        format!("{} {hm}", if pt { "ontem" } else { "yesterday" })
    } else {
        let (y, m, d) = civil(day);
        if pt { format!("{d:02}/{m:02}/{y} {hm}") } else { format!("{m:02}/{d:02}/{y} {hm}") }
    }
}

/// Dias desde 1970 → (ano, mês, dia).
fn civil(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// Diferença do fuso local em segundos (TZ do sistema, quando der para saber).
fn local_offset_secs() -> i64 {
    static OFF: std::sync::OnceLock<i64> = std::sync::OnceLock::new();
    *OFF.get_or_init(compute_offset)
}

fn compute_offset() -> i64 {
    #[cfg(unix)]
    {
        if let Ok(out) = std::process::Command::new("date").arg("+%z").output() {
            let s = String::from_utf8_lossy(&out.stdout);
            let s = s.trim();
            if s.len() == 5 {
                let sign = if s.starts_with('-') { -1 } else { 1 };
                let h: i64 = s[1..3].parse().unwrap_or(0);
                let m: i64 = s[3..5].parse().unwrap_or(0);
                return sign * (h * 3600 + m * 60);
            }
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nome_do_perfil_igual_a_web() {
        assert_eq!(clean_profile_name("  joão  da   silva "), "JOÃO DA SILV");
        assert_eq!(clean_profile_name("Ana_💥#2"), "ANA2");
        assert_eq!(clean_profile_name("   "), "");
    }

    /// Tudo num teste só: a pasta de dados vem de uma variável de ambiente.
    #[test]
    fn perfis_liberam_fases_e_guardam_nome() {
        let dir = std::env::temp_dir().join(format!("nightshift-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        // SAFETY: só este teste mexe na variável.
        unsafe { std::env::set_var("NIGHT_SHIFT_DATA", &dir) };
        let mut p = Progress::default();
        assert!(p.is_level_unlocked(0));
        assert!(!p.is_level_unlocked(1));
        p.record_clear(LEVEL_IDS[0], "normal");
        assert!(p.is_level_unlocked(1));

        p.rename(2, "paulo");
        assert_eq!(p.slot(), 0);
        assert_eq!(p.name(), None);
        let s = &p.summaries()[2];
        assert_eq!(s.name.as_deref(), Some("PAULO"));
        assert!(!s.empty);
        p.load(2);
        assert_eq!(p.name(), Some("PAULO"));
        p.rename(2, "");
        assert_eq!(p.name(), None);
        p.erase(2);
        p.load(0);
        assert!(p.is_level_unlocked(1), "o progresso do perfil 1 continua salvo");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
