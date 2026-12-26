/** Capability registry loading, structural validation and legacy alias lookup. */

import { readFileSync } from "node:fs";
import type {
  Adapter,
  Axis,
  Capability,
  LegacyDisposition,
  LegacyEntry,
  Registry,
  ValidationResult,
} from "./types.ts";

const AXES: readonly Axis[] = ["S", "U", "F", "I"];
const AUTHORITIES = ["NONE", "INHERIT_ONLY", "CLAIM_SCOPED", "ROOT_AUTHORITY"] as const;
const SIDE_EFFECTS = ["none", "local_readonly", "local_write", "external_write"] as const;
const DISPOSITIONS: readonly LegacyDisposition[] = ["preserved", "merged", "split", "absorbed", "retired"];
const CAPABILITY_DISPOSITIONS: readonly LegacyDisposition[] = ["preserved", "merged", "split", "absorbed"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function axisValueOk(value: unknown): boolean {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1);
}

export function loadRegistry(path: string): Registry {
  const text = readFileSync(path, "utf8");
  const parsed: unknown = JSON.parse(text);
  const result = validateRegistry(parsed);
  if (!result.ok) {
    throw new Error(`invalid capability registry at ${path}:\n- ${result.errors.join("\n- ")}`);
  }
  return parsed as Registry;
}

export function validateRegistry(registry: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isRecord(registry)) {
    return { ok: false, errors: ["registry must be an object"] };
  }
  if (registry["schema_version"] !== "1.0") errors.push("schema_version must be '1.0'");
  if (typeof registry["registry_id"] !== "string" || registry["registry_id"] === "") {
    errors.push("registry_id must be a non-empty string");
  }
  const capabilities = registry["capabilities"];
  const lineage = registry["legacy_lineage"];
  const adapters = registry["adapters"];
  if (!Array.isArray(capabilities)) {
    return { ok: false, errors: [...errors, "capabilities must be an array"] };
  }
  if (!Array.isArray(lineage)) errors.push("legacy_lineage must be an array");
  if (!Array.isArray(adapters)) errors.push("adapters must be an array");
  if (registry["capability_count"] !== capabilities.length) {
    errors.push(`capability_count ${String(registry["capability_count"])} != ${capabilities.length}`);
  }
  if (Array.isArray(lineage) && registry["legacy_skill_count"] !== lineage.length) {
    errors.push(`legacy_skill_count ${String(registry["legacy_skill_count"])} != ${lineage.length}`);
  }

  const authorityRank = registry["authority_rank"];
  const sideEffects = registry["side_effect_order"];
  const defaults = registry["defaults"];
  if (!isRecord(authorityRank)) errors.push("authority_rank must be an object");
  if (!isStringArray(sideEffects)) errors.push("side_effect_order must be a string array");
  if (!isRecord(defaults)) {
    errors.push("defaults must be an object");
  } else {
    const low = defaults["regret_low"];
    const med = defaults["regret_med"];
    if (typeof low !== "number" || typeof med !== "number" || low <= 0 || med <= low) {
      errors.push("defaults.regret_low/regret_med thresholds are invalid");
    }
    if (typeof defaults["max_composition_size"] !== "number" || defaults["max_composition_size"] < 1) {
      errors.push("defaults.max_composition_size must be >= 1");
    }
  }

  const ids = new Set<string>();
  const requiresMap = new Map<string, string[]>();
  capabilities.forEach((raw, index) => {
    const where = `capabilities[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${where} must be an object`);
      return;
    }
    const id = raw["id"];
    if (typeof id !== "string" || !/^[a-z][a-z0-9_]*$/.test(id)) {
      errors.push(`${where}.id must match ^[a-z][a-z0-9_]*$`);
      return;
    }
    if (ids.has(id)) errors.push(`duplicate capability id ${id}`);
    ids.add(id);
    if (typeof raw["title"] !== "string" || raw["title"] === "") errors.push(`${where}.title is empty`);
    if (!isStringArray(raw["tags"]) || (raw["tags"] as string[]).length === 0) {
      errors.push(`${where}.tags must be a non-empty string array`);
    }
    if (!isStringArray(raw["legacy"]) || (raw["legacy"] as string[]).length === 0) {
      errors.push(`${where}.legacy must be a non-empty string array`);
    }
    if (!CAPABILITY_DISPOSITIONS.includes(raw["disposition"] as LegacyDisposition)) {
      errors.push(`${where}.disposition is invalid`);
    }
    if (!(AUTHORITIES as readonly string[]).includes(raw["authority_ceiling"] as string)) {
      errors.push(`${where}.authority_ceiling is invalid`);
    }
    if (!isStringArray(raw["side_effects"]) || (raw["side_effects"] as string[]).length === 0) {
      errors.push(`${where}.side_effects must be a non-empty array`);
    } else {
      for (const effect of raw["side_effects"] as string[]) {
        if (!(SIDE_EFFECTS as readonly string[]).includes(effect)) errors.push(`${where}.side_effects has unknown value ${effect}`);
        if (isStringArray(sideEffects) && !sideEffects.includes(effect)) errors.push(`${where}.side_effects ${effect} not in side_effect_order`);
      }
    }
    const cost = raw["cost"];
    if (!isRecord(cost) || typeof cost["tokens"] !== "number" || typeof cost["minutes"] !== "number" || cost["tokens"] < 0 || cost["minutes"] < 0) {
      errors.push(`${where}.cost tokens/minutes must be non-negative numbers`);
    }
    if (!isStringArray(raw["requires_tools"])) errors.push(`${where}.requires_tools must be a string array`);
    if (!isStringArray(raw["requires_capabilities"])) {
      errors.push(`${where}.requires_capabilities must be a string array`);
    } else {
      requiresMap.set(id, raw["requires_capabilities"] as string[]);
    }
    if (typeof raw["redundancy_key"] !== "string" || raw["redundancy_key"] === "") {
      errors.push(`${where}.redundancy_key must be a non-empty string`);
    }
    const prior = raw["prior"];
    if (!isRecord(prior)) {
      errors.push(`${where}.prior must be an object`);
    } else {
      if (!["PASS", "CHECK", "BLOCK"].includes(prior["p0"] as string)) errors.push(`${where}.prior.p0 is invalid`);
      for (const axis of AXES) {
        if (!axisValueOk(prior[axis])) errors.push(`${where}.prior.${axis} must be within [0,1] or null`);
      }
    }
    const contract = raw["contract"];
    if (!isRecord(contract)) {
      errors.push(`${where}.contract must be an object`);
    } else {
      for (const field of ["inputs", "outputs", "preconditions"] as const) {
        if (!isStringArray(contract[field])) errors.push(`${where}.contract.${field} must be a string array`);
      }
      if (typeof contract["verification_gate"] !== "string" || contract["verification_gate"] === "") {
        errors.push(`${where}.contract.verification_gate is required`);
      }
      if (typeof contract["falsifier"] !== "string" || contract["falsifier"] === "") {
        errors.push(`${where}.contract.falsifier is required`);
      }
    }
  });

  for (const [id, deps] of requiresMap) {
    for (const dep of deps) {
      if (!ids.has(dep)) errors.push(`capability ${id} requires unknown capability ${dep}`);
    }
  }
  // Acyclicity (dependency closure must terminate for every capability).
  const state = new Map<string, number>();
  const visit = (id: string): void => {
    const mark = state.get(id);
    if (mark === 2) return;
    if (mark === 1) {
      errors.push(`dependency cycle detected at ${id}`);
      return;
    }
    state.set(id, 1);
    for (const dep of requiresMap.get(id) ?? []) {
      if (ids.has(dep)) visit(dep);
    }
    state.set(id, 2);
  };
  for (const id of ids) visit(id);

  if (Array.isArray(lineage)) {
    const legacySeen = new Set<string>();
    lineage.forEach((raw, index) => {
      const where = `legacy_lineage[${index}]`;
      if (!isRecord(raw)) {
        errors.push(`${where} must be an object`);
        return;
      }
      if (typeof raw["legacy"] !== "string" || raw["legacy"] === "") errors.push(`${where}.legacy is required`);
      else {
        if (legacySeen.has(raw["legacy"])) errors.push(`${where}.legacy duplicates ${raw["legacy"]}`);
        legacySeen.add(raw["legacy"]);
      }
      if (typeof raw["capability"] !== "string" || !ids.has(raw["capability"])) errors.push(`${where}.capability is unknown`);
      if (!DISPOSITIONS.includes(raw["disposition"] as LegacyDisposition)) errors.push(`${where}.disposition is invalid`);
      if (typeof raw["consumer_obligation"] !== "string" || raw["consumer_obligation"] === "") errors.push(`${where}.consumer_obligation is required`);
    });
  }

  if (Array.isArray(adapters)) {
    const adapterIds = new Set<string>();
    adapters.forEach((raw, index) => {
      const where = `adapters[${index}]`;
      if (!isRecord(raw)) {
        errors.push(`${where} must be an object`);
        return;
      }
      if (typeof raw["id"] !== "string" || raw["id"] === "") errors.push(`${where}.id is required`);
      else {
        if (adapterIds.has(raw["id"])) errors.push(`${where}.id duplicates ${raw["id"]}`);
        adapterIds.add(raw["id"]);
      }
      if (typeof raw["capability"] !== "string" || !ids.has(raw["capability"])) errors.push(`${where}.capability is unknown`);
      if (raw["kind"] !== "external_harness") errors.push(`${where}.kind must be external_harness`);
      for (const field of ["purpose", "command"] as const) {
        if (typeof raw[field] !== "string" || raw[field] === "") errors.push(`${where}.${field} is required`);
      }
    });
  }

  return { ok: errors.length === 0, errors };
}

