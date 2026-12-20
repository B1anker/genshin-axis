package simulator

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"log"
	"os"
	"path"
	"regexp"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/genshinsim/gcsim/pkg/agg"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/parser"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/result"
	"github.com/genshinsim/gcsim/pkg/worker"
)

// Options sets out the settings to run the sim by (such as debug mode, etc..)
type Options struct {
	ResultSaveToPath string // file name (excluding ext) to save the result file; if "" then nothing is saved to file
	GZIPResult       bool   // should the result file be gzipped; only if ResultSaveToPath is not ""
	ConfigPath       string // path to the config file to read
}

var (
	sha1ver   string
	buildTime string
	modified  bool
)

func init() {
	info, _ := debug.ReadBuildInfo()
	for _, bs := range info.Settings {
		if bs.Key == "vcs.revision" {
			sha1ver = bs.Value
		}
		if bs.Key == "vcs.time" {
			buildTime = bs.Value
		}
		if bs.Key == "vcs.modified" {
			bv, _ := strconv.ParseBool(bs.Value)
			modified = bv
		}
	}
}

func Version() string {
	return sha1ver
}

func Parse(file *ast.File, cfg string) (*info.ActionList, ast.Node, error) {
	parser := parser.New(file, cfg)
	simcfg, gcsl, err := parser.Parse()
	if err != nil {
		return &info.ActionList{}, nil, err
	}

	// check other errors as well
	if len(simcfg.Errors) != 0 {
		fmt.Println("The config has the following errors: ")
		errMsgs := ""
		for _, v := range simcfg.Errors {
			errMsg := fmt.Sprintf("\t%v\n", v)
			fmt.Println(errMsg)
			errMsgs += errMsg
		}
		return &info.ActionList{}, nil, errors.New(errMsgs)
	}

	return simcfg, gcsl, nil
}

// Run will run the simulation given number of times
func Run(ctx context.Context, opts Options) (*model.SimulationResult, error) {
	start := time.Now()

	cfg, err := ReadConfig(opts.ConfigPath)
	if err != nil {
		return &model.SimulationResult{}, err
	}

	file := ast.NewFile()
	simcfg, gcsl, err := Parse(file, cfg)
	if err != nil {
		return &model.SimulationResult{}, err
	}

	return RunWithConfig(ctx, file, cfg, simcfg, gcsl, opts, start)
}

// Runs the simulation with a given parsed config
// TODO: cfg string should be in the action list instead
// TODO: need to add a context here to avoid infinite looping
func RunWithConfig(ctx context.Context, file *ast.File, cfg string, simcfg *info.ActionList, gcsl ast.Node, opts Options, start time.Time) (*model.SimulationResult, error) {
	return run(ctx, file, cfg, simcfg, gcsl, CryptoRandSeed)
}

func RunWithSeededConfig(ctx context.Context, file *ast.File, cfg string, simcfg *info.ActionList, gcsl ast.Node, seeds []int64) (*model.SimulationResult, error) {
	if len(seeds) != simcfg.Settings.Iterations {
		return &model.SimulationResult{}, fmt.Errorf("number of seeds %v must match number of iterations %v", len(seeds), simcfg.Settings.Iterations)
	}
	i := 0
	seedFunc := func() int64 {
		i++
		return seeds[i-1]
	}
	return run(ctx, file, cfg, simcfg, gcsl, seedFunc)
}

