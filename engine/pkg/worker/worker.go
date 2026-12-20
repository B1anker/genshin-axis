package worker

import (
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/stats"
)

type Pool struct {
	respCh  chan stats.Result
	errCh   chan error
	QueueCh chan Job
	StopCh  chan bool
}

type Job struct {
	File    *ast.File
	Cfg     *info.ActionList
	Actions ast.Node
	Seed    int64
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
	p := &Pool{
		respCh:  respCh,
		errCh:   errCh,
		QueueCh: make(chan Job),
		StopCh:  make(chan bool),
	}
	// create workers
	for range maxWorker {
		go p.worker()
	}
	return p
}

func (p *Pool) worker() {
	for {
		select {
		case job := <-p.QueueCh:
			s, err := job.NewSimulation(p.StopCh)
			var res stats.Result
			if err == nil {
				res, err = s.Run()
			}
			if err != nil {
				select {
				case p.errCh <- err:
				case <-p.StopCh:
					return
				}
				continue
			}
			select {
			case p.respCh <- res:
			case <-p.StopCh:
				return
			}
		case <-p.StopCh:
			return
		}
	}
}
