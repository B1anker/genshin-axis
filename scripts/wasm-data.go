// Run from engine/ with go run ../scripts/wasm-data.go ../scripts/wasm-model.go <temp-dir>.
// Only the split build sees the overlay. The original Go tables are the
// source of truth for base stats, ascensions and talent multipliers.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"go/ast"
	"go/constant"
	"go/parser"
	"go/token"
	"go/types"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/genshinsim/gcsim/pkg/catalog"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/model"
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}

type span struct {
	Owner      string
	Start, End int
}

var dir = os.Args[1]
var replace = map[string]string{}
var payload bytes.Buffer
var spans []span

func overlay(path string, src []byte) {
	path, err := filepath.Abs(path)
	check(err)
	file := filepath.Join(dir, fmt.Sprintf("overlay-%d.go", len(replace)))
	check(os.WriteFile(file, src, 0600))
	replace[path] = file
}

func store(owner string, v any) (int, int) {
	start := payload.Len()
	check(json.NewEncoder(&payload).Encode(v))
	end := payload.Len() - 1 // Keep the newline separating adjacent records.
	spans = append(spans, span{owner, start, end})
	return start, end
}

// Evaluate numeric literals as Go constants. The JSON round trip preserves
// the resulting float64 exactly, including expressions such as 1.5/100.
func floats(e ast.Expr, src []byte) any {
	if a, ok := e.(*ast.CompositeLit); ok {
		items := make([]any, len(a.Elts))
		for i, elem := range a.Elts {
			items[i] = floats(elem, src)
		}
		return items
	}
	value, err := types.Eval(token.NewFileSet(), nil, token.NoPos, string(src[e.Pos()-1:e.End()-1]))
	check(err)
	n, _ := constant.Float64Val(value.Value)
	return n
}

func splitTalents(path string) {
	src, err := os.ReadFile(path)
	check(err)
	if !bytes.Contains(src, []byte("]float64{")) {
		return
	}
	file, err := parser.ParseFile(token.NewFileSet(), path, src, parser.SkipObjectResolution)
	check(err)
	owner := strings.TrimPrefix(filepath.ToSlash(filepath.Dir(path)), "internal/")
	var out bytes.Buffer
	pos := int(file.Name.End()) - 1
	out.Write(src[:pos])
	out.WriteString("\nimport axisdata \"github.com/genshinsim/gcsim/pkg/catalog\"\n")
	changed := false
	for _, decl := range file.Decls {
		d, ok := decl.(*ast.GenDecl)
		if !ok || d.Tok != token.VAR {
			continue
		}
		for _, spec := range d.Specs {
			for _, expr := range spec.(*ast.ValueSpec).Values {
				lit, ok := expr.(*ast.CompositeLit)
				if !ok {
					continue
				}
				typ := string(src[lit.Type.Pos()-1 : lit.Type.End()-1])
				if !strings.HasPrefix(typ, "[]") || strings.TrimLeft(typ, "[]") != "float64" {
					continue
				}
				start, end := store(owner, floats(lit, src))
				out.Write(src[pos : expr.Pos()-1])
				fmt.Fprintf(&out, "axisdata.Load[%s](%d,%d)", typ, start, end)
				pos = int(expr.End()) - 1
				changed = true
			}
		}
	}
	if changed {
		out.Write(src[pos:])
		overlay(path, out.Bytes())
	}
}

func main() {
	browserModels()
	// The linker leaves the payload contiguous because JSON contains no NUL.
	// Unselected catalog rows are zeroed, and their package initializers
	// (including the Load calls for talent tables) are skipped by the splitter.
	const header = "AXIS-STATIC-v1\n"
	payload.WriteString(header)
	for _, k := range keys.CharValues() {
		if v := catalog.CharacterMap[k]; v != nil {
			store("char-"+k.String(), map[string]any{"ID": int(k), "Character": v})
		}
	}
	for _, k := range keys.WeaponValues() {
		if v := catalog.WeaponMap[k]; v != nil {
			store("weapon-"+k.String(), map[string]any{"ID": int(k), "Weapon": v})
		}
	}
	// Torrents of Spring is registered by hand in spring.go. Its init reads
	// Calamity Queller's growth data before registering its own weapon.
	store("weapon-"+keys.TorrentsOfSpring.String(), map[string]any{
		"ID": int(keys.CalamityQueller), "Weapon": &model.WeaponData{BaseStats: catalog.WeaponMap[keys.CalamityQueller].BaseStats},
	})
	catalogEnd := payload.Len() - 1
	check(filepath.WalkDir("internal/characters", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if strings.HasSuffix(path, ".go") && !strings.HasSuffix(path, "_test.go") {
			splitTalents(path)
		}
		return nil
	}))
	overlay("pkg/catalog/weapon.dm.go", []byte("package catalog\n"))
	overlay("pkg/catalog/character.dm.go", fmt.Appendf(nil, `package catalog
import (
	"encoding/json"
	"strings"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/model"
)
var CharacterMap = map[keys.Char]*model.AvatarData{}
var WeaponMap = map[keys.Weapon]*model.WeaponData{}
var payload = %s
func Load[T any](start,end int) T {
	var result T
	if err := json.Unmarshal([]byte(payload[start:end]), &result); err!=nil {panic(err)}
	return result
}
func init() {
	for row := range strings.SplitSeq(payload[%d:%d], "\n") {
		if row[0] == 0 { continue }
		var v struct { ID int; Character *model.AvatarData; Weapon *model.WeaponData }
		if err:=json.Unmarshal([]byte(row),&v); err!=nil {panic(err)}
		if v.Character!=nil {
			CharacterMap[keys.Char(v.ID)] = v.Character
		} else if WeaponMap[keys.Weapon(v.ID)]==nil {
			WeaponMap[keys.Weapon(v.ID)] = v.Weapon
		}
	}
}
`, strconv.Quote(payload.String()), len(header), catalogEnd))
	check(os.WriteFile(filepath.Join(dir, "static.bin"), payload.Bytes(), 0600))
	check(json.NewEncoder(os.Stdout).Encode(map[string]any{"Replace": replace, "Spans": spans}))
}
