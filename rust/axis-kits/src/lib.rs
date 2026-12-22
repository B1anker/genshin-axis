pub mod aino;
pub mod albedo;
pub mod amber;
pub mod api;
pub mod barbara;
pub mod bennett;
pub mod chasca;
pub mod citlali;
pub mod collei;
pub mod columbina;
pub mod common;
pub mod dahlia;
pub mod diluc;
pub mod diona;
pub mod durin;
pub mod eula;
pub mod fischl;
pub mod flins;
pub mod iansan;
pub mod ifa;
pub mod illuga;
pub mod ineffa;
pub mod jahoda;
pub mod jean;
pub mod kaeya;
pub mod kinich;
pub mod klee;
pub mod lauma;
pub mod linnea;
pub mod lisa;
pub mod lohen;
pub mod mavuika;
pub mod mika;
pub mod mona;
pub mod mualani;
pub mod ningguang;
pub mod noelle;
pub mod ororon;
pub mod prune;
pub mod raiden;
pub mod razor;
pub mod rosaria;
pub mod sets;
pub mod sucrose;
pub mod varesa;
pub mod varka;
pub mod venti;
pub mod weapons;
pub mod xiangling;
pub mod xilonen;
pub mod xingqiu;
pub mod zibai;

use axis_core::sim::{CharacterKit, Sim};
use axis_core::trace::TraceRecorder;
use axis_gcsl::Config;

/// Static character data set in the Go kit constructors (`EnergyMax`, `NormalHitNum`,
/// constellation talent boosts, particle delay).
struct KitMeta {
    energy_max: f64,
    normal_hit_num: i32,
    skill_con: i32,
    burst_con: i32,
    particle_delay: i32,
    moonsign: i32,
}

fn kit_meta(key: &str) -> Option<KitMeta> {
    // (energy_max, normal_hit_num, skill_con, burst_con, particle_delay, moonsign); Go defaults
    // ParticleDelay to 100 and only Bennett overrides it; moonsign is set by the Nod-Krai kits.
    let (energy_max, normal_hit_num, skill_con, burst_con, particle_delay, moonsign) = match key {
        "raidenshogun" => (90.0, 5, 5, 3, 100, 0),
        "xingqiu" => (80.0, 5, 5, 3, 100, 0),
        "bennett" => (60.0, 5, 3, 5, 80, 0),
        "xiangling" => (80.0, 5, 5, 3, 100, 0),
        "kaeya" => (60.0, 5, 3, 5, 100, 0),
        "sucrose" => (80.0, 4, 3, 5, 100, 0),
        "ningguang" => (40.0, 1, 5, 3, 100, 0),
        "collei" => (60.0, 4, 3, 5, 100, 0),
        "albedo" => (40.0, 5, 3, 5, 100, 0),
        "amber" => (40.0, 5, 5, 3, 100, 0),
        "barbara" => (80.0, 4, 5, 3, 100, 0),
        "dahlia" => (60.0, 4, 5, 3, 100, 0),
        "diluc" => (40.0, 4, 3, 5, 100, 0),
        "diona" => (80.0, 5, 5, 3, 100, 0),
        "durin" => (70.0, 4, 5, 3, 100, 0),
        "eula" => (80.0, 5, 5, 3, 100, 0),
        "fischl" => (60.0, 5, 3, 5, 100, 0),
        "jean" => (80.0, 5, 5, 3, 100, 0),
        "klee" => (60.0, 3, 3, 5, 100, 0),
        "lisa" => (80.0, 4, 5, 3, 100, 0),
        "lohen" => (60.0, 5, 3, 5, 100, 0),
        "mika" => (70.0, 5, 5, 3, 100, 0),
        "mona" => (60.0, 4, 5, 3, 100, 0),
        "noelle" => (60.0, 4, 3, 5, 100, 0),
        "prune" => (70.0, 3, 5, 3, 100, 0),
        "razor" => (80.0, 4, 5, 3, 100, 0),
        "rosaria" => (60.0, 5, 3, 5, 100, 0),
        "varka" => (60.0, 5, 3, 5, 100, 0),
        "venti" => (60.0, 6, 5, 3, 100, 0),
        "aino" => (50.0, 3, 5, 3, 100, 1),
        "chasca" => (60.0, 4, 3, 5, 100, 0),
        "citlali" => (60.0, 3, 3, 5, 100, 0),
        "columbina" => (60.0, 3, 3, 5, 100, 1),
        "flins" => (80.0, 5, 5, 3, 100, 1),
        "iansan" => (70.0, 3, 3, 5, 100, 0),
        "ifa" => (60.0, 3, 3, 5, 100, 0),
        "illuga" => (60.0, 4, 5, 3, 100, 1),
        "ineffa" => (60.0, 4, 3, 5, 100, 1),
        "jahoda" => (70.0, 3, 5, 3, 100, 1),
        "kinich" => (70.0, 3, 3, 5, 100, 0),
        "lauma" => (60.0, 3, 5, 3, 100, 1),
        "linnea" => (60.0, 3, 3, 5, 100, 1),
        "mavuika" => (0.0, 4, 5, 3, 100, 0),
        "mualani" => (60.0, 3, 3, 5, 100, 0),
        "ororon" => (60.0, 3, 5, 3, 100, 0),
        "varesa" => (70.0, 3, -1, 3, 100, 0),
        "xilonen" => (60.0, 3, 3, 5, 100, 0),
        "zibai" => (60.0, 4, 3, 5, 100, 1),
        _ => return None,
    };
    Some(KitMeta { energy_max, normal_hit_num, skill_con, burst_con, particle_delay, moonsign })
}

