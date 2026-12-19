// Additional read-only instrumentation for gcsim v2.52.1. The resistance
// and defense checks match pkg/enemy/mods.go without logging a fake hit.
package enemy

import (
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

func (e *Enemy) TraceModifiers() [9]float64 {
	var values [9]float64
	for i := attributes.Pyro; i <= attributes.Physical; i++ {
		values[i] = e.resists[i]
	}
	for _, m := range e.mods {
		if m.Expiry() <= e.Core.F {
			continue
		}
		switch v := m.(type) {
		case *info.ResistMod:
			if v.Ele >= attributes.Pyro && v.Ele <= attributes.Physical {
				values[v.Ele] += v.Value
			}
		case *info.DefMod:
			values[0] += v.Value
		}
	}
	return values
}

func (e *Enemy) TraceTarget(m modifier.Mod, event glog.Event) {
	if !e.Core.Flags.LogDebug || event == nil {
		return
	}
	event.Write("target", e.Key())
	switch v := m.(type) {
	case *info.ResistMod:
		event.Write("ele", v.Ele.String()).Write("value", v.Value)
	case *info.DefMod:
		event.Write("value", v.Value)
	}
}
