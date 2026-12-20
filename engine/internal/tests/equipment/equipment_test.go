// Package equipment exercises equipment through the core registry and the
// same player, reaction and impact paths used by a running battle.
package equipment

import (
	"math"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/artifacts/disenchantmentindeepshadow"
	_ "github.com/genshinsim/gcsim/internal/artifacts/scrolloftheheroofcindercity"
	_ "github.com/genshinsim/gcsim/internal/characters/barbara"
	_ "github.com/genshinsim/gcsim/internal/characters/faruzan"
	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
	_ "github.com/genshinsim/gcsim/internal/characters/lisa"
	_ "github.com/genshinsim/gcsim/internal/characters/noelle"
	_ "github.com/genshinsim/gcsim/internal/characters/razor"
	_ "github.com/genshinsim/gcsim/internal/characters/venti"
	_ "github.com/genshinsim/gcsim/internal/weapons/bow/astralvulturescrimsonplumage"
	_ "github.com/genshinsim/gcsim/internal/weapons/catalyst/nocturnes"
	_ "github.com/genshinsim/gcsim/internal/weapons/claymore/gestofthemightywolf"
	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() { testhelper.RegisterTestWeapon() }

func weapon(key keys.Char, w keys.Weapon, refine int) info.CharacterProfile {
	p := testhelper.DefaultProfile(key, w)
	p.Weapon.Refine = refine
	p.Params["start_energy"] = 0
	return p
}

func plain(key keys.Char) info.CharacterProfile { return weapon(key, testhelper.TestWeaponKey, 1) }

func team(t *testing.T, profiles ...info.CharacterProfile) (*core.Core, *enemy.Enemy) {
	t.Helper()
	c, err := core.New(core.Opt{Seed: 1, DamageMode: true})
	if err != nil {
		t.Fatal(err)
	}
	c.F = 0
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	target := addEnemy(c)
	c.Combat.DefaultTarget = target.Key()
	for _, p := range profiles {
		if _, err := c.AddChar(p); err != nil {
			t.Fatal(err)
		}
	}
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(0)
	return c, target
}

func addEnemy(c *core.Core) *enemy.Enemy {
	target := enemy.New(c, info.EnemyProfile{Level: 100, HP: 1e8, Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(target)
	return target
}

func near(t *testing.T, label string, got, want float64) {
	t.Helper()
	if math.IsNaN(got) || math.Abs(got-want) > 1e-9 {
		t.Errorf("%s = %.12g, want %.12g", label, got, want)
	}
}