func run(ctx context.Context, file *ast.File, cfg string, simcfg *info.ActionList, gcsl ast.Node, seedFunc func() int64) (*model.SimulationResult, error) {
	iterations := simcfg.Settings.Iterations
	workers := min(simcfg.Settings.NumberOfWorkers, iterations)
	if workers <= 0 {
		return &model.SimulationResult{}, errors.New("iterations and workers must be positive")
	}
	// initialize aggregators
	var aggregators []agg.Aggregator
	for _, aggregator := range agg.Aggregators() {
		enabled := simcfg.Settings.CollectStats
		if len(enabled) > 0 && !slices.Contains(enabled, aggregator.Name) {
			continue
		}
		a, err := aggregator.New(simcfg)
		if err != nil {
			return &model.SimulationResult{}, err
		}
		aggregators = append(aggregators, a)
	}

	respCh := make(chan worker.BatchResult)
	errCh := make(chan error)
	pool := worker.NewBatch(workers, respCh, errCh)
	defer close(pool.StopCh)

	// Workers finish in arbitrary order. Reduce in dispatch order so floating
	// point sums, tied percentiles and debug seeds match a single worker.
	// Pause dispatch when the oldest unfinished job holds up two worker waves.
	pending := make([]*agg.Summary, min(iterations, 2*workers))
	var send chan worker.Job
	var job worker.Job
	sent, next := 0, 0
	for next < iterations {
		if send == nil && sent < iterations && sent-next < len(pending) {
			job = worker.Job{
				File:    file,
				Cfg:     simcfg.Copy(),
				Actions: gcsl.Copy(),
				Seed:    seedFunc(),
				Order:   sent,
			}
			send = pool.QueueCh
		}
		select {
		case send <- job:
			sent++
			send = nil
		case result := <-respCh:
			pending[result.Order%len(pending)] = &result.Summary
			for pending[next%len(pending)] != nil {
				slot := next % len(pending)
				for _, a := range aggregators {
					a.Add(pending[slot])
				}
				pending[slot] = nil
				next++
			}
		case err := <-errCh:
			// error encountered
			return &model.SimulationResult{}, err
		case <-ctx.Done():
			return &model.SimulationResult{}, ctx.Err()
		}
	}

	result, err := GenerateResult(cfg, simcfg)
	if err != nil {
		return result, err
	}

	// generate final agg results
	stats := &model.SimulationStatistics{}
	for _, a := range aggregators {
		a.Flush(stats)
	}
	result.Statistics = stats

	return result, nil
}

// Note: this generation should be iteration independent (iterations do not change output)
func GenerateResult(cfg string, simcfg *info.ActionList) (*model.SimulationResult, error) {
	out := &model.SimulationResult{
		// THIS MUST ALWAYS BE IN SYNC WITH THE VIEWER UPGRADE DIALOG IN UI
		// ONLY CHANGE SCHEMA WHEN THE RESULTS SCHEMA CHANGES. THIS INCLUDES AGG RESULTS CHANGES
		// SemVer spec
		//    Major: increase & reset minor to zero if new schema is backwards incompatible
		//        Ex - changed the location of a critical column (the config file), major refactor
		//    Minor: increase if new schema is backwards compatible with previous
		//        Ex - added new data for new graph on UI. UI still functional if this data is missing
		// Increasing the version will result in the UI flagging all old sims as outdated
		SchemaVersion: &model.Version{Major: "4", Minor: "2"}, // MAKE SURE UI VERSION IS IN SYNC in ui/packages/ui/src/features/viewer/UpgradeDialog.tsx
		SimVersion:    &sha1ver,
		BuildDate:     buildTime,
		Modified:      &modified,
		KeyType:       "NONE",
		SimulatorSettings: &model.SimulatorSettings{
			Duration:          simcfg.Settings.Duration,
			DamageMode:        simcfg.Settings.DamageMode,
			EnableHitlag:      simcfg.Settings.EnableHitlag,
			DefHalt:           simcfg.Settings.DefHalt,
			IgnoreBurstEnergy: simcfg.Settings.IgnoreBurstEnergy,
			NumberOfWorkers:   uint32(simcfg.Settings.NumberOfWorkers),
			Iterations:        uint32(simcfg.Settings.Iterations),
			Delays: &model.Delays{
				Skill:  int32(simcfg.Settings.Delays.Skill),
				Burst:  int32(simcfg.Settings.Delays.Burst),
				Attack: int32(simcfg.Settings.Delays.Attack),
				Charge: int32(simcfg.Settings.Delays.Charge),
				Aim:    int32(simcfg.Settings.Delays.Aim),
				Dash:   int32(simcfg.Settings.Delays.Dash),
				Jump:   int32(simcfg.Settings.Delays.Jump),
				Swap:   int32(simcfg.Settings.Delays.Swap),
			},
		},
		EnergySettings: &model.EnergySettings{
			Active:         simcfg.EnergySettings.Active,
			Once:           simcfg.EnergySettings.Once,
			Start:          int32(simcfg.EnergySettings.Start),
			End:            int32(simcfg.EnergySettings.End),
			Amount:         int32(simcfg.EnergySettings.Amount),
			LastEnergyDrop: int32(simcfg.EnergySettings.LastEnergyDrop),
		},
		Config:           cfg,
		SampleSeed:       strconv.FormatUint(uint64(CryptoRandSeed()), 10),
		InitialCharacter: simcfg.InitialChar.String(),
		TargetDetails:    TargetDetails(simcfg),
		PlayerPosition: &model.Coord{
			X: simcfg.InitialPlayerPos.X,
			Y: simcfg.InitialPlayerPos.Y,
			R: simcfg.InitialPlayerPos.R,
		},
	}

	if simcfg.Settings.DamageMode {
		out.Mode = model.SimMode_TTK_MODE
	}

	charDetails, err := GenerateCharacterDetails(simcfg)
	if err != nil {
		return out, err
	}
	out.CharacterDetails = charDetails

	for i := range simcfg.Characters {
		if !result.IsCharacterComplete(simcfg.Characters[i].Base.Key) {
			out.IncompleteCharacters = append(out.IncompleteCharacters, simcfg.Characters[i].Base.Key.String())
		}
	}

	return out, nil
}

