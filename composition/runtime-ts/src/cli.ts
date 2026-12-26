#!/usr/bin/env node
/** CLI for the Adaptive Research Composition runtime prototype.
 *
 *   compose --request <file> [--registry <file>] [--out <file>] [--hook <name>=<path>]...
 *   legacy <name> [--registry <file>]
 *   validate-registry [--registry <file>]
 *   version
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineError, compose, coreVersion } from "./engine.ts";
import { enrichPlan } from "./hooks.ts";
import { loadRegistry, resolveLegacy, validateRegistry } from "./registry.ts";
import type { ComposeRequest, Registry, ValidationResult } from "./types.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

export const DEFAULT_REGISTRY = resolve(HERE, "..", "..", "capability_registry.json");

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

interface ParsedArgs {
  command: string;
  positional: string[];
  flags: Map<string, string[]>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      let key: string;
      let value: string;
      if (eq >= 0) {
        key = arg.slice(2, eq);
        value = arg.slice(eq + 1);
      } else {
        key = arg.slice(2);
        value = argv[i + 1] ?? "";
        i += 1;
      }
      const list = flags.get(key);
      if (list === undefined) flags.set(key, [value]);
      else list.push(value);
    } else {
      positional.push(arg);
    }
  }
  return { command: positional.shift() ?? "help", positional, flags };
}

function flag(parsed: ParsedArgs, name: string): string | undefined {
  return parsed.flags.get(name)?.[0];
}

function jsonError(code: string, message: string): CliResult {
  return { exitCode: 2, stdout: `${JSON.stringify({ ok: false, error: { code, message } })}\n`, stderr: "" };
}

function usage(): string {
  return [
    "usage: sw-compose <command> [options]",
    "",
    "  compose --request <file> [--registry <file>] [--out <file>] [--hook <name>=<path>]...",
    "  legacy <LEGACY_NAME|capability_id> [--registry <file>]",
    "  validate-registry [--registry <file>]",
    "  version",
    "",
    `default registry: ${DEFAULT_REGISTRY}`,
    "",
  ].join("\n");
}

function readJsonFile<T>(path: string, code: string): T {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new EngineError(code, `cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new EngineError("invalid_json", `${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function runCli(argv: string[], env: NodeJS.ProcessEnv = process.env): CliResult {
  const parsed = parseArgs(argv);
  try {
    switch (parsed.command) {
      case "help":
      case "--help":
      case "-h":
        return { exitCode: 0, stdout: usage(), stderr: "" };
      case "version": {
        const info = coreVersion({ binary: env["SW_CORE_BIN"] });
        return { exitCode: 0, stdout: `${JSON.stringify({ runtime: "composition-runtime-ts", ...info })}\n`, stderr: "" };
      }
      case "validate-registry": {
        const registryPath = flag(parsed, "registry") ?? DEFAULT_REGISTRY;
        const raw: unknown = readJsonFile<unknown>(registryPath, "registry_unreadable");
        const result: ValidationResult = validateRegistry(raw);
        const out = {
          ok: result.ok,
          errors: result.errors,
          capability_count: result.ok ? (raw as Registry).capabilities.length : null,
          legacy_skill_count: result.ok ? (raw as Registry).legacy_lineage.length : null,
        };
        return { exitCode: result.ok ? 0 : 2, stdout: `${JSON.stringify(out, null, 2)}\n`, stderr: "" };
      }
      case "legacy": {
        const name = parsed.positional[0];
        if (name === undefined || name === "") return jsonError("usage", "legacy requires a skill name: sw-compose legacy RAVEL");
        const registryPath = flag(parsed, "registry") ?? DEFAULT_REGISTRY;
        const registry = loadRegistry(registryPath);
        const resolved = resolveLegacy(registry, name);
        if (resolved === null) return jsonError("unknown_legacy", `no legacy skill or capability matches "${name}"`);
        return { exitCode: 0, stdout: `${JSON.stringify(resolved, null, 2)}\n`, stderr: "" };
      }
      case "compose": {
        const requestPath = flag(parsed, "request");
        if (requestPath === undefined || requestPath === "") {
          return jsonError("usage", "compose requires --request <file>");
        }
        const registryPath = flag(parsed, "registry") ?? DEFAULT_REGISTRY;
        const registry = loadRegistry(registryPath);
        const request = readJsonFile<ComposeRequest>(requestPath, "request_unreadable");
        const plan = compose(registry, request, { binary: env["SW_CORE_BIN"] });
        const hookPaths: Record<string, string> = { ...(request.hook_paths ?? {}) };
        for (const spec of parsed.flags.get("hook") ?? []) {
          const eq = spec.indexOf("=");
          if (eq > 0) hookPaths[spec.slice(0, eq)] = spec.slice(eq + 1);
          else hookPaths[spec] = "";
        }
        const enriched = enrichPlan(plan, hookPaths, env);
        const text = `${JSON.stringify(enriched, null, 2)}\n`;
        const outPath = flag(parsed, "out");
        if (outPath !== undefined && outPath !== "") {
          writeFileSync(outPath, text, "utf8");
          return { exitCode: 0, stdout: `${JSON.stringify({ ok: true, out: outPath, status: plan.composition.status, selected: plan.composition.selected.map((s) => s.id) })}\n`, stderr: "" };
        }
        return { exitCode: 0, stdout: text, stderr: "" };
      }
      default:
        return jsonError("usage", `unknown command "${parsed.command}"\n${usage()}`);
    }
  } catch (error) {
    if (error instanceof EngineError) return jsonError(error.code, error.message);
    throw error;
  }
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  const result = runCli(process.argv.slice(2));
  if (result.stdout !== "") process.stdout.write(result.stdout);
  if (result.stderr !== "") process.stderr.write(result.stderr);
  process.exitCode = result.exitCode;
}
