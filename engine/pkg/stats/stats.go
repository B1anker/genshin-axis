package stats

import (
	"sync"

	"github.com/genshinsim/gcsim/pkg/core"
)

type Config struct {
	Name string
	New  NewStatsFunc
}

type Collector interface {
	Flush(core *core.Core, result *Result)
}

// BatchSink receives only the fields used by the batch aggregators. It belongs
// to one simulation and is never attached to a raw result or replay.
type BatchSink interface {
	AddDamage(actor, target int, source, element string, modifier ReactionModifier, damage float64)
	AddReaction(actor int, reaction string)
	AddAction(actor int, action string)
	AddEnergy(actor int, source string, amount float64)
	AddHeal(actor int, amount float64)
}

// Stream is embedded by collectors that can reduce events as they occur.
// Its zero value leaves the ordinary event buffers intact.
type Stream struct {
	Sink BatchSink
}

func (s *Stream) StreamTo(sink BatchSink) { s.Sink = sink }

type NewStatsFunc func(core *core.Core) (Collector, error)

var (
	mu         sync.Mutex
	collectors = map[string]Config{}
)

func Register(cfg Config) {
	mu.Lock()
	defer mu.Unlock()
	if _, ok := collectors[cfg.Name]; ok {
		panic("duplicate stats collector registered: " + cfg.Name)
	}
	collectors[cfg.Name] = cfg
}

func Collectors() map[string]Config {
	return collectors
}
