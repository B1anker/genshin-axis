package main

import (
	_ "embed"
	"encoding/json"
)

//go:embed capabilities.json
var unlocks json.RawMessage

func capabilities() any { return unlocks }
