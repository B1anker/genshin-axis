package character

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

func TestSnapshotNestedStatReadAfterExpiry(t *testing.T) {
	frame := 0
	c := &CharWrapper{f: &frame, log: &glog.NilLogger{}}
	c.BaseStats[attributes.BaseHP] = 10000
	c.AddStatMod(StatMod{
		Base: modifier.NewBase("temporary", 1),
		Amount: func() []float64 {
			t.Fatal("expired modifier was evaluated")
			return nil
		},
	})
	c.AddStatus("unrelated", -1, false)
	hp := attributes.Stats{attributes.HPP: 0.2}
	c.AddStatMod(StatMod{
		Base:         modifier.NewBase("hp-bonus", 10),
		AffectedStat: attributes.HPP,
		Amount:       func() []float64 { return hp[:] },
	})
	var atk attributes.Stats
	c.AddStatMod(StatMod{
		Base:         modifier.NewBase("hp-to-atk", -1),
		AffectedStat: attributes.ATK,
		Amount: func() []float64 {
			atk[attributes.ATK] = c.MaxHP() * 0.008
			return atk[:]
		},
	})

	// The first snapshot at expiry must see the same HP bonus as later reads.
	frame = 1
	for i := range 2 {
		stats, _ := c.Stats()
		if got := stats[attributes.ATK]; got != 96 {
			t.Fatalf("snapshot %d: got %v ATK, want 0.8%% of 12000 HP (96)", i, got)
		}
	}
	if len(c.mods) != 3 || !c.StatusIsActive("unrelated") {
		t.Fatal("only the expired stat modifier should be removed")
	}
}
