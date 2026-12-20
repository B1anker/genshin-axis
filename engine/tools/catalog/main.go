// Command catalog exports data from the same typed tables used by the simulator.
package main

import (
	"encoding/json"
	"log"
	"os"
	"strings"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/model"
)

func weapon(t model.WeaponType) string {
	if t == model.WeaponType_WEAPON_SWORD_ONE_HAND {
		return "sword"
	}
	if t == model.WeaponType_WEAPON_POLE {
		return "polearm"
	}
	return strings.ToLower(strings.TrimPrefix(t.String(), "WEAPON_"))
}

func main() {
	type item map[string]any
	rows := map[string]map[string]item{}
	for _, kind := range []string{"characters", "weapons", "sets", "enemies"} {
		rows[kind] = map[string]item{}
	}
	for _, c := range catalog.CharacterMap {
		rarity := 5
		if c.Rarity == model.QualityType_QUALITY_PURPLE {
			rarity = 4
		}
		rows["characters"][c.Key] = item{"weaponType": weapon(c.WeaponClass), "element": c.Element.String(), "icon": c.IconName, "rarity": rarity}
	}
	for _, w := range catalog.WeaponMap {
		rows["weapons"][w.Key] = item{"weaponType": weapon(w.WeaponClass), "rarity": w.Rarity}
	}
	rows["weapons"][keys.TorrentsOfSpring.String()] = item{"weaponType": "claymore", "rarity": 5}
	for _, a := range catalog.ArtifactMap {
		rows["sets"][a.Key] = item{}
	}
	for _, m := range catalog.MonsterMap {
		rows["enemies"][m.Key] = item{"res": m.GetBaseStats().GetResist()}
	}
	if err := json.NewEncoder(os.Stdout).Encode(rows); err != nil {
		log.Fatal(err)
	}
}
