# Axis Rust Engine

This directory contains the Genshin Axis combat simulation engine in Rust:
the frame loop, synchronous `gcsl` parser/interpreter, static data tables,
character/weapon/artifact kits, native CLI and browser WebAssembly module.
Rust is the sole production engine for both native CLI execution and browser
WASM Workers (the legacy Go reference engine under `engine/` has been retired).

## Rust corrections from the December 24 combat recordings

The following mechanics were updated against the December 24 in-game recordings
and intentionally diverge from the retired Go reference baseline. The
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

## Rust corrections from the December 26 combat recordings

- Fractured Halo grants its Lunar-Charged reaction bonus to all four party
  slots rather than only slots up to the weapon holder's index, taking the
  highest active refinement if multiple holders trigger the effect.
- Ineffa's elemental skill summons Birgitta at the initial skill hitmark
  (frame 26) rather than adding a second 42-frame summon delay on top of
  Birgitta's 42-frame initial discharge delay, and Birgitta discharges every
  117 frames (1.95 s) for ten discharges within its 20-second duration.
- Citlali's elemental skill deploys Dawnfrost Darkstar at frame 18 alongside
  her Nightsoul entry, before Obsidian Tzitzimitl lands at frame 20, so
  on-shield passives such as Starcaller's Watch apply to the initial skill hit.
- Nicole's A4 upgrade applies its +300 flat ATK to the triggering on-field
  elemental hit itself across all hit targets without double-counting when A1
  is already active, while her elemental skill deploys Shield of Blazing Light
  at frame 19 (after the frame-9 initial skill hit and frame-8 ATK buff).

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
| `axis-gcsl` | Config lexer/parser and the synchronous `gcsl` interpreter (host trait) |
| `axis-data` | `build.rs` static tables from `data/` (`gen_catalog.py`, `gen_monsters.py`) + checked-in talent multipliers and common plunge sets |
| `axis-core` | Frame loop, tasks/events/modifiers, damage, reactions, hitlag/ICD, energy, stats, UI log streams and trace output |
| `axis-kits` | All 136 catalog characters, 255 weapons and 57 artifact sets, plus the `api` module both front ends run: `run(Mode, config, seed)`, multi-threaded for batches, and `simulate` for one seed. `roster.rs` has one row per non-Traveler character: burst energy, attack hits, C3/C5 talents, and kit constructor |
| `axis-cli` | `axis-rust` binary: `version`, `panel`, `batch`, `sample`, `replay` |
| `axis-wasm` | Dependency-free WASM ABI (`axis_alloc`, `axis_free`, `axis_run`, result buffer accessors) |

Key design points: strong-typed events, all combat state owned by `Sim` (kits
read/write via character indices and `kit_vars`), tasks ordered deterministically
by `(frame, sequence)`, typed modifier structs, pure-Rust `fma_f64` rounding
parity across native and `wasm32-unknown-unknown`, and bit-exact deterministic
PRNG seeding per iteration.

### Where code goes

`axis-core` holds the rules every team shares and never names a character or
weapon. `axis-kits/tests/architecture.rs` fails when it does. `Sim` is defined in
`axis-core/src/sim/mod.rs`, and each sibling file adds one part of its behavior
(`actions`, `modifiers`, `cooldowns`, `shields`, `health`, ...).

A kit that needs more than the shared rules has these ways in:

| To do this | Use |
|---|---|
| React to something that happened | `sim.on(EV_..., key, hook)`. Events are declared once, in `events.rs` |
| Change an attack before its damage is calculated | `subscribe_apply_attack`, `subscribe_enemy_hit` or `subscribe_special_contrib` |
| Do more than add stats with a modifier (flat damage, trace details) | `set_mod_hooks` with `ModHooks` |
| Bend a rule for this character (cooldowns, readiness, swaps, burst panel) | A `CharacterKit` method. Its default is the shared rule |

`CharacterKit` methods are skipped while the same character's kit is executing an
action, because the kit is borrowed. State that must stay readable then belongs
on `Char`, as `on_snapshot` does.

To add a character, write the module, then add its row in `roster.rs` and its
start delay in `start_delay.rs`.

## Commands