fn kit_factory(key: &str) -> Option<Box<dyn CharacterKit>> {
    Some(match key {
        "raidenshogun" => Box::new(raiden::RaidenKit),
        "xingqiu" => Box::new(xingqiu::XingqiuKit),
        "bennett" => Box::new(bennett::BennettKit),
        "xiangling" => Box::new(xiangling::XianglingKit),
        "kaeya" => Box::new(kaeya::KaeyaKit),
        "sucrose" => Box::new(sucrose::SucroseKit),
        "ningguang" => Box::new(ningguang::NingguangKit),
        "collei" => Box::new(collei::ColleiKit),
        "albedo" => Box::new(albedo::AlbedoKit),
        "amber" => Box::new(amber::AmberKit),
        "barbara" => Box::new(barbara::BarbaraKit),
        "dahlia" => Box::new(dahlia::DahliaKit),
        "diluc" => Box::new(diluc::DilucKit),
        "diona" => Box::new(diona::DionaKit),
        "durin" => Box::new(durin::DurinKit),
        "eula" => Box::new(eula::EulaKit),
        "fischl" => Box::new(fischl::FischlKit),
        "jean" => Box::new(jean::JeanKit),
        "klee" => Box::new(klee::KleeKit),
        "lisa" => Box::new(lisa::LisaKit),
        "lohen" => Box::new(lohen::LohenKit),
        "mika" => Box::new(mika::MikaKit),
        "mona" => Box::new(mona::MonaKit),
        "noelle" => Box::new(noelle::NoelleKit),
        "prune" => Box::new(prune::PruneKit),
        "razor" => Box::new(razor::RazorKit),
        "rosaria" => Box::new(rosaria::RosariaKit),
        "varka" => Box::new(varka::VarkaKit),
        "venti" => Box::new(venti::VentiKit),
        "aino" => Box::new(aino::AinoKit),
        "chasca" => Box::new(chasca::ChascaKit::new()),
        "citlali" => Box::new(citlali::CitlaliKit),
        "columbina" => Box::new(columbina::ColumbinaKit),
        "flins" => Box::new(flins::FlinsKit),
        "iansan" => Box::new(iansan::IansanKit),
        "ifa" => Box::new(ifa::IfaKit),
        "illuga" => Box::new(illuga::IllugaKit),
        "ineffa" => Box::new(ineffa::IneffaKit),
        "jahoda" => Box::new(jahoda::JahodaKit),
        "kinich" => Box::new(kinich::KinichKit),
        "lauma" => Box::new(lauma::LaumaKit),
        "linnea" => Box::new(linnea::LinneaKit),
        "mavuika" => Box::new(mavuika::MavuikaKit),
        "mualani" => Box::new(mualani::MualaniKit),
        "ororon" => Box::new(ororon::OroronKit),
        "varesa" => Box::new(varesa::VaresaKit),
        "xilonen" => Box::new(xilonen::XilonenKit),
        "zibai" => Box::new(zibai::ZibaiKit),
        _ => return None,
    })
}

