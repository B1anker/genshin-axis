package simulator_test

import (
	"encoding/json"
	"strconv"
	"testing"

	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

func TestBatchDispatchOrder(t *testing.T) {
	const cfg = `options iteration=19 workers=1 duration=8;
target lvl=100 resist=0.1;
bennett char lvl=90/90 cons=0 talent=9,9,9;
bennett add weapon="dullblade" refine=1 lvl=1/20;
active bennett;
while 1 { bennett attack:3; bennett skill; }`
	// Nonmonotonic, repeated and high-bit seeds must all be distinct jobs.
	seeds := []int64{7, 1, 7, -1, 0, 42, 3, 8, 10, 22, 42, 10, 7, 3, 0, 9, 14, 7, 5}
	var serial string
	for _, workers := range []int{1, 2, 4, 32} {
		file := ast.NewFile()
		input, actions, err := simulator.Parse(file, cfg)
		if err != nil {
			t.Fatal(err)
		}
		input.Settings.NumberOfWorkers = workers
		result, err := simulator.RunWithSeededConfig(t.Context(), file, cfg, input, actions, seeds)
		if err != nil {
			t.Fatal(err)
		}
		debug := result.Statistics.DevDebug.SeededDps
		if len(debug) != 10 {
			t.Fatalf("got %d debug seeds", len(debug))
		}
		for i, d := range debug {
			if d.Seed != strconv.FormatUint(uint64(seeds[i]), 10) {
				t.Fatalf("workers=%d: seed at %d = %s, want %d", workers, i, d.Seed, uint64(seeds[i]))
			}
		}
		data, err := json.Marshal(result.Statistics)
		if err != nil {
			t.Fatal(err)
		}
		if workers == 1 {
			serial = string(data)
		} else if string(data) != serial {
			t.Fatalf("workers=%d: aggregate differs from serial run", workers)
		}
	}
}
