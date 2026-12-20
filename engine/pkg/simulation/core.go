package simulation

import (
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

func NewCore(seed int64, debug bool, cfg *info.ActionList) (*core.Core, error) {
	c, err := core.New(core.Opt{
		Seed:              seed,
		Debug:             debug,
		Delays:            cfg.Settings.Delays,
		DefHalt:           cfg.Settings.DefHalt,
		DamageMode:        cfg.Settings.DamageMode,
		EnableHitlag:      cfg.Settings.EnableHitlag,
		IgnoreBurstEnergy: cfg.Settings.IgnoreBurstEnergy,
    })
    if err == nil {
        c.Flags.Custom["polestar-ms"] = float64(cfg.Settings.PolestarMS)
    }
    return c, err
}
