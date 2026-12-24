//! Every playable character except the Traveler, one row each. To add one, write
//! its kit module and give it a row here.

use axis_core::sim::{CharacterKit, Sim};

use crate::*;
use Talent::{Burst, Normal, Skill};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Talent {
    Normal,
    Skill,
    Burst,
}

/// How the `hexerei` parameter switches the state off. It is on when omitted.
#[derive(Clone, Copy)]
enum Hexerei {
    Unless0,
    IfPositive,
}

pub struct Entry {
    pub key: &'static str,
    pub energy_max: f64,
    pub normal_hit_num: i32,
    /// The talents that C3 and C5 raise.
    pub c3: Talent,
    pub c5: Talent,
    particle_delay: i32,
    moonsign: i32,
    hexerei: Option<Hexerei>,
    build: fn() -> Box<dyn CharacterKit>,
}

const fn kit(
    key: &'static str,
    energy_max: f64,
    normal_hit_num: i32,
    c3: Talent,
    c5: Talent,
    build: fn() -> Box<dyn CharacterKit>,
) -> Entry {
    Entry { key, energy_max, normal_hit_num, c3, c5, particle_delay: 100, moonsign: 0, hexerei: None, build }
}

impl Entry {
    const fn particle_delay(mut self, frames: i32) -> Self {
        self.particle_delay = frames;
        self
    }

    const fn moonsign(mut self) -> Self {
        self.moonsign = 1;
        self
    }

    const fn hexerei(mut self, rule: Hexerei) -> Self {
        self.hexerei = Some(rule);
        self
    }
}

