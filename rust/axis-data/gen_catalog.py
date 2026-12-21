#!/usr/bin/env python3
"""Update data/catalog.json from the Go pkg/catalog tables.

Run from the repo root: python3 rust/axis-data/gen_catalog.py

The tables are dumped by engine/tools/rustcatalog, so the values come straight
from the Go types: every character, weapon, growth curve, artifact set and
name alias. New Go kits need no entry here; build.rs turns the JSON into the
axis-data statics.
"""
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENGINE = ROOT / "engine"
OUT = Path(__file__).resolve().parent / "data" / "catalog.json"

if __name__ == "__main__":
    env = {**os.environ, "GOFLAGS": ""}
    subprocess.run(["go", "run", "./tools/rustcatalog", os.path.relpath(OUT, ENGINE)], cwd=ENGINE, env=env, check=True)
