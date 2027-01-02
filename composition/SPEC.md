# Adaptive Research Composition — composer specification (prototype)

Status: deterministic prototype runtime (`sw-core` 0.1.0 + `composition-runtime-ts` 0.1.0). Not a Skill-Workshop release and not a Research OS migration.

## Inputs

- `capability_registry.json`: 16 capability contracts mapped from the 21 legacy skills and 4 candidate skills, authority ranks, side-effect order, defaults, optional harness adapters.
- Request: `request_id`, `goal`, `bottleneck {id, title, tags}` (tags are the required coverage slots), `open_loops[]`, `capability_judgments{}` (overrides), `available_tools[]`, `permissions {allowed_side_effects[], allowed_authority}`, `budget {tokens, minutes}`, `roles {designer, skeptical, auditor}`, `feedback_state`, `feedback_deltas[]`.

Every judgment axis (`S`, `U`, `F`, `I`) is a 0–1 ordinal judgment, never a probability. Missing or unmeasured values stay `null`; they are never replaced with 0 and never summed into a composite score.

## Pipeline (fixed order)

1. **Feedback transition** — apply `feedback_deltas` to the prior state (or defaults) to get this round's weights and rules.
2. **M37 role check** — the three roles must be present, individually written and not merged. Incomplete roles cap every otherwise-executable candidate at `REVIEW`.
3. **Pruning-first loop triage** — existing open loops are reduced before any new composition:
   1. `P0 = BLOCK` → `DROP` (`p0_block`).
   2. `blocked_on` set → `HOLD` (`blocked_on:<x>`).
   3. no tag shared with the bottleneck → `ARCHIVE` if measured `I < 0.5`, `HOLD` if `I ≥ 0.5` or `I` is null.
   4. `age_days ≥ stale_after_days` (default 14) → `ARCHIVE` if measured `I < 0.5`, `HOLD` if `I ≥ 0.5` or `I` is null.
   5. duplicates (by `dedupe_key` or normalized title): a duplicate with an unmeasured axis is `HOLD`; dominated duplicates are `DROP`; incomparable survivors keep the lowest minimax regret, then higher `I`, then smaller id — the rest are `DROP`.
   6. remaining eligible loops go through LIRA/JEV + M8 below; `EXECUTE → KEEP`, `REVIEW/HOLD → HOLD`, `DROP → DROP`.
4. **Capability gates (non-compensatory)** — every capability is checked against the request before any scoring:
   - `requires_tools ⊆ available_tools` → else `missing_tool:<t>`;
   - every `side_effects` entry is in `allowed_side_effects` → else `side_effect_not_allowed:<e>`;
   - `authority_ceiling ≤ allowed_authority` → else `authority_exceeds_permission:<a>`;
   - dependency closure (`requires_capabilities`, prerequisites first) must exist and be acyclic → `missing_prerequisite` / `cycle_detected`; a blocked prerequisite fails the dependent as `prerequisite_blocked:<id>:<why>`.
5. **Per-tag LIRA/JEV + M8 selection** — for each required tag (request order), the pool is every gate-passing capability carrying that tag. Within the pool:
   1. axes = registry prior overridden by `capability_judgments[id].axes` (a key present with `null` overrides to `null`); `p0` similarly.
   2. `P0 = BLOCK → DROP`; `p0 = CHECK → REVIEW` (capped, excluded from dominance).
   3. Pareto non-dominance among `PASS` candidates with complete axes. A dominates B when all four axes are measured on both, `A ≥ B` on all, and `A > B` on at least one. A `null` axis blocks dominance and keeps both non-dominated.
   4. Minimax regret on the non-dominated complete-axis members: `m_j = max_j` over non-dominated complete-axis candidates; `R = max_j (m_j − x_j)`; `R_eff = R / weight`. Unmeasured candidate → `R = null`.
   5. Verdict (first matching row):

      | condition | verdict |
      | --- | --- |
      | `P0 = BLOCK` | DROP (`p0_block`) |
      | `P0 = CHECK` | REVIEW (`p0_check`) |
      | dominated | DROP (`pareto_dominated_by:<id>`) |
      | any axis null | REVIEW (`axis_unmeasured`) |
      | `R_eff ≥ regret_med` | HOLD (`regret_high`) |
      | `R_eff ≥ regret_low` | REVIEW (`regret_medium`) |
      | M37 roles incomplete | REVIEW (`m37_roles_incomplete`) |
      | VOI crossing | REVIEW (`voi_crossing`) |
      | otherwise | EXECUTE (`low_regret_execute`) |

   6. **VOI**: when `I ≥ 0.7`, `uncertainty {axis, lo, hi}` is declared and the verdict differs at `lo` and `hi`, one question is emitted and the candidate is not executed this round (`EXECUTE → REVIEW`).
   7. winner = best `EXECUTE` by `(R_eff asc, I desc, id asc)`.
