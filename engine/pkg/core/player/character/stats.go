package character

import (
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

func (c *CharWrapper) Stats() ([attributes.EndStatType]float64, []any) {
	return c.TraceSnapshot(nil)
}

func (c *CharWrapper) TraceSnapshot(trace *info.Snapshot) ([attributes.EndStatType]float64, []any) {
	var sb strings.Builder
	var debugDetails []any

	// grab char stats

	var stats [attributes.EndStatType]float64
	copy(stats[:], c.BaseStats[:attributes.EndStatType])
	trace.TraceStats("base-stats", "base", stats[:], nil)

	if c.debug {
		debugDetails = make([]any, 0, 2*len(c.mods))
	}

	// Amount callbacks can read c.mods again via MaxHP or NonExtraStat.
	// Finish compaction first so they never see a live modifier in two slots.
	c.mods = slices.DeleteFunc(c.mods, func(v modifier.Mod) bool {
		m, ok := v.(*StatMod)
		return ok && m.Expiry() != -1 && m.Expiry() <= *c.f
	})
	for _, v := range c.mods {
		m, ok := v.(*StatMod)
		if !ok {
			continue
		}

		amt := m.Amount()
		trace.TraceStats(m.Key(), "snapshot", amt, m.TraceOwner)
		reject := amt == nil
		for k, v := range amt {
			stats[k] += v
		}
		if !c.debug {
			continue
		}
		modStatus := make([]string, 0, 2)
		sb.WriteString(m.Key())
		if !reject {
			modStatus = append(
				modStatus,
				"status: added",
				"expiry_frame: "+strconv.Itoa(m.Expiry()),
			)
			modStatus = append(
				modStatus,
				attributes.PrettyPrintStatsSlice(amt)...,
			)
		} else {
			modStatus = append(
				modStatus,
				"status: rejected",
				"reason: conditions not met",
			)
		}
		debugDetails = append(debugDetails, sb.String(), modStatus)
		sb.Reset()
	}
	return stats, debugDetails
}

func (c *CharWrapper) Stat(s attributes.Stat) float64 {
	val := c.BaseStats[s]
	for _, v := range c.mods {
		m, ok := v.(*StatMod)
		if !ok {
			continue
		}
		// ignore this mod if stat type doesnt match
		if m.AffectedStat != attributes.NoStat && m.AffectedStat != s {
			continue
		}
		// check expiry
		if m.Expiry() > *c.f || m.Expiry() == -1 {
			if amt := m.Amount(); amt != nil {
				val += amt[s]
			}
		}
	}

	return val
}

func (c *CharWrapper) NonExtraStat(s attributes.Stat) float64 {
	val := c.BaseStats[s]
	for _, v := range c.mods {
		m, ok := v.(*StatMod)
		if !ok {
			continue
		}
		// ignore this mod if stat type doesnt match
		if m.AffectedStat != attributes.NoStat && m.AffectedStat != s {
			continue
		}
		// is extra stat
		if m.Extra {
			continue
		}
		// check expiry
		if m.Expiry() > *c.f || m.Expiry() == -1 {
			if amt := m.Amount(); amt != nil {
				val += amt[s]
			}
		}
	}

	return val
}

func (c *CharWrapper) SelectStat(nonExtra bool, stat ...attributes.Stat) attributes.Stats {
	var stats attributes.Stats
	for _, k := range stat {
		stats[k] += c.BaseStats[k]
	}

	for _, v := range c.mods {
		m, ok := v.(*StatMod)
		if !ok {
			continue
		}
		// ignore this mod if stat type doesnt match
		if m.AffectedStat != attributes.NoStat && !slices.Contains(stat, m.AffectedStat) {
			continue
		}
		// skip if extra stat
		if nonExtra && m.Extra {
			continue
		}
		// check expiry
		if m.Expiry() > *c.f || m.Expiry() == -1 {
			if amt := m.Amount(); amt != nil {
				for _, k := range stat {
					stats[k] += amt[k]
				}
			}
		}
	}

	return stats
}

func (c *CharWrapper) MaxHP() float64 {
	stats := c.SelectStat(false, attributes.BaseHP, attributes.HPP, attributes.HP)
	// Keep HP rounding identical on targets with and without hardware FMA.
	// A single ulp can change whether a later drain crosses a skill threshold.
	return math.FMA(stats[attributes.BaseHP], 1+stats[attributes.HPP], stats[attributes.HP])
}

func (c *CharWrapper) TotalAtk() float64 {
	stats := c.SelectStat(false, attributes.BaseATK, attributes.ATKP, attributes.ATK)
	return stats.TotalATK()
}

func (c *CharWrapper) TotalDef(nonExtra bool) float64 {
	stats := c.SelectStat(nonExtra, attributes.BaseDEF, attributes.DEFP, attributes.DEF)
	return stats.TotalDEF()
}
