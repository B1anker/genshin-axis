package optstats

import (
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/stats"
	"github.com/genshinsim/gcsim/pkg/worker"
)

type PoolCustomStats[T any] struct {
	respCh   chan stats.Result
	errCh    chan error
	QueueCh  chan JobCustomStats[T]
	customCh chan T
	StopCh   chan bool
}

type JobCustomStats[T any] struct {
	File    *ast.File
	Cfg     *info.ActionList
	Actions ast.Node
	Seed    int64
	Cstat   NewStatsFuncCustomStats[T]
}

// New creates a new Pool. Jobs can be sent to new pool by sending to p.QueueCh
// Closing p.StopCh will cause the pool to stop executing any queued jobs and currently working
// workers will no longer send back responses
func WorkerNewWithCustomStats[T any](maxWorker int, respCh chan stats.Result, errCh chan error, customCh chan T) *PoolCustomStats[T] {
	p := &PoolCustomStats[T]{
		respCh:   respCh,
		errCh:    errCh,
		customCh: customCh,
		QueueCh:  make(chan JobCustomStats[T]),
		StopCh:   make(chan bool),
	}
	// create workers
	for range maxWorker {
		go p.worker()
	}
	return p
}

func (p *PoolCustomStats[T]) worker() {
	for {
		select {
		case job := <-p.QueueCh:
			if err := p.run(job); err != nil {
				select {
				case p.errCh <- err:
				case <-p.StopCh:
					return
				}
			}
		case <-p.StopCh:
			return
		}
	}
}

func (p *PoolCustomStats[T]) run(job JobCustomStats[T]) error {
	j := worker.Job{File: job.File, Cfg: job.Cfg, Actions: job.Actions, Seed: job.Seed}
	s, err := j.NewSimulation(p.StopCh)
	if err != nil {
		return err
	}
	t, err := job.Cstat(s.C)
	if err != nil {
		return err
	}
	res, err := s.Run()
	if err != nil {
		return err
	}
	select {
	case p.customCh <- t.Flush(s.C):
	case <-p.StopCh:
		return nil
	}
	select {
	case p.respCh <- res:
	case <-p.StopCh:
	}
	return nil
}
