//go:build !axis_audit

package main

import "github.com/genshinsim/gcsim/pkg/core"

func configure(*core.Core) error { return nil }
