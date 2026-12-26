# Axis Rust engine

This directory contains the default native and WASM engine. The original
migration plan is in `rust-migration-plan.md`.
Phase 0 ported the Raiden National team (`raidenshogun`, `xingqiu`, `bennett`,
`xiangling` with their weapons and `emblemofseveredfate` / `noblesseoblige`);
phase 1 adds the traditional reaction core, the UI log streams and four
element-trigger characters (`kaeya`, `sucrose`, `ningguang`, `collei`) for
end-to-end differential coverage against Go.
The Go engine remains available with `--go` and is used for comparisons.

The current Fontaine roster from the Go catalog is registered with C0-C6
fixtures: Charlotte, Chevreuse, Clorinde, Emilie, Escoffier, Freminet, Furina,
Lynette, Lyney, Navia, Neuvillette, Sigewinne and Wriothesley. Arlecchino and
Gaming and both Hydro Traveler variants are also covered. Fixtures exercise reactions, healing, elemental
absorption, multiple targets and boosted plunges where the Go kit supports them.
Xianyun's kit is integrated from the Liyue migration; the Fontaine fixtures
verify her burst and teammate plunge paths. These fixtures do not establish
parity for every possible team or rotation.

Stellar Conduct and Stellar Swirl use the shared reaction engine. The
`wriothesley-mitya-c*.txt` fixtures exercise Wriothesley with Mitya enabling a
real Polestar Field and compare the resulting attacks against Go.

The 16-iteration `charlotte-team-c6-batch.txt` and
`freminet-freeze-c6-batch.txt` fixtures check zero variance for constant
source DPS and empty source maps for inactive teammates.

## Rust corrections from the December 24 combat recordings

The following mechanics intentionally diverge from the Go reference. The
cross-engine comparisons covering these kits will report differences. The
Rust regression tests in `axis-kits/tests/` check them directly.
`bun run validate:field` also replays the [three recorded rotations](../examples/validation/field/dec24/README.md).
The regular check rejects changed inputs and new per-hit regressions.
Add `--strict` to fail on the remaining discrepancies as well.

- Zibai uses the skill talent for infused normals and the fourth-hit follow-up.
  With Ascendant Gleam, C2 adds 550% DEF to the active 60% DEF passive.
  The last Stride ends the infusion on cast. The 30% party bonus continues
  until swap or an estimated 120 world frames, without hitlag extension.
  The observed expiry falls between about 95 and 135 frames.
  The two burst hits land four frames apart. A normal can start 38 frames
  after Stride before accounting for hitlag, based on the shortest combos.
  The third normal can be interrupted between hits by a skill or swap.
  Continuing to the fourth normal takes the full 45 frames in both
  stances, before hitlag. The five observed hit-to-hit gaps were 61–63 frames.
  Only Ascendant Gleam grants 35 Radiance per eligible Lunar-Crystallize.
  Stride's own reaction checks the existing cooldown. The reset occurs after
  hit two. The recording establishes the order relative to hit one, but
  does not distinguish the exact reset frame between the two hits.
  The fourth normal's direct Lunar-Crystallize follow-up lands about 30
  frames later. Only the normal applies Geo and advances the normal ICD.
- Illuga resolves the opening burst damage before granting the new Song
  stacks. C2 checks every seven stacks consumed by eligible on-field hits,
  including direct Lunar-Crystallize damage. The eight observed Aedon hits
  landed 16–38 frames after the threshold. The simulation uses their rounded
  mean of 25 frames. Two reactions close together can still change order.
  Tap skill and burst hit at 32 and 54 frames. Moondrift Harmony snapshots
  at 13, 25 and 37 frames and travels for an estimated 12 more frames.
  Each projectile carries the contributors' reaction bonuses and EM from
  its own launch. A buff expiring in flight no longer splits these inputs.
