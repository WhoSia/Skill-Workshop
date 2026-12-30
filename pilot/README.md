# pilot/ — AI agent language sidecars (2026-12-30)

Experimental, additive sidecars only. Nothing here changes `packaging/`, `candidates/`,
`composition/` or `experiments/`. No push was made; this branch is local until reviewed.

| Directory | Language | What it is | Status |
| --- | --- | --- | --- |
| `moonbit/` | MoonBit 1.0 RC | minimal wasm validator package for `candidate-manifest.json` + tests | **VERIFIED RUN** |

## `moonbit/` — MoonBit

- Toolchain: `moon 0.1.20261218`, `moonc v1.0.0-rc3+59b6157b9` (isolated install).
- `moon check --deny-warn`: clean; `moon test`: **7 passed, 0 failed** on wasm-gc;
  `moon build --target wasm-gc` and `moon fmt --check` succeed.
- See `moonbit/README.md` for the rules covered and their limits.

## Regression check

`python3 -m unittest discover -s packaging -p 'test_*.py'` — 15 tests, OK (unchanged
by this additive directory). JavaScript experiment tests were not run (no Node runtime
in the pilot sandbox).
