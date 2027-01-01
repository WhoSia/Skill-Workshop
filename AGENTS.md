# AGENTS.md — Skill-Workshop thin router

Public repo. Read this first, then only the file your task needs. `README.md` owns the current state.

## Where things are
- Overview, rolling `latest` release bundle (ZIP/tar.gz/manifest/SHA256SUMS): `README.md`; agent download notes: `docs/DOWNLOAD_FOR_AGENTS.md`.
- Candidate skills (13): `candidates/<name>/SKILL.md`. Portable workshop skill: `prototypes/portable/workshop/SKILL.md`.
- Adaptive Research Composition prototype: `composition/README.md`, `composition/SPEC.md`, `composition/capability_registry.json`,
  `composition/engine-rs/` (Rust `sw-core`, std only), `composition/runtime-ts/` (TypeScript strict runtime), `composition/schema/`.
- Experiments: `experiments/bounded-control/*.mjs` (+ `*.test.mjs`; see its `README.md`). Evaluation: `evaluation/`.
- Packaging: `packaging/build_candidate.py`, `build_release_bundle.py`, `candidate-manifest.json`, `packaging/README.md`.
- Design notes: `docs/adaptive-control-study-02.md`, `docs/candidate-evaluation.md`, `docs/capability-substitution.md`.

## Verify (local)
```sh
cd composition/engine-rs && cargo test && cargo build --release
cd composition/runtime-ts && npm install && npm run typecheck && SW_CORE_BIN=../engine-rs/target/release/sw-core npm test
node --test experiments/bounded-control/*.test.mjs
python3 -m unittest discover -s packaging -p 'test_build_*.py'
```

## Rules (do not break)
- Status is prototype: no release, no Research OS migration, no live model evaluation has been approved; synthetic functional checks only.
- `composition/engine-rs` is Rust std-only (no crates); `composition/runtime-ts` is TypeScript strict (Node >= 22.6, devDependencies only: typescript, @types/node).
- `latest` is a rolling tag: compare `manifest.json`'s commit and the archive SHA-256s before use; a builder never overwrites an existing archive (deterministic ZIP, verified Git blob pins).
- Evidence integrity: keep provenance, uncertainty, counterexamples and negative results; a deterministic check is not a live model outcome or a host-conformance certificate.
- Prefer native reasoning when it is sufficient; an adaptive controller is a research candidate, not a mandatory runtime.
- Never claim a bundle is an installed plugin, a released replacement for 2.4.4, or a published performance result without measured evidence.
- Git: author = committer `WhoSia <71053804+WhoSia@users.noreply.github.com>`, no AI trailers, `main` direct, no force-push, small atomic commits.
- Do not commit `target/`, `node_modules`, `*.db`, `__pycache__/` (gitignored). Public repo: no personal paths, names or secrets.

## Anti-Drift & Lean Context (H33)
- Pin at start (immutable across compactions): write 3–5 lines once — `GOAL` (exact user outcome), `KEEP/BAN` (hard constraints & exact IDs/terms), `VERIFY` (done criteria) — never paraphrase from summary memory; re-read the pinned block after any compaction/long gap.
- Log short, pointer-first: ≤1 line per step (`fact + ID/path/commit/hash + delta`); no prose recaps, pasted outputs, or stacked history (details live in Git/Drive/receipt).
- Read lean, preserve essence: load JSON/TOC/targeted diffs before full files; never trim hard constraints, exact numbers, or user prohibitions to save tokens.
