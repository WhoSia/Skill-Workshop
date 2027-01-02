# Adaptive Research Composition — runtime prototype

Pruning-first composer for Skill-Workshop: 21 historical skills and 4 candidate skills are mapped to 16 capability contracts; a request (bottleneck, open loops, tools, permissions, budget) is reduced by LIRA/JEV + M8 rules to a minimal 1–3 capability composition with an M37 three-role check, a Loop Feedback state transition and optional external harness hooks.

Status: prototype (2026-12-26). Not a release, not a Research OS migration, no live model evaluation. The 2026-11-27 design proposal remains the architecture note; this directory is the first executable implementation of it.

## Layout

| Path | Role |
| --- | --- |
| `capability_registry.json` | 21 legacy skills and 4 candidate skills → 16 capability contracts, authority ceilings, costs, tools, dependency DAG, LIRA/JEV priors, optional adapters |
| `docs/LINEAGE.md` | Drive read-only lineage record and evidence limits |
| `SPEC.md` | Deterministic rules: triage, gates, Pareto, minimax regret, VOI, pruning, feedback transition |
| `schema/` | JSON Schemas for registry, request, plan, feedback state |
| `engine-rs/` | `sw-core` (Rust, std only, no crates): pure deterministic composer core + CLI |
| `runtime-ts/` | TypeScript strict runtime: registry validation, `sw-core` bridge, hook binding, CLI |

## Build and test

```bash
# 1) Rust core (std only; on a normal host `cargo build --release` is enough)
cd composition/engine-rs
cargo test
cargo build --release

# 2) TypeScript runtime (Node >= 22.6 with type stripping, TypeScript 5.9 for typecheck)
cd ../runtime-ts
npm install            # devDependencies only: typescript, @types/node
npm run typecheck      # tsc --noEmit, strict
SW_CORE_BIN=../engine-rs/target/release/sw-core npm test
```

`npm test` runs `node --experimental-strip-types --test tests/*.test.ts`. `sw-core` is found through `SW_CORE_BIN` or the candidate paths under `engine-rs/target/`.

## CLI

```bash
node --experimental-strip-types composition/runtime-ts/src/cli.ts compose \
  --request composition/runtime-ts/fixtures/scenario_paper.json \
  --hook paper_gate=/path/to/paper_gate.py

node --experimental-strip-types composition/runtime-ts/src/cli.ts legacy RAVEL
node --experimental-strip-types composition/runtime-ts/src/cli.ts validate-registry
```

The plan JSON contains `pruning` (loop triage), `composition` (status, selected capabilities with roles/regret/cost, rejected reasons, pruned capabilities, pending reviews, VOI questions, per-tag evaluations, M37 state, recommended hooks), `feedback` (applied deltas, diff, next state) and `receipt` (engine version, registry id, round, thresholds, weights).

## Optional harness hooks

`sw-core` recommends adapters by capability; the TypeScript runtime binds them and substitutes `{path}`:

| Adapter | Capability | Harness |
| --- | --- | --- |
| `code_rigor` | `artifact_build` | WhoSia/code-rigor gate CLI |
| `research_sql` | `context_custody` | research_sql index/FTS CLI |
| `table_ref` | `context_custody` | table_ref summary CLI |
| `paper_gate` | `research_communication` | paper_gate.py |
| `slop_gate` | `research_communication` | slop_gate.py |
| `jev_review` | `admission_adjudication` | JEV_REVIEW_STANDALONE.md |

An unbound hook is reported as `unbound` and never blocks composition.

## Evidence and limits

- `engine-rs`: 15 tests (4 JSON codec unit tests, 11 kernel/integration tests). `runtime-ts`: 39 tests (registry, 5 scenarios, 13 adversarial, feedback transitions, CLI). All fixtures are synthetic; these are functional checks of the rules, not model effectiveness results.
- Prior axes and request judgments are ordinal `0–1` estimates, not probabilities. `null` stays `null`; no composite score is computed.
- `capability_registry.json` records lineage and intended contracts; equivalence with legacy 2.4.4 consumer behavior was not tested and no Research OS consumer was migrated.
- `.github/workflows/composition-ci.yml` runs the Rust core, TypeScript runtime, Node script and packaging tests on every push to `main`; only after all jobs pass does it publish the rolling `latest` release bundle. See [docs/DOWNLOAD_FOR_AGENTS.md](../docs/DOWNLOAD_FOR_AGENTS.md).