/// Sorted by key. Columns: key, burst energy, normal attack hits, C3 talent, C5 talent, kit.
#[rustfmt::skip]
pub static ROSTER: &[Entry] = &[
    kit("aino", 50.0, 3, Burst, Skill, || Box::new(aino::AinoKit)).moonsign(),
    kit("albedo", 40.0, 5, Skill, Burst, || Box::new(albedo::AlbedoKit::new())).hexerei(Hexerei::IfPositive),
    kit("alhaitham", 70.0, 5, Skill, Burst, || Box::new(sumeru::SumeruKit)),
    kit("aloy", 40.0, 4, Skill, Burst, || Box::new(aloy::AloyKit::default())),
    kit("alyosha", 70.0, 4, Skill, Burst, || Box::new(alyosha::AlyoshaKit)),
    kit("amber", 40.0, 5, Burst, Skill, || Box::new(amber::AmberKit)),
    kit("anastasya", 50.0, 5, Burst, Skill, || Box::new(anastasya::AnastasyaKit)),
    kit("aratakiitto", 70.0, 4, Skill, Burst, || Box::new(aratakiitto::AratakiIttoKit::default())),
    kit("arlecchino", 60.0, 6, Normal, Burst, || Box::new(arlecchino::ArlecchinoKit)),
    kit("baizhu", 80.0, 4, Burst, Skill, || Box::new(baizhu::BaizhuKit)),
    kit("barbara", 80.0, 4, Burst, Skill, || Box::new(barbara::BarbaraKit)),
    kit("beidou", 80.0, 5, Skill, Burst, || Box::new(beidou::BeidouKit::default())),
    kit("bennett", 60.0, 5, Skill, Burst, || Box::new(bennett::BennettKit)).particle_delay(80),
    kit("candace", 60.0, 4, Burst, Skill, || Box::new(sumeru::SumeruKit)),
    kit("charlotte", 80.0, 3, Burst, Skill, || Box::new(charlotte::CharlotteKit)),
    kit("chasca", 60.0, 4, Skill, Burst, || Box::new(chasca::ChascaKit::new())),
    kit("chevreuse", 60.0, 4, Skill, Burst, || Box::new(chevreuse::ChevreuseKit)),
    kit("chiori", 50.0, 4, Skill, Burst, || Box::new(chiori::ChioriKit::default())),
    kit("chongyun", 40.0, 4, Burst, Skill, || Box::new(chongyun::ChongyunKit)),
    kit("citlali", 60.0, 3, Skill, Burst, || Box::new(citlali::CitlaliKit)),
    kit("clorinde", 60.0, 5, Skill, Burst, || Box::new(clorinde::ClorindeKit)),
    kit("collei", 60.0, 4, Skill, Burst, || Box::new(collei::ColleiKit::default())),
    kit("columbina", 60.0, 3, Skill, Burst, || Box::new(columbina::ColumbinaKit)).moonsign(),
    kit("cyno", 80.0, 4, Burst, Skill, || Box::new(sumeru::SumeruKit)),
    kit("dahlia", 60.0, 4, Burst, Skill, || Box::new(dahlia::DahliaKit)),
    kit("danica", 60.0, 4, Burst, Skill, || Box::new(danica::DanicaKit)),
    kit("dehya", 70.0, 4, Burst, Skill, || Box::new(sumeru::SumeruKit)),
    kit("diluc", 40.0, 4, Skill, Burst, || Box::new(diluc::DilucKit)),
    kit("diona", 80.0, 5, Burst, Skill, || Box::new(diona::DionaKit)),
    kit("dori", 80.0, 3, Burst, Skill, || Box::new(sumeru::SumeruKit)),
    kit("durin", 70.0, 4, Burst, Skill, || Box::new(durin::DurinKit)).hexerei(Hexerei::Unless0),
    kit("emilie", 50.0, 4, Skill, Burst, || Box::new(emilie::EmilieKit)),
    kit("escoffier", 60.0, 3, Skill, Burst, || Box::new(escoffier::EscoffierKit)),
    kit("eula", 80.0, 5, Burst, Skill, || Box::new(eula::EulaKit)),
    kit("faruzan", 80.0, 4, Skill, Burst, || Box::new(sumeru::SumeruKit)),
    kit("fischl", 60.0, 5, Skill, Burst, || Box::new(fischl::FischlKit::new())).hexerei(Hexerei::Unless0),
    kit("flins", 80.0, 5, Burst, Skill, || Box::new(flins::FlinsKit)).moonsign(),
    kit("freminet", 60.0, 4, Normal, Skill, || Box::new(freminet::FreminetKit)),
    kit("furina", 60.0, 4, Burst, Skill, || Box::new(furina::FurinaKit)),
    kit("gaming", 60.0, 4, Skill, Burst, || Box::new(gaming::GamingKit)),
    kit("ganyu", 60.0, 6, Burst, Skill, || Box::new(ganyu::GanyuKit::default())),
    kit("gorou", 80.0, 4, Skill, Burst, || Box::new(gorou::GorouKit)),
    kit("hutao", 60.0, 6, Skill, Burst, || Box::new(hutao::HutaoKit::default())),
    kit("iansan", 70.0, 3, Skill, Burst, || Box::new(iansan::IansanKit)),
    kit("ifa", 60.0, 3, Skill, Burst, || Box::new(ifa::IfaKit)),
    kit("illuga", 60.0, 4, Burst, Skill, || Box::new(illuga::IllugaKit)).moonsign(),
    kit("ineffa", 60.0, 4, Skill, Burst, || Box::new(ineffa::IneffaKit)).moonsign(),
    kit("jahoda", 70.0, 3, Burst, Skill, || Box::new(jahoda::JahodaKit)).moonsign(),
    kit("jean", 80.0, 5, Burst, Skill, || Box::new(jean::JeanKit)),
    kit("kaedeharakazuha", 60.0, 5, Skill, Burst, || Box::new(kaedeharakazuha::KaedeharaKazuhaKit::default())),
    kit("kaeya", 60.0, 5, Skill, Burst, || Box::new(kaeya::KaeyaKit)),
    kit("kamisatoayaka", 80.0, 5, Burst, Skill, || Box::new(kamisatoayaka::KamisatoAyakaKit)),
    kit("kamisatoayato", 80.0, 5, Skill, Burst, || Box::new(kamisatoayato::KamisatoAyatoKit::default())),
    kit("kaveh", 80.0, 4, Burst, Skill, || Box::new(sumeru::SumeruKit)),
    kit("keqing", 40.0, 5, Burst, Skill, || Box::new(keqing::KeqingKit)),
    kit("kinich", 70.0, 3, Skill, Burst, || Box::new(kinich::KinichKit)),
    kit("kirara", 60.0, 4, Skill, Burst, || Box::new(kirara::KiraraKit::default())),
    kit("klee", 60.0, 3, Skill, Burst, || Box::new(klee::KleeKit)).hexerei(Hexerei::IfPositive),
    kit("kujousara", 80.0, 5, Burst, Skill, || Box::new(kujousara::KujouSaraKit)),
    kit("kukishinobu", 60.0, 4, Skill, Burst, || Box::new(kukishinobu::KukiShinobuKit::default())),
    kit("lanyan", 60.0, 4, Skill, Burst, || Box::new(lanyan::LanyanKit)),
    kit("lauma", 60.0, 3, Burst, Skill, || Box::new(lauma::LaumaKit)).moonsign(),
    kit("layla", 40.0, 3, Skill, Burst, || Box::new(sumeru::SumeruKit)),
    kit("linnea", 60.0, 3, Skill, Burst, || Box::new(linnea::LinneaKit)).moonsign(),
    kit("lisa", 80.0, 4, Burst, Skill, || Box::new(lisa::LisaKit::default())),
    kit("lohen", 60.0, 5, Skill, Burst, || Box::new(lohen::LohenKit)).hexerei(Hexerei::IfPositive),
    kit("lynette", 70.0, 4, Burst, Skill, || Box::new(lynette::LynetteKit)),
    kit("lyney", 60.0, 4, Normal, Burst, || Box::new(lyney::LyneyKit)),
    kit("mavuika", 0.0, 4, Burst, Skill, || Box::new(mavuika::MavuikaKit::default())),
    kit("mika", 70.0, 5, Burst, Skill, || Box::new(mika::MikaKit)),
    kit("mitya", 60.0, 3, Skill, Normal, || Box::new(mitya::MityaKit)),
    kit("mona", 60.0, 4, Burst, Skill, || Box::new(mona::MonaKit)).hexerei(Hexerei::Unless0),
    kit("mualani", 60.0, 3, Skill, Burst, || Box::new(mualani::MualaniKit)),
    kit("nahida", 50.0, 4, Skill, Burst, || Box::new(sumeru::SumeruKit)),
    kit("navia", 60.0, 4, Skill, Burst, || Box::new(navia::NaviaKit)),
    kit("neuvillette", 70.0, 3, Normal, Burst, || Box::new(neuvillette::NeuvilletteKit)),
    kit("nicole", 60.0, 3, Skill, Burst, || Box::new(nicole::NicoleKit::default())).hexerei(Hexerei::IfPositive),
    kit("nilou", 70.0, 3, Burst, Skill, || Box::new(sumeru::SumeruKit)),
    kit("ningguang", 40.0, 1, Burst, Skill, || Box::new(ningguang::NingguangKit::default())),
    kit("noelle", 60.0, 4, Skill, Burst, || Box::new(noelle::NoelleKit)),
    kit("odette", 60.0, 5, Skill, Burst, || Box::new(odette::OdetteKit)),
    kit("ororon", 60.0, 3, Burst, Skill, || Box::new(ororon::OroronKit)),
    kit("prune", 70.0, 3, Burst, Skill, || Box::new(prune::PruneKit)).hexerei(Hexerei::Unless0),
    kit("qiqi", 80.0, 5, Burst, Skill, || Box::new(qiqi::QiqiKit)),
    kit("raidenshogun", 90.0, 5, Burst, Skill, || Box::new(raiden::RaidenKit)),
    kit("razor", 80.0, 4, Burst, Skill, || Box::new(razor::RazorKit)).hexerei(Hexerei::Unless0),
    kit("rosaria", 60.0, 5, Skill, Burst, || Box::new(rosaria::RosariaKit)),
    kit("sandrone", 60.0, 3, Normal, Burst, || Box::new(sandrone::SandroneKit)),
    kit("sangonomiyakokomi", 70.0, 3, Burst, Skill, || Box::new(sangonomiyakokomi::SangonomiyaKokomiKit::default())),
    kit("sayu", 80.0, 4, Burst, Skill, || Box::new(sayu::SayuKit::default())),
    kit("sethos", 60.0, 3, Normal, Burst, || Box::new(sumeru::SumeruKit)),
    kit("shenhe", 80.0, 5, Skill, Burst, || Box::new(shenhe::ShenheKit)),
    kit("shikanoinheizou", 40.0, 5, Skill, Burst, || Box::new(shikanoinheizou::ShikanoinHeizouKit::default())),
    kit("sigewinne", 70.0, 3, Skill, Burst, || Box::new(sigewinne::SigewinneKit)),
    kit("skirk", 0.0, 5, Burst, Skill, || Box::new(skirk::SkirkKit::default())),
    kit("sucrose", 80.0, 4, Skill, Burst, || Box::new(sucrose::SucroseKit)).hexerei(Hexerei::Unless0),
    kit("tartaglia", 60.0, 6, Skill, Burst, || Box::new(tartaglia::TartagliaKit::default())),
    kit("thoma", 80.0, 4, Skill, Burst, || Box::new(thoma::ThomaKit)),
    kit("tighnari", 40.0, 4, Burst, Skill, || Box::new(sumeru::SumeruKit)),
    kit("valeriy", 60.0, 3, Normal, Skill, || Box::new(valeriy::ValeriyKit)),
    kit("varesa", 70.0, 3, Burst, Normal, || Box::new(varesa::VaresaKit)),
    kit("varka", 60.0, 5, Skill, Burst, || Box::new(varka::VarkaKit)).hexerei(Hexerei::Unless0),
    kit("venti", 60.0, 6, Burst, Skill, || Box::new(venti::VentiKit)).hexerei(Hexerei::IfPositive),
    kit("vesna", 60.0, 6, Skill, Burst, || Box::new(vesna::VesnaKit)),
    kit("vodyanitsa", 60.0, 4, Skill, Burst, || Box::new(vodyanitsa::VodyanitsaKit)),
    kit("wanderer", 60.0, 3, Burst, Skill, || Box::new(sumeru::SumeruKit)),
    kit("wriothesley", 60.0, 5, Normal, Burst, || Box::new(wriothesley::WriothesleyKit)),
    kit("xiangling", 80.0, 5, Burst, Skill, || Box::new(xiangling::XianglingKit)),
    kit("xianyun", 70.0, 4, Burst, Skill, || Box::new(xianyun::XianyunKit::default())),
    kit("xiao", 70.0, 6, Skill, Burst, || Box::new(xiao::XiaoKit::default())),
    kit("xilonen", 60.0, 3, Skill, Burst, || Box::new(xilonen::XilonenKit)),
    kit("xingqiu", 80.0, 5, Burst, Skill, || Box::new(xingqiu::XingqiuKit)),
    kit("xinyan", 60.0, 4, Skill, Burst, || Box::new(xinyan::XinyanKit)),
    kit("yaemiko", 90.0, 3, Skill, Burst, || Box::new(yaemiko::YaeMikoKit::default())),
    kit("yanfei", 80.0, 3, Skill, Burst, || Box::new(yanfei::YanfeiKit)),
    kit("yaoyao", 80.0, 4, Skill, Burst, || Box::new(yaoyao::YaoyaoKit::default())),
    kit("yelan", 70.0, 4, Burst, Skill, || Box::new(yelan::YelanKit::default())),
    kit("yoimiya", 60.0, 5, Skill, Burst, || Box::new(yoimiya::YoimiyaKit)),
    kit("yumemizukimizuki", 60.0, 3, Skill, Burst, || Box::new(yumemizukimizuki::YumemizukiMizukiKit::default())),
    kit("yunjin", 60.0, 5, Burst, Skill, || Box::new(yunjin::YunjinKit)),
    kit("zhongli", 40.0, 6, Skill, Burst, || Box::new(zhongli::ZhongliKit)),
    kit("zibai", 60.0, 4, Skill, Burst, || Box::new(zibai::ZibaiKit)).moonsign(),
];

