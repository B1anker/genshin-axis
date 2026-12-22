//! Shared vocabulary: stats, elements, actions and character keys used by the
//! config language and the simulation core.

pub const STAT_COUNT: usize = 26;
pub const NO_STAT: usize = 0;
pub const DEFP: usize = 1;
pub const DEF: usize = 2;
pub const HP: usize = 3;
pub const HPP: usize = 4;
pub const ATK: usize = 5;
pub const ATKP: usize = 6;
pub const ER: usize = 7;
pub const EM: usize = 8;
pub const CR: usize = 9;
pub const CD: usize = 10;
pub const HEAL: usize = 11;
pub const PYRO_P: usize = 12;
pub const HYDRO_P: usize = 13;
pub const CRYO_P: usize = 14;
pub const ELECTRO_P: usize = 15;
pub const ANEMO_P: usize = 16;
pub const GEO_P: usize = 17;
pub const DENDRO_P: usize = 18;
pub const PHY_P: usize = 19;
pub const ATK_SPD: usize = 20;
pub const DMG_P: usize = 21;
pub const BASE_HP: usize = 23;
pub const BASE_ATK: usize = 24;
pub const BASE_DEF: usize = 25;

pub const STAT_NAMES: [&str; STAT_COUNT] = [
    "n/a", "def%", "def", "hp", "hp%", "atk", "atk%", "er", "em", "cr", "cd", "heal", "pyro%",
    "hydro%", "cryo%", "electro%", "anemo%", "geo%", "dendro%", "phys%", "atkspd%", "dmg%", "",
    "base_hp", "base_atk", "base_def",
];

