package agg

import (
	"testing"

	"github.com/aclements/go-moremath/stats"
)

func TestConstantSourceDPSVariance(t *testing.T) {
	var samples stats.StreamStats
	for range 160 {
		samples.Add(13324.027138346848)
	}
	if got := *ToDescriptiveStats(&samples).SD; got != 0 {
		t.Fatalf("constant source DPS has SD %g, want 0", got)
	}
	samples.Add(13324.02)
	if got := *ToDescriptiveStats(&samples).SD; got <= 0 || got != samples.StdDev() {
		t.Fatalf("variable source DPS has SD %g, want %g", got, samples.StdDev())
	}
}
