package simulation

import (
	"slices"
	"strconv"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/stats/reaction"
)

type panel struct {
	Stats     attributes.Stats `json:"stats"`
	HP        float64          `json:"hp"`
	Energy    float64          `json:"energy"`
	Reactions reactionPanel    `json:"reactions"`
}

// Keep this comparable so unchanged frames remain compressed. A field with
// zero stacks must be distinguishable from a character outside the field.
type fieldStacks int

func (n fieldStacks) MarshalJSON() ([]byte, error) {
	if n < 0 {
		return []byte("null"), nil
	}
	return strconv.AppendInt(nil, int64(n), 10), nil
}

type reactionPanel struct {
	Conduct       float64     `json:"stellar-conduct"`
	Swirl         float64     `json:"stellar-swirl"`
	Charged       float64     `json:"lunarcharged"`
	Bloom         float64     `json:"lunarbloom"`
	Crystallize   float64     `json:"lunarcrystallize"`
	SharedSwirl   float64     `json:"stellar-swirl-shared"`
	SharedCharged float64     `json:"lunarcharged-shared"`
	SharedCrystal float64     `json:"lunarcrystallize-shared"`
	Stacks        fieldStacks `json:"stacks"`
	Coefficient   float64     `json:"stellar-conduct-coefficient"`
}

func reactionsAt(ch *character.CharWrapper) reactionPanel {
	// Match the actual per-character lookup in calcDirectReaction.
	count := ch.Tags[reactable.PolestarFieldStacksKey]
	r := reactionPanel{
		Conduct:       ch.TraceReaction(attacks.AttackTagDirectStellarConduct),
		Swirl:         ch.TraceReaction(attacks.AttackTagDirectStellarSwirl),
		Charged:       ch.TraceReaction(attacks.AttackTagDirectLunarCharged),
		Bloom:         ch.TraceReaction(attacks.AttackTagDirectLunarBloom),
		Crystallize:   ch.TraceReaction(attacks.AttackTagDirectLunarCrystallize),
		SharedSwirl:   ch.TraceReaction(attacks.AttackTagReactionStellarSwirl),
		SharedCharged: ch.TraceReaction(attacks.AttackTagReactionLunarCharge),
		SharedCrystal: ch.TraceReaction(attacks.AttackTagReactionLunarCrystallize),
		Stacks:        -1,
		Coefficient:   reactable.StellarconductMult[count],
	}
	if ch.StatusIsActive(reactable.PolestarFieldKey) {
		r.Stacks = fieldStacks(count)
	}
	return r
}

// Until is the engine's current expiry frame, not a prediction made at
// cast time. Resets and reductions will therefore produce a new sample.
type burst struct {
	Value   float64 `json:"value"`
	Max     float64 `json:"max"`
	Need    float64 `json:"need"`
	Mode    string  `json:"mode"`
	Until   int     `json:"until"`
	Charges int     `json:"charges"`
	Ready   bool    `json:"ready"`
}
type decision struct {
	Frame int  `json:"frame"`
	Index int  `json:"index"`
	Cast  bool `json:"cast"`
	burst
}

func burstAt(ch *character.CharWrapper, frame int, ok bool) burst {
	q := action.ActionBurst
	b := burst{Value: ch.Energy, Max: ch.EnergyMax, Need: ch.EnergyMax, Mode: "normal", Charges: ch.Charges(q), Ready: ok}
	if left := ch.Cooldown(q); left > 0 {
		b.Until = frame + left
	}
	switch ch.Base.Key.String() {
	case "mavuika":
		value, _ := ch.Condition([]string{"fightingspirit"})
		b.Value, b.Max, b.Need, b.Mode = value.(float64), 200, 100, "spirit"
	case "skirk":
		value, _ := ch.Condition([]string{"serpents_subtlety"})
		b.Value, b.Max, b.Need, b.Mode = value.(float64), 100, 50, "subtlety"
		if ch.StatusIsActive("seven-phase-flash") {
			b.Mode, b.Need = "flash", 0
		}
	case "flins":
		if ch.StatModIsActive("thunderous-symphony") {
			b.Mode, b.Need = "symphony", 30
		}
	case "varesa":
		if ch.StatusIsActive("apex-drive") {
			b.Mode, b.Need = "apex", 30
		}
	}
	return b
}

