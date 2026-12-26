/** Optional external-harness hook binding. Hooks are recommended by sw-core and
 * bound here without making the composer depend on any harness being present. */

import { existsSync } from "node:fs";
import type { EnrichedPlan, HookBinding, Plan } from "./types.ts";

export function bindHooks(
  plan: Plan,
  requestHookPaths: Record<string, string> = {},
  env: NodeJS.ProcessEnv = process.env,
): HookBinding[] {
  return plan.composition.hooks_recommended.map((recommendation) => {
    const fromEnv = env[`SW_HOOK_${recommendation.adapter.toUpperCase()}`];
    const candidate = requestHookPaths[recommendation.adapter] ?? (fromEnv !== undefined && fromEnv !== "" ? fromEnv : null);
    const bound = candidate !== null && existsSync(candidate);
    const command = recommendation.command.split("{path}").join(candidate ?? "{path}");
    return {
      adapter: recommendation.adapter,
      capability: recommendation.capability,
      kind: recommendation.kind,
      purpose: recommendation.purpose,
      status: bound ? "bound" : "unbound",
      path: bound ? candidate : null,
      command,
    };
  });
}

export function enrichPlan(
  plan: Plan,
  requestHookPaths: Record<string, string> | undefined,
  env: NodeJS.ProcessEnv = process.env,
): EnrichedPlan {
  return { ...plan, hooks: bindHooks(plan, requestHookPaths ?? {}, env) };
}
