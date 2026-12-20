//go:build axis_audit

package main

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// The audit build always reads a profile from the invocation directory.
// Run the shared tests with an empty profile outside the checkout, even
// when a developer has a local probe.json for a different experiment.
func TestMain(m *testing.M) {
	var err error
	fixtures, err = filepath.Abs(fixtures)
	if err != nil {
		panic(err)
	}
	wd, err := os.Getwd()
	if err != nil {
		panic(err)
	}
	dir, err := os.MkdirTemp("", "axis-audit-test-")
	if err != nil {
		panic(err)
	}
	defer os.RemoveAll(dir)
	if err := os.Chdir(dir); err != nil {
		panic(err)
	}
	defer os.Chdir(wd)
	if err := os.WriteFile("probe.json", []byte("{}"), 0600); err != nil {
		panic(err)
	}
	m.Run()
}

func TestAuditRequiresExplicitProfile(t *testing.T) {
	t.Chdir(t.TempDir())
	if _, err := sample(testConfig, 1, true); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("missing profile: %v", err)
	}
	for _, bad := range []string{`{"unrelated":true}`, `{} {}`, `{"advance":32}`} {
		if err := os.WriteFile("probe.json", []byte(bad), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := sample(testConfig, 1, true); err == nil {
			t.Fatalf("accepted invalid profile %s", bad)
		}
	}
}
