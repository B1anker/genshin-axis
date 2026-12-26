//! Common airborne plunge attack parameters per character.
use crate::{Collision, Plunge, PlungeSet};

pub fn plunges(key: &str) -> Option<&'static PlungeSet> {
    Some(match key {
        "albedo" => {
            use crate::talents::albedo as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 37, frames: [63, 41, 63, 42, 41, 37, 59, 63, 46, 63, 63, 63, 63], cancel: 37 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 39, frames: [66, 44, 66, 43, 42, 39, 61, 66, 47, 66, 66, 66, 66], cancel: 39 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 31 },
                burst_talent: false,
            };
            &P
        }
        "alhaitham" => {
            use crate::talents::alhaitham as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 46, frames: [70, 49, 70, 50, 50, 40, 70, 70, 58, 70, 70, 70, 70], cancel: 40 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 48, frames: [77, 56, 77, 56, 56, 48, 76, 77, 64, 77, 77, 77, 77], cancel: 48 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 40 },
                burst_talent: false,
            };
            &P
        }
        "aratakiitto" => {
            use crate::talents::aratakiitto as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 37, frames: [83, 49, 49, 48, 49, 37, 83, 83, 60, 83, 83, 83, 83], cancel: 37 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 40, frames: [87, 53, 53, 51, 51, 40, 87, 85, 62, 87, 87, 87, 87], cancel: 40 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 31 },
                burst_talent: false,
            };
            &P
        }
        "barbara" => {
            use crate::talents::barbara as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "hydro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 44, frames: [66, 57, 46, 44, 44, 44, 66, 66, 48, 66, 66, 66, 66], cancel: 44 },
                high: Plunge { abil: "High Plunge", element: "hydro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 45, frames: [68, 59, 49, 45, 45, 45, 67, 68, 50, 68, 68, 68, 68], cancel: 45 },
                collision: Collision { abil: "Plunge Collision", element: "hydro", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "bennett" => {
            use crate::talents::bennett as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 36, frames: [67, 45, 67, 46, 46, 36, 67, 66, 53, 67, 67, 67, 67], cancel: 36 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 38, frames: [68, 47, 68, 46, 47, 38, 68, 67, 54, 68, 68, 68, 68], cancel: 38 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 30 },
                burst_talent: false,
            };
            &P
        }
        "candace" => {
            use crate::talents::candace as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 42, frames: [81, 59, 81, 59, 60, 79, 81, 81, 65, 81, 81, 81, 81], cancel: 59 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 45, frames: [82, 62, 82, 62, 62, 82, 82, 81, 66, 82, 82, 82, 82], cancel: 62 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 36 },
                burst_talent: false,
            };
            &P
        }
        "charlotte" => {
            use crate::talents::charlotte as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "cryo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 44, frames: [65, 57, 47, 57, 56, 44, 65, 64, 48, 65, 65, 65, 65], cancel: 44 },
                high: Plunge { abil: "High Plunge", element: "cryo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 46, frames: [67, 59, 50, 58, 59, 46, 67, 66, 50, 67, 67, 67, 67], cancel: 46 },
                collision: Collision { abil: "Plunge Collision", element: "cryo", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "chongyun" => {
            use crate::talents::chongyun as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 47, frames: [85, 57, 85, 56, 56, 47, 85, 85, 69, 85, 85, 85, 85], cancel: 47 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 47, frames: [87, 58, 87, 59, 58, 47, 87, 86, 71, 87, 87, 87, 87], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 41 },
                burst_talent: false,
            };
            &P
        }
        "cyno" => {
            use crate::talents::cyno as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 44, frames: [72, 58, 72, 58, 58, 59, 59, 72, 61, 72, 72, 72, 72], cancel: 58 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 46, frames: [75, 59, 75, 59, 59, 59, 59, 75, 63, 75, 75, 75, 75], cancel: 59 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "cyno#burst" => {
            use crate::talents::cyno as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge (Pactsworn Pathclearer)", element: "electro", strike: "blunt", poise: 100.0, ignore_infusion: true, mult: &t::LOWPLUNGEB, offset: Some(1.0), radius: 4.0, hitmark: 47, frames: [74, 58, 74, 57, 57, 59, 58, 74, 62, 74, 74, 74, 74], cancel: 57 },
                high: Plunge { abil: "High Plunge (Pactsworn Pathclearer)", element: "electro", strike: "blunt", poise: 150.0, ignore_infusion: true, mult: &t::HIGHPLUNGEB, offset: Some(1.0), radius: 6.0, hitmark: 48, frames: [74, 60, 74, 60, 60, 61, 61, 74, 63, 74, 74, 74, 74], cancel: 60 },
                collision: Collision { abil: "Plunge Collision", element: "electro", strike: "slash", ignore_infusion: true, mult: &t::COLLISIONB, offset: Some(1.0), radius: 1.0, delay: 41 },
                burst_talent: true,
            };
            &P
        }
        "dehya" => {
            use crate::talents::dehya as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 38, frames: [80, 51, 80, 51, 50, 38, 80, 79, 62, 80, 80, 80, 80], cancel: 38 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 41, frames: [83, 54, 83, 55, 53, 41, 83, 82, 64, 83, 83, 83, 83], cancel: 41 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 32 },
                burst_talent: false,
            };
            &P
        }
        "diluc" => {
            use crate::talents::diluc as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 36, frames: [78, 49, 78, 50, 49, 36, 77, 78, 59, 78, 78, 78, 78], cancel: 36 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 40, frames: [81, 51, 81, 53, 51, 40, 81, 81, 63, 81, 81, 81, 81], cancel: 40 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.0, delay: 30 },
                burst_talent: false,
            };
            &P
        }
        "dori" => {
            use crate::talents::dori as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 38, frames: [77, 50, 77, 51, 51, 38, 77, 77, 62, 77, 77, 77, 77], cancel: 38 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 40, frames: [80, 52, 80, 53, 52, 40, 79, 80, 64, 80, 80, 80, 80], cancel: 40 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 32 },
                burst_talent: false,
            };
            &P
        }
        "emilie" => {
            use crate::talents::emilie as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 47, frames: [78, 61, 78, 60, 60, 76, 78, 75, 73, 78, 78, 78, 78], cancel: 60 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 49, frames: [79, 63, 79, 64, 61, 79, 79, 78, 74, 79, 79, 79, 79], cancel: 61 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 41 },
                burst_talent: false,
            };
            &P
        }
        "eula" => {
            use crate::talents::eula as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 37, frames: [80, 50, 80, 51, 50, 37, 80, 79, 62, 80, 80, 80, 80], cancel: 37 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 41, frames: [84, 53, 84, 54, 52, 41, 84, 82, 64, 84, 84, 84, 84], cancel: 41 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 31 },
                burst_talent: false,
            };
            &P
        }
        "freminet" => {
            use crate::talents::freminet as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 43, frames: [85, 56, 85, 55, 57, 43, 84, 85, 67, 85, 85, 85, 85], cancel: 43 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 45, frames: [87, 58, 87, 58, 59, 45, 86, 87, 68, 87, 87, 87, 87], cancel: 45 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 37 },
                burst_talent: false,
            };
            &P
        }
        "gaming" => {
            use crate::talents::gaming as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 43, frames: [84, 56, 84, 56, 56, 43, 84, 84, 67, 84, 84, 84, 84], cancel: 43 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 46, frames: [87, 58, 87, 57, 57, 46, 87, 86, 69, 87, 87, 87, 87], cancel: 46 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.0, delay: 37 },
                burst_talent: false,
            };
            &P
        }
        "hutao" => {
            use crate::talents::hutao as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 44, frames: [75, 58, 75, 59, 59, 75, 74, 75, 61, 75, 75, 75, 75], cancel: 58 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 45, frames: [76, 59, 76, 60, 60, 76, 76, 76, 64, 76, 76, 76, 76], cancel: 59 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: true, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "hutao#burst" => {
            use crate::talents::hutao as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge (Paramita Papilio)", element: "pyro", strike: "blunt", poise: 100.0, ignore_infusion: true, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 45, frames: [75, 58, 75, 58, 58, 75, 75, 74, 61, 75, 75, 75, 75], cancel: 58 },
                high: Plunge { abil: "High Plunge (Paramita Papilio)", element: "pyro", strike: "blunt", poise: 150.0, ignore_infusion: true, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 46, frames: [77, 60, 77, 59, 59, 77, 77, 76, 63, 77, 77, 77, 77], cancel: 59 },
                collision: Collision { abil: "Plunge Collision", element: "pyro", strike: "slash", ignore_infusion: true, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 39 },
                burst_talent: false,
            };
            &P
        }
        "kaedeharakazuha" => {
            use crate::talents::kaedeharakazuha as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 46, frames: [73, 52, 73, 52, 51, 46, 69, 73, 53, 73, 73, 73, 73], cancel: 46 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 47, frames: [73, 54, 73, 53, 53, 47, 69, 73, 55, 73, 73, 73, 73], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 40 },
                burst_talent: false,
            };
            &P
        }
        "kaeya" => {
            use crate::talents::kaeya as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 45, frames: [74, 55, 74, 55, 55, 45, 74, 73, 64, 74, 74, 74, 74], cancel: 45 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 47, frames: [77, 56, 77, 57, 56, 47, 77, 75, 67, 77, 77, 77, 77], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 39 },
                burst_talent: false,
            };
            &P
        }
        "kamisatoayaka" => {
            use crate::talents::kamisatoayaka as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 46, frames: [73, 57, 73, 58, 58, 57, 73, 72, 61, 73, 73, 73, 73], cancel: 57 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 48, frames: [74, 59, 74, 58, 58, 59, 74, 74, 61, 74, 74, 74, 74], cancel: 58 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 40 },
                burst_talent: false,
            };
            &P
        }
        "kamisatoayato" => {
            use crate::talents::kamisatoayato as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 45, frames: [75, 55, 75, 55, 55, 45, 73, 75, 62, 75, 75, 75, 75], cancel: 45 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 47, frames: [76, 56, 76, 56, 56, 47, 76, 76, 63, 76, 76, 76, 76], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 39 },
                burst_talent: false,
            };
            &P
        }
        "kaveh" => {
            use crate::talents::kaveh as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 41, frames: [85, 54, 85, 54, 55, 41, 85, 84, 65, 85, 85, 85, 85], cancel: 41 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 41, frames: [84, 54, 84, 53, 54, 41, 83, 84, 64, 84, 84, 84, 84], cancel: 41 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 35 },
                burst_talent: false,
            };
            &P
        }
        "keqing" => {
            use crate::talents::keqing as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 46, frames: [73, 57, 73, 57, 58, 46, 73, 73, 60, 73, 73, 73, 73], cancel: 46 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 48, frames: [75, 59, 75, 59, 59, 48, 75, 73, 61, 75, 75, 75, 75], cancel: 48 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 40 },
                burst_talent: false,
            };
            &P
        }
        "klee" => {
            use crate::talents::klee as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "pyro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 47, frames: [67, 57, 53, 58, 47, 47, 66, 67, 50, 67, 67, 67, 67], cancel: 47 },
                high: Plunge { abil: "High Plunge", element: "pyro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 48, frames: [71, 60, 55, 61, 48, 48, 68, 71, 53, 71, 71, 71, 71], cancel: 48 },
                collision: Collision { abil: "Plunge Collision", element: "pyro", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 41 },
                burst_talent: false,
            };
            &P
        }
        "lanyan" => {
            use crate::talents::lanyan as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "anemo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 44, frames: [67, 56, 67, 56, 57, 44, 67, 65, 53, 67, 67, 67, 67], cancel: 44 },
                high: Plunge { abil: "High Plunge", element: "anemo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 46, frames: [67, 58, 67, 59, 60, 46, 67, 67, 53, 67, 67, 67, 67], cancel: 46 },
                collision: Collision { abil: "Plunge Collision", element: "anemo", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "lisa" => {
            use crate::talents::lisa as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "electro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 45, frames: [67, 58, 48, 58, 57, 45, 67, 66, 50, 67, 67, 67, 67], cancel: 45 },
                high: Plunge { abil: "High Plunge", element: "electro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 47, frames: [68, 60, 51, 58, 59, 47, 68, 67, 52, 68, 68, 68, 68], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "electro", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 39 },
                burst_talent: false,
            };
            &P
        }
        "lynette" => {
            use crate::talents::lynette as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 45, frames: [73, 58, 73, 58, 58, 45, 73, 72, 59, 73, 73, 73, 73], cancel: 45 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 47, frames: [75, 59, 75, 58, 59, 47, 75, 74, 61, 75, 75, 75, 75], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 39 },
                burst_talent: false,
            };
            &P
        }
        "mavuika" => {
            use crate::talents::mavuika as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 37, frames: [80, 51, 52, 37, 51, 37, 80, 79, 62, 80, 80, 80, 80], cancel: 37 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 41, frames: [83, 54, 55, 40, 53, 41, 83, 82, 65, 83, 83, 83, 83], cancel: 41 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 31 },
                burst_talent: false,
            };
            &P
        }
        "navia" => {
            use crate::talents::navia as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 37, frames: [82, 50, 82, 50, 50, 37, 82, 80, 62, 82, 82, 82, 82], cancel: 37 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 40, frames: [83, 52, 83, 53, 53, 40, 83, 82, 64, 83, 83, 83, 83], cancel: 40 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 31 },
                burst_talent: false,
            };
            &P
        }
        "noelle" => {
            use crate::talents::noelle as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 39, frames: [80, 51, 51, 51, 50, 39, 80, 80, 62, 80, 80, 80, 80], cancel: 39 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 42, frames: [82, 53, 52, 52, 52, 42, 82, 81, 64, 82, 82, 82, 82], cancel: 42 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 33 },
                burst_talent: false,
            };
            &P
        }
        "qiqi" => {
            use crate::talents::qiqi as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 46, frames: [76, 58, 76, 59, 59, 46, 76, 75, 61, 76, 76, 76, 76], cancel: 46 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 46, frames: [77, 59, 77, 60, 61, 46, 76, 77, 63, 77, 77, 77, 77], cancel: 46 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 40 },
                burst_talent: false,
            };
            &P
        }
        "raidenshogun" => {
            use crate::talents::raidenshogun as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 47, frames: [96, 60, 96, 59, 60, 80, 80, 96, 62, 96, 96, 96, 96], cancel: 59 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 49, frames: [99, 61, 99, 60, 62, 84, 84, 99, 65, 99, 99, 99, 99], cancel: 61 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 41 },
                burst_talent: false,
            };
            &P
        }
        "raidenshogun#burst" => {
            use crate::talents::raidenshogun as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge (Musou Isshin)", element: "electro", strike: "blunt", poise: 100.0, ignore_infusion: true, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 49, frames: [85, 58, 85, 59, 59, 78, 81, 85, 60, 85, 85, 85, 85], cancel: 58 },
                high: Plunge { abil: "High Plunge (Musou Isshin)", element: "electro", strike: "blunt", poise: 150.0, ignore_infusion: true, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 51, frames: [88, 60, 88, 60, 60, 83, 81, 88, 61, 88, 88, 88, 88], cancel: 60 },
                collision: Collision { abil: "Plunge Collision (Musou Isshin)", element: "electro", strike: "slash", ignore_infusion: true, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 43 },
                burst_talent: true,
            };
            &P
        }
        "razor" => {
            use crate::talents::razor as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 44, frames: [86, 56, 86, 57, 57, 44, 86, 86, 69, 86, 86, 86, 86], cancel: 44 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 46, frames: [87, 58, 87, 58, 58, 46, 86, 87, 71, 87, 87, 87, 87], cancel: 46 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "rosaria" => {
            use crate::talents::rosaria as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 42, frames: [78, 59, 78, 60, 59, 77, 78, 74, 66, 78, 78, 78, 78], cancel: 59 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 43, frames: [80, 60, 80, 60, 60, 77, 80, 76, 67, 80, 80, 80, 80], cancel: 60 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 36 },
                burst_talent: false,
            };
            &P
        }
        "shikanoinheizou" => {
            use crate::talents::shikanoinheizou as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "anemo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 44, frames: [75, 68, 75, 67, 67, 44, 75, 75, 60, 75, 75, 75, 75], cancel: 44 },
                high: Plunge { abil: "High Plunge", element: "anemo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 47, frames: [78, 69, 78, 70, 69, 47, 78, 76, 62, 78, 78, 78, 78], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "anemo", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "sucrose" => {
            use crate::talents::sucrose as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "anemo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 45, frames: [66, 56, 47, 45, 45, 45, 66, 65, 49, 66, 66, 66, 66], cancel: 45 },
                high: Plunge { abil: "High Plunge", element: "anemo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 46, frames: [68, 59, 49, 46, 46, 46, 68, 68, 51, 68, 68, 68, 68], cancel: 46 },
                collision: Collision { abil: "Plunge Collision", element: "anemo", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 39 },
                burst_talent: false,
            };
            &P
        }
        "wriothesley" => {
            use crate::talents::wriothesley as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "cryo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 44, frames: [75, 62, 75, 63, 64, 44, 75, 75, 49, 75, 75, 75, 75], cancel: 44 },
                high: Plunge { abil: "High Plunge", element: "cryo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 47, frames: [76, 65, 76, 64, 63, 47, 76, 76, 51, 76, 76, 76, 76], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "cryo", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "xiangling" => {
            use crate::talents::xiangling as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 45, frames: [77, 59, 77, 59, 58, 75, 77, 74, 62, 77, 77, 77, 77], cancel: 58 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 46, frames: [77, 58, 77, 60, 60, 77, 77, 76, 63, 77, 77, 77, 77], cancel: 58 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 39 },
                burst_talent: false,
            };
            &P
        }
        "xianyun" => {
            use crate::talents::xianyun as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "anemo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 44, frames: [65, 56, 50, 59, 59, 44, 65, 65, 48, 65, 65, 65, 65], cancel: 44 },
                high: Plunge { abil: "High Plunge", element: "anemo", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 46, frames: [68, 59, 54, 59, 59, 46, 68, 67, 51, 68, 68, 68, 68], cancel: 46 },
                collision: Collision { abil: "Plunge Collision", element: "anemo", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 38 },
                burst_talent: false,
            };
            &P
        }
        "xilonen" => {
            use crate::talents::xilonen as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 100.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 47, frames: [75, 59, 75, 59, 58, 47, 75, 74, 60, 75, 75, 75, 75], cancel: 47 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 50, frames: [75, 62, 75, 60, 61, 50, 74, 75, 61, 75, 75, 75, 75], cancel: 50 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: true, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 41 },
                burst_talent: false,
            };
            &P
        }
        "xinyan" => {
            use crate::talents::xinyan as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "physical", strike: "blunt", poise: 150.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: Some(1.0), radius: 3.0, hitmark: 38, frames: [81, 51, 51, 51, 51, 38, 81, 79, 64, 81, 81, 81, 81], cancel: 38 },
                high: Plunge { abil: "High Plunge", element: "physical", strike: "blunt", poise: 200.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: Some(1.0), radius: 5.0, hitmark: 40, frames: [82, 53, 53, 52, 53, 40, 82, 81, 66, 82, 82, 82, 82], cancel: 40 },
                collision: Collision { abil: "Plunge Collision", element: "physical", strike: "slash", ignore_infusion: false, mult: &t::COLLISION, offset: Some(1.0), radius: 1.0, delay: 32 },
                burst_talent: false,
            };
            &P
        }
        "yaemiko" => {
            use crate::talents::yaemiko as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "electro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 46, frames: [66, 58, 48, 58, 58, 46, 66, 66, 50, 66, 66, 66, 66], cancel: 46 },
                high: Plunge { abil: "High Plunge", element: "electro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 49, frames: [68, 60, 51, 60, 60, 49, 68, 68, 52, 68, 68, 68, 68], cancel: 49 },
                collision: Collision { abil: "Plunge Collision", element: "electro", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 40 },
                burst_talent: false,
            };
            &P
        }
        "yanfei" => {
            use crate::talents::yanfei as t;
            static P: PlungeSet = PlungeSet {
                low: Plunge { abil: "Low Plunge", element: "pyro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::LOWPLUNGE, offset: None, radius: 3.0, hitmark: 45, frames: [65, 57, 46, 57, 57, 45, 65, 66, 48, 65, 65, 65, 65], cancel: 45 },
                high: Plunge { abil: "High Plunge", element: "pyro", strike: "default", poise: 0.0, ignore_infusion: false, mult: &t::HIGHPLUNGE, offset: None, radius: 3.5, hitmark: 47, frames: [67, 58, 49, 59, 59, 47, 67, 67, 50, 67, 67, 67, 67], cancel: 47 },
                collision: Collision { abil: "Plunge Collision", element: "pyro", strike: "default", ignore_infusion: false, mult: &t::COLLISION, offset: None, radius: 1.5, delay: 39 },
                burst_talent: false,
            };
            &P
        }
        _ => return None,
    })
}
