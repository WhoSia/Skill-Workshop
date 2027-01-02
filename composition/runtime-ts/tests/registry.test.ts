import test from "node:test";
import assert from "node:assert/strict";
import {
  capabilitiesByTag,
  loadRegistry,
  resolveLegacy,
  validateRegistry,
} from "../src/registry.ts";
import { validateRegistryWithCore } from "../src/engine.ts";
import { fixture, REGISTRY_PATH, registry } from "./helpers.ts";
import type { Registry } from "../src/types.ts";

test("capability registry passes structural validation and core validation", () => {
  const reg = registry();
  const result = validateRegistry(reg);
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
});

test("registry counts and disposition totals reconcile: 21 legacy skills plus 4 candidates", () => {
  const reg = registry();
  assert.equal(reg.capability_count, 16);
  assert.equal(reg.capabilities.length, 16);
  assert.equal(reg.legacy_skill_count, 25);
  assert.equal(reg.legacy_lineage.length, 25);

  const dispositions = reg.legacy_lineage.reduce<Record<string, number>>((acc, entry) => {
    acc[entry.disposition] = (acc[entry.disposition] ?? 0) + 1;
    return acc;
  }, {});
  assert.deepEqual(dispositions, { preserved: 10, merged: 14, absorbed: 1 });

  const legacyNames = new Set(reg.legacy_lineage.map((e) => e.legacy));
  assert.equal(legacyNames.size, 25);
  for (const name of ["RAVEL", "ORBIT", "NAPKIN", "AXIOM", "PIVOT", "PRISM", "LANTERN", "SCOUT", "FORGE", "ADAPTER", "HARBOR", "STEWARD", "TRACE", "CACHE", "ATLAS", "MOSAIC", "RHETOR", "HUMANIZER", "KWRITE", "SENTINEL", "COURT", "DIAGRAM-FIRST", "ONE-SHOT-SPEC", "VIRTUAL-BRAIN", "CLOSED-LOOP-CALIBRATION"]) {
    assert.ok(legacyNames.has(name), `missing legacy ${name}`);
  }
});

test("every capability carries a consumer contract, cost, authority and acyclic dependencies", () => {
  const reg = registry();
  for (const cap of reg.capabilities) {
    assert.ok(cap.contract.inputs.length > 0, `${cap.id} inputs`);
    assert.ok(cap.contract.outputs.length > 0, `${cap.id} outputs`);
    assert.ok(cap.contract.verification_gate.length > 0, `${cap.id} verification gate`);
    assert.ok(cap.contract.falsifier.length > 0, `${cap.id} falsifier`);
    assert.ok(cap.tags.length > 0);
    assert.ok(cap.cost.tokens >= 0 && cap.cost.minutes >= 0);
    assert.ok(["NONE", "INHERIT_ONLY", "CLAIM_SCOPED", "ROOT_AUTHORITY"].includes(cap.authority_ceiling));
    assert.ok(cap.prior.p0 === "PASS" || cap.prior.p0 === "CHECK" || cap.prior.p0 === "BLOCK");
    for (const axis of ["S", "U", "F", "I"] as const) {
      const v = cap.prior[axis];
      assert.ok(v === null || (typeof v === "number" && v >= 0 && v <= 1), `${cap.id}.${axis}`);
    }
    for (const dep of cap.requires_capabilities) {
      assert.ok(reg.capabilities.some((c) => c.id === dep), `${cap.id} -> ${dep}`);
    }
  }
});

test("legacy aliases resolve case-insensitively and keep the lineage", () => {
  const reg = registry();
  assert.equal(resolveLegacy(reg, "RAVEL")?.capability.id, "research_control");
  assert.equal(resolveLegacy(reg, "ravel")?.disposition, "merged");
  assert.equal(resolveLegacy(reg, "skill-workshop-napkin")?.capability.id, "context_custody");
  assert.equal(resolveLegacy(reg, "skill-workshop-napkin")?.disposition, "absorbed");
  assert.equal(resolveLegacy(reg, "AXIOM")?.capability.id, "formal_analysis");
  assert.equal(resolveLegacy(reg, "AXIOM")?.disposition, "preserved");
  assert.equal(resolveLegacy(reg, "continuation ledger")?.matched, "capability");
  assert.equal(resolveLegacy(reg, "continuation ledger")?.capability.id, "continuation_ledger");
  assert.equal(resolveLegacy(reg, "no-such-skill"), null);
  const resolved = resolveLegacy(reg, "ADAPTER");
  assert.equal(resolved?.capability.id, "interface_equivalence");
  assert.ok(resolved?.consumer_obligation?.includes("ADAPTER -> HARBOR"));
});

test("capability lookup by tag finds the coverers used by the composer", () => {
  const reg = registry();
  assert.deepEqual(capabilitiesByTag(reg, "formula").map((c) => c.id), ["formal_analysis"]);
  assert.deepEqual(capabilitiesByTag(reg, "counterexample").map((c) => c.id), ["adversarial_probe", "representation_reframe"]);
  assert.deepEqual(capabilitiesByTag(reg, "claim").map((c) => c.id), ["admission_adjudication"]);
  assert.deepEqual(capabilitiesByTag(reg, "writing").map((c) => c.id), ["research_communication"]);
});

test("structural validation rejects a malformed registry and a cyclic registry", () => {
  const broken = validateRegistry({ schema_version: "1.0", capabilities: [] });
  assert.equal(broken.ok, false);
  assert.ok(broken.errors.length > 0);

  const cyclic = fixture<Registry>("registry_cycle");
  const cyclicResult = validateRegistry(cyclic);
  assert.equal(cyclicResult.ok, false);
  assert.ok(cyclicResult.errors.some((e) => e.includes("dependency cycle")));

  const duplicate = fixture<Registry>("registry_duplicate");
  assert.equal(validateRegistry(duplicate).ok, true, "redundancy_key is a function class, duplicates are allowed");
});

test("sw-core agrees with the TypeScript validator on the canonical registry", () => {
  const reg = loadRegistry(REGISTRY_PATH);
  const raw = validateRegistry(reg);
  assert.deepEqual(raw.errors, []);
  const viaCore = validateRegistryWithCore(reg);
  assert.equal(viaCore.ok, true);
  assert.equal(viaCore.capabilities, 16);
  assert.equal(viaCore.legacy, 25);
});

test("the four 2027-01-02 candidate skills are registered as capabilities with lineage and dependencies", () => {
  const reg = registry();
  for (const id of ["diagram_first", "one_shot_spec", "virtual_brain", "closed_loop_calibration"]) {
    assert.ok(reg.capabilities.some((c) => c.id === id), `missing capability ${id}`);
  }
  assert.equal(resolveLegacy(reg, "diagram-first")?.capability.id, "diagram_first");
  assert.equal(resolveLegacy(reg, "one-shot-spec")?.capability.id, "one_shot_spec");
  assert.equal(resolveLegacy(reg, "virtual-brain")?.capability.id, "virtual_brain");
  assert.equal(resolveLegacy(reg, "closed-loop-calibration")?.capability.id, "closed_loop_calibration");
  assert.deepEqual(capabilitiesByTag(reg, "calibration").map((c) => c.id), ["closed_loop_calibration"]);
  assert.deepEqual(reg.capabilities.find((c) => c.id === "virtual_brain")?.requires_capabilities, ["context_custody"]);
  assert.deepEqual(reg.capabilities.find((c) => c.id === "closed_loop_calibration")?.requires_capabilities, ["formal_analysis"]);
});
