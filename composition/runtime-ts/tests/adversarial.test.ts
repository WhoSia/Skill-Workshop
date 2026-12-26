import test from "node:test";
import assert from "node:assert/strict";
import { EngineError, compose } from "../src/engine.ts";
import { validateRegistry } from "../src/registry.ts";
import { fixture, rejectedReason, registry, selectedIds } from "./helpers.ts";
import type { ComposeRequest, Plan, Registry } from "../src/types.ts";

const reg = registry();

function run(name: string, registryOverride: Registry = reg, mutate?: (request: ComposeRequest) => void): Plan {
  const request = fixture<ComposeRequest>(name);
  if (mutate !== undefined) mutate(request);
  return compose(registryOverride, request);
}

test("adversarial: a dependency cycle is rejected instead of looping forever", () => {
  const cyclic = fixture<Registry>("registry_cycle");
  assert.equal(validateRegistry(cyclic).ok, false);
  assert.throws(
    () => compose(cyclic, fixture<ComposeRequest>("scenario_formula")),
    (error: unknown) => error instanceof EngineError && error.code === "registry_cycle" && error.message.includes("dependency cycle detected"),
  );
});

test("adversarial: missing tool rejects a high-scoring capability (no compensating score)", () => {
  const plan = run("adversarial_missing_tool", reg, (request) => {
    request.capability_judgments = { formal_analysis: { axes: { S: 1, U: 1, F: 1, I: 1 } } };
  });
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "no_admissible_capability");
  assert.deepEqual(selectedIds(plan), []);
  assert.equal(rejectedReason(plan, "formal_analysis"), "missing_tool:python3");
});

test("adversarial: authority beyond the permission ceiling is rejected", () => {
  const plan = run("adversarial_authority");
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "no_admissible_capability");
  assert.deepEqual(plan.composition.uncovered_tags, ["claim"]);
  assert.equal(rejectedReason(plan, "admission_adjudication"), "authority_exceeds_permission:ROOT_AUTHORITY");
});

test("adversarial: a side effect outside the allowed set is rejected", () => {
  const plan = run("scenario_refactor", reg, (request) => {
    request.permissions.allowed_side_effects = ["none"];
  });
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "no_admissible_capability");
  assert.equal(rejectedReason(plan, "artifact_build"), "side_effect_not_allowed:local_write");
  assert.equal(rejectedReason(plan, "interface_equivalence"), "side_effect_not_allowed:local_readonly");
});

test("adversarial: P0 BLOCK drops the top-scoring candidate immediately", () => {
  const plan = run("scenario_formula", reg, (request) => {
    request.capability_judgments = {
      adversarial_probe: { p0: "BLOCK", axes: { S: 1, U: 1, F: 1, I: 1 } },
    };
  });
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(plan), ["formal_analysis", "representation_reframe"]);
  assert.equal(rejectedReason(plan, "adversarial_probe"), "p0_block@tag:counterexample");
});

test("adversarial: P0 CHECK caps the verdict at REVIEW and keeps it out of the plan", () => {
  const plan = run("scenario_formula", reg, (request) => {
    request.capability_judgments = { adversarial_probe: { p0: "CHECK" } };
  });
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(plan), ["formal_analysis", "representation_reframe"]);
  const pending = plan.composition.pending_review.find((p) => p.capability === "adversarial_probe");
  assert.equal(pending?.reason, "p0_check");
  assert.deepEqual(plan.composition.pending_review.length, 1);
});

test("adversarial: budget overrun shrinks the composition instead of exceeding the budget", () => {
  const plan = run("adversarial_budget");
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "budget_pruned");
  assert.deepEqual(selectedIds(plan), ["adversarial_probe"]);
  assert.deepEqual(plan.composition.uncovered_tags, ["formula"]);
  assert.deepEqual(plan.composition.pruned.map((p) => p.capability), ["formal_analysis"]);
  assert.equal(plan.composition.pruned[0]?.reason, "budget_pruned");
  assert.equal(plan.composition.cost.tokens, 400);
  assert.ok(plan.composition.cost.tokens <= plan.composition.budget.tokens);
});

test("adversarial: more than three capabilities cannot be stacked", () => {
  const plan = run("adversarial_overcompose4");
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "composition_limit_pruned");
  assert.equal(plan.composition.selected.length, 3);
  assert.equal(plan.composition.max_composition_size, 3);
  assert.deepEqual(plan.composition.pruned.map((p) => p.capability), ["interface_equivalence"]);
  assert.deepEqual(plan.composition.uncovered_tags, ["interface"]);
});

