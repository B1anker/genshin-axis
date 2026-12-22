// Export the character base data required by the Rust kits from the Go catalog.
// Run from engine/: go run ../rust/axis-data/gen_characters.go > /tmp/axis-characters.json
package main

import (
	"encoding/json"
	"os"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/model"
)

func main() {
	result := make(map[string]any)
	for _, c := range catalog.CharacterMap {
		s := c.Stats
		if s == nil {
			continue
		}
		promo := make([]any, 0, len(s.PromoData))
		for _, p := range s.PromoData {
			props := make([]any, 0, len(p.AddProps))
			for _, a := range p.AddProps {
				props = append(props, map[string]any{"prop": a.PropType.String(), "value": a.Value})
			}
			promo = append(promo, map[string]any{"max_level": p.MaxLevel, "props": props})
		}
		rarity := 5
		if c.Rarity == model.QualityType_QUALITY_PURPLE {
			rarity = 4
		}
		result[c.Key] = map[string]any{"key": c.Key, "rarity": rarity, "element": c.Element.String(), "weapon_class": c.WeaponClass.String(), "body": c.Body.String(), "region": c.Region.String(), "base_hp": s.BaseHp, "base_atk": s.BaseAtk, "base_def": s.BaseDef, "em": s.ElementMastery, "hp_curve": s.HpCurve.String(), "atk_curve": s.AtkCurve.String(), "def_curve": s.DefCruve.String(), "promo": promo}
	}
	if err := json.NewEncoder(os.Stdout).Encode(result); err != nil {
		panic(err)
	}
}
