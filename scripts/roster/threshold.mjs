// KQMSim's HP-target mode lacks the time limit used by gcsim v2.52.1.
// Keep the same explicit limit when enabling enemy threshold particles.
export function patchThreshold(overlay){
  overlay('pkg/core/info/actionlist.go',[
    ['type SimulatorSettings struct {','type SimulatorSettings struct {\n\tDamageModeDuration float64 `json:"damage_mode_duration"`']
  ])
  overlay('pkg/gcs/parser/parseOptions.go',[
    ['case "workers":',`case "damage_mode_duration":
				n, err = p.acceptSeqReturnLast(ast.ItemAssign, ast.ItemNumber)
				if err == nil {
					p.res.Settings.DamageModeDuration, err = itemNumberToFloat64(n)
				}
			case "workers":`]
  ])
  overlay('pkg/simulation/run.go',[
    ['// stop if all targets are reporting dead',`if limit := s.cfg.Settings.DamageModeDuration; limit > 0 && s.C.F >= int(limit*60) {
			return true
		}
		// stop if all targets are reporting dead`]
  ])
}