- Linnea's paired light hammer hits are 21 frames apart, based on 28 observed
  pairs. After the recast window the first light impact takes about 90 frames,
  or 120 for a heavy opener near a Moondrift. The heavy, light, light pattern
  repeats every 320 frames (63, 146, 111). When her burst recalls Super Lumi,
  it interrupts the pair and starts a new attack sequence. The return delay
  is estimated from one heavy impact about 242 frames after the cut-in.
  Lumi stops refreshing Linnea's passive when it leaves the field.
  Golden Frostbound Oath buffs the triggering hit. Its party effect checks
  for nearby Moondrifts after resolving the hit.
- Normal Verdant Dew starts with six frames of progress when an inactive
  window opens below the cap. With continuous generation that gives the first
  dew after about 140 frames and the next after 146. Refreshing the window
  or spending from full during it does not grant another head start.
- Particle pickup defaults to 64 frames for Columbina and 68 for Nilou,
  estimated from close-range hits and energy gauge changes. Explicit
  particle delays still take precedence. Aubade of Morningstar and Moon
  retains its off-field bonus through frame 180 after switching in.
- Columbina's skill activates before its initial hit. Both Lunar reactions and
  Lunar damage select the Gravity type before the first tick. A window grants
  20 points (26.8 at C2) in 40 ticks over 117 frames on a single trigger.
  Repeated triggers preserve the tick phase. The effective refresh window
  is estimated at 126 frames from seven gaps in the Geo rotation. The two
  C2 recordings show sustained Gravity Interference roughly every 4.39 s.
  The C1 Interference can trigger at Nascent Gleam. Its extra shield or
  energy requires Ascendant Gleam. Rainsea Shield follows the active
  character after pending skill damage. The opening Geo strike retains
  pre-swap EM. Using the full snapshot here is an estimate.
  Lunar-Bloom sigils use individual impact times and read stats on contact.
  C4 refunds once per discharge and its damage bonus covers the volley.
  The burst can buff attacks before its own hit and emits no new pulse at
  expiry. One recorded cast has a later buff onset than the fixed model.
  N2 can land after a swap. The normal-to-Moondew transition also applies
  just after the normal animation ends.
- Ordinary Dendro Cores expire six seconds after spawning. Nilou's Bountiful
  Cores use a 21-frame fuse, giving 52 frames from reaction to damage
  including spawn and expiry. Individual observations ranged from 41 to 59
  frames. Six Tranquility Aura pulse intervals take about 179 frames.
  Nahida's last range check cannot extend her Shrine's EM bonus. A new
  Tri-Karma cooldown also checks the field before using the cached Electro
  reduction. A cooldown already running keeps its original deadline.
- Lauma's Ascendant Gleam passive grants the direct Lunar-Bloom CR and CD
  bonuses only during the 20 seconds after casting her skill. Her skill applies
  Hydro and Dendro RES reduction before calculating damage on each enemy hit.
  Her held cast replaces the previous field when it spends Dew. The first
  pulse is at frame 48 on press and 71 on hold. A4 uses current EM at 0.04%
  per point up to 32%. C4 restores four Energy per eligible trigger.
- Escoffier applies her A4 resistance reduction on contact with the initial
  skill hit. The device fires up to 20 Frosty Parfaits at 58.5-frame intervals.
  The estimated first launch is frame 95 after casting. Projectile travel
  remains configurable and defaults to 5 frames. Surging Blade uses the
  post-hit snapshot and lands about 70 frames after the initial hit.
- Furina's Salon Members determine drain eligibility on launch and use her
  HP on impact. Each member draws its initial delay once per summon and
  schedules later drains from that first launch, carrying fractional frames
  across intervals. Chevalmarin's travel time starts at 27 frames and grows
  by two frames per shot up to 37. This approximates three observed waves
  without tracking pet positions. Travel does not delay the next launch.
  Endless Waltz requires active-character overflow. A heal
  with the entire party already full does not start the 118-frame cycle.
