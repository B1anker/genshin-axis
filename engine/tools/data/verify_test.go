// Package data_test checks the reviewed inputs and outputs without writing
// to the simulation source tree. It needs neither Git nor the upstream dumps.
package data_test

import (
	"crypto/sha256"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/shortcut"
	_ "github.com/genshinsim/gcsim/pkg/simulation" // link the same registry as the CLI
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func read(t *testing.T, name string) []byte {
	t.Helper()
	b, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func table(t *testing.T, name string) [][]string {
	t.Helper()
	r := csv.NewReader(strings.NewReader(string(read(t, name))))
	r.Comma = '\t'
	rows, err := r.ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	return rows[1:]
}

func locked(path string) bool {
	switch path {
	case "pkg/core/attributes/stats.go", "pkg/core/attacks/attack.go",
		"internal/weapons/claymore/torrentsofspring/spring.go", "tools/catalog/zh.json":
		return true
	}
	for _, suffix := range []string{".yml", ".yaml", ".dm.go", ".pb.go", "_gen.go", "_gen_test.go", "_enumer.go", "_easyjson.go"} {
		if strings.HasSuffix(path, suffix) {
			return true
		}
	}
	return false
}

func TestFileLock(t *testing.T) {
	var sources map[string]string
	if err := json.Unmarshal(read(t, "sources.json"), &sources); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{}
	for _, row := range table(t, "files.tsv") {
		path, src, hash := row[0], row[1], row[2]
		if len(sources[src]) != 40 || len(hash) != 64 || want[path] != "" {
			t.Fatalf("invalid or duplicate lock: %q", row)
		}
		want[path] = hash
	}
	root := filepath.Join("..", "..")
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		name, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		name = filepath.ToSlash(name)
		if !locked(name) {
			return nil
		}
		if got := fmt.Sprintf("%x", sha256.Sum256(read(t, path))); want[name] != got {
			t.Errorf("%s: sha256 %s, expected %q (empty means unreviewed)", name, got, want[name])
		}
		delete(want, name)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for path := range want {
		t.Errorf("missing or unclassified file: %s", path)
	}
}

func TestCatalog(t *testing.T) {
	ids := map[string]string{}
	check := func(kind string, id, sub int64, key, name string, valid bool) {
		ref := fmt.Sprintf("%s/%d/%d", kind, id, sub)
		if id <= 0 || key == "" || key != name || !valid || ids[ref] != "" {
			t.Errorf("%s: key=%q name=%q valid=%t previous=%q", ref, key, name, valid, ids[ref])
		}
		ids[ref] = key
	}
	if len(catalog.CharacterMap) != int(keys.InvalidChar)-1 || len(catalog.WeaponMap) != int(keys.InvalidWeapon)-1 || len(catalog.ArtifactMap) != int(keys.InvalidSet)-1 {
		t.Fatal("enum and catalog sizes disagree")
	}
	for k, c := range catalog.CharacterMap {
		check("character", int64(c.Id), int64(c.SubId), c.Key, k.String(), shortcut.CharNameToKey[c.Key] == k && core.NewCharFuncMap[k] != nil)
	}
	for k, w := range catalog.WeaponMap {
		check("weapon", int64(w.Id), 0, w.Key, k.String(), shortcut.WeaponNameToKey[w.Key] == k)
		construct(t, keys.Bennett, k, keys.NoSet)
	}
	for k, s := range catalog.ArtifactMap {
		check("artifact", int64(s.SetId), 0, s.Key, k.String(), shortcut.SetNameToKey[s.Key] == k)
		construct(t, keys.Bennett, keys.DullBlade, k)
	}
	for id, m := range catalog.MonsterMap {
		check("monster", int64(id), 0, m.Key, m.Key, int(m.Id) == id && shortcut.MonsterNameToID[m.Key] == id)
	}
	for name, k := range shortcut.CharNameToKey {
		if catalog.CharacterMap[k] == nil {
			t.Errorf("unknown character alias %q", name)
		}
	}
	for name, k := range shortcut.WeaponNameToKey {
		if catalog.WeaponMap[k] == nil {
			t.Errorf("unknown weapon alias %q", name)
		}
	}
	for name, k := range shortcut.SetNameToKey {
		if catalog.ArtifactMap[k] == nil {
			t.Errorf("unknown artifact alias %q", name)
		}
	}
	for name, id := range shortcut.MonsterNameToID {
		if catalog.MonsterMap[id] == nil {
			t.Errorf("unknown monster alias %q", name)
		}
	}
}

// Go rejects duplicate literal map keys at compile time. Building profiles
// additionally checks the private weapon and artifact registration maps.
func construct(t *testing.T, id keys.Char, weapon keys.Weapon, set keys.Set) [3]int {
	t.Helper()
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	p := testhelper.DefaultProfile(id, weapon)
	p.Weapon.Refine = 1
	if set != keys.NoSet {
		p.Sets[set] = 4
	}
	if _, err = c.AddChar(p); err != nil {
		t.Fatalf("%s/%s/%s: %v", id, weapon, set, err)
	}
	ch := c.Player.ByIndex(0)
	return [3]int{ch.NormalCon, ch.SkillCon, ch.BurstCon}
}

func TestReviewedIDs(t *testing.T) {
	remaining := map[string]int{"G097": 10, "K074": 1, "K149": 3}
	seen := map[int]bool{}
	for _, row := range table(t, "monsters.tsv") {
		id, err := strconv.Atoi(row[1])
		if err != nil || seen[id] || row[3] == "" || shortcut.MonsterNameToID[row[2]] != id {
			t.Errorf("invalid monster: %q", row)
		}
		remaining[row[0]]--
		seen[id] = true
	}
	for label, n := range remaining {
		if n != 0 {
			t.Errorf("unexpected number of reviewed monsters for %s", label)
		}
	}
	for id, hp := range map[int]float64{25137201: 100.5816, 28021802: 414.2033} {
		if catalog.MonsterMap[id].BaseStats.BaseHp != hp {
			t.Errorf("%d: changed K rounding", id)
		}
	}
	for key, id := range map[string]int{
		"predator": 15415, "swordofdescension": 11412, "silverdawn": 15517, "torrentsofspring": 12517,
		"beyondthechrysalis": 11522, "hereticsmoltenblade": 11435, "hymnofthemaelstrom": 14524,
		"newbough": 11437, "silverlight": 11438, "starsealededict": 14525,
		"whitelakefrostfeather": 11520, "wintersheavyheart": 14437,
	} {
		if int(catalog.WeaponMap[shortcut.WeaponNameToKey[key]].GetId()) != id {
			t.Errorf("wrong weapon ID for %s", key)
		}
	}
	for key, id := range map[string]int{"epochaladvent": 15049, "empyreansojourn": 15050} {
		if int(catalog.ArtifactMap[shortcut.SetNameToKey[key]].GetSetId()) != id {
			t.Errorf("wrong artifact ID for %s", key)
		}
	}
	if shortcut.CharNameToKey["tsaritsa"] != keys.Anastasya || shortcut.CharNameToKey["tsar"] != keys.NoChar {
		t.Error("K085 alias changed")
	}
	for _, tc := range []struct {
		key  keys.Char
		id   int
		cons [3]int
	}{
		{keys.Anastasya, 10000149, [3]int{-1, 5, 3}},
		{keys.Danica, 10000147, [3]int{-1, 5, 3}},
		{keys.Lohen, 10000129, [3]int{-1, 3, 5}},
		{keys.Mitya, 10000136, [3]int{5, 3, -1}},
		{keys.Valeriy, 10000137, [3]int{3, 5, -1}},
		{keys.Vesna, 10000143, [3]int{-1, 3, 5}},
	} {
		got := construct(t, tc.key, keys.DullBlade, keys.NoSet)
		if int(catalog.CharacterMap[tc.key].Id) != tc.id || got != tc.cons {
			t.Errorf("%s: expected ID %d and N/E/Q constellations %v, got %v", tc.key, tc.id, tc.cons, got)
		}
	}
}

func TestIndices(t *testing.T) {
	if len(attributes.StatTypeString) != int(attributes.EndStatType) {
		t.Fatal("stat index mismatch")
	}
	for i, name := range attributes.StatTypeString {
		if attributes.StrToStatType(name) != attributes.Stat(i) {
			t.Errorf("ambiguous stat %q", name)
		}
	}
	n := len(attacks.ICDGroupResetTimer)
	if n != len(attacks.ICDGroupDamageSequence) || n != len(attacks.ICDGroupEleApplicationSequence) {
		t.Fatal("ICD group size mismatch")
	}
	for i := range n {
		if len(attacks.ICDGroupDamageSequence[i]) == 0 || len(attacks.ICDGroupEleApplicationSequence[i]) == 0 {
			t.Errorf("empty ICD group %d", i)
		}
	}
}
