//! Loop feedback: a deterministic state transition from outcome deltas to the
//! next round's weights and composition rules.

use crate::jev::round4;
use crate::json::Json;
use crate::model::{Delta, EngineError, EResult, FeedbackState};

#[derive(Debug, Clone)]
pub struct FeedbackResult {
    pub state: FeedbackState,
    pub applied: Vec<String>,
    pub diff: Vec<String>,
}

const WEIGHT_MIN: f64 = 0.30;
const WEIGHT_MAX: f64 = 1.0;
const SUCCESS_STEP: f64 = 0.05;
const FAILURE_STEP: f64 = 0.15;
const REWORK_STEP: f64 = 0.10;
const MIN_SIZE: u32 = 1;
const MIN_BUDGET_SCALE: f64 = 0.5;
const BUDGET_SCALE_STEP: f64 = 0.1;
const THRESHOLD_STEP: f64 = 0.05;
const THRESHOLD_LOW_FLOOR: f64 = 0.05;
const HISTORY_LIMIT: usize = 50;

pub fn apply_deltas(state: &FeedbackState, deltas: &[Delta], known_capability: &dyn Fn(&str) -> bool) -> EResult<FeedbackResult> {
    if deltas.is_empty() {
        return Ok(FeedbackResult { state: state.clone(), applied: Vec::new(), diff: Vec::new() });
    }
    let mut next = state.clone();
    let mut applied: Vec<String> = Vec::new();
    let mut diff: Vec<String> = Vec::new();
    for delta in deltas {
        if let Some(cap) = &delta.capability_id {
            if !known_capability(cap) {
                return Err(EngineError::new(
                    "invalid_request",
                    format!("feedback delta references unknown capability {cap}"),
                ));
            }
        }
        match delta.outcome.as_str() {
            "success" | "failure" | "rework" => {
                let cap = delta.capability_id.clone().expect("validated capability_id");
                let before = next.weight(&cap);
                let after = match delta.outcome.as_str() {
                    "success" => (before + SUCCESS_STEP).min(WEIGHT_MAX),
                    "failure" => (before - FAILURE_STEP).max(WEIGHT_MIN),
                    _ => (before - REWORK_STEP).max(WEIGHT_MIN),
                };
                let after = round4(after);
                if after >= 1.0 {
                    next.weights.remove(&cap);
                } else {
                    next.weights.insert(cap.clone(), after);
                }
                applied.push(format!("{}:{}", delta.outcome, cap));
                diff.push(format!("weight:{cap}:{before}->{after}"));
            }
            "over_composition" => {
                let before = next.max_composition_size;
                let after = before.saturating_sub(1).max(MIN_SIZE);
                next.max_composition_size = after;
                applied.push("over_composition".into());
                diff.push(format!("max_composition_size:{before}->{after}"));
            }
            "budget_overrun" => {
                let before = next.budget_scale;
                let after = round4((before - BUDGET_SCALE_STEP).max(MIN_BUDGET_SCALE));
                next.budget_scale = after;
                applied.push("budget_overrun".into());
                diff.push(format!("budget_scale:{before}->{after}"));
            }
            "audit_miss" => {
                let before_low = next.regret_low;
                let before_med = next.regret_med;
                let after_low = round4((before_low - THRESHOLD_STEP).max(THRESHOLD_LOW_FLOOR));
                let after_med = round4((before_med - THRESHOLD_STEP).max(after_low + THRESHOLD_STEP));
                next.regret_low = after_low;
                next.regret_med = after_med;
                applied.push("audit_miss".into());
                diff.push(format!("regret_low:{before_low}->{after_low}"));
                diff.push(format!("regret_med:{before_med}->{after_med}"));
            }
            other => {
                return Err(EngineError::new("invalid_request", format!("unknown feedback outcome {other}")));
            }
        }
    }
    next.round = state.round + 1;
    next.history.push(Json::obj(vec![
        ("round", Json::n(next.round as f64)),
        ("applied", Json::Arr(applied.iter().map(|s| Json::s(s.clone())).collect())),
    ]));
    if next.history.len() > HISTORY_LIMIT {
        let drop = next.history.len() - HISTORY_LIMIT;
        next.history.drain(0..drop);
    }
    Ok(FeedbackResult { state: next, applied, diff })
}

pub fn state_to_json(state: &FeedbackState) -> Json {
    let weights = state
        .weights
        .iter()
        .map(|(k, v)| (k.clone(), Json::n(*v)))
        .collect::<Vec<_>>();
    Json::obj(vec![
        ("round", Json::n(state.round as f64)),
        ("weights", Json::Obj(weights)),
        ("max_composition_size", Json::n(state.max_composition_size as f64)),
        ("budget_scale", Json::n(state.budget_scale)),
        ("regret_low", Json::n(state.regret_low)),
        ("regret_med", Json::n(state.regret_med)),
        ("history", Json::Arr(state.history.clone())),
    ])
}
