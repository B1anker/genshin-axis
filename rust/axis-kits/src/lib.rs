mod gear;
mod kit;
pub mod roster;
pub mod aino;
pub mod aloy;
pub mod arlecchino;
pub mod clorinde;
pub mod nicole;
pub mod sigewinne;
pub mod skirk;
pub mod start_delay;
pub mod tartaglia;
pub mod wriothesley;
pub mod traveler;
pub mod escoffier;
pub mod albedo;
pub mod alyosha;
pub mod amber;
pub mod anastasya;
pub mod api;
pub mod aratakiitto;
pub mod chiori;
pub mod gorou;
pub mod kaedeharakazuha;
pub mod kamisatoayaka;
pub mod kamisatoayato;
pub mod kirara;
pub mod kujousara;
pub mod kukishinobu;
pub mod sangonomiyakokomi;
pub mod sayu;
pub mod shikanoinheizou;
pub mod thoma;
pub mod yoimiya;
pub mod barbara;
pub mod bennett;
pub mod chasca;
pub mod dahlia;
pub mod danica;
pub mod citlali;
pub mod collei;
pub mod charlotte;
pub mod chevreuse;
pub mod common;
pub mod freminet;
pub mod furina;
pub mod emilie;
pub mod columbina;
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
pub mod lynette;
pub mod lyney;
pub mod lisa;
pub mod lohen;
pub mod mavuika;
pub mod mika;
pub mod mitya;
pub mod mona;
pub mod mualani;
pub mod ningguang;
pub mod navia;
pub mod neuvillette;
pub mod noelle;
pub mod odette;
pub mod ororon;
pub mod prune;
pub mod raiden;
pub mod razor;
pub mod rosaria;
pub mod sandrone;
pub mod sucrose;
pub mod sumeru;
pub mod valeriy;
pub mod varesa;
pub mod varka;
pub mod venti;
pub mod vesna;
pub mod vodyanitsa;
pub mod xiangling;
pub mod xilonen;
pub mod xingqiu;
pub mod yaemiko;
pub mod yumemizukimizuki;
pub mod zibai;
pub mod baizhu;
pub mod beidou;
pub mod chongyun;
pub mod gaming;
pub mod ganyu;
pub mod hutao;
pub mod keqing;
pub mod lanyan;
pub mod qiqi;
pub mod shenhe;
pub mod xianyun;
pub mod xiao;
pub mod xinyan;
pub mod yanfei;
pub mod yaoyao;
pub mod yelan;
pub mod yunjin;
pub mod zhongli;

use axis_core::sim::Sim;
use axis_core::trace::TraceRecorder;
use axis_gcsl::Config;

pub fn build_sim(cfg: Config, source: String, seed: i64, debug: bool, tracing: bool) -> Result<Sim, String> {
    let mut sim = Sim::new(cfg, source, seed, debug)?;
    for i in 0..sim.chars.len() {
        let key = sim.chars[i].key.clone();
        if let Some(d) = axis_data::character(&key) {
            if let Some(ele) = axis_gcsl::attr::Element::from_data_name(d.element) {
                sim.chars[i].element = ele;
            }
        }
        roster::init(&mut sim, i, &key)?;
        let wkey = sim.chars[i].weapon_key.clone();
        if axis_data::weapon(&wkey).is_none() {
            return Err(format!("unrecognized weapon {wkey} for character {key}"));
        }
        let refine = sim.chars[i].weapon_refine;
        if !gear::init_weapon(&mut sim, i, &wkey, refine) {
            return Err(format!("unrecognized weapon {wkey} for character {key}"));
        }
        let sets_list = sim.chars[i].sets.clone();
        for (set_key, count) in sets_list {
            gear::sets::init(&mut sim, i, &set_key, count);
        }
    }
    // Only an omitted value starts full. The planner explicitly sets zero for
    // empty starts, including when different teammates start at different levels.
    for c in &mut sim.chars {
        c.energy = match c.params.get("start_energy") {
            Some(&value) => (value as f64).clamp(0.0, c.energy_max),
            None => c.energy_max,
        };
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