type interval struct {
	Index int                `json:"index"`
	Key   string             `json:"key"`
	Start int                `json:"start"`
	End   int                `json:"end"`
	Stats map[string]float64 `json:"stats"`
	raw   attributes.Stats
}

type change[T comparable] struct {
	Frame int `json:"frame"`
	Data  T   `json:"data"`
}

type series[T comparable] []change[T]

func (s *series[T]) add(f int, a T) {
	if len(*s) == 0 || (*s)[len(*s)-1].Data != a {
		*s = append(*s, change[T]{f, a})
	}
}

type auraChange struct {
	Frame int      `json:"frame"`
	Data  []string `json:"data"`
}

type Trace struct {
	Auras     map[int][]auraChange       `json:"auras"`
	Players   []series[panel]            `json:"players"`
	Bursts    []series[burst]            `json:"bursts"`
	Decisions []decision                 `json:"decisions"`
	Enemies   map[int]series[[9]float64] `json:"enemies"`
	Active    series[int]                `json:"active"`
	StatMods  []*interval                `json:"statMods"`
	Frames    int                        `json:"frames"`
	last      []map[string]*interval
}

func (t *Trace) record(c *core.Core) {
	if c.F < 0 {
		return
	}
	t.Frames = c.F + 1
	t.Active.add(c.F, c.Player.Active())
	for i, ch := range c.Player.Chars() {
		ok, _ := ch.ActionReady(action.ActionBurst, nil)
		t.Bursts[i].add(c.F, burstAt(ch, c.F, ok))
		s := ch.TraceStats(func(key string, values attributes.Stats) {
			prev := t.last[i][key]
			if prev != nil && prev.End == c.F && prev.raw == values {
				prev.End++
				return
			}
			stats := map[string]float64{}
			for k, x := range values {
				if x != 0 {
					stats[attributes.Stat(k).String()] = x
				}
			}
			row := &interval{i, key, c.F, c.F + 1, stats, values}
			t.StatMods = append(t.StatMods, row)
			t.last[i][key] = row
		})
		t.Players[i].add(c.F, panel{s, ch.CurrentHP(), ch.Energy, reactionsAt(ch)})
	}
	for _, target := range c.Combat.Enemies() {
		if e, ok := target.(*enemy.Enemy); ok {
			id := int(e.Key())
			row := t.Enemies[id]
			row.add(c.F, e.TraceModifiers())
			t.Enemies[id] = row
			auras := e.ActiveAuraString()
			prev := t.Auras[id]
			if len(prev) == 0 || !slices.Equal(auras, prev[len(prev)-1].Data) {
				t.Auras[id] = append(prev, auraChange{c.F, auras})
			}
		}
	}
}

// NewSample runs the same simulator as a batch worker. Only this instance owns
// its recorder, and only a traced sample installs the additional hooks.
func NewSample(cfg *info.ActionList, ev action.Evaluator, c *core.Core, record bool) (*Simulation, error) {
	// Character initialization can apply enemy modifiers before the first tick.
	// Record their targets and values on the original event, not just refreshes.
	if record {
		c.Combat.Tracing = true
	}
	s, err := New(cfg, ev, c)
	if err != nil || !record {
		return s, err
	}
	n := len(c.Player.Chars())
	t := &Trace{
		Players: make([]series[panel], n), Bursts: make([]series[burst], n),
		Enemies: make(map[int]series[[9]float64]), Auras: make(map[int][]auraChange),
		Decisions: []decision{}, StatMods: []*interval{}, last: make([]map[string]*interval, n),
	}
	for i, ch := range c.Player.Chars() {
		t.last[i] = make(map[string]*interval)
		ch.ObserveBurst = func(cast, ready bool) {
			t.Decisions = append(t.Decisions, decision{c.F, ch.Index(), cast, burstAt(ch, c.F, ready)})
		}
	}
	c.Events.Tracing = true
	reaction.TraceAttacks(c)
	s.Trace = t
	return s, nil
}
