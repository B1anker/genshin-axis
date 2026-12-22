# Axis Rust prototype (Phases 0-1)

This directory contains the Rust prototype from `rust-migration-plan.md`: the
core engine, gcsl subset, data tables, UI replay logs and a small set of kits.
Phase 0 ported the Raiden National team (`raidenshogun`, `xingqiu`, `bennett`,
`xiangling` with their weapons and `emblemofseveredfate` / `noblesseoblige`);
phase 1 adds the traditional reaction core, the UI log streams and four
element-trigger characters (`kaeya`, `sucrose`, `ningguang`, `collei`) for
end-to-end differential coverage against Go. The Go engine remains the default
production engine and the differential oracle; nothing in `lib/`, `ui/` or
`server.ts` was switched.

The current Fontaine roster from the Go catalog is registered with C0-C6
fixtures: Charlotte, Chevreuse, Clorinde, Emilie, Escoffier, Freminet, Furina,
Lynette, Lyney, Navia, Neuvillette, Sigewinne and Wriothesley. Arlecchino and
Gaming and both Hydro Traveler variants are also covered. Fixtures exercise reactions, healing, elemental
absorption, multiple targets and boosted plunges where the Go kit supports them.
Xianyun's kit is integrated from the Liyue migration; the Fontaine fixtures
verify her burst and teammate plunge paths. These fixtures do not establish
parity for every possible team or rotation. Chiori and Sethos do not have Rust kits yet.

Stellar Conduct and Stellar Swirl use the shared reaction engine. The
`wriothesley-mitya-c*.txt` fixtures exercise Wriothesley with Mitya enabling a
real Polestar Field and compare the resulting attacks against Go.

The 16-iteration `charlotte-team-c6-batch.txt` and
`freminet-freeze-c6-batch.txt` fixtures currently fail the strict batch gate:
for constant superconduct/shatter DPS, Go reports an SD of roughly 1e-6 while
Rust reports zero despite identical displayed minima and maxima. The cause is
not yet confirmed; these batch fixtures are retained for investigation.

## Workspace

| Crate | Role |
|---|---|
| `axis-gcsl` | Config lexer/parser and the synchronous gcsl interpreter (host trait) |
| `axis-data` | `build.rs` static tables from `pkg/catalog` + kit multipliers (`gen_talents.py`) |
| `axis-core` | Frame loop, tasks/events/modifiers, damage, reactions, hitlag/ICD, energy, stats, UI log streams and trace output |
| `axis-kits` | Prototype characters, weapons and artifact sets, plus shared `run_mode` API |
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
bun run compare:rust   # differential gate vs Go .engine/axis on team 01
bun run compare:sumeru # all rust/fixtures/sumeru-*.txt fixtures (seed 1, replay logs)
bun run bench:rust     # native/WASM size and speed vs Go (writes .engine/rust-bench.json)
bun test test/rust-prototype.test.ts
(cd rust && cargo test -p axis-data -p axis-gcsl -p axis-core -p axis-kits)
```

`compare:rust` compares `version`, `panel`, replay traces and damage logs for
seeds `1,2,3,42,160`, the UI replay pipeline (`parseSample` actions/hits, hit
formula deltas, energy and cooldown log streams), and the 160-iteration batch
summary. Add `--seeds` or `--input` to override; the reaction fixtures use:

```sh
bun scripts/compare-rust.ts --input rust/fixtures/reactions-<name>.txt --seeds 1 --skip-batch
```

`--skip-batch` avoids Go's single-iteration `sd: Infinity` edge case in the
`options iteration=1` reaction fixtures; the batch gate is covered by
`docs/engine/inputs/01.txt`.

To replay many fixtures at once, `compare-rust-bulk.ts` runs both engines in
parallel and prints the first difference per fixture. It skips the panel,
formula and batch checks, so it does not replace `compare:rust`:

```sh
bun scripts/compare-rust-bulk.ts --seeds 1,2 rust/fixtures rust/fixtures/inazuma
```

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
  Weapons and sets are limited to those listed in the Rust parser and catalog.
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
  This is not a line-for-line copy of every Go glog: `hitlag`, `icd`, `debug`,
  `player`, `artifact`, `sim`, `pre_damage_mods`, `heal`, `hurt`, `construct`
  logs are not emitted, and `character`/`status` counts differ (e.g. 12 vs 222
  `character` logs on team 01; some status extensions differ).
- New kit approximations (cons 0 only in differential tests): Sucrose A1/A4
  use public events/stats and only check enemy auras (no generic AbsorbCheck);
  Collei burst ICD is approximated with the public enemy ICD map, and A1/A4
  rely on events/tags because some reaction-specific Go events are absent.
  Player self-auras/self-swirl (Jean, Barbara), non-DendroCore gadget
  reactables (Amber's Baron Bunny), and `OnPlayerHPDrain`/`OnPlayerHit` hooks
  (Barbara C6, Diluc C2, Noelle A1, Dahlia C6 revive) are not modeled in
  `axis-core`. Cons > 0 paths for the prototype teams are mostly written
  but only cons 0 is covered.
- Chevreuse's skill callbacks are verified against enemy hits; gadget-only
  hits have not yet been exercised in a differential fixture. The Go engine
  currently invokes attack callbacks from enemy damage handling only.
- Some characters' plunges, movement and
  aimed actions, random substats, energy/hurt settings and
  target `type=` are unsupported. Batch runs seeds sequentially (no worker pool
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
