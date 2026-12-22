//! Go `AnimationStartDelay`: how long a first normal attack takes to trigger off-field attacks.
use crate::sim::Sim;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum StartDelay {
    /// Go `AnimationXingqiuN0StartDelay`.
    Xingqiu,
    /// Go `AnimationYelanN0StartDelay`.
    Yelan,
}

impl Sim {
    pub fn animation_start_delay(&self, idx: usize, kind: StartDelay) -> i32 {
        let blessed = || self.ns_has_blessing(idx);
        let active = |key: &str| self.mod_active(idx, key);
        let pick = |cond: bool, yes: (i32, i32), no: (i32, i32)| if cond { yes } else { no };
        // (Xingqiu's delay, Yelan's delay)
        let (xingqiu, yelan) = match self.chars[idx].key.as_str() {
            "aetheranemo" | "aethercryo" | "aetherdendro" | "aetherelectro" | "aethergeo" | "aetherhydro" | "aetherpyro" => (8, 0),
            "lumineanemo" | "luminecryo" | "luminedendro" | "lumineelectro" | "luminegeo" | "luminehydro" | "luminepyro" => (7, 0),
            "aino" => (24, 16),
            "albedo" | "diona" | "faruzan" | "fischl" | "venti" | "vesna" | "zhongli" => (9, 0),
            "alhaitham" => (14, 7),
            "alyosha" | "candace" | "kujousara" | "ororon" => (14, 0),
            "amber" | "keqing" => (8, 0),
            "anastasya" | "valeriy" | "yoimiya" => (17, 0),
            "aratakiitto" => (27, 0),
            "arlecchino" => (15, 7),
            "baizhu" => (8, 5),
            "beidou" | "eula" => (22, 0),
            "bennett" | "kamisatoayaka" | "qiqi" | "xiangling" | "xingqiu" | "yaemiko" => (7, 0),
            "charlotte" => (6, 4),
            "chasca" => pick(blessed(), (5, 0), (12, 5)),
            "chevreuse" | "ineffa" | "layla" | "odette" | "shenhe" | "skirk" | "yunjin" => (12, 0),
            "chiori" => (11, 3),
            "chongyun" | "razor" => (18, 0),
            "citlali" => (13, 3),
            "clorinde" => pick(active("clorinde-night-watch"), (10, 5), (14, 4)),
            "collei" | "durin" | "escoffier" | "gorou" | "illuga" | "nilou" | "thoma" => (11, 0),
            "columbina" | "lauma" => (10, 10),
            "cyno" => pick(active("cyno-q"), (12, 0), (10, 0)),
            "dahlia" | "ganyu" | "hutao" | "iansan" | "kaedeharakazuha" | "mika" | "rosaria" | "shikanoinheizou" => (10, 0),
            "danica" | "noelle" => (24, 18),
            "dehya" => (22, 22),
            "diluc" | "flins" | "kukishinobu" => (15, 0),
            "dori" => (29, 0),
            "emilie" => (15, 6),
            "furina" | "raidenshogun" => (13, 0),
            "gaming" => (18, 18),
            "ifa" => (7, 4),
            "jahoda" => (13, 11),
            "jean" | "kaeya" => (6, 0),
            "kamisatoayato" => pick(active("soukaikanka"), (17, 0), (15, 0)),
            "kaveh" => (25, 23),
            "kinich" => pick(blessed(), (26, 26), (17, 18)),
            "kirara" => (13, 6),
            "linnea" | "lyney" => (12, 5),
            "lisa" | "sethos" => (5, 4),
            "lohen" => (16, 0),
            "mavuika" => pick(self.ivar(idx, "mav_state") == 1 && blessed(), (0, 0), (22, 22)),
            "mitya" => (15, 14),
            "mualani" if blessed() => pick(self.ivar(idx, "mualani_momentum") >= 3, (44, 37), (11, 9)),
            "mualani" | "nahida" => (11, 11),
            "navia" => (19, 19),
            "nicole" => (8, 5),
            // By the jade attack that just started: left, right or twirl.
            "ningguang" => ([15, 5, 13][self.ivar(idx, "ningguang_attack").clamp(0, 2) as usize], 0),
            "prune" => (23, 9),
            "sandrone" => (24, 17),
            "sayu" => (24, 0),
            "sigewinne" => (13, 5),
            "tartaglia" => pick(active("tartagliamelee"), (12, 0), (9, 0)),
            "varesa" => pick(blessed(), (23, 5), (34, 4)),
            "varka" => (21, 4),
            "vodyanitsa" => (5, 5),
            "wanderer" => pick(active("windfavored-state"), (12, 0), (0, 0)),
            "wriothesley" | "xilonen" => (12, 4),
            "xianyun" => (10, 10),
            "xinyan" => (28, 0),
            "yanfei" => (4, 0),
            "yelan" => (9, 6),
            "zibai" => (18, 7),
            _ => (0, 0),
        };
        match kind {
            StartDelay::Xingqiu => xingqiu,
            StartDelay::Yelan => yelan,
        }
    }
}
