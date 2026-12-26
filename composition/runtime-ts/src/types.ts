/** Shared types for the composition runtime. They mirror `composition/schema/*.json`. */

export type Axis = "S" | "U" | "F" | "I";
export type P0 = "PASS" | "CHECK" | "BLOCK";
export type Verdict = "EXECUTE" | "REVIEW" | "HOLD" | "DROP";
export type LoopDisposition = "KEEP" | "DROP" | "HOLD" | "ARCHIVE";
export type Authority = "NONE" | "INHERIT_ONLY" | "CLAIM_SCOPED" | "ROOT_AUTHORITY";
export type SideEffect = "none" | "local_readonly" | "local_write" | "external_write";
export type LegacyDisposition = "preserved" | "merged" | "split" | "absorbed" | "retired";
export type FeedbackOutcome =
  | "success"
  | "failure"
  | "rework"
  | "over_composition"
  | "budget_overrun"
  | "audit_miss";

export interface Axes {
  S: number | null;
  U: number | null;
  F: number | null;
  I: number | null;
}

export interface Uncertainty {
  axis: Axis;
  lo: number;
  hi: number;
}

export interface CapabilityContract {
  inputs: string[];
  outputs: string[];
  preconditions: string[];
  verification_gate: string;
  falsifier: string;
}

export interface CapabilityPrior {
  p0: P0;
  S: number | null;
  U: number | null;
  F: number | null;
  I: number | null;
}

export interface CapabilityCost {
  cls: "low" | "medium" | "high";
  tokens: number;
  minutes: number;
}

export interface Capability {
  id: string;
  title: string;
  tags: string[];
  legacy: string[];
  disposition: Exclude<LegacyDisposition, "retired">;
  lineage_note: string;
  authority_ceiling: Authority;
  side_effects: SideEffect[];
  cost: CapabilityCost;
  requires_tools: string[];
  requires_capabilities: string[];
  redundancy_key: string;
  prior: CapabilityPrior;
  contract: CapabilityContract;
}

export interface LegacyEntry {
  legacy: string;
  capability: string;
  disposition: LegacyDisposition;
  consumer_obligation: string;
}

export interface Adapter {
  id: string;
  capability: string;
  kind: "external_harness";
  purpose: string;
  command: string;
}

export interface RegistryDefaults {
  p0_if_missing: P0;
  stale_after_days: number;
  max_composition_size: number;
  regret_low: number;
  regret_med: number;
}

export interface Registry {
  schema_version: "1.0";
  registry_id: string;
  date?: string;
  basis?: string;
  legacy_skill_count: number;
  capability_count: number;
  authority_rank: Record<string, number>;
  side_effect_order: SideEffect[];
  defaults: RegistryDefaults;
  capabilities: Capability[];
  legacy_lineage: LegacyEntry[];
  adapters: Adapter[];
}

export interface Judgment {
  p0?: P0;
  axes?: Partial<Record<Axis, number | null>>;
  uncertainty?: Uncertainty | null;
}

export interface OpenLoop {
  id: string;
  title?: string;
  p0?: P0;
  axes?: Partial<Record<Axis, number | null>>;
  uncertainty?: Uncertainty | null;
  blocked_on?: string | null;
  age_days?: number;
  tags?: string[];
  dedupe_key?: string | null;
}

export interface FeedbackState {
  round: number;
  weights: Record<string, number>;
  max_composition_size: number;
  budget_scale: number;
  regret_low: number;
  regret_med: number;
  history?: unknown[];
}

export interface FeedbackDelta {
  capability_id?: string;
  outcome: FeedbackOutcome;
  note?: string;
}

export interface ComposeRequest {
  request_id: string;
  goal: string;
  bottleneck: { id: string; title?: string; tags: string[] };
  open_loops?: OpenLoop[];
  capability_judgments?: Record<string, Judgment>;
  available_tools?: string[];
  permissions: { allowed_side_effects: SideEffect[]; allowed_authority: Authority };
  budget: { tokens: number; minutes: number };
  roles?: { designer?: string | null; skeptical?: string | null; auditor?: string | null } | null;
  feedback_state?: FeedbackState | null;
  feedback_deltas?: FeedbackDelta[];
  /** Runtime only: paths to external harness hooks. Ignored by sw-core. */
  hook_paths?: Record<string, string>;
}

export interface LoopOutcome {
  id: string;
  title: string;
  disposition: LoopDisposition;
  verdict: Verdict | null;
  reason: string;
  max_regret: number | null;
  regret_eff: number | null;
  regret_class: "LOW" | "MED" | "HIGH" | null;
  dominated_by: string | null;
  voi_question: string | null;
  axes: Axes | null;
}

export interface CapabilityEvaluation {
  capability: string;
  verdict: Verdict;
  reason: string;
  regret: number | null;
  regret_eff: number | null;
  regret_class: "LOW" | "MED" | "HIGH" | null;
  dominated_by: string | null;
  voi_question: string | null;
  axes: Axes;
}

export interface TagEvaluation {
  tag: string;
  chosen: string | null;
  candidates: CapabilityEvaluation[];
}

export interface SelectedCapability {
  id: string;
  title: string;
  role: "primary" | "prerequisite";
  covers: string[];
  regret: number | null;
  regret_eff: number | null;
  regret_class: "LOW" | "MED" | "HIGH" | null;
  cost: { tokens: number; minutes: number };
  verification_gate: string;
}

export interface PendingReview {
  capability: string;
  tags: string;
  verdict: "REVIEW";
  reason: string;
  question: string | null;
}

export interface VoiQuestion {
  source: "loop" | "capability";
  id: string;
  question: string;
}

export interface HookRecommendation {
  adapter: string;
  capability: string;
  kind: string;
  purpose: string;
  command: string;
}

export interface M37Block {
  required: boolean;
  complete: boolean;
  present: string[];
  missing: string[];
  violations: string[];
}

export interface Composition {
  status: "COMPOSED" | "HOLD";
  reason: string | null;
  selected: SelectedCapability[];
  uncovered_tags: string[];
  rejected: { capability: string; reason: string }[];
  pruned: { capability: string; reason: string }[];
  pending_review: PendingReview[];
  voi_questions: VoiQuestion[];
  cost: { tokens: number; minutes: number };
  budget: { tokens: number; minutes: number; scale: number };
  max_composition_size: number;
  m37: M37Block;
  tag_evaluations: TagEvaluation[];
  hooks_recommended: HookRecommendation[];
}

export interface FeedbackBlock {
  applied: string[];
  diff: string[];
  state: FeedbackState;
}

export interface Plan {
  schema_version: "1.0";
  request_id: string;
  goal: string;
  pruning_first: boolean;
  pruning: {
    order: "pruning_first";
    loops: LoopOutcome[];
    summary: { keep: number; drop: number; hold: number; archive: number };
  };
  composition: Composition;
  feedback: FeedbackBlock | null;
  receipt: {
    deterministic: boolean;
    engine: { name: string; version: string };
    registry_id: string;
    round: number;
    weights_used: Record<string, number>;
    config: {
      regret_low: number;
      regret_med: number;
      max_composition_size: number;
      budget_scale: number;
      roles_complete: boolean;
    };
  };
}

export interface HookBinding {
  adapter: string;
  capability: string;
  kind: string;
  purpose: string;
  status: "bound" | "unbound";
  path: string | null;
  command: string;
}

export interface EnrichedPlan extends Plan {
  hooks: HookBinding[];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}
