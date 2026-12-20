// Build-time projection of the Axis browser API. Keep protobuf descriptors,
// network helpers and non-browser codecs out of the linked WASM module.
package main

import (
	"bytes"
	"fmt"
	"os"
	"reflect"
	"strings"

	"github.com/genshinsim/gcsim/pkg/model"
	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/reflect/protoregistry"
)

func browserModels() {
	var src bytes.Buffer
	fmt.Fprint(&src, "package model\nimport (\"encoding/json\"; \"math\")\n")

	// Axis uses enum numbers. Generate constants from the installed schema,
	// including aliases, rather than maintaining a second set by hand.
	enums := model.File_protos_model_enums_proto.Enums()
	for i := 0; i < enums.Len(); i++ {
		e := enums.Get(i)
		fmt.Fprintf(&src, "type %s int32\n", e.Name())
		for j := 0; j < e.Values().Len(); j++ {
			v := e.Values().Get(j)
			fmt.Fprintf(&src, "const %s_%s %s = %d\n", e.Name(), v.Name(), e.Name(), v.Number())
		}
	}

	for _, file := range []protoreflect.FileDescriptor{
		model.File_protos_model_data_proto, model.File_protos_model_sim_proto, model.File_protos_model_result_proto,
	} {
		for i := 0; i < file.Messages().Len(); i++ {
			msg := file.Messages().Get(i)
			typ, err := protoregistry.GlobalTypes.FindMessageByName(msg.FullName())
			check(err)
			rt := reflect.TypeOf(typ.New().Interface()).Elem()
			fmt.Fprintf(&src, "type %s struct {\n", rt.Name())
			var statsFields, statsValues bytes.Buffer
			for field := range rt.Fields() {
				if !field.IsExported() {
					continue
				}
				// The catalog uses encoding/json. The API uses protobuf JSON
				// names (e.g. "snapshot" and "config_file") and quoted int64.
				tag := field.Tag.Get("json")
				if file != model.File_protos_model_data_proto {
					name, _, _ := strings.Cut(tag, ",")
					desc := msg.Fields().ByName(protoreflect.Name(name))
					if desc == nil {
						panic(fmt.Sprintf("unknown Axis field %s.%s", rt.Name(), field.Name))
					}
					tag = desc.JSONName() + ",omitempty"
					if field.Type.Kind() == reflect.Int64 || field.Type.Kind() == reflect.Uint64 {
						tag += ",string"
					}
				}
				fieldType := strings.ReplaceAll(field.Type.String(), "model.", "")
				fmt.Fprintf(&src, "%s %s `json:%q`\n", field.Name, fieldType, tag)
				if fieldType == "*float64" {
					fmt.Fprintf(&statsFields, "%s any `json:%q`\n", field.Name, tag)
					fmt.Fprintf(&statsValues, ", stat(x.%s)", field.Name)
				}
			}
			fmt.Fprintln(&src, "}")
			if statsFields.Len() != 0 {
				// Shadow only optional statistics. Embedded fields such as
				// OverviewStats.Hist keep their generated JSON names.
				fmt.Fprintf(&src, `
func (x *%[1]s) MarshalJSON() ([]byte, error) {
	type plain %[1]s
	return json.Marshal(struct {
		*plain
		%[2]s
	}{(*plain)(x)%[3]s})
}
`, rt.Name(), statsFields.String(), statsValues.String())
			}
		}
	}
	fmt.Fprint(&src, `
func (x *AvatarData) GetElement() ElementType {
	if x == nil { return ElementType_None }
	return x.Element
}
// A shield first applied on the final frame has zero sample weight.
// Match protojson's special values without losing explicitly present 0s.
func stat(v *float64) any {
	switch {
	case v == nil: return nil
	case math.IsNaN(*v): return "NaN"
	case math.IsInf(*v, 1): return "Infinity"
	case math.IsInf(*v, -1): return "-Infinity"
	default: return *v
	}
}
`)
	overlay("pkg/model/marshal.go", src.Bytes())

	// The browser uses cmd/axis/sample.go for ordered traces and JSON for
	// worker messages. No server Sample, disk save or MessagePack adapters.
	for _, path := range []string{
		"pkg/model/data.pb.go", "pkg/model/sim.pb.go", "pkg/model/result.pb.go", "pkg/model/enums.pb.go",
		"pkg/model/notification.pb.go", "pkg/model/db.pb.go", "pkg/model/sample.pb.go",
		"pkg/model/save.go", "pkg/model/sign.go", "pkg/model/print.go",
		"pkg/simulator/sample.go", "pkg/stats/result_gen.go", "pkg/agg/summary_gen.go",
	} {
		replace[path] = ""
	}

	// Keep the generated event encoder (including string-valued event
	// names). The easyjson root package would pull in net/http just for
	// two interfaces and a wrapper around the already generated methods.
	for _, path := range []string{"pkg/core/glog/logger.go", "pkg/core/glog/logger_easyjson.go"} {
		raw, err := os.ReadFile(path)
		check(err)
		s := strings.Replace(string(raw), `easyjson "github.com/mailru/easyjson"`, "", 1)
		s = strings.Replace(s, "easyjson.Marshal(r)", "r.MarshalJSON()", 1)
		s = strings.ReplaceAll(s, "easyjson.Marshaler", "interface{ MarshalEasyJSON(*jwriter.Writer) }")
		s = strings.ReplaceAll(s, "easyjson.Unmarshaler", "interface{ UnmarshalEasyJSON(*jlexer.Lexer) }")
		overlay(path, []byte(s))
	}
}
