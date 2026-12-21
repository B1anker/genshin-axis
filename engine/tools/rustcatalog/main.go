// Command rustcatalog dumps the static catalog tables (characters, weapons,
// growth curves, artifact set keys and name aliases) into the JSON consumed by
// rust/axis-data/build.rs.
//
// Usage, from engine/ (the Go module root):
//
//	go run ./tools/rustcatalog ../rust/axis-data/data/catalog.json
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/shortcut"
)

type promoAdd struct {
	Prop  string  `json:"prop"`
	Value float64 `json:"value"`
}

type promo struct {
	MaxLevel int        `json:"max_level"`
	Props    []promoAdd `json:"props"`
}

type charData struct {
	Rarity      int     `json:"rarity"`
	Element     string  `json:"element"`
	WeaponClass string  `json:"weapon_class"`
	Body        string  `json:"body"`
	Region      string  `json:"region"`
	BaseHP      float64 `json:"base_hp"`
	BaseAtk     float64 `json:"base_atk"`
	BaseDef     float64 `json:"base_def"`
	EM          float64 `json:"em"`
	HpCurve     string  `json:"hp_curve"`
	AtkCurve    string  `json:"atk_curve"`
	DefCurve    string  `json:"def_curve"`
	Promo       []promo `json:"promo"`
}

type weaponProp struct {
	Prop  string  `json:"prop"`
	Value float64 `json:"value"`
	Curve string  `json:"curve"`
}

type weaponData struct {
	Class  string       `json:"class"`
	Rarity int          `json:"rarity"`
	Props  []weaponProp `json:"props"`
	Promo  []promo      `json:"promo"`
}

type catalogJSON struct {
	Characters map[string]charData   `json:"characters"`
	Curves     map[string][]float64  `json:"curves"`
	Weapons    map[string]weaponData `json:"weapons"`
	Sets       []string              `json:"sets"`
	CharAlias  map[string]string     `json:"char_aliases"`
	WeaponAlia map[string]string     `json:"weapon_aliases"`
	SetAlias   map[string]string     `json:"set_aliases"`
}

func charPromo(data []*model.PromotionData) []promo {
	out := make([]promo, 0, len(data))
	for _, p := range data {
		row := promo{MaxLevel: int(p.GetMaxLevel()), Props: make([]promoAdd, 0, len(p.GetAddProps()))}
		for _, a := range p.GetAddProps() {
			row.Props = append(row.Props, promoAdd{Prop: a.GetPropType().String(), Value: a.GetValue()})
		}
		out = append(out, row)
	}
	return out
}

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: rustcatalog <output.json>")
		os.Exit(2)
	}
	out := catalogJSON{
		Characters: make(map[string]charData),
		Curves:     make(map[string][]float64),
		Weapons:    make(map[string]weaponData),
		Sets:       make([]string, 0),
		CharAlias:  make(map[string]string),
		WeaponAlia: make(map[string]string),
		SetAlias:   make(map[string]string),
	}
	for k, v := range catalog.GrowCurve {
		out.Curves[k.String()] = v
	}
	for k, c := range catalog.CharacterMap {
		s := c.GetStats()
		out.Characters[k.String()] = charData{
			Rarity:      int(c.GetRarity()),
			Element:     c.GetElement().String(),
			WeaponClass: c.GetWeaponClass().String(),
			Body:        c.GetBody().String(),
			Region:      c.GetRegion().String(),
			BaseHP:      s.GetBaseHp(),
			BaseAtk:     s.GetBaseAtk(),
			BaseDef:     s.GetBaseDef(),
			EM:          s.GetElementMastery(),
			HpCurve:     s.GetHpCurve().String(),
			AtkCurve:    s.GetAtkCurve().String(),
			DefCurve:    s.GetDefCruve().String(),
			Promo:       charPromo(s.GetPromoData()),
		}
	}
	for k, w := range catalog.WeaponMap {
		s := w.GetBaseStats()
		d := weaponData{
			Class:  w.GetWeaponClass().String(),
			Rarity: int(w.GetRarity()),
			Props:  make([]weaponProp, 0, len(s.GetBaseProps())),
			Promo:  charPromo(s.GetPromoData()),
		}
		for _, p := range s.GetBaseProps() {
			d.Props = append(d.Props, weaponProp{
				Prop:  p.GetPropType().String(),
				Value: p.GetInitialValue(),
				Curve: p.GetCurve().String(),
			})
		}
		out.Weapons[k.String()] = d
	}
	for k := range catalog.ArtifactMap {
		out.Sets = append(out.Sets, k.String())
	}
	// map iteration order is random; keep the checked-in file reproducible
	sort.Strings(out.Sets)
	for a, k := range shortcut.CharNameToKey {
		out.CharAlias[strings.ToLower(a)] = k.String()
	}
	for a, k := range shortcut.WeaponNameToKey {
		out.WeaponAlia[strings.ToLower(a)] = k.String()
	}
	for a, k := range shortcut.SetNameToKey {
		out.SetAlias[strings.ToLower(a)] = k.String()
	}
	b, err := json.Marshal(out)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if err := os.MkdirAll(filepath.Dir(os.Args[1]), 0o755); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	b = append(b, '\n')
	if err := os.WriteFile(os.Args[1], b, 0o644); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("wrote %s: %d characters, %d weapons, %d curves, %d sets\n", os.Args[1],
		len(out.Characters), len(out.Weapons), len(out.Curves), len(out.Sets))
}
