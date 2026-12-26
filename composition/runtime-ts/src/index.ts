export * from "./types.ts";
export { EngineError, candidateBinaries, compose, coreVersion, findCoreBinary, validateRegistryWithCore } from "./engine.ts";
export { bindHooks, enrichPlan } from "./hooks.ts";
export { capabilitiesByTag, adaptersForCapability, loadRegistry, resolveLegacy, validateRegistry } from "./registry.ts";
export type { LegacyResolution } from "./registry.ts";
