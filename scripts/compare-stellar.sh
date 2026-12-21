#!/usr/bin/env bash
# Compare the field-dependent paths while the two engines share the same
# explicit field-enabling hook. The hook substitutes for a Stellar character,
# whose kit is outside the set being migrated here.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/axis-stellar-diff.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
cp -R "$root/engine" "$tmp/engine"
rsync -a --exclude target "$root/rust/" "$tmp/rust/"
python3 - "$tmp" <<'PY'
from pathlib import Path
import sys
root = Path(sys.argv[1])
go = root / 'engine/internal/characters/wriothesley/stellar.go'
s = go.read_text()
old = 'func (c *char) stellarInit() {'
assert s.count(old) == 1
go.write_text(s.replace(old, old + '\n\tc.Core.Flags.Custom[reactable.StellarConductEnableKey] = 1'))
rust = root / 'rust/axis-kits/src/wriothesley.rs'
s = rust.read_text()
old = '    fn init(&mut self, s: &mut Sim, idx: usize) -> Result<(), String> {'
assert s.count(old) == 1
rust.write_text(s.replace(old, old + '\n        s.custom_flags.insert("stellar-conduct-enabled".into(), 1.0);'))
PY
(cd "$tmp/engine" && go build -o "$tmp/axis" ./cmd/axis)
CARGO_TARGET_DIR="$tmp/target" cargo build --manifest-path "$tmp/rust/Cargo.toml" -p axis-cli --offline
cp "$tmp/target/debug/axis-rust" "$tmp/axis-rust"
for cons in 0 1 2 3 4 5 6; do
  sed "s/wriothesley char lvl=90\/90 cons=0/wriothesley char lvl=90\/90 cons=$cons/" \
    "$root/rust/fixtures/wriothesley-stellar-c0.txt" > "$tmp/stellar-c$cons.txt"
  TEYVAT_ENGINE_DIR="$tmp" bun "$root/scripts/compare-rust.ts" \
    --input "$tmp/stellar-c$cons.txt" --seeds 1,160 --skip-batch
done