- Vodyanitsa starts healing about 95 frames after skill contact. Each Horn
  of Spring's Call projectile snapshots her stats on launch while targeting
  at impact. On recast,
  the previous horn stops transferring C2 to a new active character at
  the next cancelled launch. The previous holder keeps up to 60 more
  frames, an estimate bounded by hits 30 and 95 frames later in a separate
  Swirl recording. C6 retains its party coverage. A projectile in flight
  still lands. Natural expiry keeps the original five-second duration.
- Skirk's enhanced charged attack absorbs rifts on contact. Each absorbed
  rift has its own 21-frame C1 delay from the slash that absorbed it.
  Extinction counts rifts present on cast. A rift formed during its
  animation remains available for the next charged attack. The held
  skill continues to collect rifts while moving.
  Casting the skill can interrupt the physical third normal between hits.
  With contact hitlag, the first charged hit can follow the fifth normal
  after 36 frames in either stance, or the second slash of the enhanced
  third normal after 28 frames. Other follow-up actions retain their own
  cancel windows.
  Enhanced normals already underway keep their C2 ATK bonus
  across a natural stance exit while Skirk remains on field and attacking.

Frame counts use a 60 Hz simulation clock. Fixed durations round to the
nearest frame, with a minimum of one tick for a positive duration. The last
tick executes before the simulation ends. A zero duration still selects the
90-second default. Damage mode keeps its separate time limit.

The recordings do not uniquely
determine every timing, crit roll or player position. No rotation, initial
energy or random seed is forced by the engine. Tests include cases outside
the recordings, such as C4 refunds and Nascent Gleam.

## Workspace

| Crate | Role |
|---|---|
| `axis-gcsl` | Config lexer/parser and the synchronous gcsl interpreter (host trait) |
| `axis-data` | `build.rs` static tables from `pkg/catalog` + kit multipliers (`gen_talents.py`) |
| `axis-core` | Frame loop, tasks/events/modifiers, damage, reactions, hitlag/ICD, energy, stats, UI log streams and trace output |
| `axis-kits` | Characters, weapons and artifact sets, plus shared `run_mode` API. `roster.rs` has one row per character: burst energy, attack hits, the talents C3 and C5 raise, and the kit |
| `axis-cli` | `axis-rust` binary: `version`, `panel`, `batch`, `sample`, `replay` |
| `axis-wasm` | Dependency-free wasm ABI (`axis_alloc`, `axis_run`, result buffer accessors) |

Key design points from the plan are in place: strong-typed events instead of
`...any`, all state lives in `Sim` (kits read/write via character indices and
`kit_vars`), tasks are ordered by `(frame, sequence)`, modifiers are typed
enums rather than string-keyed closures, character cooldowns/swap/action queues
mirror the Go frame states, and `math/rand`'s rngSource is ported bit-for-bit.

## Commands

```sh
bun run build:rust     # cargo release CLI -> .engine/axis-rust (+ wasm if target installed)
bun run build:rust:wasm # installs wasm32-unknown-unknown via rustup if missing, then requires WASM
bun run compare:rust   # differential gate vs Go .engine/axis on team 01
bun run compare:sumeru # all rust/fixtures/sumeru-*.txt fixtures (seed 1, replay logs)
bun run bench:rust     # native/WASM size and speed vs Go (writes .engine/rust-bench.json)
bun test test/rust-prototype.test.ts
(cd rust && cargo test -p axis-data -p axis-gcsl -p axis-core -p axis-kits)
```

`bun run start:wasm:rust` uses `build:rust:wasm` before serving the browser build with the Rust WASM engine.
`compare:rust` compares `version`, `panel`, replay traces and damage logs for
seeds `1,2,3,42,160`, the UI replay pipeline (`parseSample` actions/hits, hit
formula deltas, energy and cooldown log streams), and the 160-iteration batch
summary. Add `--seeds` or `--input` to override; the reaction fixtures use:

