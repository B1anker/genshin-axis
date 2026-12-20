//go:build axis_audit

package main

import (
	"encoding/json"
	"errors"
	"io"
	"os"

	"github.com/genshinsim/gcsim/pkg/core"
)

// Only the isolated validation executable can load probe inputs. Read once
// per simulation, so a consumed mark cannot leak to the next replay.
func configure(c *core.Core) error {
	f, err := os.Open("probe.json")
	if err != nil {
		return err
	}
	defer f.Close()
	var p core.Probe
	decoder := json.NewDecoder(f)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&p); err != nil {
		return err
	}
	if decoder.Decode(new(any)) != io.EOF {
		return errors.New("extra data after audit profile")
	}
	if p.Advance < 0 || p.Advance > 31 || p.Handoff < 0 || p.Handoff >= 30 {
		return errors.New("invalid timing probe")
	}
	c.SetProbe(&p)
	return nil
}
