package main

import (
	"io"
	"os"
	"strings"
	"testing"
)

func benchmarkCommand(b *testing.B, args ...string) {
	input, err := os.ReadFile("../../../docs/engine/inputs/19.txt")
	if err != nil {
		b.Fatal(err)
	}
	if args[0] == "panel" {
		// Same frame-zero request as lib/panel.ts.
		team, _, found := strings.Cut(string(input), "\nactive ")
		if !found {
			b.Fatal("missing initial character")
		}
		input = []byte(team + "\nactive zibai;\nwait(1);\n")
	}
	b.Chdir(b.TempDir())
	if err := os.WriteFile("team.txt", input, 0600); err != nil {
		b.Fatal(err)
	}
	b.ReportAllocs()
	for b.Loop() {
		if err := execute(args, io.Discard); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkPanel(b *testing.B) { benchmarkCommand(b, "panel") }
func BenchmarkBatch(b *testing.B) { benchmarkCommand(b, "batch", "1") }