```sh
bun scripts/compare-rust.ts --input rust/fixtures/reactions-<name>.txt --seeds 1 --skip-batch
```

Use `--skip-batch` for the single-iteration reaction fixtures. All 22 frozen
teams have a separate 160-iteration batch check.

To replay many fixtures at once, `compare-rust-bulk.ts` runs both engines in
parallel and prints the first difference per fixture. It skips the panel,
formula and batch checks, so it does not replace `compare:rust`:

```sh
bun scripts/compare-rust-bulk.ts --seeds 1,2 rust/fixtures rust/fixtures/inazuma
```

### Migration checks

Run from the repository root after installing dependencies and the
`wasm32-unknown-unknown` target. Rebuild both engines after source changes.

```sh
bun run setup && bun run build:rust
bun test test/combat-regressions.test.ts test/wasm-loading.test.ts
AXIS_FULL_PARITY=1 bun test test/rust-prototype.test.ts -t 'Rust frozen team'
bun scripts/fuzz-rust.ts --count 1000 --seed 20261222 --jobs 2 --check-rust
bun scripts/audit-rust-invariants.ts --stress 500 --seed 20261223 --jobs 2 --compare-go --check-rust
```

- CI uses `--check-rust` in the comparison, bulk, stress and fuzz scripts.
  It compares the two Rust targets, recalculates individual hits from the
  combat logs and reconciles applied damage, total damage and DPS. Valid
  Go replays still produce a `GO DIFF` diagnostic for each divergent case.
  Execution failures and mismatched rejection reasons still fail the run.
  Omit `--check-rust` for strict Go parity in the comparison scripts or
  the fuzzer, or use the audit with `--compare-go` alone.
- The same combat assertions run against Go, native Rust and the Rust WASM
  module. Add a minimal failing input under `rust/fixtures/regressions/` and
  an expected frame, target list or formula in `test/combat-regressions.ts`.
  A bug shared by both engines can pass a differential check.
- PRs verify the frozen input hashes, panels and batches, then replay seeds
  1, 12 and 160 for most teams. Teams 13 and 14 use 1, 13, 29, 84, 125 and
  160 to cover Nahida's refresh timing. Manual CI runs replay every seed from
  1 through 160 for each team. The frozen-team gate also checks the UI's
  `effectWindows` output. Use `--check-effects` with `compare-rust.ts` to
  reproduce this on a single input. Go's map iteration can reorder initial
  stat modifiers for one character and simultaneous UI effect windows.
  These two comparisons retain all values, duplicate rows and frame bounds.
  Actions and hits stay in their original order.
- The fuzzer uses trial index + 1 as its combat seed. Starting energy is
  independently sampled from omitted (full), 0, 20 and 45 without changing
  the team or action sequence. Use `--legacy-inputs` to reproduce older
  inputs and add `--replay-seed 1` for sweeps with a fixed combat seed.
  Matching action rejections are counted separately, and
  an all-rejected run fails. Inspect saved inputs under `.engine/fuzz/`
  with `bun scripts/compare-rust.ts --input <file> --seeds <seed> --skip-batch`.
- The independent audit covers A0/C0, A6/C0 and A6/C6 for every catalog
  character and 500 stress teams. With `--compare-go`, each stress team also
  runs in Go with the same combat seed. The audit checks hit order, damage,
  energy, cooldowns, active characters and duration even if the Rust invariants
  pass. Cases 251 and 483 exercise actions after
  lethal Burning damage. At zero HP, a skipped command consumes one frame.
  A skipped implicit swap cancels its follow-up. The script can still switch
  to a living teammate. Healing and revival can enable actions again.
  The C6 regressions follow the Go kits. Barbara restores one HP and Dahlia
  restores full HP during Favonian Favor. Only a rescue consumes their cooldown.
  The simulator does not automatically replace a fallen active character.
  A `while` loop that exceeds 100,000 iterations in one frame fails with
  a diagnostic, including loops that only poll unavailable skills.
  These checks do not establish agreement with in-game measurements.

