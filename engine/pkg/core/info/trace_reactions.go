package info

// Each talent reads its own current stat. Keep the original operand (including
// values above the cap) rather than working backwards from a rounded bonus.
type TraceBaseInput struct {
	Stat  string  `json:"stat"`
	Value float64 `json:"value"`
	Per   float64 `json:"per"`
	Rate  float64 `json:"rate"`
	Cap   float64 `json:"cap"`
}

func (a *AttackInfo) TraceBaseStat(enabled bool, slot int, stat string, value, per, rate, cap float64) float64 {
	if enabled {
		a.TraceBaseInputs[slot] = &TraceBaseInput{stat, value, per, rate, cap}
	}
	return value
}

// One per party member, indexed before contribution ranking. The KQM
// lunar-charged contributor struct does not retain its attack snapshot.
type TraceContribution struct {
	Sources     map[string]float64
	BaseMods    [MaxChars]float64
	BaseInputs  [MaxChars]*TraceBaseInput
	Level       int
	Base        float64
	Coefficient float64
	EMBonus     float64
	ReactBonus  float64
	BaseBonus   float64
	Elevation   float64
	Flat        float64
}