// cryptoRandSeed generates a random seed using crypo rand
func CryptoRandSeed() int64 {
	var b [8]byte
	_, err := rand.Read(b[:])
	if err != nil {
		log.Panic("cannot seed math/rand package with cryptographically secure random number generator")
	}
	return int64(binary.LittleEndian.Uint64(b[:]))
}

var reImport = regexp.MustCompile(`(?m)^import "(.+)"$`)

// readConfig will load and read the config at specified path. Will resolve any import statements
// as well
func ReadConfig(fpath string) (string, error) {
	src, err := os.ReadFile(fpath)
	if err != nil {
		return "", err
	}

	// check for imports
	var data strings.Builder

	rows := strings.Split(strings.ReplaceAll(string(src), "\r\n", "\n"), "\n")
	for _, row := range rows {
		match := reImport.FindStringSubmatch(row)
		if match != nil {
			// read import
			p := path.Join(path.Dir(fpath), match[1])
			src, err = os.ReadFile(p)
			if err != nil {
				return "", err
			}

			data.Write(src)
		} else {
			data.WriteString(row)
			data.WriteString("\n")
		}
	}

	return data.String(), nil
}

// TargetDetails serializes the fixed targets without starting another simulation.
func TargetDetails(simcfg *info.ActionList) []*model.Enemy {
	out := make([]*model.Enemy, len(simcfg.Targets))
	for i := range simcfg.Targets {
		target := &simcfg.Targets[i]
		resist := make(map[string]float64)
		for k, v := range target.Resist {
			resist[k.String()] = v
		}

		out[i] = &model.Enemy{
			Level:  int32(target.Level),
			HP:     target.HP,
			Resist: resist,
			Pos: &model.Coord{
				X: target.Pos.X,
				Y: target.Pos.Y,
				R: target.Pos.R,
			},
			ParticleDropThreshold: target.ParticleDropThreshold,
			ParticleDropCount:     target.ParticleDropCount,
			ParticleElement:       target.ParticleElement.String(),
			Name:                  target.MonsterName,
			Modified:              target.Modified,
		}
	}

	return out
}
