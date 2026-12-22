// Export monster profiles, name aliases, and monster HP curves from the Go catalog.
// Run from engine/: go run ../rust/axis-data/gen_monsters.go > ../rust/axis-data/data/monsters.json
package main

import (
	"encoding/json"
	"os"
	"sort"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/shortcut"
)

func main() {
	curves := make(map[string][]float64)
	monsters := make(map[string]any)
	aliases := make(map[string]int)

	ids := make([]int, 0, len(catalog.MonsterMap))
	for id := range catalog.MonsterMap {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })

	for _, id := range ids {
		m := catalog.MonsterMap[id]
		bs := m.BaseStats
		curveName := bs.HpCurve.String()
		if _, ok := curves[curveName]; !ok {
			if c, ok := catalog.GrowCurve[bs.HpCurve]; ok {
				curves[curveName] = c
			}
		}
		drops := make([]any, 0, len(bs.HpDrop))
		for _, d := range bs.HpDrop {
			drops = append(drops, map[string]any{
				"drop_id":    d.DropId,
				"hp_percent": d.HpPercent,
			})
		}
		monsters[m.Key] = map[string]any{
			"id":            m.Id,
			"key":           m.Key,
			"base_hp":       bs.BaseHp,
			"hp_curve":      curveName,
			"freeze_resist": bs.FreezeResist,
			"resist": map[string]float64{
				"pyro":     bs.Resist.FireResist,
				"hydro":    bs.Resist.WaterResist,
				"dendro":   bs.Resist.GrassResist,
				"electro":  bs.Resist.ElectricResist,
				"anemo":    bs.Resist.WindResist,
				"cryo":     bs.Resist.IceResist,
				"geo":      bs.Resist.RockResist,
				"physical": bs.Resist.PhysicalResist,
			},
			"hp_drops": drops,
		}
	}

	for name, id := range shortcut.MonsterNameToID {
		if m, ok := catalog.MonsterMap[id]; ok {
			_ = m
			aliases[name] = id
		}
	}

	out := map[string]any{
		"curves":   curves,
		"monsters": monsters,
		"aliases":  aliases,
	}
	enc := json.NewEncoder(os.Stdout)
	if err := enc.Encode(out); err != nil {
		panic(err)
	}
}
