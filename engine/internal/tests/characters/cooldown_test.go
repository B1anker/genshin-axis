package characters

import (
	"encoding/json"
	"strconv"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/venti"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/keys"
)

type extendedCooldown interface {
	IncreaseActionCooldown(action.Action, int)
	SetNumCharges(action.Action, int)
}

func TestVentiIncreaseActionCooldown(t *testing.T) {
	const q = action.ActionBurst
	for _, remaining := range []int{1, 30, 31} {
		t.Run(strconv.Itoa(remaining), func(t *testing.T) {
			c := fieldTeam(t, keys.Venti, 0)
			w := c.Player.ActiveChar()
			ext := w.Character.(extendedCooldown)
			ext.IncreaseActionCooldown(q, 30)
			if w.Charges(q) != 1 || w.Cooldown(q) != 0 {
				t.Fatal("extension started a new cooldown")
			}

			w.SetCD(q, 50)
			for range 50 - remaining {
				advanceCoreFrame(c)
			}
			ext.IncreaseActionCooldown(q, 30)
			for n := remaining + 30; n > 0; n-- {
				if w.Charges(q) != 0 || w.Cooldown(q) != n {
					t.Fatalf("frame %d: cooldown=%d charges=%d, want %d and 0", c.F, w.Cooldown(q), w.Charges(q), n)
				}
				advanceCoreFrame(c)
			}
			if w.Cooldown(q) != 0 || w.Charges(q) != 1 {
				t.Fatal("charge not restored exactly at extended expiry")
			}
			raw, err := c.Log.Dump()
			if err != nil {
				t.Fatal(err)
			}
			var logs glog.EventArr
			if err := json.Unmarshal(raw, &logs); err != nil {
				t.Fatal(err)
			}
			for _, entry := range logs {
				if entry.Event == glog.LogCooldownEvent && entry.Msg == q.String()+" cooldown forcefully increased" {
					if entry.Logs["expiry"] != float64(remaining+30) || entry.Logs["charges_remain"] != float64(0) {
						t.Fatalf("incorrect extended cooldown log: %v", entry.Logs)
					}
					return
				}
			}
			t.Fatal("missing extension log")
		})
	}
}

func TestVentiIncreaseActionCooldownQueue(t *testing.T) {
	const q = action.ActionBurst
	c := fieldTeam(t, keys.Venti, 0)
	w := c.Player.ActiveChar()
	ext := w.Character.(extendedCooldown)
	ext.SetNumCharges(q, 2)
	w.SetCD(q, 10)
	w.SetCD(q, 20)
	ext.IncreaseActionCooldown(q, 30)
	ext.IncreaseActionCooldown(q, 30)
	for frame := 0; frame <= 90; frame++ {
		charges, remaining := 0, 70-frame
		if frame >= 70 {
			charges, remaining = 1, 90-frame
		}
		if frame == 90 {
			charges = 2
		}
		if w.Charges(q) != charges || w.Cooldown(q) != remaining {
			t.Fatalf("frame %d: charges=%d remaining=%d, want %d and %d", c.F, w.Charges(q), w.Cooldown(q), charges, remaining)
		}
		advanceCoreFrame(c)
	}
	// Reusing a charge on the reset frame must invalidate both old timers.
	w.SetCD(q, 10)
	ext.IncreaseActionCooldown(q, 30)
	w.ResetActionCooldown(q)
	w.SetCD(q, 50)
	for range 50 {
		if w.Charges(q) != 1 {
			t.Fatalf("obsolete worker restored a charge at frame %d", c.F)
		}
		advanceCoreFrame(c)
	}
	if w.Charges(q) != 2 {
		t.Fatal("reset left a missing charge")
	}
}
