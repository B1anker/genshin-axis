package gestofthemightywolf

import (
	"fmt"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

type Weapon struct {
	Index               int
	char                *character.CharWrapper
	core                *core.Core
	refine              int
	stacks              int
	lastStackFrame      int
	mod                 []float64
	isHexereiSecretRite bool
}

const (
	gestAttackSpeedKey = "gest-of-the-mighty-wolf-atkspd"
	gestStacksKey      = "gest-of-the-mighty-wolf-stacks"
)

func (w *Weapon) SetIndex(idx int) { w.Index = idx }

func (w *Weapon) Init() error {
	w.isHexereiSecretRite = w.core.Player.GetHexereiCount() >= 2
	return nil
}

func NewWeapon(c *core.Core, char *character.CharWrapper, p info.WeaponProfile) (info.Weapon, error) {
	w := &Weapon{
		char:   char,
		core:   c,
		refine: p.Refine,
		mod:    make([]float64, attributes.EndStatType),
	}

	m := make([]float64, attributes.EndStatType)
	m[attributes.AtkSpd] = 0.1
	// The action reads attack speed before SetActionUsed changes the animation
	// state. Use the incoming action for that read, then follow the animation.
	normal := false
	speedHook := gestAttackSpeedKey + "-" + char.Base.Key.String()
	c.Events.Subscribe(event.OnAttack, func(...any) {
		normal = c.Player.Active() == char.Index()
	}, speedHook)
	for _, e := range []event.Event{event.OnChargeAttack, event.OnSkill, event.OnBurst, event.OnPlunge} {
		c.Events.Subscribe(e, func(...any) { normal = false }, speedHook)
	}
	char.AddStatMod(character.StatMod{
		Base:         modifier.NewBase(gestAttackSpeedKey, -1),
		AffectedStat: attributes.AtkSpd,
		Amount: func() []float64 {
			if !normal || c.Player.Active() != char.Index() {
				return nil
			}
			return m
		},
	})

	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.ActorIndex != char.Index() {
			return
		}
		if w.core.Player.Active() != char.Index() {
			return
		}
		if atk.Info.AttackTag != attacks.AttackTagNormal {
			return
		}
		w.addStacks("normal", 1)
	}, fmt.Sprintf("gest-of-the-mighty-wolf-on-normal-attack-%v", char.Base.Key.String()))

	c.Events.Subscribe(event.OnStateChange, func(args ...any) {
		next := args[1].(action.AnimationState)
		segmented := args[2].(bool)
		normal = next == action.NormalAttackState && c.Player.Active() == char.Index()

		if w.core.Player.Active() != char.Index() {
			return
		}
		if next == action.ChargeAttackState && !segmented {
			w.addStacks("charge", 2)
		}
	}, fmt.Sprintf("gest-of-the-mighty-wolf-on-charge-%v", char.Base.Key.String()))

	c.Events.Subscribe(event.OnSkill, func(args ...any) {
		if w.core.Player.Active() != char.Index() {
			return
		}
		w.addStacks("skill", 2)
	}, fmt.Sprintf("gest-of-the-mighty-wolf-on-skill-%v", char.Base.Key.String()))

	return w, nil
}

func (w *Weapon) addStacks(src string, amt int) {
	// 0.01s is less than one frame. Multiple targets on a single frame
	// share the same trigger, even if a different source fires as well.
	if w.stacks > 0 && w.lastStackFrame == w.core.F {
		return
	}
	w.lastStackFrame = w.core.F
	if !w.char.StatModIsActive(gestStacksKey) {
		w.stacks = 0
	}

	w.char.AddStatMod(character.StatMod{
		Base: modifier.NewBase(gestStacksKey, 4*60),
		Amount: func() []float64 {
			w.mod[attributes.DmgP] = (0.055 + 0.02*float64(w.refine)) * float64(w.stacks)

			if !w.isHexereiSecretRite {
				return w.mod
			}

			w.mod[attributes.CD] = (0.055 + 0.02*float64(w.refine)) * float64(w.stacks)

			return w.mod
		},
	})

	w.stacks = min(4, w.stacks+amt)
	if w.core.Flags.LogDebug {
		w.core.Log.NewEvent(fmt.Sprintf("gest adding %v-stack", src), glog.LogWeaponEvent, w.char.Index()).
			Write("stacks", w.stacks)
	}
}
