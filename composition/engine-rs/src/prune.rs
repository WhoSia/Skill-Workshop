//! Pruning-first loop triage. Open loops are reduced (DROP / HOLD / ARCHIVE)
//! before any new capability composition is considered.

use crate::jev::{evaluate_entry, round4, Entry};
use crate::model::{Axes, Defaults, FeedbackState, LoopItem};
use std::collections::BTreeMap;

pub struct TriageCtx<'a> {
    pub bottleneck_tags: &'a [String],
    pub roles_complete: bool,
    pub state: &'a FeedbackState,
    pub defaults: &'a Defaults,
}

#[derive(Debug, Clone)]
pub struct LoopOutcome {
    pub id: String,
    pub title: String,
    pub disposition: &'static str,
    pub verdict: Option<&'static str>,
    pub reason: String,
    pub regret: Option<f64>,
    pub regret_eff: Option<f64>,
    pub regret_class: Option<&'static str>,
    pub dominated_by: Option<String>,
    pub voi_question: Option<String>,
    pub axes: Option<Axes>,
}

fn normalize_title(title: &str) -> String {
    title.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

fn dedupe_key(item: &LoopItem) -> String {
    match &item.dedupe_key {
        Some(k) => k.trim().to_lowercase(),
        None => normalize_title(&item.title),
    }
}

fn plain(item: &LoopItem, disposition: &'static str, reason: String) -> LoopOutcome {
    LoopOutcome {
        id: item.id.clone(),
        title: item.title.clone(),
        disposition,
        verdict: None,
        reason,
        regret: None,
        regret_eff: None,
        regret_class: None,
        dominated_by: None,
        voi_question: None,
        axes: Some(item.axes),
    }
}

pub fn triage_loops(loops: &[LoopItem], ctx: &TriageCtx) -> Vec<LoopOutcome> {
    let mut outcomes: Vec<Option<LoopOutcome>> = vec![None; loops.len()];

    // Stage 1: hard rules, cheapest and most decisive first.
    let mut eligible: Vec<usize> = Vec::new();
    for (i, item) in loops.iter().enumerate() {
        let info = item.axes.axis('I');
        if item.p0 == "BLOCK" {
            outcomes[i] = Some(plain(item, "DROP", "p0_block".into()));
        } else if let Some(blocked) = &item.blocked_on {
            outcomes[i] = Some(plain(item, "HOLD", format!("blocked_on:{blocked}")));
        } else if !item.tags.iter().any(|t| ctx.bottleneck_tags.iter().any(|b| b == t)) {
            let (disposition, reason) = match info {
                Some(v) if v >= 0.5 => ("HOLD", "off_bottleneck"),
                Some(_) => ("ARCHIVE", "off_bottleneck_low_info"),
                None => ("HOLD", "off_bottleneck_unmeasured"),
            };
            outcomes[i] = Some(plain(item, disposition, reason.into()));
        } else if item.age_days >= ctx.defaults.stale_after_days {
            let (disposition, reason) = match info {
                Some(v) if v >= 0.5 => ("HOLD", "stale_high_info"),
                Some(_) => ("ARCHIVE", "stale_low_info"),
                None => ("HOLD", "stale_unmeasured"),
            };
            outcomes[i] = Some(plain(item, disposition, reason.into()));
        } else {
            eligible.push(i);
        }
    }

    // Stage 2: duplicate loops compete once, deterministically.
    let mut groups: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for &i in &eligible {
        groups.entry(dedupe_key(&loops[i])).or_default().push(i);
    }
    let mut dropped: Vec<usize> = Vec::new();
    for (_key, members) in &groups {
        if members.len() < 2 {
            continue;
        }
        if members.iter().any(|&i| !loops[i].axes.complete()) {
            let keep = *members.iter().min_by_key(|&&i| &loops[i].id).unwrap();
            for &i in members {
                if i != keep {
                    outcomes[i] = Some(plain(&loops[i], "HOLD", format!("duplicate_unmeasured_with:{}", loops[keep].id)));
                    dropped.push(i);
                }
            }
            continue;
        }
        for &i in members {
            let dom = members
                .iter()
                .copied()
                .filter(|&j| j != i && crate::jev::dominates(&loops[j].axes, &loops[i].axes))
                .map(|j| loops[j].id.clone())
                .min();
            if let Some(dom) = dom {
                let mut o = plain(&loops[i], "DROP", format!("duplicate_dominated_by:{dom}"));
                o.dominated_by = Some(dom);
                outcomes[i] = Some(o);
                dropped.push(i);
            }
        }
        let survivors: Vec<usize> = members.iter().copied().filter(|i| !dropped.contains(i)).collect();
        if survivors.len() < 2 {
            continue;
        }
        // Incomparable duplicates: keep the lowest minimax regret, then higher I, then id.
        let mut maxima = Axes::default();
        for c in ['S', 'U', 'F', 'I'] {
            let m = survivors.iter().filter_map(|&i| loops[i].axes.axis(c)).fold(None::<f64>, |acc, v| match acc {
                Some(a) if a >= v => Some(a),
                _ => Some(v),
            });
            maxima.set(c, m);
        }
        let mut ranked: Vec<(f64, f64, String)> = survivors
            .iter()
            .map(|&i| {
                let a = loops[i].axes;
                let mut r = 0.0f64;
                for c in ['S', 'U', 'F', 'I'] {
                    r = r.max(maxima.axis(c).unwrap_or(0.0) - a.axis(c).unwrap_or(0.0));
                }
                (round4(r), -(a.axis('I').unwrap_or(0.0)), loops[i].id.clone())
            })
            .collect();
        ranked.sort_by(|x, y| {
            x.0.partial_cmp(&y.0)
                .unwrap()
                .then(x.1.partial_cmp(&y.1).unwrap())
                .then(x.2.cmp(&y.2))
        });
        let keep_id = ranked[0].2.clone();
        let keep_idx = survivors.iter().copied().find(|&i| loops[i].id == keep_id).unwrap();
        for &i in &survivors {
            if i != keep_idx {
                let reason = if loops[i].axes == loops[keep_idx].axes {
                    format!("duplicate_tie_of:{keep_id}")
                } else {
                    format!("duplicate_higher_regret_of:{keep_id}")
                };
                outcomes[i] = Some(plain(&loops[i], "DROP", reason));
                dropped.push(i);
            }
        }
    }
    eligible.retain(|i| !dropped.contains(i));

    // Stage 3: LIRA/JEV + M8 on the remaining eligible loops.
    let entries: Vec<Entry> = eligible
        .iter()
        .map(|&i| Entry {
            id: loops[i].id.clone(),
            axes: loops[i].axes,
            p0: loops[i].p0.clone(),
            uncertainty: loops[i].uncertainty,
            weight: ctx.state.weight(&loops[i].id),
        })
        .collect();
    for (k, &i) in eligible.iter().enumerate() {
        let ev = evaluate_entry(&entries, k, ctx.roles_complete, ctx.state.regret_low, ctx.state.regret_med);
        let disposition: &'static str = match ev.verdict {
            "EXECUTE" => "KEEP",
            "REVIEW" => "HOLD",
            "HOLD" => "HOLD",
            _ => "DROP",
        };
        outcomes[i] = Some(LoopOutcome {
            id: loops[i].id.clone(),
            title: loops[i].title.clone(),
            disposition,
            verdict: Some(ev.verdict),
            reason: ev.reason,
            regret: ev.regret,
            regret_eff: ev.regret_eff,
            regret_class: ev.regret_class,
            dominated_by: ev.dominated_by,
            voi_question: ev.voi_question,
            axes: Some(loops[i].axes),
        });
    }

    outcomes.into_iter().map(|o| o.expect("every loop receives an outcome")).collect()
}
