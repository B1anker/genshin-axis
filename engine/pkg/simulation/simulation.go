// Package simulation provide the functionality required to run one simulation
package simulation

import (
	"slices"

	"github.com/genshinsim/gcsim/pkg/agg"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/stats"
)

type Simulation struct {
	StopCh         <-chan bool
	Trace          *Trace
	InitialDetails []*model.Character
	// f    int
	preActionDelay int
	C              *core.Core
	// action list stuff
	cfg           *info.ActionList
	queue         []*action.Eval
	eval          action.Evaluator
	noMoreActions bool
	collectors    []stats.Collector
	// set when eval is a syncEvaluator: it runs on the sim's goroutine, and queuePhase returns to
	// it with awaitingAction set instead of waiting on Continue/NextAction
	syncEval       bool
	awaitingAction bool

	// track previous action, when it was used at, and the earliest
	// useable frame for all other chained actions
}

/**

Simulation should maintain the following:
- queue (apl vs sl)
- frame count? pass it down to core instead of core maintaining
- random damage events
- energy events
- team: this should be a separate package which handles loading the characters, weapons, artifact sets, resonance etc..

**/

// InitialPanel stops at the same frame-zero snapshot used by a debug sample,
// before installing any event collectors or starting the rotation.
func InitialPanel(cfg *info.ActionList, c *core.Core) ([]*model.Character, error) {
	s, err := setup(cfg, c)
	if err != nil {
		return nil, err
	}
	return s.CharacterDetails(), nil
}

func setup(cfg *info.ActionList, c *core.Core) (*Simulation, error) {
	var err error
	s := &Simulation{}
	s.cfg = cfg
	// fmt.Printf("cfg: %+v\n", cfg)
	s.C = c

	err = SetupTargetsInCore(c, info.Point{X: cfg.InitialPlayerPos.X, Y: cfg.InitialPlayerPos.Y}, cfg.InitialPlayerPos.R, cfg.Targets)
	if err != nil {
		return nil, err
	}

	err = SetupCharactersInCore(c, cfg.Characters, cfg.InitialChar)
	if err != nil {
		return nil, err
	}

	SetupResonance(c)

	SetupMisc(c)

	err = s.C.Init()
	if err != nil {
		return nil, err
	}

	// nightsoul and ascendant gleam require char stats to be initialized
	setupNightsoulBurst(c)
	setupAscendantGleam(c)

	return s, nil
}

// RunSummary is the batch entry point. Only this simulation's collectors are
// switched to streaming, leaving Run's raw result and replay contracts intact.
func (s *Simulation) RunSummary() (agg.Summary, error) {
	it := agg.NewIteration(len(s.C.Player.Chars()))
	for _, collector := range s.collectors {
		if stream, ok := collector.(interface{ StreamTo(stats.BatchSink) }); ok {
			stream.StreamTo(it)
		}
	}
	result, err := s.Run()
	if err != nil {
		return agg.Summary{}, err
	}
	return it.Finish(&result), nil
}

func New(cfg *info.ActionList, eval action.Evaluator, c *core.Core) (*Simulation, error) {
	s, err := setup(cfg, c)
	if err != nil {
		return nil, err
	}
	for _, collector := range stats.Collectors() {
		enabled := cfg.Settings.CollectStats
		if len(enabled) > 0 && !slices.Contains(enabled, collector.Name) {
			continue
		}
		stat, err := collector.New(s.C)
		if err != nil {
			return nil, err
		}
		s.collectors = append(s.collectors, stat)
	}

	// calling just for the debug logging
	if s.C.Combat.Debug {
		s.InitialDetails = s.CharacterDetails()
	}

	s.eval = eval

	return s, nil
}
