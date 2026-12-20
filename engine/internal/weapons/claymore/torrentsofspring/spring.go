package torrentsofspring

import (
	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

func init() {
	// data/weapons.json 12517 matches 13507 in both growth curves, both
	// initial values (49.1377 and 0.036), and all seven promotion tiers.
	catalog.WeaponMap[keys.TorrentsOfSpring] = &model.WeaponData{
		Id:          12517,
		Key:         "torrentsofspring",
		Rarity:      5,
		WeaponClass: model.WeaponType_WEAPON_CLAYMORE,
		ImageName:   "UI_EquipIcon_Claymore_Anchor_Awaken",
		BaseStats:   catalog.WeaponMap[keys.CalamityQueller].BaseStats,
	}
	core.RegisterWeaponFunc(keys.TorrentsOfSpring, NewWeapon)
}

type Weapon struct{ Index int }

func (w *Weapon) SetIndex(idx int) { w.Index = idx }
func (w *Weapon) Init() error      { return nil }

const (
	window  = "torrents-of-spring"
	upgrade = "torrents-of-spring-extra-atk"
)

func NewWeapon(c *core.Core, char *character.CharWrapper, p info.WeaponProfile) (info.Weapon, error) {
	atk := make([]float64, attributes.EndStatType)
	atk[attributes.ATKP] = 0.16 + 0.04*float64(p.Refine-1)
	bonus := 0.20 + 0.05*float64(p.Refine-1)
	addATK := func(key string, duration int) {
		char.AddStatMod(character.StatMod{
			Base:         modifier.NewBase(key, duration),
			AffectedStat: attributes.ATKP,
			Amount:       func() []float64 { return atk },
		})
	}
	addATK("torrents-of-spring-atk", -1)

	// An Electro hit refreshes the entire 15 s window. Enhancing it alone
	// never restarts the clock. Check the active character at damage time.
	apply := func(duration int, enhanced bool) {
		amount := bonus
		if enhanced {
			addATK(upgrade, duration)
			amount *= 2
		}
		buff := character.ReactBonusMod{
			Base: modifier.NewBase("torrents-of-spring-stellar-conduct", duration),
			Amount: func(ai info.AttackInfo) float64 {
				if ai.ActorIndex == c.Player.Active() && ai.AttackTag == attacks.AttackTagDirectStellarConduct {
					return amount
				}
				return 0
			},
		}
		for _, member := range c.Player.Chars() {
			member.AddReactBonusMod(buff)
		}
	}
	enhance := func() {
		if left := char.StatusDuration(window); left > 0 && char.StatusDuration(upgrade) == 0 {
			apply(left, true)
		}
	}
	key := window + "-" + char.Base.Key.String()
	c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		ai := args[1].(*info.AttackEvent).Info
		if ai.ActorIndex != char.Index() || (ai.AttackTag.IsReaction() && !ai.AttackTag.IsDirect()) {
			return
		}
		direct := ai.AttackTag == attacks.AttackTagDirectStellarConduct
		if ai.Element == attributes.Electro {
			char.AddStatus(window, 15*60, false)
			apply(15*60, direct || char.StatusDuration(upgrade) > 0)
		} else if direct {
			enhance()
		}
	}, key)
	c.Events.Subscribe(event.OnStellarConduct, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.ActorIndex == char.Index() {
			enhance()
		}
	}, key)
	return &Weapon{}, nil
}
