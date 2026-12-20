package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"syscall/js"
)

func main() {
	js.Global().Set("axisRun", js.FuncOf(axisRun))
	select {}
}

func errorJSON(err any) string {
	data, _ := json.Marshal(map[string]string{"error": fmt.Sprint(err)})
	return string(data)
}

// Calls are synchronous and confined to a worker. Pass seeds as decimal
// strings to preserve uint64 values beyond JavaScript's safe integer range.
func axisRun(_ js.Value, args []js.Value) (result any) {
	defer func() {
		if p := recover(); p != nil {
			result = errorJSON(p)
		}
	}()
	if len(args) < 1 || len(args) > 3 {
		return errorJSON("expected axisRun(mode, config, seed)")
	}
	for _, arg := range args {
		if arg.Type() != js.TypeString {
			return errorJSON("axisRun arguments must be strings")
		}
	}
	command := []string{args[0].String()}
	if len(args) == 3 && args[2].String() != "" {
		command = append(command, args[2].String())
	}
	output, err := run(command, func() (string, error) {
		if len(args) < 2 {
			return "", fmt.Errorf("missing config")
		}
		// Match ReadConfig's line endings without reading any files or imports.
		return strings.ReplaceAll(args[1].String(), "\r\n", "\n") + "\n", nil
	})
	if err != nil {
		return errorJSON(err)
	}
	data, err := encodeOutput(output)
	if err != nil {
		return errorJSON(err)
	}
	return data
}

func encodeOutput(output any) (string, error) {
	sample, ok := output.(*sampleResult)
	if !ok || len(sample.Logs) == 0 {
		data, err := json.Marshal(output)
		return string(data), err
	}
	// glog.Dump already encoded the complete array. Shadow Logs while
	// encoding the object, then append the trusted array verbatim. The
	// worker immediately calls JSON.parse on this string, never HTML.
	body, err := json.Marshal(struct {
		*sampleResult
		Logs json.RawMessage `json:"logs,omitempty"`
	}{sampleResult: sample})
	if err != nil {
		return "", err
	}
	const key = `,"logs":`
	var result strings.Builder
	result.Grow(len(body) + len(key) + len(sample.Logs))
	result.Write(body[:len(body)-1])
	result.WriteString(key)
	result.Write(sample.Logs)
	result.WriteByte('}')
	return result.String(), nil
}
