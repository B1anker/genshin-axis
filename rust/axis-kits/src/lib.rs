mod gear;
mod kit;
pub mod aino;
pub mod aloy;
pub mod arlecchino;
pub mod clorinde;
pub mod nicole;
pub mod sigewinne;
pub mod skirk;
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
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) != 0;
                sim.chars[i].kit = Some(Box::new(sucrose::SucroseKit));
            }
            "ningguang" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<ningguang::NingguangKit>::default());
            }
            "chevreuse" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(chevreuse::ChevreuseKit));
            }
            "charlotte" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(charlotte::CharlotteKit));
            }
            "navia" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(navia::NaviaKit));
            }
            "lyney" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = 3;
                sim.chars[i].skill_con = -1;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(lyney::LyneyKit));
            }
            "furina" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(furina::FurinaKit));
            }
            "neuvillette" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].normal_con = 3;
                sim.chars[i].skill_con = -1;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(neuvillette::NeuvilletteKit));
            }
            "emilie" => {
                sim.chars[i].energy_max = 50.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(emilie::EmilieKit));
            }
            "escoffier" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(escoffier::EscoffierKit));
            }
            "aloy" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].kit = Some(Box::new(aloy::AloyKit::default()));
            }
            "nicole" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").is_none_or(|&v| v > 0);
                sim.chars[i].kit = Some(Box::new(nicole::NicoleKit::default()));
            }
            "skirk" => {
                sim.chars[i].energy_max = 0.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].kit = Some(Box::new(skirk::SkirkKit::default()));
            }
            "tartaglia" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].kit = Some(Box::new(tartaglia::TartagliaKit::default()));
            }
            key if key.starts_with("aether") || key.starts_with("lumine") => {
                let ele = key[6..].to_string();
                traveler::build(&mut sim, i, &ele);
            }
            "wriothesley" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = 3;
                sim.chars[i].skill_con = -1;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(wriothesley::WriothesleyKit));
            }
            "sigewinne" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(sigewinne::SigewinneKit));
            }
            "clorinde" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(clorinde::ClorindeKit));
            }
            "arlecchino" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].normal_con = 3;
                sim.chars[i].skill_con = -1;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(arlecchino::ArlecchinoKit));
            }
            "lynette" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(lynette::LynetteKit));
            }
            "freminet" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(freminet::FreminetKit));
            }
            "collei" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<collei::ColleiKit>::default());
            }
            "chasca" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(chasca::ChascaKit::new()));
            }
            "citlali" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(citlali::CitlaliKit));
            }
            "iansan" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(iansan::IansanKit));
            }
            "ifa" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(ifa::IfaKit));
            }
            "kinich" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(kinich::KinichKit));
            }
            "mavuika" => {
                sim.chars[i].energy_max = 0.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<mavuika::MavuikaKit>::default());
            }
            "mualani" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(mualani::MualaniKit));
            }
            "ororon" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(ororon::OroronKit));
            }
            "varesa" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = -1;
                sim.chars[i].normal_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(varesa::VaresaKit));
            }
            "xilonen" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(xilonen::XilonenKit));
            }
            "aino" => {
                sim.chars[i].energy_max = 50.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(aino::AinoKit));
            }
            "illuga" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(illuga::IllugaKit));
            }
            "ineffa" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(ineffa::IneffaKit));
            }
            "flins" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(flins::FlinsKit));
            }
            "jahoda" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(jahoda::JahodaKit));
            }
            "linnea" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(linnea::LinneaKit));
            }
            "columbina" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(columbina::ColumbinaKit));
            }
            "lauma" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(lauma::LaumaKit));
            }
            "zibai" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].moonsign = 1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(zibai::ZibaiKit));
            }
            "yaemiko" => {
                sim.chars[i].energy_max = 90.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<yaemiko::YaeMikoKit>::default());
            }
            "yumemizukimizuki" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<yumemizukimizuki::YumemizukiMizukiKit>::default());
            }
            "sandrone" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].normal_con = 3;
                sim.chars[i].skill_con = -1;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(sandrone::SandroneKit));
            }
            "odette" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(odette::OdetteKit));
            }
            "vesna" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(vesna::VesnaKit));
            }
            "mitya" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].normal_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(mitya::MityaKit));
            }
            "anastasya" => {
                sim.chars[i].energy_max = 50.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(anastasya::AnastasyaKit));
            }
            "danica" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(danica::DanicaKit));
            }
            "alyosha" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(alyosha::AlyoshaKit));
            }
            "vodyanitsa" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(vodyanitsa::VodyanitsaKit));
            }
            "valeriy" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].normal_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(valeriy::ValeriyKit));
            }
            "beidou" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<beidou::BeidouKit>::default());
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
                sim.chars[i].kit = Some(Box::<yelan::YelanKit>::default());
            }
            "ganyu" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].burst_con = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<ganyu::GanyuKit>::default());
            }
            "hutao" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<hutao::HutaoKit>::default());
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
                sim.chars[i].kit = Some(Box::<yaoyao::YaoyaoKit>::default());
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
                sim.chars[i].kit = Some(Box::<xianyun::XianyunKit>::default());
            }
            "xiao" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].burst_con = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<xiao::XiaoKit>::default());
            }
            "tighnari" | "layla" | "faruzan" | "dori" | "candace" | "kaveh" | "sethos" | "dehya"
            | "alhaitham" | "cyno" | "nahida" | "nilou" | "wanderer" => {
                let (energy_max, normal_hit_num, skill_con, burst_con, normal_con) = match key.as_str() {
                    "tighnari" => (40.0, 4, 5, 3, -1),
                    "layla" => (40.0, 3, 3, 5, -1),
                    "faruzan" => (80.0, 4, 3, 5, -1),
                    "dori" => (80.0, 3, 5, 3, -1),
                    "candace" => (60.0, 4, 5, 3, -1),
                    "kaveh" => (80.0, 4, 5, 3, -1),
                    "sethos" => (60.0, 3, -1, 5, 3),
                    "dehya" => (70.0, 4, 5, 3, -1),
                    "alhaitham" => (70.0, 5, 3, 5, -1),
                    "cyno" => (80.0, 4, 5, 3, -1),
                    "nahida" => (50.0, 4, 3, 5, -1),
                    "nilou" => (70.0, 3, 5, 3, -1),
                    "wanderer" => (60.0, 3, 5, 3, -1),
                    _ => unreachable!(),
                };
                sim.chars[i].energy_max = energy_max;
                sim.chars[i].normal_hit_num = normal_hit_num;
                sim.chars[i].burst_con = burst_con;
                sim.chars[i].skill_con = skill_con;
                sim.chars[i].normal_con = normal_con;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(sumeru::SumeruKit));
            }
            "aratakiitto" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<aratakiitto::AratakiIttoKit>::default());
            }
            "chiori" => {
                sim.chars[i].energy_max = 50.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<chiori::ChioriKit>::default());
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
                sim.chars[i].kit = Some(Box::<kaedeharakazuha::KaedeharaKazuhaKit>::default());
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
                sim.chars[i].kit = Some(Box::<kamisatoayato::KamisatoAyatoKit>::default());
            }
            "kirara" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<kirara::KiraraKit>::default());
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
                sim.chars[i].kit = Some(Box::<kukishinobu::KukiShinobuKit>::default());
            }
            "sangonomiyakokomi" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<sangonomiyakokomi::SangonomiyaKokomiKit>::default());
            }
            "sayu" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<sayu::SayuKit>::default());
            }
            "shikanoinheizou" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<shikanoinheizou::ShikanoinHeizouKit>::default());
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
            "yoimiya" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(yoimiya::YoimiyaKit));
            }
            "jean" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(jean::JeanKit));
            }
            "amber" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(amber::AmberKit));
            }
            "barbara" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(barbara::BarbaraKit));
            }
            "diluc" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(diluc::DilucKit));
            }
            "rosaria" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(rosaria::RosariaKit));
            }
            "mika" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(mika::MikaKit));
            }
            "dahlia" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(dahlia::DahliaKit));
            }
            "diona" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(diona::DionaKit));
            }
            "eula" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(eula::EulaKit));
            }
            "lisa" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::<lisa::LisaKit>::default());
            }
            "noelle" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].kit = Some(Box::new(noelle::NoelleKit));
            }
            "fischl" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) != 0;
                sim.chars[i].kit = Some(Box::new(fischl::FischlKit::new()));
            }
            "mona" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) != 0;
                sim.chars[i].kit = Some(Box::new(mona::MonaKit));
            }
            "venti" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 6;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) > 0;
                sim.chars[i].kit = Some(Box::new(venti::VentiKit));
            }
            "klee" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) > 0;
                sim.chars[i].kit = Some(Box::new(klee::KleeKit));
            }
            "razor" => {
                sim.chars[i].energy_max = 80.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) != 0;
                sim.chars[i].kit = Some(Box::new(razor::RazorKit));
            }
            "albedo" => {
                sim.chars[i].energy_max = 40.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) > 0;
                sim.chars[i].kit = Some(Box::new(albedo::AlbedoKit::new()));
            }
            "durin" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 4;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) != 0;
                sim.chars[i].kit = Some(Box::new(durin::DurinKit));
            }
            "lohen" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) > 0;
                sim.chars[i].kit = Some(Box::new(lohen::LohenKit));
            }
            "prune" => {
                sim.chars[i].energy_max = 70.0;
                sim.chars[i].normal_hit_num = 3;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 5;
                sim.chars[i].burst_con = 3;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) != 0;
                sim.chars[i].kit = Some(Box::new(prune::PruneKit));
            }
            "varka" => {
                sim.chars[i].energy_max = 60.0;
                sim.chars[i].normal_hit_num = 5;
                sim.chars[i].normal_con = -1;
                sim.chars[i].skill_con = 3;
                sim.chars[i].burst_con = 5;
                sim.chars[i].particle_delay = 100;
                sim.chars[i].is_hexerei = sim.chars[i].params.get("hexerei").copied().unwrap_or(1) != 0;
                sim.chars[i].kit = Some(Box::new(varka::VarkaKit));
            }
            other => return Err(format!("invalid character: {other}")),
        }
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
