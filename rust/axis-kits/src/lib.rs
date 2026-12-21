pub mod api;
pub mod aratakiitto;
pub mod bennett;
pub mod chiori;
pub mod collei;
pub mod common;
pub mod gorou;
pub mod kaedeharakazuha;
pub mod kaeya;
pub mod kamisatoayaka;
pub mod kamisatoayato;
pub mod kirara;
pub mod kujousara;
pub mod kukishinobu;
pub mod ningguang;
pub mod raiden;
pub mod sangonomiyakokomi;
pub mod sayu;
pub mod sets;
pub mod shikanoinheizou;
pub mod sucrose;
pub mod thoma;
pub mod weapons;
pub mod xiangling;
pub mod xingqiu;
pub mod yaemiko;
pub mod yoimiya;
pub mod yumemizukimizuki;

use axis_core::sim::Sim;
use axis_core::trace::TraceRecorder;
use axis_gcsl::Config;

pub fn build_sim(
    cfg: Config,
    source: String,
    seed: i64,
    debug: bool,
    tracing: bool,
) -> Result<Sim, String> {
    let mut sim = Sim::new(cfg, source, seed, debug)?;
    for i in 0..sim.chars.len() {
        let key = sim.chars[i].key.clone();
        match key.as_str() {
            "raidenshogun" => {
                sim.chars[i].energy_max = 90.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(raiden::RaidenKit));
            }
            "xingqiu" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(xingqiu::XingqiuKit));
            }
            "bennett" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 80;
                sim.chars[i].kit = Some(Box::new(bennett::BennettKit));
            }
            "xiangling" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(xiangling::XianglingKit));
            }
            "kaeya" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(kaeya::KaeyaKit));
            }
            "sucrose" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(sucrose::SucroseKit));
            }
            "ningguang" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(ningguang::NingguangKit));
            }
            "collei" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(collei::ColleiKit));
            }
            "aratakiitto" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(aratakiitto::AratakiIttoKit));
            }
            "chiori" => {
                sim.chars[i].energy_max = 50.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(chiori::ChioriKit));
            }
            "gorou" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(gorou::GorouKit));
            }
            "kaedeharakazuha" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(kaedeharakazuha::KaedeharaKazuhaKit));
            }
            "kamisatoayaka" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(kamisatoayaka::KamisatoAyakaKit));
            }
            "kamisatoayato" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(kamisatoayato::KamisatoAyatoKit));
            }
            "kirara" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(kirara::KiraraKit));
            }
            "kujousara" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(kujousara::KujouSaraKit));
            }
            "kukishinobu" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(kukishinobu::KukiShinobuKit));
            }
            "sangonomiyakokomi" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(sangonomiyakokomi::SangonomiyaKokomiKit));
            }
            "sayu" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(sayu::SayuKit));
            }
            "shikanoinheizou" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(shikanoinheizou::ShikanoinHeizouKit));
            }
            "thoma" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(thoma::ThomaKit));
            }
            "yaemiko" => {
                sim.chars[i].energy_max = 90.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(yaemiko::YaeMikoKit));
            }
            "yoimiya" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(yoimiya::YoimiyaKit));
            }
            "yumemizukimizuki" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(yumemizukimizuki::YumemizukiMizukiKit));
            }
            other => return Err(format!("invalid character: {other}")),
        }
        let wkey = sim.chars[i].weapon_key.clone();
        if axis_data::weapon(&wkey).is_none() {
            return Err(format!("unrecognized weapon {wkey} for character {key}"));
        }
        let refine = sim.chars[i].weapon_refine;
        weapons::init_weapon(&mut sim, i, &wkey, refine);
        let sets_list = sim.chars[i].sets.clone();
        for (set_key, count) in sets_list {
            sets::init_set(&mut sim, i, &set_key, count);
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
