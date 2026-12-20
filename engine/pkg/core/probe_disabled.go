//go:build !axis_audit

package core

import "github.com/genshinsim/gcsim/pkg/core/player/character"

type probeState struct{}

func (*Core) Probe() *Probe                             { return nil }
func (*Core) configureCharacter(*character.CharWrapper) {}
