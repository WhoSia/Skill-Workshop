import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Registry } from "../src/types.ts";
import { loadRegistry } from "../src/registry.ts";

export const TESTS_DIR = dirname(fileURLToPath(import.meta.url));
export const RUNTIME_DIR = resolve(TESTS_DIR, "..");
export const COMPOSITION_DIR = resolve(RUNTIME_DIR, "..");
export const FIXTURES_DIR = resolve(RUNTIME_DIR, "fixtures");
export const REGISTRY_PATH = resolve(COMPOSITION_DIR, "capability_registry.json");
export const CLI_PATH = resolve(RUNTIME_DIR, "src", "cli.ts");

export function fixturePath(name: string): string {
  return resolve(FIXTURES_DIR, `${name}.json`);
}

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function fixture<T>(name: string): T {
  return readJson<T>(fixturePath(name));
}

export function registry(): Registry {
  return loadRegistry(REGISTRY_PATH);
}

export function selectedIds(plan: { composition: { selected: { id: string }[] } }): string[] {
  return plan.composition.selected.map((s) => s.id);
}

export function rejectedReason(plan: { composition: { rejected: { capability: string; reason: string }[] } }, capability: string): string | undefined {
  return plan.composition.rejected.find((r) => r.capability === capability)?.reason;
}