pub fn stat_from_key(key: &str) -> Option<usize> {
    STAT_NAMES.iter().position(|s| *s == key).filter(|i| *i != 0)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Element {
    NoElement = 0,
    Pyro,
    Hydro,
    Dendro,
    Electro,
    Cryo,
    Anemo,
    Geo,
    Physical,
    Frozen,
    Quicken,
}

impl Element {
    pub fn name(self) -> &'static str {
        match self {
            Element::NoElement => "none",
            Element::Pyro => "pyro",
            Element::Hydro => "hydro",
            Element::Dendro => "dendro",
            Element::Electro => "electro",
            Element::Cryo => "cryo",
            Element::Anemo => "anemo",
            Element::Geo => "geo",
            Element::Physical => "physical",
            Element::Frozen => "frozen",
            Element::Quicken => "quicken",
        }
    }
    /// Inverse of [`Element::name`].
    pub fn parse(s: &str) -> Option<Self> {
        use Element::*;
        [NoElement, Pyro, Hydro, Dendro, Electro, Cryo, Anemo, Geo, Physical, Frozen, Quicken]
            .into_iter()
            .find(|e| e.name() == s)
    }
    pub fn from_data_name(s: &str) -> Option<Self> {
        match s {
            "Fire" => Some(Element::Pyro),
            "Water" => Some(Element::Hydro),
            "Grass" => Some(Element::Dendro),
            "Electric" => Some(Element::Electro),
            "Ice" => Some(Element::Cryo),
            "Wind" => Some(Element::Anemo),
            "Rock" => Some(Element::Geo),
            _ => None,
        }
    }
    pub fn dmg_stat(self) -> usize {
        match self {
            Element::Anemo => ANEMO_P,
            Element::Cryo => CRYO_P,
            Element::Electro => ELECTRO_P,
            Element::Geo => GEO_P,
            Element::Hydro => HYDRO_P,
            Element::Pyro => PYRO_P,
            Element::Dendro => DENDRO_P,
            Element::Physical => PHY_P,
            _ => NO_STAT,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum WeaponClass {
    Sword = 0,
    Claymore,
    Spear,
    Bow,
    Catalyst,
}

pub fn weapon_class_from_data(s: &str) -> WeaponClass {
    match s {
        "WEAPON_CLAYMORE" => WeaponClass::Claymore,
        "WEAPON_POLE" => WeaponClass::Spear,
        "WEAPON_BOW" => WeaponClass::Bow,
        "WEAPON_CATALYST" => WeaponClass::Catalyst,
        _ => WeaponClass::Sword,
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, PartialOrd, Ord)]
pub enum Action {
    Invalid = 0,
    Skill,
    Burst,
    Attack,
    Charge,
    HighPlunge,
    LowPlunge,
    Aim,
    Dash,
    Jump,
    Swap,
    Walk,
    Wait,
    Delay,
    SpecialSkill,
}

impl Action {
    pub fn name(self) -> &'static str {
        match self {
            Action::Invalid => "invalid",
            Action::Skill => "skill",
            Action::Burst => "burst",
            Action::Attack => "attack",
            Action::Charge => "charge",
            Action::HighPlunge => "high_plunge",
            Action::LowPlunge => "low_plunge",
            Action::Aim => "aim",
            Action::Dash => "dash",
            Action::Jump => "jump",
            Action::Swap => "swap",
            Action::Walk => "walk",
            Action::Wait => "wait",
            Action::Delay => "delay",
            Action::SpecialSkill => "special_skill",
        }
    }
    pub fn from_name(s: &str) -> Option<Action> {
        Some(match s {
            "skill" => Action::Skill,
            "burst" => Action::Burst,
            "attack" => Action::Attack,
            "charge" => Action::Charge,
            "high_plunge" => Action::HighPlunge,
            "low_plunge" => Action::LowPlunge,
            "aim" => Action::Aim,
            "dash" => Action::Dash,
            "jump" => Action::Jump,
            "swap" => Action::Swap,
            "walk" => Action::Walk,
            "wait" => Action::Wait,
            "delay" => Action::Delay,
            "special_skill" => Action::SpecialSkill,
            _ => return None,
        })
    }
    pub fn index(self) -> usize {
        self as usize
    }
    pub fn from_index(i: usize) -> Action {
        match i {
            1 => Action::Skill,
            2 => Action::Burst,
            3 => Action::Attack,
            4 => Action::Charge,
            5 => Action::HighPlunge,
            6 => Action::LowPlunge,
            7 => Action::Aim,
            8 => Action::Dash,
            9 => Action::Jump,
            10 => Action::Swap,
            11 => Action::Walk,
            12 => Action::Wait,
            13 => Action::Delay,
            14 => Action::SpecialSkill,
            _ => Action::Invalid,
        }
    }
}

/// Actions that can appear in scripts; index mirrors the Go `action.Action` order.
pub const ACTION_KEYS: [&str; 11] = [
    "skill", "burst", "attack", "charge", "high_plunge", "low_plunge", "aim", "dash", "jump",
    "walk", "swap",
];

pub fn is_action_key(s: &str) -> bool {
    ACTION_KEYS.contains(&s)
}

pub struct CharMeta {
    pub key: &'static str,
    pub aliases: &'static [&'static str],
}

pub const KNOWN_CHARS: [CharMeta; 136] = [
    CharMeta { key: "raidenshogun", aliases: &["raiden", "raiden_shogun", "shogun"] },
    CharMeta { key: "xingqiu", aliases: &[] },
    CharMeta { key: "bennett", aliases: &[] },
    CharMeta { key: "xiangling", aliases: &["xl"] },
    CharMeta { key: "kaeya", aliases: &[] },
    CharMeta { key: "sucrose", aliases: &[] },
    CharMeta { key: "ningguang", aliases: &[] },
    CharMeta { key: "collei", aliases: &[] },
    CharMeta { key: "charlotte", aliases: &[] },
    CharMeta { key: "chevreuse", aliases: &[] },
    CharMeta { key: "freminet", aliases: &[] },
    CharMeta { key: "lynette", aliases: &[] },
    CharMeta { key: "lyney", aliases: &[] },
    CharMeta { key: "furina", aliases: &[] },
    CharMeta { key: "aetherhydro", aliases: &[] },
    CharMeta { key: "luminehydro", aliases: &["travelerhydro"] },
    CharMeta { key: "aetheranemo", aliases: &[] },
    CharMeta { key: "lumineanemo", aliases: &["traveleranemo"] },
    CharMeta { key: "aethercryo", aliases: &[] },
    CharMeta { key: "luminecryo", aliases: &["travelercryo"] },
    CharMeta { key: "aetherdendro", aliases: &[] },
    CharMeta { key: "luminedendro", aliases: &["travelerdendro"] },
    CharMeta { key: "aetherelectro", aliases: &[] },
    CharMeta { key: "lumineelectro", aliases: &["travelerelectro"] },
    CharMeta { key: "aethergeo", aliases: &[] },
    CharMeta { key: "luminegeo", aliases: &["travelergeo"] },
    CharMeta { key: "aetherpyro", aliases: &[] },
    CharMeta { key: "luminepyro", aliases: &["travelerpyro"] },
    CharMeta { key: "aloy", aliases: &[] },
    CharMeta { key: "nicole", aliases: &[] },
    CharMeta { key: "skirk", aliases: &[] },
    CharMeta { key: "tartaglia", aliases: &["childe"] },
    CharMeta { key: "escoffier", aliases: &["esco"] },
    CharMeta { key: "wriothesley", aliases: &[] },
    CharMeta { key: "sigewinne", aliases: &[] },
    CharMeta { key: "clorinde", aliases: &[] },
    CharMeta { key: "emilie", aliases: &[] },
    CharMeta { key: "arlecchino", aliases: &["arle"] },
    CharMeta { key: "neuvillette", aliases: &["neuv", "chiefjusticeoffontaine"] },
    CharMeta { key: "gaming", aliases: &[] },
    CharMeta { key: "navia", aliases: &["demoiselle"] },
    CharMeta { key: "xianyun", aliases: &[] },
    CharMeta { key: "chasca", aliases: &[] },
    CharMeta { key: "citlali", aliases: &[] },
    CharMeta { key: "iansan", aliases: &[] },
    CharMeta { key: "ifa", aliases: &[] },
    CharMeta { key: "kinich", aliases: &[] },
    CharMeta { key: "mavuika", aliases: &[] },
    CharMeta { key: "mualani", aliases: &[] },
    CharMeta { key: "ororon", aliases: &[] },
    CharMeta { key: "varesa", aliases: &[] },
    CharMeta { key: "xilonen", aliases: &[] },
    CharMeta { key: "aino", aliases: &[] },
    CharMeta { key: "columbina", aliases: &[] },
    CharMeta { key: "flins", aliases: &[] },
    CharMeta { key: "illuga", aliases: &[] },
    CharMeta { key: "ineffa", aliases: &[] },
    CharMeta { key: "jahoda", aliases: &[] },
    CharMeta { key: "lauma", aliases: &[] },
    CharMeta { key: "linnea", aliases: &[] },
    CharMeta { key: "zibai", aliases: &[] },
    CharMeta { key: "sandrone", aliases: &[] },
    CharMeta { key: "odette", aliases: &[] },
    CharMeta { key: "vesna", aliases: &[] },
    CharMeta { key: "mitya", aliases: &[] },
    CharMeta { key: "anastasya", aliases: &[] },
    CharMeta { key: "danica", aliases: &[] },
    CharMeta { key: "alyosha", aliases: &[] },
    CharMeta { key: "vodyanitsa", aliases: &[] },
    CharMeta { key: "valeriy", aliases: &[] },
    CharMeta { key: "aratakiitto", aliases: &["itto"] },
    CharMeta { key: "chiori", aliases: &[] },
    CharMeta { key: "gorou", aliases: &[] },
    CharMeta { key: "kaedeharakazuha", aliases: &["kazuha"] },
    CharMeta { key: "kamisatoayaka", aliases: &["ayaka"] },
    CharMeta { key: "kamisatoayato", aliases: &["ayato"] },
    CharMeta { key: "kirara", aliases: &[] },
    CharMeta { key: "kujousara", aliases: &["sara"] },
    CharMeta { key: "kukishinobu", aliases: &["kuki", "shinobu"] },
    CharMeta { key: "sangonomiyakokomi", aliases: &["kokomi"] },
    CharMeta { key: "sayu", aliases: &[] },
    CharMeta { key: "shikanoinheizou", aliases: &["heizou"] },
    CharMeta { key: "thoma", aliases: &[] },
    CharMeta { key: "yoimiya", aliases: &[] },
    CharMeta { key: "yaemiko", aliases: &["yae"] },
    CharMeta { key: "yumemizukimizuki", aliases: &["mizuki"] },
    CharMeta { key: "baizhu", aliases: &[] },
    CharMeta { key: "beidou", aliases: &[] },
    CharMeta { key: "chongyun", aliases: &[] },
    CharMeta { key: "ganyu", aliases: &[] },
    CharMeta { key: "hutao", aliases: &["ht"] },
    CharMeta { key: "keqing", aliases: &[] },
    CharMeta { key: "lanyan", aliases: &[] },
    CharMeta { key: "qiqi", aliases: &[] },
    CharMeta { key: "shenhe", aliases: &[] },
    CharMeta { key: "xiao", aliases: &[] },
    CharMeta { key: "xinyan", aliases: &[] },
    CharMeta { key: "yanfei", aliases: &[] },
    CharMeta { key: "yaoyao", aliases: &[] },
    CharMeta { key: "yelan", aliases: &[] },
    CharMeta { key: "yunjin", aliases: &[] },
    CharMeta { key: "zhongli", aliases: &[] },
    CharMeta { key: "tighnari", aliases: &[] },
    CharMeta { key: "layla", aliases: &[] },
    CharMeta { key: "faruzan", aliases: &["faru"] },
    CharMeta { key: "dori", aliases: &[] },
    CharMeta { key: "candace", aliases: &[] },
    CharMeta { key: "kaveh", aliases: &[] },
    CharMeta { key: "sethos", aliases: &[] },
    CharMeta { key: "dehya", aliases: &[] },
    CharMeta { key: "alhaitham", aliases: &["haitham"] },
    CharMeta { key: "cyno", aliases: &[] },
    CharMeta { key: "nahida", aliases: &["kusanali", "lesserlordkusanali"] },
    CharMeta { key: "nilou", aliases: &[] },
    CharMeta { key: "wanderer", aliases: &["kabukimono", "kuni", "kunikuzushi", "scara", "scaramouche"] },
    CharMeta { key: "albedo", aliases: &[] },
    CharMeta { key: "amber", aliases: &[] },
    CharMeta { key: "barbara", aliases: &["barb"] },
    CharMeta { key: "dahlia", aliases: &[] },
    CharMeta { key: "diluc", aliases: &[] },
    CharMeta { key: "diona", aliases: &[] },
    CharMeta { key: "durin", aliases: &[] },
    CharMeta { key: "eula", aliases: &[] },
    CharMeta { key: "fischl", aliases: &["amy", "fish"] },
    CharMeta { key: "jean", aliases: &[] },
    CharMeta { key: "klee", aliases: &[] },
    CharMeta { key: "lisa", aliases: &[] },
    CharMeta { key: "lohen", aliases: &[] },
    CharMeta { key: "mika", aliases: &[] },
    CharMeta { key: "mona", aliases: &[] },
    CharMeta { key: "noelle", aliases: &[] },
    CharMeta { key: "prune", aliases: &[] },
    CharMeta { key: "razor", aliases: &[] },
    CharMeta { key: "rosaria", aliases: &["rosa"] },
    CharMeta { key: "varka", aliases: &[] },
    CharMeta { key: "venti", aliases: &[] },
];

pub fn canonical_char(name: &str) -> Option<&'static str> {
    for c in KNOWN_CHARS.iter() {
        if c.key == name || c.aliases.contains(&name) {
            return Some(c.key);
        }
    }
    None
}

