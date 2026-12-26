import test from "node:test";
import assert from "node:assert/strict";
import { compose } from "../src/engine.ts";
import { fixture, rejectedReason, registry, selectedIds } from "./helpers.ts";
import type { ComposeRequest, Plan } from "../src/types.ts";

const reg = registry();

function run(name: string): Plan {
  const request = fixture<ComposeRequest>(name);
  return compose(reg, request);
}

test("formula verification: Pareto dominance prunes the dominated probe and two capabilities cover the bottleneck", () => {
  const plan = run("scenario_formula");
  assert.equal(plan.schema_version, "1.0");
  assert.equal(plan.pruning_first, true);
  assert.equal(plan.receipt.deterministic, true);
  assert.equal(plan.receipt.engine.name, "sw-core");
  assert.equal(plan.receipt.registry_id, "skill-workshop-capability-registry");
  assert.equal(plan.composition.status, "COMPOSED");
  assert.equal(plan.composition.reason, null);
  assert.deepEqual(selectedIds(plan), ["formal_analysis", "adversarial_probe"]);
  assert.deepEqual(plan.composition.selected.map((s) => s.role), ["primary", "primary"]);
  assert.deepEqual(plan.composition.cost, { tokens: 1900, minutes: 8 });
  assert.deepEqual(plan.composition.uncovered_tags, []);
  assert.equal(plan.composition.max_composition_size, 3);
  assert.equal(plan.composition.m37.complete, true);
  assert.deepEqual(plan.composition.m37.present, ["designer", "skeptical", "auditor"]);

  // The dominated candidate is pruned instead of stacked.
  assert.match(rejectedReason(plan, "representation_reframe") ?? "", /^pareto_dominated_by:adversarial_probe@tag:counterexample$/);
  assert.ok(!selectedIds(plan).includes("representation_reframe"));

  // Pruning-first loop triage ran before composition.
  assert.deepEqual(plan.pruning.summary, { keep: 1, drop: 1, hold: 1, archive: 2 });
  const loops = new Map(plan.pruning.loops.map((l) => [l.id, l]));
  assert.equal(loops.get("L-F1")?.disposition, "KEEP");
  assert.equal(loops.get("L-F2")?.disposition, "DROP");
  assert.equal(loops.get("L-F3")?.disposition, "HOLD");
  assert.equal(loops.get("L-F3")?.reason, "blocked_on:human_approval");
  assert.equal(loops.get("L-F4")?.disposition, "ARCHIVE");
  assert.equal(loops.get("L-F5")?.disposition, "ARCHIVE");
});

test("code refactor: build plus interface equivalence and the code-rigor hook is recommended", () => {
  const plan = run("scenario_refactor");
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(plan), ["artifact_build", "interface_equivalence"]);
  assert.deepEqual(plan.composition.cost, { tokens: 3400, minutes: 14 });
  const hooks = plan.composition.hooks_recommended.map((h) => h.adapter);
  assert.deepEqual(hooks, ["code_rigor"]);
  assert.equal(plan.composition.hooks_recommended[0]?.capability, "artifact_build");
  // Tools-gated capabilities are rejected on missing python3 without compensating scores.
  assert.equal(rejectedReason(plan, "formal_analysis"), "missing_tool:python3");
  assert.equal(rejectedReason(plan, "research_communication"), "missing_tool:python3");
});

test("literature intake: discovery plus context custody; table_ref and research_sql hooks are recommended", () => {
  const plan = run("scenario_literature");
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(plan), ["source_discovery", "context_custody"]);
  assert.deepEqual(plan.composition.cost, { tokens: 2100, minutes: 9 });
  const hooks = plan.composition.hooks_recommended.map((h) => h.adapter).sort();
  assert.deepEqual(hooks, ["research_sql", "table_ref"]);
  assert.match(rejectedReason(plan, "continuation_ledger") ?? "", /^pareto_dominated_by:context_custody@tag:provenance$/);
});

test("paper writing: claim adjudication pulls its prerequisite context custody into a 3-capability composition", () => {
  const plan = run("scenario_paper");
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(plan), ["research_communication", "context_custody", "admission_adjudication"]);
  assert.deepEqual(plan.composition.selected.map((s) => s.role), ["primary", "prerequisite", "primary"]);
  assert.deepEqual(plan.composition.selected[1]?.covers, []);
  assert.deepEqual(plan.composition.selected[0]?.covers, ["writing"]);
  assert.deepEqual(plan.composition.selected[2]?.covers, ["claim"]);
  assert.deepEqual(plan.composition.cost, { tokens: 3600, minutes: 15 });
  const hooks = plan.composition.hooks_recommended.map((h) => h.adapter);
  assert.deepEqual(hooks, ["research_sql", "table_ref", "paper_gate", "slop_gate", "jev_review"]);
  assert.equal(plan.composition.selected.length <= plan.composition.max_composition_size, true);
});

test("counterexample to normative inquiry: adversarial probe plus representation reframe", () => {
  const plan = run("scenario_counterexample_normative");
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(plan), ["adversarial_probe", "representation_reframe"]);
  assert.deepEqual(plan.composition.cost, { tokens: 800, minutes: 4 });
  // Required authority NONE and no external side effects: every other capability is gated out.
  assert.equal(rejectedReason(plan, "admission_adjudication")?.includes("authority_exceeds_permission:ROOT_AUTHORITY"), true);
  assert.equal(rejectedReason(plan, "artifact_build")?.includes("side_effect_not_allowed:local_write"), true);
});

test("composition output is byte-deterministic for the same input", () => {
  const request = fixture<ComposeRequest>("scenario_formula");
  const a = JSON.stringify(compose(reg, request));
  const b = JSON.stringify(compose(reg, request));
  assert.equal(a, b);
});
