/** Bridge to the Rust `sw-core` deterministic composer binary. */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ComposeRequest, Plan, Registry } from "./types.ts";

export class EngineError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_BUFFER = 64 * 1024 * 1024;

export function candidateBinaries(): string[] {
  const target = resolve(HERE, "..", "..", "engine-rs", "target");
  return [
    resolve(target, "release", "sw-core"),
    resolve(target, "x86_64-unknown-linux-musl", "release", "sw-core"),
    resolve(target, "debug", "sw-core"),
    resolve(target, "x86_64-unknown-linux-musl", "debug", "sw-core"),
  ];
}

/** Binaries from `composition/engine-rs/target/*`, overridable with SW_CORE_BIN. */
export function findCoreBinary(explicit?: string): string {
  if (explicit !== undefined && explicit !== "") return explicit;
  const fromEnv = process.env["SW_CORE_BIN"];
  if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
  for (const candidate of candidateBinaries()) {
    if (existsSync(candidate)) return candidate;
  }
  throw new EngineError(
    "engine_not_found",
    "sw-core binary not found. Build it (cargo build --release in composition/engine-rs) or set SW_CORE_BIN.",
  );
}

interface CoreEnvelope {
  ok?: boolean;
  error?: { code?: string; message?: string };
}

function runCore(binary: string, args: string[], input: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(binary, args, { input, encoding: "utf8", maxBuffer: MAX_BUFFER });
  if (result.error !== undefined) {
    throw new EngineError("engine_invocation_failed", `${binary}: ${result.error.message}`);
  }
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function raiseFromEnvelope(stdout: string, stderr: string, fallbackCode: string): never {
  try {
    const parsed = JSON.parse(stdout) as CoreEnvelope;
    if (parsed.error !== undefined && typeof parsed.error.code === "string") {
      throw new EngineError(parsed.error.code, parsed.error.message ?? "sw-core rejected the input");
    }
  } catch (error) {
    if (error instanceof EngineError) throw error;
  }
  throw new EngineError(fallbackCode, `sw-core failed: ${stderr.trim() || stdout.trim() || "no output"}`);
}

/** Deterministic compose call: registry + request -> plan. Throws EngineError on core rejection. */
export function compose(registry: Registry, request: ComposeRequest, options: { binary?: string } = {}): Plan {
  const binary = findCoreBinary(options.binary);
  const { status, stdout, stderr } = runCore(binary, ["compose"], JSON.stringify({ registry, request }));
  if (status !== 0) raiseFromEnvelope(stdout, stderr, "engine_failed");
  try {
    return JSON.parse(stdout) as Plan;
  } catch {
    throw new EngineError("engine_bad_output", `sw-core returned non-JSON output: ${stdout.slice(0, 200)}`);
  }
}

export interface CoreValidation {
  ok: boolean;
  registry_id?: string;
  capabilities?: number;
  legacy?: number;
  code?: string;
  message?: string;
}

export function validateRegistryWithCore(registry: Registry, options: { binary?: string } = {}): CoreValidation {
  const binary = findCoreBinary(options.binary);
  const { status, stdout } = runCore(binary, ["validate-registry"], JSON.stringify(registry));
  try {
    const parsed = JSON.parse(stdout) as Record<string, unknown>;
    if (status === 0 && parsed["ok"] === true) {
      return {
        ok: true,
        registry_id: String(parsed["registry_id"]),
        capabilities: Number(parsed["capabilities"]),
        legacy: Number(parsed["legacy"]),
      };
    }
    const error = (parsed["error"] ?? {}) as { code?: string; message?: string };
    return { ok: false, code: error.code ?? "validation_failed", message: error.message ?? stdout };
  } catch {
    return { ok: false, code: "engine_bad_output", message: stdout };
  }
}

export function coreVersion(options: { binary?: string } = {}): { name: string; version: string; schema_version: string } {
  const binary = findCoreBinary(options.binary);
  const { status, stdout, stderr } = runCore(binary, ["version"], "");
  if (status !== 0) raiseFromEnvelope(stdout, stderr, "engine_failed");
  return JSON.parse(stdout) as { name: string; version: string; schema_version: string };
}
