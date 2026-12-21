# Axis Rust prototype (regional batches)

This directory contains the Rust prototype from `rust-migration-plan.md`: the
core engine, gcsl subset, data tables, UI replay logs and character kits.
Phase 0 ported the Raiden National team (`raidenshogun`, `xingqiu`, `bennett`,
`xiangling` with their weapons and `emblemofseveredfate` / `noblesseoblige`);
phase 1 adds the traditional reaction core, the UI log streams and four
element-trigger characters (`kaeya`, `sucrose`, `ningguang`, `collei`). The
regional batches add the remaining regions with the core mechanics they need:
Mondstadt (21 characters, with stamina, shields, weapon infusion, constructs,
gadgets, aim/dash/jump/walk/plunge actions, target selection and reaction
events), Nod-Krai (9 characters, lunar reactions) and Natlan (10 characters,
Nightsoul). The static catalog covers every character, weapon and artifact set,
and kits exist for 48 characters. Each kit is gated against Go with its own
fixture. The Go engine remains the default production engine and the
differential oracle; nothing in `lib/`, `ui/` or `server.ts` was switched.

## Workspace

| Crate | Role |
|---|---|
| `axis-gcsl` | Config lexer/parser and the synchronous gcsl interpreter (host trait) |
| `axis-data` | `build.rs` static tables from `data/catalog.json` (dumped from Go by `engine/tools/rustcatalog`), kit multipliers (`gen_talents.py`), name aliases |
| `axis-core` | Frame loop, tasks/events/modifiers, damage, reactions, hitlag/ICD, energy, stats, stamina, shields, infusion, constructs and gadgets, target selection, UI log streams and trace output |
| `axis-kits` | Character kits, weapons and artifact sets, plus shared `run_mode` API |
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
bun run bench:rust     # native/WASM size and speed vs Go (writes .engine/rust-bench.json)
bun test test/rust-prototype.test.ts
(cd rust && cargo test -p axis-data -p axis-gcsl -p axis-core -p axis-kits)
```

`compare:rust` compares `version`, `panel`, replay traces and damage logs for
seeds `1,2,3,42,160`, the UI replay pipeline (`parseSample` actions/hits, hit
formula deltas, energy and cooldown log streams), and the 160-iteration batch
summary. Add `--seeds`, `--input` or `--rust-bin` to override. Per-character
fixtures live in `rust/fixtures/` (`reactions-<name>.txt` for the phase 1
kits, `mond-<name>.txt` for the Mondstadt batch) and run with:

```sh
bun scripts/compare-rust.ts --input rust/fixtures/mond-<name>.txt --seeds 1 --skip-batch
```

`--skip-batch` avoids Go's single-iteration `sd: Infinity` edge case in the
`options iteration=1` fixtures; the batch gate is covered by
`docs/engine/inputs/01.txt`. `test/rust-prototype.test.ts` runs every fixture.

## Data and fixtures

The checked-in tables are generated from the Go engine and should be
regenerated whenever their Go sources change:

```sh
python3 rust/axis-data/gen_catalog.py    # = go run ./tools/rustcatalog in engine/: characters, weapons, curves, sets, aliases
python3 rust/axis-data/gen_talents.py    # kit multiplier tables listed in SOURCES -> data/talents.json
python3 rust/axis-data/gen_kitdata.py    # ICD tags/groups/sequences + per-character animation start delays -> axis-core
```

`gen_kitdata.py` only tables constant overrides; animation delays that depend
on runtime state (Nightsoul, stance) stay hand-coded in
`Sim::animation_start_delay`.

To add a character: add its Go kit source to `SOURCES` in `gen_talents.py`,
write the kit in `axis-kits`, register it in `kit_meta` / `kit_factory` in
`axis-kits/src/lib.rs`, and add a `rust/fixtures/<batch>-<name>.txt` fixture
plus its entry in `test/rust-prototype.test.ts`. Fixtures must be valid Go
inputs: `options iteration=1 duration=15 swap_delay=12;`, one target,
`lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];` with explicit stats,
stat-stick weapons and no artifact-set passives other than
`emblemofseveredfate` / `noblesseoblige`, and only ported characters as
teammates.

## Parity and measurements

Measured on the local M1 Pro with Node 24 (Bun 1.4.5), `bun run compare:rust`
and `bun run bench:rust` after the Mondstadt batch (29 kits):

- Team 01 reaches exact agreement across seeds 1,2,3,42,160: 265 hits per replay,
  matching frames, abilities, crits, reactions and damage; UI sample, hit
  formula, energy/cooldown logs and batch statistics agree (max numeric
  difference observed 2.3e-10). Batch (160 iterations) mean DPS 34004.079333,
  sd 1418.888306.
- Reaction fixtures (seed 1, `--skip-batch`): `kaeya` 50 hits / total
  176122.280698, `sucrose` 52 / 186144.101920, `ningguang` 51 / 188509.646030,
  `collei` 53 / 188301.316862 (all sample/formula/energy OK, max diff <= 2.9e-11).
- Mondstadt fixtures (seed 1, `--skip-batch`, hits / total damage), all
  sample/formula/energy OK with max numeric difference <= 1.5e-11:

| fixture | hits / total | fixture | hits / total |
|---|---:|---|---:|
| `albedo` | 39 / 115070.281619 | `lohen` | 27 / 78170.897024 |
| `amber` | 41 / 60555.336165 | `mika` | 22 / 36638.871032 |
| `barbara` | 31 / 33091.696536 | `mona` | 21 / 70430.986559 |
| `dahlia` | 17 / 40644.466680 | `noelle` | 15 / 61577.090586 |
| `diluc` | 18 / 81112.923980 | `prune` | 21 / 51544.798799 |
| `diona` | 23 / 28790.079187 | `razor` | 21 / 67196.259926 |
| `durin` | 35 / 127087.354516 | `rosaria` | 21 / 77418.277832 |
| `eula` | 22 / 134277.903188 | `varka` | 32 / 157433.215428 |
| `fischl` | 39 / 115892.219373 | `venti` | 90 / 118348.374500 |
| `jean` | 20 / 58696.154541 | `klee` | 22 / 70428.055511 |
| `lisa` | 49 / 113287.964184 | | |

| Metric | Go Axis | Rust prototype | Ratio |
|---|---:|---:|---:|
| WASM raw | 63,353,523 B | 914,547 B | ~69x smaller |
| WASM Brotli 6 | 7,253,058 B | 307,176 B | ~24x smaller |
| WASM Brotli 11 | 6,019,513 B | 275,346 B | ~22x smaller |
| WASM batch 160 (Node, incl. JSON.parse) | ~1409 ms | ~618 ms | ~2.3x faster |
| WASM replay seed 1 (Node, incl. JSON.parse) | ~206 ms | ~46 ms | ~4.5x faster |
| Native batch 160 (Go 2 workers, Rust 1 thread) | ~170 ms | ~560 ms | ~3.3x slower |
| Native replay seed 1 | ~57 ms | ~46 ms | Rust 略快 |

WASM size is still well under the 1.5 MB Brotli budget (the Mondstadt batch
grew the Brotli 11 artifact from 176 KB to 269 KB). The browser batch speedup
dropped from the Phase 0 baseline (~5.6x, 416 KB wasm) to ~2.3x with the UI log
streams and wider kit/reaction code and misses the plan's 3x gate; the 3x gate
needs an optimization pass before switching engines.

## Parity and known limits

- Registered kits: 48 characters, all listed in `kit_meta` /
  `kit_factory` in `axis-kits/src/lib.rs`. Phase 0-1: `raidenshogun`,
  `xingqiu`, `bennett`, `xiangling`, `kaeya`, `sucrose`, `ningguang`,
  `collei`. Mondstadt: `albedo`, `amber`, `barbara`, `dahlia`, `diluc`,
  `diona`, `durin`, `eula`, `fischl`, `jean`, `klee`, `lisa`, `lohen`, `mika`,
  `mona`, `noelle`, `prune`, `razor`, `rosaria`, `varka`, `venti`. Nod-Krai:
  `aino`, `columbina`, `flins`, `illuga`, `ineffa`, `jahoda`, `lauma`,
  `linnea`, `zibai`. Natlan: `chasca`, `citlali`, `iansan`, `ifa`, `kinich`,
  `mavuika`, `mualani`, `ororon`, `varesa`, `xilonen`. Teams containing any
  other character fail with `invalid character: <key>`.
- Weapons and artifact sets: the catalog covers every weapon (254) and set
  (57), all of which equip with their stats, but passives exist only for the
  weapons and sets needed by the gated teams (`engulfinglightning`,
  `sacrificialsword`, `sacrificialfragments`, `skywardblade`, `thecatch`,
  `favoniussword`, `athousandblazingsuns`;
  `emblemofseveredfate`, `noblesseoblige`, `obsidiancodex`,
  `scrolloftheheroofcindercity`); the Mondstadt fixtures use passive-less
  stat sticks.
- Hexerei modes are rejected at build time (`hexerei mode is not supported`;
  pass `+params=[hexerei=0]` for the six kits whose Go default is on:
  `durin`, `fischl`, `mona`, `prune`, `razor`, `sucrose`), as are lunar/stellar
  reactions and Moonsign.
- Gadgets have no elemental aura, so reactions triggered by hitting a gadget
  (Baron Bunny's cryo aura) are not modelled; the player has no aura (Barbara's
  "wet" self-infusion, Jean burst self-swirl) and shields never take damage.
- Reactions implemented: vaporize, melt, overload, superconduct,
  electro-charged, freeze/shatter, swirl (including absorbed elements),
  crystallize, bloom/hyperbloom/burgeon (including dendro cores and self-damage),
  burning, quicken/aggravate/spread, and the Nod-Krai lunar reactions
  (Lunar-Charged, Lunar-Bloom, Lunar-Crystallize, Moondrift Harmony).
- Replay emits the UI log streams used by `parseSample`/formula:
  `action`, `damage`, `calc`, `snapshot`, `character`, `status`, `energy`,
  `cooldown`, `element` and `weapon`. `damage`/`calc`/`snapshot`/`status`
  modifiers include enemy `resist_mods`/`def_mods` and snapshot modifiers.
  This is not a line-for-line copy of every Go glog: `hitlag`, `icd`, `debug`,
  `player`, `artifact`, `sim`, `pre_damage_mods`, `heal`, `hurt`, `construct`
  logs are not emitted, and `character`/`status` counts differ (e.g. 12 vs 222
  `character` logs on team 01; some status extensions differ).
- Cons > 0 and passives: the fixtures cover cons 0 at ascension 4 only.
  Cons > 0 paths are ported but verified only with scratch runs, and a few are
  approximated: Durin C1 (mutating another character's pending attack) is not
  implemented, Prune C4 takes a fresh snapshot for the ricochet, Noelle C4
  explodes only on natural shield expiry, Varka's `.skill.charge` / `.skill.cd`
  script conditions do not route to his special skill, and Jean C6 is a stub
  in Go too. Fischl A1 is unimplemented in Go.
- Random substats, energy/hurt settings and target `type=` are unsupported;
  `start_energy` defaults to full. Batch runs seeds sequentially (no worker
  pool or sharding); the WASM artifact is loaded through the raw ABI in
  `axis-wasm` and has no JS loader/worker replacement in `ui/` yet.

## Next steps (plan phases 2-4)

1. Port weapon and artifact-set passives (the data layer already carries the
   full catalog), gadget auras and lunar/stellar reactions, and close the
   remaining UI log gaps where the timeline needs them.
2. Optimize the Rust batch/replay hot path so the browser batch gate returns to
   >= 3x Go.
3. Continue porting kits region by region with the Mondstadt recipe (generated
   tables, one fixture per character, `compare:rust` coverage), routing teams
   fully covered by Rust while falling back to Go.
4. Once coverage is complete, build the Rust WASM loader in `lib/` and switch
   `scripts/build-engine.ts` / `build-wasm.ts`; remove Go WASM sharding.
