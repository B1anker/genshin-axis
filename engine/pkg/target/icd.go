package target

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/glog"
)

func (t *Target) WillApplyEle(tag attacks.ICDTag, grp attacks.ICDGroup, char int) float64 {
	// no icd if no tag
	if tag == attacks.ICDTagNone {
		return 1
	}

	k := NewIcdKey(char, tag, grp)
	until, seen := t.icdTagUntil[k]
	x := seen && t.Core.F < until
	if !x {
		t.icdTagCounter[k] = 0
		t.icdTagUntil[k] = t.Core.F + attacks.ICDGroupResetTimer[grp]
		if probe := t.Core.Probe(); probe != nil && probe.OldICD {
			t.Core.Tasks.Add(func() {
				delete(t.icdTagUntil, k)
				t.icdTagCounter[k] = 0
			}, attacks.ICDGroupResetTimer[grp]-1)
		}
		if t.Core.Flags.LogDebug {
			t.Core.Log.NewEvent("ele app reset timer set", glog.LogICDEvent, char).
				Write("tag", tag).Write("grp", grp).Write("reset", t.icdTagUntil[k])
		}
	}
	val := t.icdTagCounter[k]
	t.icdTagCounter[k]++

	// if counter > length, then use 0 for group seq
	groupSeq := attacks.ICDGroupEleApplicationSequence[grp][len(attacks.ICDGroupEleApplicationSequence[grp])-1]
	if val < len(attacks.ICDGroupEleApplicationSequence[grp]) {
		groupSeq = attacks.ICDGroupEleApplicationSequence[grp][val]
	}

	t.Core.Log.NewEvent("ele icd check", glog.LogICDEvent, char).
		Write("grp", grp).
		Write("target", t.key).
		Write("tag", tag).
		Write("counter", val).
		Write("val", groupSeq).
		Write("group on timer", x)

	return groupSeq
}

func (t *Target) GroupTagDamageMult(tag attacks.ICDTag, grp attacks.ICDGroup, char int) float64 {
	// check if we need to start timer
	if !t.icdDamageTagOnTimer[NewIcdKey(char, tag, grp)] {
		t.icdDamageTagOnTimer[NewIcdKey(char, tag, grp)] = true
		t.ResetDamageCounterAfterDelay(tag, grp, char)
	}

	val := t.icdDamageTagCounter[NewIcdKey(char, tag, grp)]
	t.icdDamageTagCounter[NewIcdKey(char, tag, grp)]++

	// if counter > length, then use 0 for group seq
	groupSeq := attacks.ICDGroupDamageSequence[grp][len(attacks.ICDGroupDamageSequence[grp])-1]
	if val < len(attacks.ICDGroupDamageSequence[grp]) {
		groupSeq = attacks.ICDGroupDamageSequence[grp][val]
	}

	return groupSeq
}

func (t *Target) ResetDamageCounterAfterDelay(tag attacks.ICDTag, grp attacks.ICDGroup, char int) {
	t.Core.Tasks.Add(func() {
		// set the counter back to 0
		t.icdDamageTagCounter[NewIcdKey(char, tag, grp)] = 0
		t.icdDamageTagOnTimer[NewIcdKey(char, tag, grp)] = false
		t.Core.Log.NewEvent("damage counter reset", glog.LogICDEvent, char).
			Write("tag", tag).
			Write("grp", grp)
	}, attacks.ICDGroupResetTimer[grp]-1)
	t.Core.Log.NewEvent("damage reset timer set", glog.LogICDEvent, char).
		Write("tag", tag).
		Write("grp", grp).
		Write("reset", t.Core.F+attacks.ICDGroupResetTimer[grp]-1)
}
