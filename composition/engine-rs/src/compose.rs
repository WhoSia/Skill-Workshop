//! Deterministic pruning-first composer: loop triage, non-compensatory gates,
//! per-tag M8 selection, dependency closure, redundancy and budget pruning.

use crate::feedback::{apply_deltas, state_to_json};
use crate::graph;
use crate::jev::{evaluate_entry, round4, Entry};
use crate::json::Json;
use crate::model::*;
use crate::prune::{triage_loops, LoopOutcome, TriageCtx};
use std::collections::BTreeMap;

const ENGINE_NAME: &str = "sw-core";
const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone)]
struct CapEval {
    id: String,
    verdict: &'static str,
    reason: String,
    regret: Option<f64>,
    regret_eff: Option<f64>,
    regret_class: Option<&'static str>,
    dominated_by: Option<String>,
    voi_question: Option<String>,
    axes: Axes,
}

fn cap_eval_json(e: &CapEval) -> Json {
    Json::obj(vec![
        ("capability", Json::s(e.id.clone())),
        ("verdict", Json::s(e.verdict)),
        ("reason", Json::s(e.reason.clone())),
        ("regret", Json::opt_num(e.regret)),
        ("regret_eff", Json::opt_num(e.regret_eff)),
        ("regret_class", Json::opt_str(e.regret_class.map(|s| s.to_string()))),
        ("dominated_by", Json::opt_str(e.dominated_by.clone())),
        ("voi_question", Json::opt_str(e.voi_question.clone())),
        ("axes", e.axes.to_json()),
    ])
}

fn loop_outcome_json(o: &LoopOutcome) -> Json {
    Json::obj(vec![
        ("id", Json::s(o.id.clone())),
        ("title", Json::s(o.title.clone())),
        ("disposition", Json::s(o.disposition)),
        ("verdict", Json::opt_str(o.verdict.map(|v| v.to_string()))),
        ("reason", Json::s(o.reason.clone())),
        ("max_regret", Json::opt_num(o.regret)),
        ("regret_eff", Json::opt_num(o.regret_eff)),
        ("regret_class", Json::opt_str(o.regret_class.map(|s| s.to_string()))),
        ("dominated_by", Json::opt_str(o.dominated_by.clone())),
        ("voi_question", Json::opt_str(o.voi_question.clone())),
        ("axes", match o.axes {
            Some(a) => a.to_json(),
            None => Json::Null,
        }),
    ])
}

struct GateResult {
    ok: bool,
    reasons: Vec<String>,
    closure: Vec<String>,
}

fn gate_capability(reg: &Registry, req: &Request, id: &str) -> GateResult {
    let mut reasons: Vec<String> = Vec::new();
    let cap = match reg.cap(id) {
        Some(c) => c,
        None => return GateResult { ok: false, reasons: vec![format!("unknown_capability:{id}")], closure: Vec::new() },
    };
    for tool in &cap.requires_tools {
        if !req.available_tools.iter().any(|t| t == tool) {
            reasons.push(format!("missing_tool:{tool}"));
        }
    }
    for effect in &cap.side_effects {
        if !req.permissions.allowed_side_effects.iter().any(|e| e == effect) {
            reasons.push(format!("side_effect_not_allowed:{effect}"));
        }
    }
    let cap_rank = reg.authority_rank_of(&cap.authority_ceiling).unwrap_or(i64::MAX);
    let allowed_rank = reg.authority_rank_of(&req.permissions.allowed_authority).unwrap_or(i64::MIN);
    if cap_rank > allowed_rank {
        reasons.push(format!("authority_exceeds_permission:{}", cap.authority_ceiling));
    }
    let closure = match graph::closure(reg, id) {
        Ok(c) => c,
        Err(e) => {
            let reason = if e.code == "registry_cycle" {
                format!("cycle_detected:{}", e.message)
            } else {
                format!("missing_prerequisite:{}", e.message)
            };
            return GateResult { ok: false, reasons: vec![reason], closure: Vec::new() };
        }
    };
    for cid in &closure {
        if cid == id {
            continue;
        }
        if let Some(dep) = reg.cap(cid) {
            for tool in &dep.requires_tools {
                if !req.available_tools.iter().any(|t| t == tool) {
                    reasons.push(format!("prerequisite_blocked:{cid}:missing_tool:{tool}"));
                }
            }
            for effect in &dep.side_effects {
                if !req.permissions.allowed_side_effects.iter().any(|e| e == effect) {
                    reasons.push(format!("prerequisite_blocked:{cid}:side_effect_not_allowed:{effect}"));
                }
            }
            let dep_rank = reg.authority_rank_of(&dep.authority_ceiling).unwrap_or(i64::MAX);
            if dep_rank > allowed_rank {
                reasons.push(format!("prerequisite_blocked:{cid}:authority_exceeds_permission:{}", dep.authority_ceiling));
            }
        }
    }
    GateResult { ok: reasons.is_empty(), reasons, closure }
}