```sh
bun run setup           # builds native CLI + Rust WASM (.engine/) and Vite frontend
bun run build:rust      # cargo release CLI -> .engine/axis-rust (+ WASM if target installed)
bun run build:wasm      # ensures wasm32-unknown-unknown target, builds CLI + .engine/axis-rust.wasm(.br)
bun run start:wasm      # builds Rust WASM + frontend and serves WASM-only mode
bun run validate:field  # checks Rust against recorded gameplay baselines
(cd rust && cargo test --locked --workspace)
```

### Verification & Auditing

Run from the repository root after `bun install --frozen-lockfile` and `bun run setup`:

```sh
bun test test/combat-regressions.test.ts test/wasm.test.ts test/wasm-loading.test.ts
AXIS_FULL_PARITY=1 bun test test/rust-prototype.test.ts -t 'Rust frozen team'
bun scripts/audit-rust-invariants.ts --stress 500 --seed 20261223 --jobs 2 --check-rust
bun scripts/fuzz-rust.ts --count 1000 --seed 20261222 --jobs 2 --check-rust
```

- `test/rust-prototype.test.ts` exercises all 22 frozen teams (`panel`,
  multi-seed `replay`, UI `effectWindows`, Native-vs-WASM `checkRust` parity,
  `parseSample` + `damageFormula` reconciliation, and 160-seed `batch`),
  constant-source batch fixtures, recorded gameplay rotations, the historical
  fuzz corpus (including explicit negative rejections), all 350+
  character/region/reaction fixtures, and all 64 gear fixtures covering every
  weapon and artifact set.
- `scripts/audit-rust-invariants.ts` verifies A0/C0, A6/C0 and A6/C6 ascension
  and constellation gating across all 136 catalog characters plus 500
  randomized stress teams (finite non-negative damage, HP/energy/stamina
  bounds, zero-HP action and C6 revival rules, plus WASM & formula checks when
  `--check-rust` is passed).
- `scripts/fuzz-rust.ts` generates randomized 4-character teams, equipment,
  multi-target / HP-drop / hurt settings and 55-step scripts, checking combat
  invariants, bit-level Native-vs-WASM parity, and (with `--check-rust`)
  hit-by-hit damage formulas across trials.
- For isolated Xianyun plunge checks, build the Rust test-only plunge oracle
  and run `test/plunge-parity.test.ts`:

```sh
cargo build --manifest-path rust/Cargo.toml -p axis-kits --example plunge_oracle
AXIS_PLUNGE_RUST_ORACLE="$PWD/rust/target/debug/examples/plunge_oracle" \
  bun test test/plunge-parity.test.ts
```

### Syncing Static Data Tables

`rust/axis-data/data/catalog.json` and `rust/axis-data/data/monsters.json` are
generated directly from `data/`:

```sh
python3 rust/axis-data/gen_catalog.py --check
python3 rust/axis-data/gen_monsters.py --check
```

`test/catalog-sync.test.ts` and `test/monsters-sync.test.ts` enforce that both
tables stay in sync with `data/`.

## Coverage and Known Limits

- **Roster & Gear**: All 136 character entries (including all 7 Traveler
  elements for Aether and Lumine, Mondstadt Hexerei support, Natlan Nightsoul,
  Nod-Krai Moonsign, and Snezhnaya Stellar kits), all 255 weapons, all 57
  artifact sets, and 468 monster definitions are registered.
- **Reactions**: Vaporize, Melt, Overload, Superconduct, Electro-Charged,
  Freeze/Shatter, Swirl (including elemental absorption), Crystallize,
  Bloom/Hyperbloom/Burgeon (including Dendro Cores, Nilou Bountiful Cores, and
  Kaveh rupture), Burning, Quicken/Aggravate/Spread, Lunar-Charged,
  Lunar-Bloom, Lunar-Crystallize, Stellar Conduct and Stellar Swirl.
- **UI Log Streams**: `replay` emits `action`, `damage`, `calc`, `snapshot`,
  `character`, `status`, `energy`, `cooldown`, `element`, `heal`, `hurt` and
  `weapon` events consumed by `parseSample`, `effectWindows`, `energyReport`
  and `damageFormula`.
- **Known Approximations**:
  - Kirara and Thoma track their shields as statuses rather than
    damage-absorbing shield instances.
  - Mizuki's snacks use timed automatic triggers rather than spatial pickup.
  - Sucrose A1/A4 check enemy auras via public events/stats; Collei burst ICD
    uses the public enemy ICD table.
  - Target presets support `type=`, per-element resistance overrides, HP
    threshold particle drops, and periodic energy/hurt events, without
    monster AI movement or spatial knockback.
