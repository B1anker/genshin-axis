package main

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"reflect"
	"strconv"
	"testing"
)

var fixtures = "../../../docs/engine"

func commandDir(t testing.TB) {
	t.Helper()
	t.Chdir(t.TempDir())
	if err := os.WriteFile("probe.json", []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
}

const testConfig = `options iteration=1 duration=8 workers=1;
target lvl=100 resist=0.1;
raidenshogun char lvl=90/90 cons=0 talent=9,9,9;
raidenshogun add weapon="engulfinglightning" refine=1 lvl=90/90;
bennett char lvl=90/90 cons=0 talent=9,9,9;
bennett add weapon="dullblade" refine=1 lvl=1/20;
active raidenshogun;
raidenshogun skill;
bennett skill;
if .bennett.burst.ready { bennett burst; }
raidenshogun attack:3;
wait(300);
`

// Compare the decisions and the resolved hits in their original order,
// including reactions, resource transfers, and events sharing a frame.
func observedEvents(t *testing.T, result *sampleResult) []any {
	t.Helper()
	var events []struct {
		Kind  string         `json:"event"`
		Frame int            `json:"frame"`
		Actor int            `json:"char_index"`
		Msg   string         `json:"msg"`
		Logs  map[string]any `json:"logs"`
	}
	if err := json.Unmarshal(result.Logs, &events); err != nil {
		t.Fatal(err)
	}
	var out []any
	var hits int
	for _, event := range events {
		if event.Kind == "damage" {
			hits++
		}
		switch event.Kind {
		case "damage", "calc", "action", "energy", "element", "cooldown":
		default:
			if event.Msg != "engulfing lightning snapshot" {
				continue
			}
		}
		row := []any{event.Frame, event.Actor, event.Kind, event.Msg}
		for _, key := range []string{"target", "source_frame", "abil", "damage", "pre_crit_dmg", "cr", "cd", "is_crit", "crit", "amp", "cata", "reacted", "action", "source", "produced", "amt", "post_recovery", "post_drain", "duration"} {
			row = append(row, event.Logs[key])
		}
		out = append(out, row)
	}
	if hits == 0 {
		t.Fatal("missing hits")
	}
	return out
}

func TestConcurrentSampleReplay(t *testing.T) {
	for _, seed := range []uint64{0, 1, 2, 1<<53 + 1, 1<<64 - 1} {
		t.Run(strconv.FormatUint(seed, 10), func(t *testing.T) {
			t.Parallel()
			plain, err := sample(testConfig, seed, false)
			if err != nil {
				t.Fatal(err)
			}
			traced, err := sample(testConfig, seed, true)
			if err != nil {
				t.Fatal(err)
			}
			if plain.Trace != nil || traced.Trace == nil || traced.Frames != 8*60 || len(traced.Players) != 2 || len(traced.Decisions) != 2 {
				t.Fatalf("bad trace boundaries for seed %d", seed)
			}
			if traced.Seed != strconv.FormatUint(seed, 10) || traced.Seed != plain.Seed ||
				plain.TotalDamage != traced.TotalDamage || plain.DPS != traced.DPS || traced.DPS <= 0 {
				t.Fatalf("result changed under replay for seed %d", seed)
			}
			want, got := observedEvents(t, plain), observedEvents(t, traced)
			if !reflect.DeepEqual(want, got) {
				for i := range min(len(want), len(got)) {
					if !reflect.DeepEqual(want[i], got[i]) {
						t.Fatalf("event %d: %v vs %v", i, want[i], got[i])
					}
				}
				t.Fatalf("events: %d vs %d", len(want), len(got))
			}
		})
	}
}

func TestCommandContract(t *testing.T) {
	commandDir(t)
	var stdout bytes.Buffer
	if err := execute([]string{"version"}, &stdout); err != nil || !json.Valid(stdout.Bytes()) {
		t.Fatalf("version: %v", err)
	}
	if err := os.WriteFile("team.txt", []byte(testConfig), 0600); err != nil {
		t.Fatal(err)
	}
	run := func(file string, args ...string) map[string]any {
		t.Helper()
		if err := execute(args, io.Discard); err != nil {
			t.Fatal(err)
		}
		buf, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		var output map[string]any
		if err = json.Unmarshal(buf, &output); err != nil {
			t.Fatal(err)
		}
		return output
	}
	s := run("out.json", "sample")
	seed, ok := s["seed"].(string)
	if !ok || s["version"] != version {
		t.Fatal("missing sample identity")
	}
	r := run("trace.json", "replay", seed)
	if r["seed"] != seed || r["version"] != version || r["total_damage"] != s["total_damage"] {
		t.Fatal("random sample could not be replayed")
	}
	panel := run("out.json", "panel")
	b := run("out.json", "batch", seed)
	if b["sample_seed"] != seed || panel["version"] != version || b["sim_version"] != version {
		t.Fatal("wrong batch identity")
	}
	for _, field := range []string{"character_details", "target_details"} {
		if !reflect.DeepEqual(s[field], panel[field]) {
			t.Errorf("sample %s does not match panel", field)
		}
	}
	for _, arg := range []string{"-1", "1.5", "0xaf", "18446744073709551616"} {
		if err := execute([]string{"replay", arg}, io.Discard); err == nil {
			t.Errorf("invalid seed accepted: %q", arg)
		}
	}
}