6. **Minimal composition** — union of per-tag winners plus each winner's prerequisite closure. Then:
   - **redundancy**: selected capabilities sharing a `redundancy_key` cannot coexist; the better-ranked one stays, the other is rejected as `redundant_with:<id>`;
   - **budget and size pruning** while `count > max_composition_size` or `token/minutes > budget × budget_scale`: remove the worst-ranked removable leaf (a capability that is a prerequisite of another selected capability is not removable). Each removal is recorded as `budget_pruned` or `composition_limit_pruned`;
   - result: `COMPOSED` when every required tag is still covered (1–3 capabilities, no padding and no stacking), else `HOLD` with `uncovered_tags` and reason `awaiting_review` (some pool produced only REVIEW), `no_admissible_capability` (empty pool), `composition_limit_pruned`, `budget_pruned`, or `uncovered_tags`.
   - when no tag has an `EXECUTE` winner the plan is `HOLD`, `selected` is empty, and `pending_review` lists each REVIEW candidate with its reason and question. After budget or size pruning, `selected` shows the affordable subset actually kept and `pruned` lists what was dropped.
7. **Hooks** — `sw-core` lists recommended adapters for the selected capabilities; the TypeScript runtime binds each to an existing file path from `request.hook_paths`, `--hook name=path`, or `SW_HOOK_<NAME>`; otherwise the hook stays `unbound`. Adapters are optional; composition never requires a harness.

## Loop feedback state transition

| outcome | transition |
| --- | --- |
| `success` (capability) | `weight = min(1.0, weight + 0.05)` |
| `failure` | `weight = max(0.30, weight − 0.15)` |
| `rework` | `weight = max(0.30, weight − 0.10)` |
| `over_composition` | `max_composition_size = max(1, size − 1)` |
| `budget_overrun` | `budget_scale = max(0.5, scale − 0.1)` |
| `audit_miss` | `regret_low − 0.05` (floor 0.05), `regret_med − 0.05` (floor `regret_low + 0.05`) |

`round` increments once per non-empty batch; the applied deltas and diffs are recorded; history keeps the last 50 rounds. A weight of 1.0 removes the entry. Weights only inflate effective regret (`R_eff = R / weight`); they never change axes, dominance or hard gates.

## Determinism and receipts

- All numeric outputs are rounded to 4 decimals; JSON object field order is fixed; identical input yields identical bytes.
- The plan records engine version, registry id, round, weights used, thresholds, the full loop triage, per-tag candidate evaluations (verdicts, regrets, dominance, questions), rejected reasons, pruned capabilities, effective budget, M37 state and recommended hooks.
- Input errors return `{"ok":false,"error":{"code","message"}}` and exit code 2 (`invalid_request`, `invalid_registry`, `registry_cycle`, `invalid_json`).
- Complexity is bounded by the registry, not by unbounded input: pools hold at most n capabilities (n = 16 here), so pairwise dominance is O(n²) per tag pool, selection is O(n·tags·n) and duplicate checking is quadratic only inside one duplicate group; selected sets never exceed 3.

## Boundaries

- The registry priors and request judgments are declared judgments. A synthetic fixture passing is not evidence of model-level research performance.
- The composer plans; it does not execute tools, verify evidence or grant scientific authority. Legacy names remain aliases only; no legacy-to-capability equivalence test was run here.
- No network, persistence, wall-clock time, randomness or environment inspection in `sw-core`. File existence is checked only by the TypeScript hook binder.
