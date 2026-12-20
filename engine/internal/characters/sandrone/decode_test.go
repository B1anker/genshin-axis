package sandrone

import (
	"math"
	"slices"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() { testhelper.RegisterTestWeapon() }

func newSandrone(t *testing.T) *char {
	t.Helper()
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	c.Combat.SetPlayer(avatar.New(c, info.Point{}, 1))
	e := enemy.New(c, info.EnemyProfile{Level: 100, Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Sandrone, testhelper.TestWeaponKey)
	p.Talents.Burst = 2 // distinguish Q's level from E's
	if _, err := c.AddChar(p); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	return c.Player.ActiveChar().Character.(*char)
}

func through(c *char, frame int) {
	for c.Core.F < frame {
		c.Core.F++
		c.Core.Tick()
	}
}

func TestSandroneFramesAndRadiance(t *testing.T) {
	for _, tc := range []struct {
		name, key string
		tag       attacks.AttackTag
		beam, ray float64
	}{
		{"normal", "", attacks.AttackTagExtra, chargeBeam[0], burstRay[1]},
		{"conduct", reactable.PolestarFieldKey, attacks.AttackTagDirectStellarConduct, chargeBeamSSC[0], burstRaySSC[1]},
		{"swirl", reactable.RadianceSwirlKey, attacks.AttackTagDirectStellarSwirl, chargeBeamSSw[0], burstRaySSw[1]},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := newSandrone(t)
			if tc.key != "" {
				c.AddStatus(tc.key, 1000, false)
			}
			var beams []int
			var ray info.AttackInfo
			c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
				ai := args[1].(*info.AttackEvent).Info
				switch {
				case strings.HasPrefix(ai.Abil, "Condensed Beam"):
					beams = append(beams, c.Core.F)
					if ai.AttackTag != tc.tag || ai.Mult != tc.beam || !slices.Contains(ai.AdditionalTags, attacks.AttackTagSandroneBeam) || (ai.Durability == 0) != (tc.key != "") {
						t.Errorf("incorrect beam conversion: tag=%v multiplier=%g durability=%v", ai.AttackTag, ai.Mult, ai.Durability)
					}
				case strings.HasPrefix(ai.Abil, "Convective Inhibition Ray"):
					ray = ai
				}
			}, "check-conversion")
			if _, err := c.ChargeAttack(map[string]int{"frames": 185}); err != nil {
				t.Fatal(err)
			}
			for f := 43; f <= 223; f++ {
				through(c, f)
				want := min(100., float64((f-43)/12+1)*3.2+float64((f-43)/60)*17)
				if math.Abs(c.decode-want) > 1e-8 {
					t.Fatalf("frame %d: decode=%g, want %g", f, c.decode, want)
				}
			}
			through(c, 228)
			if !slices.Equal(beams, []int{103, 163, 223}) {
				t.Errorf("unexpected beam frames %v", beams)
			}
			if _, err := c.Burst(nil); err != nil {
				t.Fatal(err)
			}
			through(c, 228+rayHitmark)
			// Five on-field ticks have lost 12.5 Decode before the ray.
			wantTag, wantMult := tc.tag, tc.ray*1.1
			if tc.key == "" {
				wantTag, wantMult = attacks.AttackTagElementalBurst, tc.ray
			}
			if ray.AttackTag != wantTag || math.Abs(ray.Mult-wantMult) > 1e-8 || (ray.Durability == 0) != (tc.key != "") {
				t.Errorf("ray tag=%v mult=%v durability=%v, want %v and %g", ray.AttackTag, ray.Mult, ray.Durability, wantTag, wantMult)
			}
			if (c.a1RefinedTactics == 0) != (tc.key != "") {
				t.Errorf("unexpected remaining refined tactics: %d", c.a1RefinedTactics)
			}
		})
	}
}

func TestSandroneOverdrive(t *testing.T) {
	c := newSandrone(t)
	var shots []int
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Power Overdrive" {
			shots = append(shots, c.Core.F)
		}
	}, "overdrive")
	if _, err := c.ChargeAttack(map[string]int{"frames": 320}); err != nil {
		t.Fatal(err)
	}
	through(c, 363)
	if !slices.Equal(shots, []int{273, 297, 321, 345}) {
		t.Errorf("overdrive did not repeat: %v", shots)
	}
	if c.currFagio != stateOverdriveIdle {
		t.Fatal("expected overdrive between charges")
	}
	if _, err := c.ChargeAttack(map[string]int{"frames": 75}); err != nil {
		t.Fatal(err)
	}
	if c.currFagio != stateOverdriveCharge {
		t.Error("switched into decoding while still in overdrive")
	}
	through(c, 481)
	through(c, 481+20*30)
	if c.currFagio != stateOverdriveIdle || c.decode != 50 {
		t.Fatalf("lost overdrive at exactly 50: state=%v decode=%v", c.currFagio, c.decode)
	}
	through(c, 481+21*30)
	if c.currFagio != stateIdle || c.decode != 47.5 {
		t.Fatal("overdrive did not end below 50")
	}
}

func TestSandroneInterruptedOverdrive(t *testing.T) {
	c := newSandrone(t)
	c.addDecode(100)
	c.reduceDecode(100)
	through(c, 19)
	if c.currFagio != stateIdle {
		t.Fatal("delayed activation restored overdrive after decode was spent")
	}
}

func TestSandroneA1AndA4(t *testing.T) {
	c := newSandrone(t)
	c.addDecode(51)
	if got := c.a1OnSkill(); got != 1 {
		t.Errorf("A1 without radiance: %v", got)
	}
	c.AddStatus(reactable.PolestarFieldKey, 60, false)
	if got := c.a1OnSkill(); got != 4 {
		t.Errorf("A1 above 50: %v", got)
	}
	c.reduceDecode(1)
	if got := c.a1OnSkill(); got != 1 {
		t.Errorf("A1 at 50: %v", got)
	}
	c.BaseStats[attributes.ATK] += 3000
	if em := c.Stat(attributes.EM); em != 100+160 {
		t.Errorf("A4 cap: EM=%g", em)
	}
}

func TestSandroneDefaultChargeEndsInOverdrive(t *testing.T) {
	c := newSandrone(t)
	c.addDecode(100)
	through(c, 19)
	var shots []string
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		shots = append(shots, args[1].(*info.AttackEvent).Info.Abil)
	}, "count-overdrive")
	if _, err := c.ChargeAttack(nil); err != nil {
		t.Fatal(err)
	}
	through(c, 150)
	if !slices.Equal(shots, []string{"Power Overdrive"}) || c.currFagio != stateOverdriveIdle {
		t.Fatalf("unbounded charge used stale decoding state: hits=%v state=%v", shots, c.currFagio)
	}
}