pub const KNOWN_WEAPONS: &[&str] = &[
    "absolution", "akuoumaru", "alleyhunter", "amenomakageuchi", "amosbow", "angelosheptades",
    "apprenticesnotes", "aquasimulacra", "aquilafavonia", "ashgravendrinkinghorn",
    "astralvulturescrimsonplumage", "ateaspoonoftranscendence", "athameartis",
    "athousandblazingsuns", "athousandfloatingdreams", "azurelight", "balladoftheboundlessblue",
    "balladofthefjords", "beaconofthereedsea", "beginnersprotector", "beyondthechrysalis",
    "blackcliffagate", "blackclifflongsword", "blackcliffpole", "blackcliffslasher",
    "blackcliffwarbow", "blackmarrowlantern", "blacktassel", "bladeofatonement",
    "bloodsoakedruins", "bloodtaintedgreatsword", "breezebornerefrain", "calamityofeshu",
    "calamityqueller", "cashflowsupervision", "chainbreaker", "cinnabarspindle", "clashofkings",
    "cloudforged", "compoundbow", "coolsteel", "covenantoffrostandsnow", "cranesechoingcall",
    "crescentpike", "crimsonmoonssemblance", "darkironsword", "dawningfrost", "deathmatch",
    "debateclub", "dialoguesofthedesertsages", "disasterandremorse", "dodocotales", "dragonsbane",
    "dragonspinespear", "dullblade", "earthshaker", "echoesoftheheart", "elegyfortheend",
    "emberwell", "emeraldorb", "endoftheline", "engulfinglightning", "etherlightspindlelute",
    "everlastingmoonglow", "exaiphanesblade", "eyeofperception", "fadingtwilight",
    "fangofthemountainking", "favoniuscodex", "favoniusgreatsword", "favoniuslance",
    "favoniussword", "favoniuswarbow", "ferrousshadow", "festeringdesire", "filletblade",
    "finaleofthedeep", "flameforgedinsight", "fleuvecendreferryman", "flowerwreathedfeathers",
    "flowingpurity", "fluteofezpitzal", "footprintoftherainbow", "forestregalia",
    "forgedbythegoldenmelody", "fracturedhalo", "freedomsworn", "frostbearer", "frostbreath",
    "fruitfulhook", "fruitoffulfillment", "gestofthemightywolf", "goldenfrostboundoath",
    "hakushinring", "halberd", "hamayumi", "harangeppakufutsu", "harbingerofdawn",
    "hereticsmoltenblade", "huntersbow", "hunterspath", "hymnofthemaelstrom", "ibispiercer",
    "ironpoint", "ironsting", "jadefallssplendor", "jadevista", "kagotsurubeisshin",
    "kagurasverity", "katsuragikirinagamasa", "keyofkhajnisut", "kingssquire", "kitaincrossspear",
    "lightbearingmoonshard", "lightoffoliarincision", "lionsroar", "lithicblade", "lithicspear",
    "lostprayertothesacredwinds", "lumidouceelegy", "luxurioussealord", "magicguide",
    "mailedflower", "makhairaaquamarine", "mappamare", "masterkey", "memoryofdust", "messenger",
    "missivewindspear", "mistsplitterreforged", "mitternachtswaltz", "moonpiercer",
    "moonweaversdawn", "mountainbracingbolt", "mouunsmoon", "newbough", "nightweaverslookingglass",
    "nocturnescurtaincall", "oathsworneye", "oldmercspal", "otherworldlystory", "peakpatrolsong",
    "pocketgrimoire", "polarstar", "portablepowersaw", "predator", "primordialjadecutter",
    "primordialjadewingedspear", "prospectorsdrill", "prospectorsshovel", "prototypeamber",
    "prototypearchaic", "prototypecrescent", "prototyperancour", "prototypestarglitter",
    "rainbowserpentsrainbow", "rainslasher", "rangegauge", "ravenbow", "recurvebow",
    "redhornstonethresher", "reliquaryoftruth", "rightfulreward", "ringofyaxche", "royalbow",
    "royalgreatsword", "royalgrimoire", "royallongsword", "royalspear", "rust", "sacrificersstaff",
    "sacrificialbow", "sacrificialfragments", "sacrificialgreatsword", "sacrificialjade",
    "sacrificialsword", "sapwoodblade", "scionoftheblazingsun", "seasonedhuntersbow",
    "sequenceofsolitude", "serenityscall", "serpentspine", "sharpshootersoath", "silverdawn",
    "silverlight", "silvershowerheartstrings", "silversword", "skyridergreatsword",
    "skyridersword", "skywardatlas", "skywardblade", "skywardharp", "skywardpride", "skywardspine",
    "slingshot", "snarehook", "snowtombedstarsilver", "solarpearl", "songofbrokenpines",
    "songofstillness", "songofthevigil", "splendoroftranquilwaters", "staffofhoma",
    "staffofthescarletsands", "starcallerswatch", "starsealededict", "sturdybone", "summitshaper",
    "sunnymorningsleepin", "surfsup", "swordofdescension", "swordofnarzissenkreuz",
    "symphonistofscents", "talkingstick", "tamayurateinoohanashi", "thealleyflash", "thebell",
    "theblacksword", "thecatch", "thedaybreakchronicles", "thedockhandsassistant",
    "thefirstgreatmagic", "theflute", "thestringless", "theunforged", "theviridescenthunt",
    "thewidsith", "thrillingtalesofdragonslayers", "thunderingpulse", "tidalshadow",
    "tomeoftheeternalflow", "torrentsofspring", "toukaboushigure", "travelershandysword",
    "tulaytullahsremembrance", "twinnephrite", "ultimateoverlordsmegamagicsword", "urakumisugiri",
    "verdict", "vividnotions", "vortexvanquisher", "wanderingevenstar", "wastergreatsword",
    "wavebreakersfin", "waveridingwhirl", "whiteblind", "whiteirongreatsword",
    "whitelakefrostfeather", "whitetassel", "windblumeode", "wineandsong", "wintersheavyheart",
    "wolffang", "wolfsgravestone", "xiphosmoonlight",
];