/// Go kits with a Hexerei (lunar mode) variant and whether that mode is on when the
/// `hexerei` param is absent (each kit reads the flag itself, like Go's `c.IsHexerei`).
pub const HEXEREI_KITS: [(&str, bool); 11] = [
    ("albedo", false),
    ("durin", true),
    ("fischl", true),
    ("klee", false),
    ("lohen", false),
    ("mona", true),
    ("prune", true),
    ("razor", true),
    ("sucrose", true),
    ("varka", false),
    ("venti", false),
];

/// Whether `key`'s Hexerei mode is on for the given character params (Go sets
/// `c.IsHexerei` from the `hexerei` param with a per-kit default).
pub fn hexerei_enabled(key: &str, params: &std::collections::HashMap<String, i32>) -> bool {
    match HEXEREI_KITS.iter().find(|(k, _)| *k == key) {
        Some((_, default_on)) => params.get("hexerei").map(|v| *v != 0).unwrap_or(*default_on),
        None => false,
    }
}

pub fn build_sim(cfg: Config, source: String, seed: i64, debug: bool, tracing: bool) -> Result<Sim, String> {
    let mut sim = Sim::new(cfg, source, seed, debug)?;
    for i in 0..sim.chars.len() {
        let key = sim.chars[i].key.clone();
        let kit = kit_factory(&key).ok_or_else(|| format!("invalid character: {key}"))?;
        let meta = kit_meta(&key).ok_or_else(|| format!("invalid character: {key}"))?;
        sim.chars[i].energy_max = meta.energy_max;
        sim.chars[i].normal_hit_num = meta.normal_hit_num;
        sim.chars[i].burst_con = meta.burst_con;
        sim.chars[i].skill_con = meta.skill_con;
        sim.chars[i].normal_con = -1;
        sim.chars[i].particle_delay = meta.particle_delay;
        sim.chars[i].moonsign = meta.moonsign;
        sim.chars[i].kit = Some(kit);
        let wkey = sim.chars[i].weapon_key.clone();
        if axis_data::weapon(&wkey).is_none() {
            return Err(format!("unrecognized weapon {wkey} for character {key}"));
        }
        sim.set_catalog_fields(i)?;
    }
    // Every character's construction-time state (Moonsign, Hexerei flag, ...) is set
    // before any weapon or set initialises, like Go: characters are all constructed
    // first and only then equipped (`player.go` InitializeTeam).
    for i in 0..sim.chars.len() {
        let wkey = sim.chars[i].weapon_key.clone();
        let refine = sim.chars[i].weapon_refine;
        let weapon_params = sim.chars[i].weapon_params.clone();
        weapons::init_weapon(&mut sim, i, &wkey, refine, &weapon_params);
        let sets_list = sim.chars[i].sets.clone();
        let set_params = sim.chars[i].set_params.clone();
        for (set_key, count) in sets_list {
            let empty = std::collections::HashMap::new();
            let sp = set_params.get(&set_key).unwrap_or(&empty);
            sets::init_set(&mut sim, i, &set_key, count, sp);
        }
    }
    // starting energy: default full; start_energy param not supported yet
    for i in 0..sim.chars.len() {
        let e = *sim.chars[i].params.get("start_energy").unwrap_or(&0);
        if e > 0 {
            sim.chars[i].energy = (e as f64).min(sim.chars[i].energy_max);
        } else {
            sim.chars[i].energy = sim.chars[i].energy_max;
        }
    }
    sim.setup_resonance();
    sim.tracing = tracing;
    if tracing {
        let n = sim.chars.len();
        sim.trace = Some(TraceRecorder::new(n));
    }
    sim.initialize_team()?;
    Ok(sim)
}