The Xianyun team fixtures exercise the real C0 burst and boosted-jump path.
For isolated plunge checks, build the Go and Rust test-only oracles, then run
the parity tests. Both oracles seed the status granted by Xianyun; this setup
does not add a fixture-only option to the production simulator.

```sh
(cd engine && go test -c -o /tmp/axis-plunge-oracle ./cmd/axis)
cargo build --manifest-path rust/Cargo.toml -p axis-kits --example plunge_oracle
AXIS_PLUNGE_GO_ORACLE=/tmp/axis-plunge-oracle \
AXIS_PLUNGE_RUST_ORACLE="$PWD/rust/target/debug/examples/plunge_oracle" \
  bun test test/plunge-parity.test.ts
```

## Parity and measurements

Measured on the local M1 Pro with Node 24 (Bun 1.4.5), `bun run compare:rust`
and `bun run bench:rust` (WASM sizes re-measured after the Sumeru/Inazuma merge;
speed rows are from the earlier prototype benchmark):

- Team 01 reaches exact agreement across seeds 1,2,3,42,160: 265 hits per replay,
  matching frames, abilities, crits, reactions and damage; UI sample, hit
  formula, energy/cooldown logs and batch statistics agree (max numeric
  difference observed 2.3e-10). Batch (160 iterations) mean DPS 34004.079333,
  sd 1418.888306.
- Reaction fixtures (seed 1, `--skip-batch`): `kaeya` 50 hits / total
  176122.280698, `sucrose` 52 / 186144.101920, `ningguang` 51 / 188509.646030,
  `collei` 53 / 188301.316862 (all sample/formula/energy OK, max diff <= 2.9e-11).

| Metric | Go Axis | Rust prototype | Ratio |
|---|---:|---:|---:|
| WASM raw | 63,353,523 B | 1,518,249 B | ~42x smaller |
| WASM Brotli 6 | 7,253,058 B | 497,587 B | ~15x smaller |
| WASM Brotli 11 | 6,013,241 B | 440,669 B | ~14x smaller |
| WASM batch 160 (Node, incl. JSON.parse) | ~906 ms | ~439 ms | ~2.1x faster |
| WASM replay seed 1 (Node, incl. JSON.parse) | ~149 ms | ~39 ms | ~3.8x faster |
| Native batch 160 (Go 2 workers, Rust 1 thread) | ~155 ms | ~463 ms | ~3x slower |
| Native replay seed 1 | ~41.5 ms | ~40.8 ms | 大致持平 |

WASM size is still well under the 1.5 MB Brotli budget. The browser batch
speedup dropped from the Phase 0 baseline (~5.6x, 416 KB wasm) to ~2.1x with
the UI log streams and wider kit/reaction code and misses the plan's 3x gate;
the 3x gate needs an optimization pass before switching engines.

## Parity and known limits

- Registered kits include the Mondstadt (all 24 characters, including Hexerei
  support), Liyue, Inazuma, Sumeru, Fontaine, Natlan, Nod-Krai and Snezhnaya
  batches; `KNOWN_CHARS` in `axis-gcsl/src/attr.rs` lists accepted characters.
  All 255 weapons and 57 artifact sets are ported; `rust/fixtures/gear/` holds
  each of them at least once.
- Mondstadt kits are gated per character by `rust/fixtures/mondstadt-<name>.txt`
  (`bun test test/rust-prototype.test.ts` discovers every `mondstadt-*.txt`).