export interface LegacyResolution {
  query: string;
  matched: "legacy" | "capability";
  legacy: string | null;
  capability: Capability;
  disposition: LegacyDisposition;
  consumer_obligation: string | null;
}

function normalizeName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/^skill[-_]workshop[-_]/, "")
    .replace(/[\s-]+/g, "_");
}

/** Resolve a legacy skill name (or a modern capability id) to its capability contract. */
export function resolveLegacy(registry: Registry, name: string): LegacyResolution | null {
  const norm = normalizeName(name);
  const entry: LegacyEntry | undefined = registry.legacy_lineage.find(
    (e) => normalizeName(e.legacy) === norm,
  );
  if (entry !== undefined) {
    const capability = registry.capabilities.find((c) => c.id === entry.capability);
    if (capability === undefined) return null;
    return {
      query: name,
      matched: "legacy",
      legacy: entry.legacy,
      capability,
      disposition: entry.disposition,
      consumer_obligation: entry.consumer_obligation,
    };
  }
  const capability = registry.capabilities.find((c) => normalizeName(c.id) === norm);
  if (capability === undefined) return null;
  return {
    query: name,
    matched: "capability",
    legacy: null,
    capability,
    disposition: capability.disposition,
    consumer_obligation: null,
  };
}

export function capabilitiesByTag(registry: Registry, tag: string): Capability[] {
  return registry.capabilities.filter((c) => c.tags.includes(tag));
}

export function adaptersForCapability(registry: Registry, capabilityId: string): Adapter[] {
  return registry.adapters.filter((a) => a.capability === capabilityId);
}
