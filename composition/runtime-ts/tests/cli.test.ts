import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../src/cli.ts";
import { findCoreBinary } from "../src/engine.ts";
import { CLI_PATH, REGISTRY_PATH, fixturePath } from "./helpers.ts";
import type { EnrichedPlan, HookBinding, Plan } from "../src/types.ts";

test("cli: compose emits an enriched plan with unbound hooks by default", () => {
  const result = runCli(["compose", "--request", fixturePath("scenario_refactor")]);
  assert.equal(result.exitCode, 0);
  const plan = JSON.parse(result.stdout) as EnrichedPlan;
  assert.equal(plan.composition.status, "COMPOSED");
  assert.deepEqual(plan.composition.selected.map((s) => s.id), ["artifact_build", "interface_equivalence"]);
  assert.equal(plan.hooks.length, 1);
  const hook = plan.hooks[0] as HookBinding;
  assert.equal(hook.adapter, "code_rigor");
  assert.equal(hook.status, "unbound");
  assert.equal(hook.path, null);
  assert.equal(hook.command, "python3 {path} check {target} --format json");
});

test("cli: --hook and SW_HOOK_<NAME> bind an existing path and substitute {path}", () => {
  const viaFlag = runCli([
    "compose",
    "--request",
    fixturePath("scenario_refactor"),
    "--hook",
    `code_rigor=${REGISTRY_PATH}`,
  ]);
  assert.equal(viaFlag.exitCode, 0);
  const plan = JSON.parse(viaFlag.stdout) as EnrichedPlan;
  assert.equal(plan.hooks[0]?.status, "bound");
  assert.equal(plan.hooks[0]?.path, REGISTRY_PATH);
  assert.equal(plan.hooks[0]?.command, `python3 ${REGISTRY_PATH} check {target} --format json`);

  const viaEnv = runCli(["compose", "--request", fixturePath("scenario_paper")], {
    ...process.env,
    SW_HOOK_JE_REVIEW: "",
    SW_HOOK_JEV_REVIEW: REGISTRY_PATH,
  });
  assert.equal(viaEnv.exitCode, 0);
  const paper = JSON.parse(viaEnv.stdout) as EnrichedPlan;
  const jev = paper.hooks.find((h) => h.adapter === "jev_review");
  assert.equal(jev?.status, "bound");
  assert.equal(jev?.command, `read ${REGISTRY_PATH}`);
  const unbound = paper.hooks.filter((h) => h.status === "unbound").map((h) => h.adapter);
  assert.deepEqual(unbound.sort(), ["paper_gate", "research_sql", "slop_gate", "table_ref"]);
});

test("cli: request.hook_paths binds hooks only when the file exists", () => {
  const dir = mkdtempSync(join(tmpdir(), "sw-cli-"));
  try {
    const request = JSON.parse(readFileSync(fixturePath("scenario_literature"), "utf8")) as Record<string, unknown>;
    request["hook_paths"] = { table_ref: REGISTRY_PATH, research_sql: join(dir, "missing.py") };
    const requestFile = join(dir, "request.json");
    writeFileSync(requestFile, JSON.stringify(request));
    const result = runCli(["compose", "--request", requestFile]);
    assert.equal(result.exitCode, 0);
    const plan = JSON.parse(result.stdout) as EnrichedPlan;
    const tableRef = plan.hooks.find((h) => h.adapter === "table_ref");
    const researchSql = plan.hooks.find((h) => h.adapter === "research_sql");
    assert.equal(tableRef?.status, "bound");
    assert.equal(researchSql?.status, "unbound");
    assert.equal(researchSql?.path, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cli: legacy lookup resolves all 21 names and reports unknown names", () => {
  const ravel = runCli(["legacy", "RAVEL"]);
  assert.equal(ravel.exitCode, 0);
  const parsed = JSON.parse(ravel.stdout) as { matched: string; capability: { id: string }; disposition: string };
  assert.equal(parsed.matched, "legacy");
  assert.equal(parsed.capability.id, "research_control");
  assert.equal(parsed.disposition, "merged");

  const napkin = JSON.parse(runCli(["legacy", "skill-workshop-napkin"]).stdout) as { capability: { id: string }; disposition: string };
  assert.equal(napkin.capability.id, "context_custody");
  assert.equal(napkin.disposition, "absorbed");

  const unknown = runCli(["legacy", "GRAND-UNIFIED-SKILL"]);
  assert.equal(unknown.exitCode, 2);
  assert.equal((JSON.parse(unknown.stdout) as { error: { code: string } }).error.code, "unknown_legacy");
});

test("cli: validate-registry reports the canonical registry and the cyclic fixture", () => {
  const ok = runCli(["validate-registry"]);
  assert.equal(ok.exitCode, 0);
  const okBody = JSON.parse(ok.stdout) as { ok: boolean; capability_count: number; legacy_skill_count: number };
  assert.equal(okBody.ok, true);
  assert.equal(okBody.capability_count, 16);
  assert.equal(okBody.legacy_skill_count, 25);

  const bad = runCli(["validate-registry", "--registry", fixturePath("registry_cycle")]);
  assert.equal(bad.exitCode, 2);
  const badBody = JSON.parse(bad.stdout) as { ok: boolean; errors: string[] };
  assert.equal(badBody.ok, false);
  assert.ok(badBody.errors.some((e) => e.includes("dependency cycle")));
});

test("cli: invalid requests fail with an error envelope, not a traceback", () => {
  const dir = mkdtempSync(join(tmpdir(), "sw-cli-bad-"));
  try {
    const badFile = join(dir, "bad.json");
    writeFileSync(badFile, JSON.stringify({ request_id: "broken" }));
    const result = runCli(["compose", "--request", badFile]);
    assert.equal(result.exitCode, 2);
    const body = JSON.parse(result.stdout) as { ok: boolean; error: { code: string; message: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "invalid_request");
    assert.match(body.error.message, /request\.goal/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cli: version reports runtime and sw-core version", () => {
  const result = runCli(["version"]);
  assert.equal(result.exitCode, 0);
  const body = JSON.parse(result.stdout) as { runtime: string; name: string; version: string };
  assert.equal(body.runtime, "composition-runtime-ts");
  assert.equal(body.name, "sw-core");
  assert.equal(body.version, "0.1.0");
});

test("cli: the TypeScript entry point runs under node --experimental-strip-types", () => {
  const dir = mkdtempSync(join(tmpdir(), "sw-cli-out-"));
  try {
    const outFile = join(dir, "plan.json");
    const child = spawnSync(
      process.execPath,
      ["--experimental-strip-types", CLI_PATH, "compose", "--request", fixturePath("scenario_literature"), "--out", outFile],
      { encoding: "utf8", env: { ...process.env, SW_CORE_BIN: findCoreBinary() } },
    );
    assert.equal(child.status, 0, child.stderr);
    const receipt = JSON.parse(child.stdout) as { ok: boolean; status: string; selected: string[] };
    assert.equal(receipt.ok, true);
    assert.equal(receipt.status, "COMPOSED");
    assert.deepEqual(receipt.selected, ["source_discovery", "context_custody"]);
    const plan = JSON.parse(readFileSync(outFile, "utf8")) as Plan & { hooks: HookBinding[] };
    assert.equal(plan.composition.status, "COMPOSED");
    assert.equal(plan.hooks.length, 2);
    assert.ok(plan.hooks.every((h) => h.status === "unbound"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