test("adversarial: feedback over_composition lowers the cap and blocks a 3-capability plan", () => {
  const plan = run("scenario_paper", reg, (request) => {
    request.feedback_state = {
      round: 1,
      weights: {},
      max_composition_size: 2,
      budget_scale: 1.0,
      regret_low: 0.2,
      regret_med: 0.4,
      history: [],
    };
  });
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "composition_limit_pruned");
  assert.deepEqual(selectedIds(plan), ["context_custody", "admission_adjudication"]);
  assert.deepEqual(plan.composition.uncovered_tags, ["writing"]);
  assert.deepEqual(plan.composition.pruned, [{ capability: "research_communication", reason: "composition_limit_pruned" }]);
  assert.equal(plan.composition.max_composition_size, 2);
  assert.equal(plan.receipt.config.max_composition_size, 2);
});

test("adversarial: null (unmeasured) axes stay null and never become zero", () => {
  const plan = run("scenario_formula", reg, (request) => {
    request.capability_judgments = { formal_analysis: { axes: { S: null } } };
  });
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "awaiting_review");
  assert.deepEqual(selectedIds(plan), []);
  const pending = plan.composition.pending_review.find((p) => p.capability === "formal_analysis");
  assert.equal(pending?.reason, "axis_unmeasured");
  const tag = plan.composition.tag_evaluations.find((t) => t.tag === "formula");
  const candidate = tag?.candidates[0];
  assert.equal(candidate?.verdict, "REVIEW");
  assert.equal(candidate?.regret, null);
  assert.equal(candidate?.regret_class, null);
  assert.equal(candidate?.axes.S, null);
  assert.notEqual(candidate?.axes.S, 0);
});

test("adversarial: M37 three-role hook rejects missing or merged role evidence", () => {
  const missing = run("adversarial_roles_missing");
  assert.equal(missing.composition.status, "HOLD");
  assert.equal(missing.composition.reason, "awaiting_review");
  assert.equal(missing.composition.m37.complete, false);
  assert.deepEqual(missing.composition.m37.missing, ["auditor"]);
  assert.ok(missing.composition.pending_review.every((p) => p.reason === "m37_roles_incomplete"));

  const merged = run("adversarial_roles_merged");
  assert.equal(merged.composition.status, "HOLD");
  assert.equal(merged.composition.m37.complete, false);
  assert.deepEqual(merged.composition.m37.violations, ["merged_or_duplicate_role_text"]);
});

test("adversarial: VOI crossing emits one question and never executes the uncertain candidate", () => {
  const plan = run("adversarial_voi");
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(plan), ["representation_reframe"]);
  assert.equal(plan.composition.voi_questions.length, 1);
  const question = plan.composition.voi_questions[0];
  assert.equal(question?.id, "adversarial_probe");
  assert.match(question?.question ?? "", /between REVIEW and EXECUTE across S in \[0\.65, 0\.95\]/);
  const tag = plan.composition.tag_evaluations.find((t) => t.tag === "counterexample");
  const adversarial = tag?.candidates.find((c) => c.capability === "adversarial_probe");
  assert.equal(adversarial?.verdict, "REVIEW");
  assert.equal(adversarial?.reason, "voi_crossing");
  assert.equal(adversarial?.regret_class, "LOW");
  assert.equal(adversarial?.regret, 0.05);
});

test("adversarial: duplicate loops compete once, dominated and higher-regret duplicates are dropped", () => {
  const plan = run("adversarial_loops_dup");
  const loops = new Map(plan.pruning.loops.map((l) => [l.id, l]));
  assert.equal(loops.get("D-B")?.disposition, "KEEP");
  assert.equal(loops.get("D-A")?.disposition, "DROP");
  assert.equal(loops.get("D-A")?.reason, "duplicate_higher_regret_of:D-B");
  assert.equal(loops.get("D-C")?.disposition, "DROP");
  assert.equal(loops.get("D-C")?.reason, "duplicate_dominated_by:D-A");
  assert.equal(loops.get("D-U1")?.disposition, "HOLD");
  assert.equal(loops.get("D-U1")?.reason, "axis_unmeasured");
  assert.equal(loops.get("D-U1")?.max_regret, null);
  assert.equal(loops.get("D-U2")?.disposition, "HOLD");
  assert.equal(loops.get("D-U2")?.reason, "duplicate_unmeasured_with:D-U1");
  assert.deepEqual(plan.pruning.summary, { keep: 1, drop: 2, hold: 2, archive: 0 });
});

test("adversarial: two selected capabilities sharing a redundancy_key cannot both stay", () => {
  const duplicateRegistry = fixture<Registry>("registry_duplicate");
  const plan = run("scenario_counterexample_normative", duplicateRegistry);
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "uncovered_tags");
  assert.deepEqual(selectedIds(plan), ["adversarial_probe"]);
  assert.deepEqual(plan.composition.uncovered_tags, ["representation"]);
  assert.equal(rejectedReason(plan, "representation_reframe"), "redundant_with:adversarial_probe");
  assert.deepEqual(plan.composition.pruned, [{ capability: "representation_reframe", reason: "redundant_with:adversarial_probe" }]);
});