pub const KNOWN_SETS: &[&str] = &[
    "adaycarvedfromrisingwinds", "archaicpetra", "aubadeofmorningstarandmoon", "berserker",
    "blizzardstrayer", "bloodstainedchivalry", "braveheart", "celestialgift",
    "crimsonwitchofflames", "deepwoodmemories", "defenderswill", "desertpavilionchronicle",
    "disenchantmentindeepshadow", "echoesofanoffering", "emblemofseveredfate", "empyreansojourn",
    "epochaladvent", "finaleofthedeepgalleries", "flowerofparadiselost",
    "fragmentofharmonicwhimsy", "gambler", "gildeddreams", "gladiatorsfinale", "goldentroupe",
    "heartofdepth", "heartofthefurnace", "huskofopulentdreams", "instructor", "lavawalker",
    "longnightsoath", "maidenbeloved", "marechausseehunter", "martialartist",
    "nightoftheskysunveiling", "nighttimewhispersintheechoingwoods", "noblesseoblige",
    "nymphsdream", "obsidiancodex", "oceanhuedclam", "paleflame", "resolutionofsojourner",
    "retracingbolide", "scarletproof", "scholar", "scrolloftheheroofcindercity",
    "shimenawasreminiscence", "silkenmoonsserenade", "songofdayspast", "tenacityofthemillelith",
    "theexile", "thunderingfury", "thundersoother", "unfinishedreverie", "vermillionhereafter",
    "viridescentvenerer", "vourukashasglow", "wandererstroupe",
];