- Sumeru C0 fixtures (`rust/fixtures/sumeru-<key>.txt`) total 27: the base
  fixture for each of the 13 characters plus targeted differential fixtures
  (`cyno-stellar`, `cyno-dash`, `faruzan-aim`, `tighnari-aim`, `sethos-aim`,
  `wanderer-charge`, `wanderer-mobility`, `layla-team`, `candace-hold`,
  `dehya-recast`, `nahida-burning`, `dori-reaction`, `sethos-quicken`,
  `kaveh-bloom`) covering stellar bolts, aimed shots, mobility, typed shields,
  field recast, burning/quicken reactions, reaction cooldown refunds, Kaveh
  core rupture/A1 and Nilou Bountiful Cores. `bun run compare:sumeru` runs all
  27 (seed 1, replay logs). Details and remaining `shortcut:` notes are in
  `rust/axis-kits/src/sumeru/<key>.rs`.
- All 17 Inazuma characters have cons 0, single-character, seed 1 fixtures that
  match Go on panels, damage and hit timing, sample formulas, energy and
  cooldowns. The 14 fixtures predating the stellar adaptation retain the replay
  metadata exclusions documented above. These cover one fixed script per
  character; they do not establish full Go parity. Kirara, Thoma and Citlali
  still track their shields as statuses, so those do not absorb damage. Mizuki's snacks use timed automatic triggers rather than
  full collision and pickup mechanics.
- Reactions implemented: vaporize, melt, overload, superconduct,
  electro-charged, freeze/shatter, swirl (including absorbed elements),
  crystallize, bloom/hyperbloom/burgeon (including dendro cores and self-damage),
  burning, quicken/aggravate/spread, and lunar-charged, lunar-bloom and
  lunar-crystallize, Stellar Conduct and Stellar Swirl.
- Replay emits the UI log streams used by `parseSample`/formula:
  `action`, `damage`, `calc`, `snapshot`, `character`, `status`, `energy`,
  `cooldown`, `element` and `weapon`. `damage`/`calc`/`snapshot`/`status`
  modifiers include enemy `resist_mods`/`def_mods` and snapshot modifiers.
  Individual debug records can differ between the engines. The frozen teams
  check the resulting UI effect intervals, including hitlag extensions.
  The Xilonen regression also checks the target, element and value of each
  resistance modifier emitted during initialization at frame zero.
- New kit approximations (cons 0 only in differential tests): Sucrose A1/A4
  use public events/stats and only check enemy auras (no generic AbsorbCheck);
  Collei burst ICD is approximated with the public enemy ICD map, and A1/A4
  rely on events/tags because some reaction-specific Go events are absent.
  The fixture suite covers selected constellations and rotations. Player
  self-auras, gadget interactions and combined HP-drain effects still need
  broader coverage.
- Chevreuse's skill callbacks are verified against enemy hits; gadget-only
  hits have not yet been exercised in a differential fixture. The Go engine
  currently invokes attack callbacks from enemy damage handling only.
- Target metadata distinguishes omitted resistances, explicit zeroes and
  per-element values, including overrides on `type=` presets. Energy and hurt
  settings are exercised by the stress teams. Some characters' plunges,
  movement and aimed actions have limited coverage.
  Batch runs seeds sequentially (no worker pool
  or sharding); the WASM artifact is loaded through the raw ABI in `axis-wasm`
  and has no JS loader/worker replacement in `ui/` yet.
- Snezhnaya kits are gated per character by `rust/fixtures/snez-<name>.txt`
  and `rust/fixtures/stellar-core.txt`; their fixtures cover C0 only.

## Next steps (plan phases 2-4)

1. Port remaining core mechanics (constructs, remaining gadgets) and close
   the remaining UI log gaps where the timeline needs them.
2. Optimize the Rust batch/replay hot path so the browser batch gate returns to
   >= 3x Go.
3. Generate all data tables in `axis-data` from the existing generated sources
   and port kits in batches, each with `compare:rust` coverage, routing teams
   fully covered by Rust while falling back to Go.
4. Once coverage is complete, build the Rust WASM loader in `lib/` and switch
   `scripts/build-engine.ts` / `build-wasm.ts`; remove Go WASM sharding.
