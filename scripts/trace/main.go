// Local trace companion for gcsim v2.52.1. It replays the exact seed from
// the unmodified simulator, sampling changes instead of copying the same
// four panels and every enemy every frame. No changes to damage formulas.
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strconv"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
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

func burstAt(ch *character.CharWrapper, frame int) burst {
	q := action.ActionBurst
	ok, _ := ch.ActionReady(q, nil)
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

type trace struct {
	Auras     map[int][]auraChange       `json:"auras"`
	Players   []series[panel]            `json:"players"`
	Bursts    []series[burst]            `json:"bursts"`
	Decisions []decision                 `json:"decisions"`
	Enemies   map[int]series[[9]float64] `json:"enemies"`
	Active    series[int]                `json:"active"`
	StatMods  []*interval                `json:"statMods"`
	Logs      json.RawMessage            `json:"logs"`
	Frames    int                        `json:"frames"`
	last      []map[string]*interval
}

func (t *trace) record(c *core.Core) {
	if c.F < 0 {
		return
	}
	t.Frames = c.F + 1
	t.Active.add(c.F, c.Player.Active())
	for i, ch := range c.Player.Chars() {
		t.Bursts[i].add(c.F, burstAt(ch, c.F))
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

func run() error {
	cfg, err := os.ReadFile("team.txt")
	if err != nil {
		return err
	}
	seed, err := strconv.ParseUint(os.Args[1], 10, 64)
	if err != nil {
		return err
	}
	file := ast.NewFile()
	input, script, err := simulator.Parse(file, string(cfg))
	if err != nil {
		return err
	}
	c, err := simulation.NewCore(int64(seed), true, input)
	if err != nil {
		return err
	}
	ev, err := eval.NewEvaluator(file, script, c)
	if err != nil {
		return err
	}
	s, err := simulation.New(input, ev, c)
	if err != nil {
		return err
	}
	n := len(c.Player.Chars())
	t := trace{Players: make([]series[panel], n), Enemies: make(map[int]series[[9]float64]), StatMods: []*interval{}, last: make([]map[string]*interval, n)}
	for i := range t.last {
		t.last[i] = make(map[string]*interval)
	}
	simulation.ObserveFrame = t.record
	t.Auras = make(map[int][]auraChange)
	for evt, kind := range reaction.TraceReactions {
		c.Events.Subscribe(evt, func(args ...any) {
			attack := args[1].(*info.AttackEvent)
			attack.TraceReactions = append(attack.TraceReactions, string(kind))
		}, "observe-reactions")
	}
	t.Bursts = make([]series[burst], n)
	t.Decisions = []decision{}
	character.ObserveBurst = func(ch *character.CharWrapper, cast bool) {
		t.Decisions = append(t.Decisions, decision{c.F, ch.Index(), cast, burstAt(ch, c.F)})
	}
	_, err = s.Run()
	if err != nil {
		return err
	}
	t.Logs, err = c.Log.Dump()
	if err != nil {
		return err
	}
	out, err := os.Create("trace.json")
	if err != nil {
		return err
	}
	defer out.Close()
	return json.NewEncoder(out).Encode(t)
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
