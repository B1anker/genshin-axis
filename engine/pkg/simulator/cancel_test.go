package simulator_test

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"

	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

// The worker, queue producer and synchronous program must all stop on early
// return. synctest also fails on goroutines left blocked inside the test.
func TestCancelBatch(t *testing.T) {
	const cfg = `options iteration=1000 workers=2 duration=60;
target lvl=100 resist=0.1;
bennett char lvl=90/90 cons=0 talent=9,9,9;
bennett add weapon="dullblade" refine=1 lvl=1/20;
active bennett;
bennett burst; bennett burst;`
	synctest.Test(t, func(t *testing.T) {
		file := ast.NewFile()
		input, actions, err := simulator.Parse(file, cfg)
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		_, err = simulator.RunWithSeededConfig(ctx, file, cfg, input, actions, make([]int64, input.Settings.Iterations))
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("cancelled batch returned %v", err)
		}
	})
}
