// From engine/: go run ../docs/engine/order.go > /tmp/ordered.tsv
// Verify the full batch output, including tied percentiles and debug seeds,
// without changing the scripts or relying on child process finish order.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"

	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

func digest(cfg string, workers int) [32]byte {
	file := ast.NewFile()
	input, code, err := simulator.Parse(file, cfg)
	if err != nil {
		panic(err)
	}
	if input.Settings.Iterations != 160 {
		panic("expected 160 trials")
	}
	seeds := make([]int64, input.Settings.Iterations)
	for i := range seeds {
		seeds[i] = int64(i + 1)
	}
	input.Settings.NumberOfWorkers = workers
	result, err := simulator.RunWithSeededConfig(context.Background(), file, cfg, input, code, seeds)
	if err != nil {
		panic(err)
	}
	data, err := json.Marshal(result.Statistics)
	if err != nil {
		panic(err)
	}
	return sha256.Sum256(data)
}

func main() {
	for team := 1; team <= 22; team++ {
		cfg, err := os.ReadFile(fmt.Sprintf("../docs/engine/inputs/%02d.txt", team))
		if err != nil {
			panic(err)
		}
		want := digest(string(cfg), 1)
		for _, workers := range []int{2, 4} {
			got := digest(string(cfg), workers)
			if got != want {
				panic(fmt.Sprintf("team %02d: %d workers %x vs serial %x", team, workers, got, want))
			}
		}
		fmt.Printf("%02d\t160\t%x\n", team, want)
	}
}
