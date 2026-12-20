package beidou

import (
	"fmt"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/gcs/validation"
)

func init() {
	core.RegisterCharFunc(keys.Beidou, NewChar)
	validation.RegisterCharParamValidationFunc(keys.Beidou, func(a action.Action, params []string) error {
		if a != action.ActionSkill {
			return nil
		}
		for _, key := range params {
			if key != "counter" && key != "hold" {
				return fmt.Errorf("key %v is invalid for action %v", key, a)
			}
		}
		return nil
	})
}
