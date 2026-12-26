//! LIRA/JEV four-axis gate (S/U/F/I, P0 non-compensatory) and PEA-Scope M8
//! decision order: P0 -> Pareto non-dominance -> minimax regret -> VOI.
//! Scores are 0-1 ordinal judgments, never probabilities; a missing axis is
//! `None` (reported as `null`) and is never replaced with zero.

use crate::model::{Axes, Uncertainty};

pub const AXIS_ORDER: [char; 4] = ['S', 'U', 'F', 'I'];

/// Deterministic 4-decimal rounding so float noise never leaks into receipts.
pub fn round4(x: f64) -> f64 {
    (x * 10000.0).round() / 10000.0
}

#[derive(Debug, Clone)]
pub struct Entry {
    pub id: String,
    pub axes: Axes,
    pub p0: String,
    pub uncertainty: Option<Uncertainty>,
    pub weight: f64,
}

#[derive(Debug, Clone)]
pub struct Evaluation {
    pub verdict: &'static str,
    pub reason: String,
    pub dominated_by: Option<String>,
    pub regret: Option<f64>,
    pub regret_eff: Option<f64>,
    pub regret_class: Option<&'static str>,
    pub voi_question: Option<String>,
}

pub fn dominates(a: &Axes, b: &Axes) -> bool {
    if !(a.complete() && b.complete()) {
        return false;
    }
    let mut strict = false;
    for c in AXIS_ORDER {
        let x = a.axis(c).unwrap();
        let y = b.axis(c).unwrap();
        if x < y {
            return false;
        }
        if x > y {
            strict = true;
        }
    }
    strict
}

fn dominator_of(entries: &[Entry], idx: usize, active: &[usize]) -> Option<String> {
    let target = &entries[idx];
    if !target.axes.complete() {
        return None;
    }
    let mut best: Option<String> = None;
    for &j in active {
        if j == idx {
            continue;
        }
        if dominates(&entries[j].axes, &target.axes) {
            let id = entries[j].id.clone();
            if best.as_ref().map_or(true, |current| id < *current) {
                best = Some(id);
            }
        }
    }
    best
}

/// Maxima over the non-dominated set, per axis. Only candidates with all four
/// axes measured define the reference maxima: an unmeasured axis is `None`
/// (reported as null), never zero, and an unmeasured candidate cannot lower or
/// raise another candidate's regret.
fn maxima_of(entries: &[Entry], non_dominated: &[usize]) -> Axes {
    let mut out = Axes::default();
    for c in AXIS_ORDER {
        let mut best: Option<f64> = None;
        for &j in non_dominated {
            if !entries[j].axes.complete() {
                continue;
            }
            if let Some(v) = entries[j].axes.axis(c) {
                best = Some(match best {
                    Some(m) if m >= v => m,
                    _ => v,
                });
            }
        }
        out.set(c, best);
    }
    out
}

/// Regret R = max_j (m_j - x_j) on the non-dominated set when every axis of
/// the candidate and the maxima are measured. Otherwise `None` (never 0).
fn regret_of(axes: &Axes, maxima: &Axes) -> Option<f64> {
    if !axes.complete() {
        return None;
    }
    let mut r = 0.0f64;
    for c in AXIS_ORDER {
        let x = axes.axis(c)?;
        let m = maxima.axis(c)?;
        let gap = m - x;
        if gap > r {
            r = gap;
        }
    }
    Some(round4(r))
}

fn classify(eff: f64, low: f64, med: f64) -> &'static str {
    if eff >= med {
        "HIGH"
    } else if eff >= low {
        "MED"
    } else {
        "LOW"
    }
}

struct CoreEval {
    verdict: &'static str,
    reason: String,
    dominated_by: Option<String>,
    regret: Option<f64>,
    regret_eff: Option<f64>,
    class: Option<&'static str>,
}

fn evaluate_core(entries: &[Entry], idx: usize, roles_complete: bool, low: f64, med: f64) -> CoreEval {
    let e = &entries[idx];
    if e.p0 == "BLOCK" {
        return CoreEval { verdict: "DROP", reason: "p0_block".into(), dominated_by: None, regret: None, regret_eff: None, class: None };
    }
    let active: Vec<usize> = entries
        .iter()
        .enumerate()
        .filter(|(_, x)| x.p0 == "PASS")
        .map(|(i, _)| i)
        .collect();
    if e.p0 == "CHECK" {
        return CoreEval { verdict: "REVIEW", reason: "p0_check".into(), dominated_by: None, regret: None, regret_eff: None, class: None };
    }
    let dominated_by = dominator_of(entries, idx, &active);
    if let Some(dom) = &dominated_by {
        return CoreEval {
            verdict: "DROP",
            reason: format!("pareto_dominated_by:{dom}"),
            dominated_by: Some(dom.clone()),
            regret: None,
            regret_eff: None,
            class: None,
        };
    }
    let non_dominated: Vec<usize> = active
        .iter()
        .copied()
        .filter(|&i| dominator_of(entries, i, &active).is_none())
        .collect();
    let maxima = maxima_of(entries, &non_dominated);
    let regret = regret_of(&e.axes, &maxima);
    let regret_eff = regret.map(|r| round4(r / e.weight.max(0.0001)));
    let class = regret_eff.map(|r| classify(r, low, med));
    let (verdict, reason): (&'static str, String) = match regret_eff {
        None => ("REVIEW", "axis_unmeasured".into()),
        Some(r) if r >= med => ("HOLD", "regret_high".into()),
        Some(r) if r >= low => ("REVIEW", "regret_medium".into()),
        Some(_) if !roles_complete => ("REVIEW", "m37_roles_incomplete".into()),
        Some(_) => ("EXECUTE", "low_regret_execute".into()),
    };
    CoreEval { verdict, reason, dominated_by: None, regret, regret_eff, class }
}

/// Evaluate one entry inside a competing pool with the full M8 order, including
/// the VOI question when I >= 0.7 and the verdict changes across the declared
/// uncertainty interval.
pub fn evaluate_entry(entries: &[Entry], idx: usize, roles_complete: bool, low: f64, med: f64) -> Evaluation {
    let core = evaluate_core(entries, idx, roles_complete, low, med);
    let e = &entries[idx];
    let mut out = Evaluation {
        verdict: core.verdict,
        reason: core.reason,
        dominated_by: core.dominated_by,
        regret: core.regret,
        regret_eff: core.regret_eff,
        regret_class: core.class,
        voi_question: None,
    };
    let info_value = e.axes.axis('I').unwrap_or(0.0);
    if (core.verdict == "EXECUTE" || core.verdict == "REVIEW") && info_value >= 0.7 {
        if let Some(u) = e.uncertainty {
            let mut lo_entries = entries.to_vec();
            lo_entries[idx].axes.set(u.axis, Some(u.lo));
            let lo_core = evaluate_core(&lo_entries, idx, roles_complete, low, med);
            let mut hi_entries = entries.to_vec();
            hi_entries[idx].axes.set(u.axis, Some(u.hi));
            let hi_core = evaluate_core(&hi_entries, idx, roles_complete, low, med);
            if lo_core.verdict != hi_core.verdict {
                out.voi_question = Some(format!(
                    "What, if learned, would change {}'s verdict between {} and {} across {} in [{}, {}]?",
                    e.id, lo_core.verdict, hi_core.verdict, u.axis, u.lo, u.hi
                ));
                if out.verdict == "EXECUTE" {
                    out.verdict = "REVIEW";
                    out.reason = "voi_crossing".into();
                } else if out.verdict == "REVIEW" {
                    out.reason = "voi_crossing".into();
                }
            }
        }
    }
    out
}
