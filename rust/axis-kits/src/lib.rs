pub mod api;
pub mod baizhu;
pub mod beidou;
pub mod bennett;
pub mod chongyun;
pub mod collei;
pub mod common;
pub mod gaming;
pub mod ganyu;
pub mod hutao;
pub mod kaeya;
pub mod keqing;
pub mod lanyan;
pub mod ningguang;
pub mod qiqi;
pub mod raiden;
pub mod sets;
pub mod shenhe;
pub mod sucrose;
pub mod weapons;
pub mod xiangling;
pub mod xianyun;
pub mod xiao;
pub mod xingqiu;
pub mod xinyan;
pub mod yanfei;
pub mod yaoyao;
pub mod yelan;
pub mod yunjin;
pub mod zhongli;
pub mod zibai;

use axis_core::sim::Sim;
use axis_core::trace::TraceRecorder;
use axis_gcsl::Config;

pub fn build_sim(cfg: Config, source: String, seed: i64, debug: bool, tracing: bool) -> Result<Sim, String> {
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
            "beidou" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(beidou::BeidouKit));
            }
            "chongyun" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(chongyun::ChongyunKit));
            }
            "shenhe" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(shenhe::ShenheKit));
            }
            "yunjin" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(yunjin::YunjinKit));
            }
            "yelan" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(yelan::YelanKit));
            }
            "ganyu" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(ganyu::GanyuKit));
            }
            "hutao" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(hutao::HutaoKit));
            }
            "keqing" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(keqing::KeqingKit));
            }
            "xinyan" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(xinyan::XinyanKit));
            }
            "yanfei" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(yanfei::YanfeiKit));
            }
            "baizhu" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(baizhu::BaizhuKit));
            }
            "lanyan" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(lanyan::LanyanKit));
            }
            "qiqi" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(qiqi::QiqiKit));
            }
            "yaoyao" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(yaoyao::YaoyaoKit));
            }
            "zhongli" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(zhongli::ZhongliKit));
            }
            "gaming" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(gaming::GamingKit));
            }
            "xianyun" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(xianyun::XianyunKit));
            }
            "xiao" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(xiao::XiaoKit));
            }
            "zibai" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(zibai::ZibaiKit));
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
