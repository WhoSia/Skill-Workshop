import test from "node:test";
import assert from "node:assert/strict";
import { compose } from "../src/engine.ts";
import { fixture, registry, selectedIds } from "./helpers.ts";
import type { ComposeRequest, FeedbackState, Plan } from "../src/types.ts";

const reg = registry();

function withRoles(request: ComposeRequest): ComposeRequest {
  request.roles = {
    designer: "Design the smallest experiment that can change the decision.",
    skeptical: "Attack the claim with one admissible counterexample.",
    auditor: "Check the hash, test count and reproduction command; leave gaps null.",
  };
  return request;
}

test("loop feedback: one delta batch updates weights, thresholds, size cap and budget scale", () => {
  const request = fixture<ComposeRequest>("feedback_deltas_formula");
  const plan: Plan = compose(reg, request);
  assert.notEqual(plan.feedback, null);
  const block = plan.feedback;
  assert.deepEqual(block?.applied, [
    "failure:formal_analysis",
    "rework:formal_analysis",
    "over_composition",
    "budget_overrun",
    "audit_miss",
  ]);
  assert.deepEqual(block?.diff, [
    "weight:formal_analysis:1->0.85",
    "weight:formal_analysis:0.85->0.75",
    "max_composition_size:3->2",
    "budget_scale:1->0.9",
    "regret_low:0.2->0.15",
    "regret_med:0.4->0.35",
  ]);
  const state = block?.state;
  assert.equal(state?.round, 1);
  assert.deepEqual(state?.weights, { formal_analysis: 0.75 });
  assert.equal(state?.max_composition_size, 2);
  assert.equal(state?.budget_scale, 0.9);
  assert.equal(state?.regret_low, 0.15);
  assert.equal(state?.regret_med, 0.35);
  assert.equal(state?.history?.length, 1);
  // The same round's plan uses the scaled budget and the lowered size cap (2 capabilities fit).
  assert.deepEqual(plan.composition.budget, { tokens: 7200, minutes: 27, scale: 0.9 });
  assert.equal(plan.composition.max_composition_size, 2);
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(plan), ["formal_analysis", "adversarial_probe"]);
});

test("loop feedback: state carries to the next round and applies without new deltas", () => {
  const first = compose(reg, fixture<ComposeRequest>("feedback_deltas_formula"));
  const state = first.feedback?.state as FeedbackState;

  const secondRequest = fixture<ComposeRequest>("feedback_deltas_formula");
  secondRequest.feedback_state = state;
  secondRequest.feedback_deltas = [{ capability_id: "formal_analysis", outcome: "failure" }];
  const second = compose(reg, secondRequest);
  assert.equal(second.feedback?.state.round, 2);
  assert.equal(second.feedback?.state.weights["formal_analysis"], 0.6);
  assert.equal(second.feedback?.state.max_composition_size, 2);
  assert.equal(second.feedback?.state.history?.length, 2);
  assert.deepEqual(second.feedback?.diff, ["weight:formal_analysis:0.75->0.6"]);

  // Carry the round-1 state into the paper scenario: the lowered cap blocks the 3-way plan.
  const paper = fixture<ComposeRequest>("scenario_paper");
  paper.feedback_state = state;
  const blocked = compose(reg, paper);
  assert.equal(blocked.feedback, null);
  assert.equal(blocked.composition.status, "HOLD");
  assert.equal(blocked.composition.reason, "composition_limit_pruned");
  assert.deepEqual(selectedIds(blocked), ["context_custody", "admission_adjudication"]);
  assert.deepEqual(blocked.composition.uncovered_tags, ["writing"]);
  assert.equal(blocked.receipt.config.max_composition_size, 2);
  assert.equal(blocked.receipt.round, 1);
});

test("loop feedback: repeated failures inflate effective regret and flip the verdict", () => {
  const base = (): ComposeRequest =>
    withRoles({
      request_id: "feedback-weight",
      goal: "Decide between context custody and continuation ledger on provenance.",
      bottleneck: { id: "provenance_route", title: "provenance route", tags: ["provenance"] },
      available_tools: ["python3", "node"],
      permissions: { allowed_side_effects: ["none", "local_readonly", "local_write"], allowed_authority: "CLAIM_SCOPED" },
      budget: { tokens: 8000, minutes: 30 },
      capability_judgments: {
        context_custody: { axes: { S: 0.80, U: 0.85, F: 0.90, I: 0.70 } },
        continuation_ledger: { axes: { S: 0.85, U: 0.85, F: 0.75, I: 0.95 } },
      },
    });

  const clean = compose(reg, base());
  assert.equal(clean.composition.status, "COMPOSED");
  assert.deepEqual(selectedIds(clean), ["interface_equivalence", "continuation_ledger"]);
  const cleanTag = clean.composition.tag_evaluations[0];
  assert.equal(cleanTag?.chosen, "continuation_ledger");
  const continuationClean = cleanTag?.candidates.find((c) => c.capability === "continuation_ledger");
  assert.equal(continuationClean?.regret_eff, 0.15);
  assert.equal(continuationClean?.regret_class, "LOW");
  assert.equal(continuationClean?.verdict, "EXECUTE");
  // context_custody carried MED regret (0.25) and stayed pending.
  const contextClean = cleanTag?.candidates.find((c) => c.capability === "context_custody");
  assert.equal(contextClean?.verdict, "REVIEW");
  assert.equal(contextClean?.regret_class, "MED");

  const penalized = base();
  penalized.feedback_deltas = Array.from({ length: 5 }, () => ({
    capability_id: "continuation_ledger",
    outcome: "failure" as const,
  }));
  const plan = compose(reg, penalized);
  assert.equal(plan.feedback?.state.weights["continuation_ledger"], 0.3);
  assert.equal(plan.composition.status, "HOLD");
  assert.equal(plan.composition.reason, "awaiting_review");
  assert.deepEqual(selectedIds(plan), []);
  const tag = plan.composition.tag_evaluations[0];
  const continuation = tag?.candidates.find((c) => c.capability === "continuation_ledger");
  assert.equal(continuation?.regret, 0.15);
  assert.equal(continuation?.regret_eff, 0.5);
  assert.equal(continuation?.regret_class, "HIGH");
  assert.equal(continuation?.verdict, "HOLD");
  assert.equal(continuation?.reason, "regret_high");
});

test("loop feedback is deterministic for identical delta batches", () => {
  const request = fixture<ComposeRequest>("feedback_deltas_formula");
  assert.equal(JSON.stringify(compose(reg, request)), JSON.stringify(compose(reg, request)));
});
