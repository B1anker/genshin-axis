package event

import "github.com/genshinsim/gcsim/pkg/core/info"

type Event int

const (
	OnEnemyHit     Event = iota // target, AttackEvent
	OnPlayerHit                 // char, AttackEvent; emits before the player/shields takes damage
	OnGadgetHit                 // target, AttackEvent
	OnEnemyDamage               // target, AttackEvent, amount, crit
	OnGadgetDamage              // target, AttackEvent
	OnApplyAttack               // AttackEvent
	// reaction related
	// OnReactionOccured // target, AttackEvent
	// OnTransReaction   // target, AttackEvent
	// OnAmpReaction     // target, AttackEvent
	OnElementApplied         // target, AttackEvent
	OnAuraDurabilityAdded    // target, ele, durability
	OnAuraDurabilityDepleted // target, ele
	// OnReaction               // target, AttackEvent, ReactionType
	ReactionEventStartDelim
	OnOverload           // target, AttackEvent
	OnSuperconduct       // target, AttackEvent
	OnMelt               // target, AttackEvent
	OnVaporize           // target, AttackEvent
	OnFrozen             // target, AttackEvent
	OnElectroCharged     // target, AttackEvent
	OnSwirlHydro         // target, AttackEvent
	OnSwirlCryo          // target, AttackEvent
	OnSwirlElectro       // target, AttackEvent
	OnSwirlPyro          // target, AttackEvent
	OnCrystallizeHydro   // target, AttackEvent
	OnCrystallizeCryo    // target, AttackEvent
	OnCrystallizeElectro // target, AttackEvent
	OnCrystallizePyro    // target, AttackEvent
	OnAggravate          // target, AttackEvent
	OnSpread             // target, AttackEvent
	OnQuicken            // target, AttackEvent
	OnBloom              // target, AttackEvent
	OnHyperbloom         // target, AttackEvent
	OnBurgeon            // target, AttackEvent
	OnBurning            // target, AttackEvent
	OnLunarCharged       // target, AttackEvent
	OnLunarBloom         // target, AttackEvent
	OnLunarCrystallize   // target, AttackEvent
	OnStellarConduct     // target, AttackEvent
	OnStellarSwirl       // target, AttackEvent
	OnShatter            // target, AttackEvent; at the end to simplify all reaction event subs since it's normally not considered as an elemental reaction
	ReactionEventEndDelim
	OnDendroCore // Gadget
	// other stuff
	OnStamUse           // abil
	OnShielded          // shield
	OnShieldBreak       // shield break
	OnConstructSpawned  // nil
	OnCharacterSwap     // prev, next
	OnParticleReceived  // particle
	OnEnergyChange      // character_received, pre_energy, energy_change, src (post-energy available in character_received), is_particle (boolean)
	OnEnergyBurst       // character_drained, pre_energy, burst_cost
	OnTargetDied        // target, AttackEvent
	OnTargetMoved       // target
	OnCharacterHurt     // amount
	OnHPDebt            // target character, amount
	OnHeal              // src char, target character, amount, overheal, amount_before_debt
	OnPlayerPreHPDrain  // Draininfo to modify
	OnPlayerHPDrain     // DrainInfo
	OnNightsoulBurst    // target, AttackEvent
	OnNightsoulGenerate // char, amount
	OnNightsoulConsume  // char, amount
	OnMovement          // float64; distance moved
	// ability use
	OnActionFailed // ActiveCharIndex, action.Action, param, action.ActionFailure
	OnActionExec   // ActiveCharIndex, action.Action, param
	OnSkill        // nil
	OnBurst        // nil
	OnAttack       // nil
	OnChargeAttack // nil
	OnPlunge       // nil
	OnAimShoot     // nil
	OnDash
	OnSpecialReactionContrib // target, AttackEvent; event so predamagemods can be applied to the individual lunar/stellar contributions. Emitted once per contributor
	OnMoondriftHarmony      // target, AttackEvent;
	OnStellarVortexDetonate // src char, contribMap, AttackPattern, gadget
	OnStellarVortex         // gadget
	// sim stuff
	OnInitialize  // nil
	OnStateChange // prev, next, segmented
	OnEnemyAdded  // t
	OnTick
	OnSimEndedSuccessfully // nil
	EndEventTypes          // elim
)

type Handler struct {
	Tracing bool
	events  [][]ehook
	// Each nested Emit gets its own buffer. A hook may trigger a second
	// event while its siblings still need the original arguments.
	argBufs [][]any
	depth   int
}

// Hook receives arguments borrowed for this call. Retain the values you
// need, never the slice or a pointer to a slice element. See TestHookArgs.
type Hook func(args ...any)

type Eventter interface {
	Subscribe(e Event, f Hook, key string)
	Unsubscribe(e Event, key string)
	Emit(e Event, args ...any)
}

type ehook struct {
	f   Hook
	key string
}

func New() *Handler {
	h := &Handler{
		events: make([][]ehook, EndEventTypes),
	}

	for i := range h.events {
		h.events[i] = make([]ehook, 0, 10)
	}

	return h
}

// Subscribe to an event
//
//	core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
//		e, ok := args[0].(*enemy.Enemy);
//		if !ok {
//			return
//		}
//		atk, ok := args[1].(*info.AttackEvent)
//		if !ok {
//			return
//		}
//		if atk.Info.ActorIndex != char.Index() {
//			return
//		}
//		doSomething(e)
//	}, "subscription")
func (h *Handler) Subscribe(e Event, f Hook, key string) {
	a := h.events[e]

	evt := ehook{
		f:   f,
		key: key,
	}

	// check if override first
	ind := -1
	for i, v := range a {
		if v.key == key {
			ind = i
		}
	}
	if ind > -1 {
		a[ind] = evt
	} else {
		a = append(a, evt)
	}
	h.events[e] = a
}

func (h *Handler) Unsubscribe(e Event, key string) {
	for i, v := range h.events[e] {
		if v.key == key {
			h.events[e][i].f = nil
		}
	}
}

func (h *Handler) Emit(e Event, args ...any) {
	hooks := h.events[e]
	if len(hooks) == 0 {
		return
	}
	if h.depth == len(h.argBufs) {
		h.argBufs = append(h.argBufs, make([]any, 7))
	}
	buf := h.argBufs[h.depth]
	if len(args) > len(buf) {
		buf = make([]any, len(args))
		h.argBufs[h.depth] = buf
	}
	// A hook's append must allocate its own backing array.
	buf = buf[:len(args):len(args)]
	copy(buf, args)
	h.depth++
	var hit *info.AttackEvent
	if h.Tracing && e == OnApplyAttack && len(args) > 0 {
		hit, _ = buf[0].(*info.AttackEvent)
	}
	if h.Tracing && (e == OnEnemyHit || e == OnSpecialReactionContrib) && len(args) > 1 {
		hit, _ = buf[1].(*info.AttackEvent)
	}
	for _, v := range hooks {
		if v.f != nil {
			if hit == nil {
				v.f(buf...)
				continue
			}
			before := hit.TraceBefore()
			v.f(buf...)
			hit.TraceAfter(before, v.key, "event")
		}
	}
	h.depth--
	clear(buf)
}