/// Sets up character `i` from its row, or the Traveler from their element.
pub(crate) fn init(sim: &mut Sim, i: usize, key: &str) -> Result<(), String> {
    if let Some(element) = key.strip_prefix("aether").or_else(|| key.strip_prefix("lumine")) {
        traveler::build(sim, i, element);
        return Ok(());
    }
    let row = ROSTER
        .binary_search_by(|row| row.key.cmp(key))
        .map(|at| &ROSTER[at])
        .map_err(|_| format!("invalid character: {key}"))?;
    let con = |talent| match talent {
        t if t == row.c3 => 3,
        t if t == row.c5 => 5,
        _ => -1,
    };
    let c = &mut sim.chars[i];
    c.energy_max = row.energy_max;
    c.normal_hit_num = row.normal_hit_num;
    c.normal_con = con(Normal);
    c.skill_con = con(Skill);
    c.burst_con = con(Burst);
    c.particle_delay = row.particle_delay;
    c.moonsign = row.moonsign;
    if let Some(rule) = row.hexerei {
        let value = c.params.get("hexerei").copied().unwrap_or(1);
        c.is_hexerei = match rule {
            Hexerei::Unless0 => value != 0,
            Hexerei::IfPositive => value > 0,
        };
    }
    c.kit = Some((row.build)());
    Ok(())
}
