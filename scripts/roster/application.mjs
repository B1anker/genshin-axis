import {readFileSync} from 'node:fs'
import {join} from 'node:path'

// Expire the element application window on contact. The old reset task
// was scheduled at start+duration-1. On that frame its result depended
// on queue order. The separate damage ICD and hit sequences are untouched.
export function patchApplicationTimer(overlay,root,fork=false){
  const file='pkg/target/icd.go'
  const src=readFileSync(join(root,file),'utf8')
  const start=src.indexOf('// check if we need to start timer')
  const end=src.indexOf('// if counter > length',start)
  const reset=src.indexOf('func (t *Target) ResetTagCounterAfterDelay(')
  if(start<0||end<=start||reset<=end||src.indexOf('\nfunc ',reset)>0)
    throw Error('元素附着冷却结构已改变，请检查 '+file)
  if(fork)overlay('pkg/target/target.go',[
    ['icdTagOnTimer       map[IcdKey]bool','icdTagUntil         map[IcdKey]int'],
    ['t.icdTagOnTimer = make(map[IcdKey]bool)','t.icdTagUntil = make(map[IcdKey]int)']
  ])
  const deadline=fork?'t.icdTagUntil[k]':'s.tagUntil'
  const counter=fork?'t.icdTagCounter[k]':'s.tagCounter'
  const read=fork?'k := NewIcdKey(char, tag, grp)\n    until, seen := t.icdTagUntil[k]':
    'until, seen := s.tagUntil, s.tagCounter > 0'
  overlay(file,[
    ...(fork?[]:[['tagOnTimer       bool','tagUntil         int']]),
    [src.slice(start,end),`${read}
    x := seen && t.Core.F < until
    if !x {
        ${counter} = 0
        ${deadline} = t.Core.F + attacks.ICDGroupResetTimer[grp]
        if t.Core.Flags.LogDebug {
            t.Core.Log.NewEvent("ele app reset timer set", glog.LogICDEvent, char).
                Write("tag", tag).Write("grp", grp).Write("reset", ${deadline})
        }
    }
    val := ${counter}
    ${counter}++

    `],
    [src.slice(reset),'']
  ])
}
