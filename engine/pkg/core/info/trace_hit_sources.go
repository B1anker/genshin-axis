package info

import (
	"math"

	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/glog"
)

// Source is omitted when a modifier is known by its engine key only. Its
// wearer can differ from the recipient, e.g. a weapon buffing a teammate.
type TraceSource struct {
	Key    string  `json:"key"`
	Stage  string  `json:"stage"`
	Amount float64 `json:"amount"`
	Source *int    `json:"source,omitempty"`
	Stat   string  `json:"stat,omitempty"`
	Value  float64 `json:"value,omitempty"`
	Rate   float64 `json:"rate,omitempty"`
	Stacks float64 `json:"stacks,omitempty"`
	Factor float64 `json:"factor,omitempty"`
	Extra  float64 `json:"extra,omitempty"`
	column attributes.Stat
}

// Snapshots and attack info are copied by value, including per-enemy copies.
// Never append into another hit's backing array.
func traceAppend(dst *[]TraceSource, item TraceSource) {
	if item.Amount != 0 {
		s := *dst
		*dst = append(s[:len(s):len(s)], item)
	}
}

func (s *Snapshot) TraceBonus(column attributes.Stat, item TraceSource) float64 {
	item.column = column
	traceAppend(&s.TraceBonuses, item)
	return item.Amount
}

func (s *Snapshot) TraceStats(key, stage string, values []float64, source *int) {
	if s == nil || !s.Tracing {
		return
	}
	for k, amount := range values {
		col := attributes.Stat(k)
		if amount != 0 && (col == attributes.DmgP || col == attributes.CR || col == attributes.CD || (col >= attributes.PyroP && col <= attributes.PhyP)) {
			s.TraceBonus(col, TraceSource{Key: key, Stage: stage, Amount: amount, Source: source})
		}
	}
}

func (s *Snapshot) TraceSkillBonus(slot int, column attributes.Stat, amount float64) float64 {
	if !s.Tracing {
		return amount
	}
	return s.TraceBonus(column, TraceSource{Key: "skill-snapshot", Source: new(slot), Stage: "skill", Amount: amount})
}

func (a *AttackInfo) TraceScale(enabled bool, key, stage string, slot int, stat string, value, rate float64, stacks ...float64) float64 {
	amount := rate * value
	var count float64
	if len(stacks) > 0 {
		count = stacks[0]
		amount = stacks[0] * rate * value
	}
	if enabled {
		traceAppend(&a.TraceFlat, TraceSource{Key: key, Stage: stage, Source: new(slot), Stat: stat, Value: value, Rate: rate, Amount: amount, Stacks: count})
	}
	return amount
}

// Capture an attack's own flat value before any apply/hit listeners. Reaction
// base damage and shared contributions already have separate formula terms.
func (a *AttackInfo) TraceInitialFlat() {
	if a.FlatDmg != 0 && len(a.TraceFlat) == 0 && (!a.AttackTag.IsReaction() || a.AttackTag.IsDirect()) {
		slot := a.ActorIndex
		traceAppend(&a.TraceFlat, TraceSource{Key: "skill-flat", Stage: "skill", Source: new(slot), Amount: a.FlatDmg})
	}
}

type TraceBefore struct {
	flat, dmg, ele, cr, cd, elev float64
	element                      attributes.Stat
	nflat, nbonus, nelev         int
}

func (a *AttackEvent) TraceBefore() TraceBefore {
	if a == nil {
		return TraceBefore{}
	}
	st := attributes.EleToDmgP(a.Info.Element)
	return TraceBefore{
		a.Info.FlatDmg,
		a.Snapshot.Stats[attributes.DmgP],
		a.Snapshot.Stats[st],
		a.Snapshot.Stats[attributes.CR],
		a.Snapshot.Stats[attributes.CD],
		a.Info.Elevation,
		st,
		len(a.Info.TraceFlat),
		len(a.Snapshot.TraceBonuses),
		len(a.Info.TraceElevation),
	}
}

func (a *AttackEvent) TraceAttackMod(before TraceBefore, key string, values []float64) {
	detailed := before.nbonus != len(a.Snapshot.TraceBonuses)
	a.TraceAfter(before, key, "attack")
	if !detailed {
		a.Snapshot.TraceStats(key, "attack", values, nil)
	}
}

// Compare the two sides of ONE callback, never a frame-end estimate. Some
// callbacks mutate the event in place instead of returning stat modifiers.
// Explicit formula sources recorded inside the callback take precedence.
func (a *AttackEvent) TraceAfter(before TraceBefore, key, stage string) {
	if a == nil {
		return
	}
	if before.nflat == len(a.Info.TraceFlat) {
		traceAppend(&a.Info.TraceFlat, TraceSource{Key: key, Stage: stage, Amount: a.Info.FlatDmg - before.flat})
	}
	if before.nelev == len(a.Info.TraceElevation) {
		if d := a.Info.Elevation - before.elev; math.Abs(d) > 1e-12 {
			traceAppend(&a.Info.TraceElevation, TraceSource{Key: key, Stage: stage, Amount: d})
		}
	}
	if before.nbonus != len(a.Snapshot.TraceBonuses) {
		return
	}
	if d := a.Snapshot.Stats[attributes.DmgP] - before.dmg; math.Abs(d) > 1e-12 {
		a.Snapshot.TraceBonus(attributes.DmgP, TraceSource{Key: key, Stage: stage, Amount: d})
	}
	if d := a.Snapshot.Stats[before.element] - before.ele; before.element != attributes.NoStat && math.Abs(d) > 1e-12 {
		a.Snapshot.TraceBonus(before.element, TraceSource{Key: key, Stage: stage, Amount: d})
	}
	if d := a.Snapshot.Stats[attributes.CR] - before.cr; math.Abs(d) > 1e-12 {
		a.Snapshot.TraceBonus(attributes.CR, TraceSource{Key: key, Stage: stage, Amount: d})
	}
	if d := a.Snapshot.Stats[attributes.CD] - before.cd; math.Abs(d) > 1e-12 {
		a.Snapshot.TraceBonus(attributes.CD, TraceSource{Key: key, Stage: stage, Amount: d})
	}
}

func (a *AttackEvent) TraceLogCritAndElevation(log glog.Event) {
	if len(a.Info.TraceElevation) > 0 {
		log.Write("elevation_sources", a.Info.TraceElevation)
	}
	var cr, cd []TraceSource
	for _, row := range a.Snapshot.TraceBonuses {
		switch row.column {
		case attributes.CR:
			cr = append(cr, row)
		case attributes.CD:
			cd = append(cd, row)
		}
	}
	if len(cr) > 0 {
		log.Write("cr_sources", cr)
	}
	if len(cd) > 0 {
		log.Write("cd_sources", cd)
	}
}

func (a *AttackEvent) TraceLogSources(log glog.Event, st attributes.Stat) {
	if len(a.Info.TraceFlat) > 0 {
		log.Write("flat_sources", a.Info.TraceFlat)
	}
	a.TraceLogCritAndElevation(log)
	if a.Info.AttackTag.IsReaction() {
		return
	}
	var dmg, element []TraceSource
	for _, row := range a.Snapshot.TraceBonuses {
		switch row.column {
		case attributes.DmgP:
			dmg = append(dmg, row)
		case st:
			element = append(element, row)
		}
	}
	if len(dmg) > 0 {
		log.Write("dmg_sources", dmg)
	}
	if len(element) > 0 {
		log.Write("element_sources", element)
	}
}