fn effective_inputs(reg: &Registry, req: &Request, id: &str) -> (String, Axes, Option<Uncertainty>) {
    let cap = reg.cap(id).expect("known capability");
    let mut p0 = cap.p0_prior.clone();
    let mut axes = cap.prior;
    let mut uncertainty = None;
    if let Some(j) = req.judgments.get(id) {
        if let Some(p) = &j.p0 {
            p0 = p.clone();
        }
        axes = j.axes.apply(axes);
        uncertainty = j.uncertainty;
    }
    (p0, axes, uncertainty)
}

fn submission_batch(reg: &Registry) -> Vec<(String, String)> {
    // registry adapters: (adapter id, capability)
    reg.adapters.iter().map(|a| (a.id.clone(), a.capability.clone())).collect()
}

pub fn compose(registry_json: &Json, request_json: &Json) -> EResult<Json> {
    let reg = parse_registry(registry_json)?;
    let req = parse_request(request_json, &reg)?;

    // Loop feedback state transition (deterministic; no deltas means no change).
    let base_state = req.feedback_state.clone().unwrap_or_else(|| FeedbackState::fresh(&reg.defaults));
    let fb = apply_deltas(&base_state, &req.feedback_deltas, &|id| reg.cap(id).is_some())?;
    let state = &fb.state;

    // M37 three-role hook.
    let role_check = match &req.roles {
        Some(r) => r.check(),
        None => RoleCheck {
            complete: false,
            present: Vec::new(),
            missing: vec!["designer".into(), "skeptical".into(), "auditor".into()],
            violations: Vec::new(),
        },
    };
    let roles_complete = role_check.complete;

    // 1) Pruning-first: triage existing open loops.
    let loop_outcomes = triage_loops(
        &req.open_loops,
        &TriageCtx {
            bottleneck_tags: &req.bottleneck.tags,
            roles_complete,
            state,
            defaults: &reg.defaults,
        },
    );
    let mut loop_counts: BTreeMap<&'static str, usize> = BTreeMap::new();
    for o in &loop_outcomes {
        *loop_counts.entry(o.disposition).or_insert(0) += 1;
    }
    let pruning_json = Json::obj(vec![
        ("order", Json::s("pruning_first")),
        ("loops", Json::Arr(loop_outcomes.iter().map(loop_outcome_json).collect())),
        (
            "summary",
            Json::obj(vec![
                ("keep", Json::n(*loop_counts.get("KEEP").unwrap_or(&0) as f64)),
                ("drop", Json::n(*loop_counts.get("DROP").unwrap_or(&0) as f64)),
                ("hold", Json::n(*loop_counts.get("HOLD").unwrap_or(&0) as f64)),
                ("archive", Json::n(*loop_counts.get("ARCHIVE").unwrap_or(&0) as f64)),
            ]),
        ),
    ]);

    // 2) Capability gates and per-tag M8 selection.
    let mut required_tags: Vec<String> = Vec::new();
    for t in &req.bottleneck.tags {
        if !required_tags.contains(t) {
            required_tags.push(t.clone());
        }
    }
    let mut gate_map: BTreeMap<String, GateResult> = BTreeMap::new();
    for cap in &reg.capabilities {
        gate_map.insert(cap.id.clone(), gate_capability(&reg, &req, &cap.id));
    }

    let mut rejected: BTreeMap<String, String> = BTreeMap::new();
    for cap in &reg.capabilities {
        let gate = &gate_map[&cap.id];
        if !gate.ok {
            rejected.insert(cap.id.clone(), gate.reasons.join("; "));
        }
    }

    // Evaluation per capability (evaluated inside each tag pool it belongs to).
    let mut evals_by_id: BTreeMap<String, CapEval> = BTreeMap::new();
    let mut tag_json: Vec<Json> = Vec::new();
    let mut chosen_by_tag: Vec<(String, String)> = Vec::new();
    let mut unresolved_tags: Vec<String> = Vec::new();
    let mut pending_review: Vec<Json> = Vec::new();
    let mut voi_questions: Vec<Json> = Vec::new();
    let mut voi_texts: Vec<String> = Vec::new();

    for o in &loop_outcomes {
        if let Some(q) = &o.voi_question {
            if !voi_texts.contains(q) {
                voi_texts.push(q.clone());
                voi_questions.push(Json::obj(vec![
                    ("source", Json::s("loop")),
                    ("id", Json::s(o.id.clone())),
                    ("question", Json::s(q.clone())),
                ]));
            }
        }
    }

    for tag in &required_tags {
        let pool_ids: Vec<String> = reg
            .capabilities
            .iter()
            .filter(|c| c.tags.iter().any(|t| t == tag))
            .filter(|c| gate_map[&c.id].ok)
            .map(|c| c.id.clone())
            .collect();
        if pool_ids.is_empty() {
            unresolved_tags.push(tag.clone());
            tag_json.push(Json::obj(vec![
                ("tag", Json::s(tag.clone())),
                ("chosen", Json::Null),
                ("candidates", Json::Arr(Vec::new())),
            ]));
            continue;
        }
        let entries: Vec<Entry> = pool_ids
            .iter()
            .map(|id| {
                let (p0, axes, uncertainty) = effective_inputs(&reg, &req, id);
                Entry { id: id.clone(), axes, p0, uncertainty, weight: state.weight(id) }
            })
            .collect();
        let mut evals: Vec<CapEval> = Vec::new();
        for (idx, id) in pool_ids.iter().enumerate() {
            let ev = evaluate_entry(&entries, idx, roles_complete, state.regret_low, state.regret_med);
            let e = CapEval {
                id: id.clone(),
                verdict: ev.verdict,
                reason: ev.reason,
                regret: ev.regret,
                regret_eff: ev.regret_eff,
                regret_class: ev.regret_class,
                dominated_by: ev.dominated_by,
                voi_question: ev.voi_question,
                axes: entries[idx].axes,
            };
            if let Some(q) = &e.voi_question {
                if !voi_texts.contains(q) {
                    voi_texts.push(q.clone());
                    voi_questions.push(Json::obj(vec![
                        ("source", Json::s("capability")),
                        ("id", Json::s(e.id.clone())),
                        ("question", Json::s(q.clone())),
                    ]));
                }
            }
            // Keep the best verdict an id reaches across tags: EXECUTE > REVIEW > HOLD > DROP.
            let replace = match evals_by_id.get(id) {
                None => true,
                Some(prev) => verdict_rank(e.verdict) > verdict_rank(prev.verdict),
            };
            if replace {
                evals_by_id.insert(id.clone(), e.clone());
            }
            evals.push(e);
        }
        // Deterministic winner among EXECUTE candidates: regret_eff, then higher I, then id.
        let mut executable: Vec<&CapEval> = evals.iter().filter(|e| e.verdict == "EXECUTE").collect();
        executable.sort_by(|a, b| {
            a.regret_eff
                .unwrap_or(f64::MAX)
                .partial_cmp(&b.regret_eff.unwrap_or(f64::MAX))
                .unwrap()
                .then_with(|| {
                    let ai = a.axes.axis('I').unwrap_or(-1.0);
                    let bi = b.axes.axis('I').unwrap_or(-1.0);
                    bi.partial_cmp(&ai).unwrap()
                })
                .then_with(|| a.id.cmp(&b.id))
        });
        let chosen = executable.first().map(|e| e.id.clone());
        if let Some(cid) = &chosen {
            chosen_by_tag.push((tag.clone(), cid.clone()));
        } else {
            unresolved_tags.push(tag.clone());
        }
        for e in &evals {
            if e.verdict == "REVIEW" {
                pending_review.push(Json::obj(vec![
                    ("capability", Json::s(e.id.clone())),
                    ("tags", Json::s(tag.clone())),
                    ("verdict", Json::s("REVIEW")),
                    ("reason", Json::s(e.reason.clone())),
                    ("question", Json::opt_str(e.voi_question.clone())),
                ]));
            }
        }
        tag_json.push(Json::obj(vec![
            ("tag", Json::s(tag.clone())),
            ("chosen", Json::opt_str(chosen.clone())),
            ("candidates", Json::Arr(evals.iter().map(cap_eval_json).collect())),
        ]));
    }

    // 3) Build the candidate composition (only when every required tag has an EXECUTE winner).
    let mut selected_ids: Vec<String> = Vec::new(); // order = tag order, then prerequisites
    let mut primary_ids: Vec<String> = Vec::new();
    let status: &'static str;
    let mut comp_reason: Option<String> = None;
    let mut pruned_json: Vec<Json> = Vec::new();
    let mut uncovered: Vec<String> = Vec::new();
    let mut size_exceeded = false;
    let mut budget_exceeded = false;

    if !unresolved_tags.is_empty() {
        status = "HOLD";
        comp_reason = Some(if pending_review.is_empty() { "no_admissible_capability".into() } else { "awaiting_review".into() });
        uncovered = unresolved_tags.clone();
    } else {
        for (_tag, cid) in &chosen_by_tag {
            let closure = gate_map[cid].closure.clone();
            for member in closure {
                if !selected_ids.contains(&member) {
                    selected_ids.push(member);
                }
            }
            if !primary_ids.contains(cid) {
                primary_ids.push(cid.clone());
            }
        }

        // Redundancy: two selected capabilities with the same redundancy_key cannot coexist.
        let mut by_key: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for id in &selected_ids {
            let cap = reg.cap(id).unwrap();
            by_key.entry(cap.redundancy_key.clone()).or_default().push(id.clone());
        }
        for (_k, members) in &by_key {
            if members.len() < 2 {
                continue;
            }
            let mut ranked = members.clone();
            ranked.sort_by(|a, b| {
                let pa = primary_ids.contains(a);
                let pb = primary_ids.contains(b);
                pb.cmp(&pa)
                    .then_with(|| rank_key(&evals_by_id, &reg, a).partial_cmp(&rank_key(&evals_by_id, &reg, b)).unwrap())
                    .then_with(|| a.cmp(b))
            });
            let kept = ranked[0].clone();
            for other in &ranked[1..] {
                let needed = selected_ids.iter().any(|s| s != other && gate_map[s].closure.contains(other));
                if needed {
                    continue;
                }
                selected_ids.retain(|x| x != other);
                primary_ids.retain(|x| x != other);
                rejected.insert(other.clone(), format!("redundant_with:{kept}"));
                pruned_json.push(Json::obj(vec![
                    ("capability", Json::s(other.clone())),
                    ("reason", Json::s(format!("redundant_with:{kept}"))),
                ]));
            }
        }

        // Budget and composition-size pruning (drop the worst-ranked removable leaf first).
        let tokens_eff = round4(req.budget.tokens * state.budget_scale);
        let minutes_eff = round4(req.budget.minutes * state.budget_scale);
        let max_size = state.max_composition_size as usize;
        loop {
            let total_tokens: f64 = selected_ids.iter().map(|id| reg.cap(id).unwrap().cost_tokens).sum();
            let total_minutes: f64 = selected_ids.iter().map(|id| reg.cap(id).unwrap().cost_minutes).sum();
            let over_size = selected_ids.len() > max_size;
            let over_budget = total_tokens > tokens_eff || total_minutes > minutes_eff;
            if !over_size && !over_budget {
                break;
            }
            if over_size {
                size_exceeded = true;
            }
            if over_budget {
                budget_exceeded = true;
            }
            // A prerequisite of another selected capability is not removable.
            let mut required_by_other: Vec<String> = Vec::new();
            for s in &selected_ids {
                for p in &gate_map[s].closure {
                    if p != s {
                        required_by_other.push(p.clone());
                    }
                }
            }
            let mut removable: Vec<String> =
                selected_ids.iter().filter(|id| !required_by_other.contains(id)).cloned().collect();
            if removable.is_empty() {
                break;
            }
            removable.sort_by(|a, b| {
                rank_key(&evals_by_id, &reg, a)
                    .partial_cmp(&rank_key(&evals_by_id, &reg, b))
                    .unwrap()
                    .then_with(|| a.cmp(b))
            });
            let victim = removable.last().unwrap().clone();
            selected_ids.retain(|x| x != &victim);
            primary_ids.retain(|x| x != &victim);
            pruned_json.push(Json::obj(vec![
                ("capability", Json::s(victim.clone())),
                ("reason", Json::s(if over_size { "composition_limit_pruned" } else { "budget_pruned" })),
            ]));
        }

        for tag in &required_tags {
            let covered = selected_ids
                .iter()
                .any(|id| reg.cap(id).unwrap().tags.iter().any(|t| t == tag));
            if !covered {
                uncovered.push(tag.clone());
            }
        }
        if uncovered.is_empty() {
            status = "COMPOSED";
        } else {
            status = "HOLD";
            comp_reason = Some(if size_exceeded {
                "composition_limit_pruned".into()
            } else if budget_exceeded {
                "budget_pruned".into()
            } else {
                "uncovered_tags".into()
            });
        }
    }

    // Capability rejected/loser reasons (gate failures already recorded).
    for tag_obj in &tag_json {
        let tag = tag_obj.get("tag").and_then(Json::as_str).unwrap_or("");
        let chosen = tag_obj.get("chosen").and_then(Json::as_str);
        if let Some(cands) = tag_obj.get("candidates").and_then(Json::as_arr) {
            for c in cands {
                let cid = c.get("capability").and_then(Json::as_str).unwrap_or("");
                let verdict = c.get("verdict").and_then(Json::as_str).unwrap_or("");
                if rejected.contains_key(cid) || selected_ids.iter().any(|s| s == cid) {
                    continue;
                }
                let reason = c.get("reason").and_then(Json::as_str).unwrap_or("");
                if verdict == "EXECUTE" {
                    if let Some(ch) = chosen {
                        if ch != cid {
                            rejected.insert(cid.to_string(), format!("outranked_on:{tag}:by:{ch}"));
                        }
                    }
                } else {
                    rejected.insert(cid.to_string(), format!("{reason}@tag:{tag}"));
                }
            }
        }
    }

    // Selected entries.
    let mut selected_json: Vec<Json> = Vec::new();
    let mut total_tokens = 0.0f64;
    let mut total_minutes = 0.0f64;
    let mut selected_set: Vec<String> = Vec::new();
    let mut hooks_recommended: Vec<Json> = Vec::new();
    for id in &selected_ids {
        let cap = reg.cap(id).unwrap();
        let ev = evals_by_id.get(id);
        let covers: Vec<Json> = required_tags
            .iter()
            .filter(|t| cap.tags.iter().any(|x| x == *t))
            .map(|t| Json::s(t.clone()))
            .collect();
        total_tokens += cap.cost_tokens;
        total_minutes += cap.cost_minutes;
        selected_set.push(id.clone());
        selected_json.push(Json::obj(vec![
            ("id", Json::s(id.clone())),
            ("title", Json::s(cap.title.clone())),
            ("role", Json::s(if primary_ids.contains(id) { "primary" } else { "prerequisite" })),
            ("covers", Json::Arr(covers)),
            ("regret", Json::opt_num(ev.and_then(|e| e.regret))),
            ("regret_eff", Json::opt_num(ev.and_then(|e| e.regret_eff))),
            ("regret_class", Json::opt_str(ev.and_then(|e| e.regret_class).map(|s| s.to_string()))),
            ("cost", Json::obj(vec![("tokens", Json::n(cap.cost_tokens)), ("minutes", Json::n(cap.cost_minutes))])),
            ("verification_gate", Json::s(cap.verification_gate.clone())),
        ]));
    }
    for (adapter_id, cap_id) in submission_batch(&reg) {
        if selected_set.contains(&cap_id) {
            if let Some(ad) = reg.adapters.iter().find(|a| a.id == adapter_id) {
                hooks_recommended.push(Json::obj(vec![
                    ("adapter", Json::s(ad.id.clone())),
                    ("capability", Json::s(ad.capability.clone())),
                    ("kind", Json::s(ad.kind.clone())),
                    ("purpose", Json::s(ad.purpose.clone())),
                    ("command", Json::s(ad.command.clone())),
                ]));
            }
        }
    }

    let rejected_json: Vec<Json> = rejected
        .iter()
        .map(|(id, reason)| Json::obj(vec![("capability", Json::s(id.clone())), ("reason", Json::s(reason.clone()))]))
        .collect();

    let m37_json = Json::obj(vec![
        ("required", Json::b(true)),
        ("complete", Json::b(roles_complete)),
        ("present", Json::Arr(role_check.present.iter().map(|s| Json::s(s.clone())).collect())),
        ("missing", Json::Arr(role_check.missing.iter().map(|s| Json::s(s.clone())).collect())),
        ("violations", Json::Arr(role_check.violations.iter().map(|s| Json::s(s.clone())).collect())),
    ]);

    let tokens_eff = round4(req.budget.tokens * state.budget_scale);
    let minutes_eff = round4(req.budget.minutes * state.budget_scale);

    let composition_json = Json::obj(vec![
        ("status", Json::s(status)),
        ("reason", Json::opt_str(comp_reason)),
        ("selected", Json::Arr(selected_json)),
        ("uncovered_tags", Json::Arr(uncovered.iter().map(|t| Json::s(t.clone())).collect())),
        ("rejected", Json::Arr(rejected_json)),
        ("pruned", Json::Arr(pruned_json)),
        ("pending_review", Json::Arr(pending_review)),
        ("voi_questions", Json::Arr(voi_questions)),
        ("cost", Json::obj(vec![("tokens", Json::n(total_tokens)), ("minutes", Json::n(total_minutes))])),
        (
            "budget",
            Json::obj(vec![
                ("tokens", Json::n(tokens_eff)),
                ("minutes", Json::n(minutes_eff)),
                ("scale", Json::n(state.budget_scale)),
            ]),
        ),
        ("max_composition_size", Json::n(state.max_composition_size as f64)),
        ("m37", m37_json),
        ("tag_evaluations", Json::Arr(tag_json)),
        ("hooks_recommended", Json::Arr(hooks_recommended)),
    ]);

    let feedback_json = if req.feedback_deltas.is_empty() {
        Json::Null
    } else {
        Json::obj(vec![
            ("applied", Json::Arr(fb.applied.iter().map(|s| Json::s(s.clone())).collect())),
            ("diff", Json::Arr(fb.diff.iter().map(|s| Json::s(s.clone())).collect())),
            ("state", state_to_json(state)),
        ])
    };

    let weights_used = Json::Obj(
        state
            .weights
            .iter()
            .map(|(k, v)| (k.clone(), Json::n(*v)))
            .collect::<Vec<_>>(),
    );

    let receipt_json = Json::obj(vec![
        ("deterministic", Json::b(true)),
        ("engine", Json::obj(vec![("name", Json::s(ENGINE_NAME)), ("version", Json::s(ENGINE_VERSION))])),
        ("registry_id", Json::s(reg.registry_id.clone())),
        ("round", Json::n(state.round as f64)),
        ("weights_used", weights_used),
        (
            "config",
            Json::obj(vec![
                ("regret_low", Json::n(state.regret_low)),
                ("regret_med", Json::n(state.regret_med)),
                ("max_composition_size", Json::n(state.max_composition_size as f64)),
                ("budget_scale", Json::n(state.budget_scale)),
                ("roles_complete", Json::b(roles_complete)),
            ]),
        ),
    ]);

    Ok(Json::obj(vec![
        ("schema_version", Json::s("1.0")),
        ("request_id", Json::s(req.request_id.clone())),
        ("goal", Json::s(req.goal.clone())),
        ("pruning_first", Json::b(true)),
        ("pruning", pruning_json),
        ("composition", composition_json),
        ("feedback", feedback_json),
        ("receipt", receipt_json),
    ]))
}

fn verdict_rank(v: &str) -> u8 {
    match v {
        "EXECUTE" => 4,
        "REVIEW" => 3,
        "HOLD" => 2,
        _ => 1,
    }
}

/// Worst-first sort key: larger regret is worse, higher I is better (so more
/// negative is worse), lowercase id breaks ties.
fn rank_key(evals: &BTreeMap<String, CapEval>, reg: &Registry, id: &str) -> (f64, f64, String) {
    let regret = evals.get(id).and_then(|e| e.regret_eff).unwrap_or(9.0);
    let axes = evals
        .get(id)
        .map(|e| e.axes)
        .unwrap_or_else(|| reg.cap(id).map(|c| c.prior).unwrap_or_default());
    let i = axes.axis('I').unwrap_or(-1.0);
    (regret, -i, id.to_string())
}
