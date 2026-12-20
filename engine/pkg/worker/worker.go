package worker

import (
	"github.com/genshinsim/gcsim/pkg/agg"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/stats"
)

type Pool struct {
	QueueCh chan Job
	StopCh  chan bool
}

type Job struct {
	File    *ast.File
	Cfg     *info.ActionList
	Actions ast.Node
	Seed    int64
	Order   int // dispatch index, independent of seed (which may repeat)
}

type BatchResult struct {
	Order   int
	Summary agg.Summary
}

// NewSimulation gives the synchronous evaluator and the frame loop the same
// stop signal, including for workers that collect custom statistics.
func (job Job) NewSimulation(stop <-chan bool) (*simulation.Simulation, error) {
	c, err := simulation.NewCore(job.Seed, false, job.Cfg)
	if err != nil {
		return nil, err
	}
	ev, err := eval.NewEvaluator(job.File, job.Actions, c)
	if err != nil {
		return nil, err
	}
	ev.StopCh = stop
	s, err := simulation.New(job.Cfg, ev, c)
	if err != nil {
		return nil, err
	}
	s.StopCh = stop
	return s, nil
}

// New creates a new Pool. Jobs can be sent to new pool by sending to p.QueueCh
// Closing p.StopCh will cause the pool to stop executing any queued jobs and currently working
// workers will no longer send back responses
func New(maxWorker int, respCh chan stats.Result, errCh chan error) *Pool {
	return newPool(maxWorker, respCh, errCh, func(s *simulation.Simulation, _ int) (stats.Result, error) {
		return s.Run()
	})
}

// NewBatch sends one reduced summary per job instead of retaining hit records.
func NewBatch(maxWorker int, respCh chan BatchResult, errCh chan error) *Pool {
	return newPool(maxWorker, respCh, errCh, func(s *simulation.Simulation, order int) (BatchResult, error) {
		summary, err := s.RunSummary()
		return BatchResult{Order: order, Summary: summary}, err
	})
}

func newPool[T any](maxWorker int, respCh chan T, errCh chan error, run func(*simulation.Simulation, int) (T, error)) *Pool {
	p := &Pool{
		QueueCh: make(chan Job),
		StopCh:  make(chan bool),
	}
	// create workers
	for range maxWorker {
		go worker(p, respCh, errCh, run)
	}
	return p
}

func worker[T any](p *Pool, respCh chan T, errCh chan error, run func(*simulation.Simulation, int) (T, error)) {
	for {
		select {
		case job := <-p.QueueCh:
			s, err := job.NewSimulation(p.StopCh)
			var res T
			if err == nil {
				res, err = run(s, job.Order)
			}
			if err != nil {
				select {
				case errCh <- err:
				case <-p.StopCh:
					return
				}
				continue
			}
			select {
			case respCh <- res:
			case <-p.StopCh:
				return
			}
		case <-p.StopCh:
			return
		}
	}
}
