// Called at the end of a frame, after reactions, actions and any swaps.
package simulation

import "github.com/genshinsim/gcsim/pkg/core"

var ObserveFrame func(*core.Core)
