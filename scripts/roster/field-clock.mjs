// Match Mod.Add, getModDuration and the stat snapshot loop. With '<',
// an effect with zero remaining frames could refresh a dependent aura
// for another whole duration. The permanent sentinel -1 stays active.
export function patchExpiry(overlay) {
  overlay('pkg/modifier/modifier.go', [
    ['if (*slice)[ind].Expiry() < f &&', 'if (*slice)[ind].Expiry() <= f &&']
  ])
}

// Battle-clock calibration. Only the pulse is clocked. An SSC refresh
// extends the gadget's six-second lifetime, never restarts its counter.
// Buff lifetime (4s), hitlag, cooldowns and the action clock are separate.
export function patchFieldClock(overlay, fork=false) {
  overlay('pkg/core/info/actionlist.go',[
    ['type SimulatorSettings struct {','type SimulatorSettings struct {\n\tPolestarMS int `json:"polestar_ms"`']
  ])
  overlay('pkg/gcs/parser/parseOptions.go',[
    ['case "workers":',`case "polestar_ms":
                n, err = p.acceptSeqReturnLast(ast.ItemAssign, ast.ItemNumber)
                if err == nil {
                    p.res.Settings.PolestarMS, err = itemNumberToInt(n)
                    if err == nil && (p.res.Settings.PolestarMS < 3800 || p.res.Settings.PolestarMS > 4000) {
                        return nil, fmt.Errorf("polestar_ms must be between 3800 and 4000")
                    }
                }
            case "workers":`]
  ])
  overlay('pkg/simulation/core.go',[
    ['return core.New(core.Opt{','c, err := core.New(core.Opt{'],
    ['IgnoreBurstEnergy: cfg.Settings.IgnoreBurstEnergy,\n\t})',`IgnoreBurstEnergy: cfg.Settings.IgnoreBurstEnergy,
    })
    if err == nil {
        c.Flags.Custom["polestar-ms"] = float64(cfg.Settings.PolestarMS)
    }
    return c, err`]
  ])
  overlay('pkg/reactable/stellarconduct_gadget.go',[
    ['fieldArea info.AttackPattern',`fieldArea info.AttackPattern
    period, remainder int // thousandths of a simulation frame`],
    ['p.ThinkInterval = sscThinkInterval',`p.period = int(r.core.Flags.Custom["polestar-ms"])*60
    if p.period == 0 { p.period = sscThinkInterval*1000 }
    p.remainder = 500 // nearest frame, carry the fraction to the next pulse`],
    ['func (p *PolestarField) refreshBuffs() {',`func (p *PolestarField) refreshBuffs() {
    p.remainder += p.period
    p.ThinkInterval = p.remainder / 1000
    p.remainder %= 1000`]
  ])
  // The triggering hit is emitted before the field subscribes. Arm its
  // ordinary per-actor gate too, otherwise target #2 of the opening AoE
  // becomes an extra stack. Mitya's independent prism has no opening hit.
  overlay('pkg/reactable/stellarconduct.go',[
    ...(fork?[
      ['r.EnsurePolestarField()', 'r.EnsurePolestarField(a)'],
      ['func (r *Reactable) EnsurePolestarField() {','func (r *Reactable) EnsurePolestarField(opening ...*info.AttackEvent) {']
    ]:[]),
    ['r.newPolestarField()',`r.newPolestarField()
        ${fork?'if len(opening)>0 { a := opening[0]':''}
        if i:=a.Info.ActorIndex; i>=0 && i<len(r.core.Player.Chars()) {
            r.core.Player.Chars()[i].AddStatus(sscStackICDKey, sscStackICDDur, true)
        }
        ${fork?'}':''}`]
  ])
}
