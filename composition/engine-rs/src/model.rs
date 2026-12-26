//! Typed input model and validation for the composer core. No external crates:
//! JSON is decoded through `json::Json` and validated into these structs.

use crate::json::Json;
use std::collections::BTreeMap;

#[derive(Debug, Clone)]
pub struct EngineError {
    pub code: &'static str,
    pub message: String,
}

impl EngineError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        EngineError { code, message: message.into() }
    }
}

pub type EResult<T> = Result<T, EngineError>;

fn err<T>(code: &'static str, message: impl Into<String>) -> EResult<T> {
    Err(EngineError::new(code, message))
}

fn obj<'a>(j: &'a Json, code: &'static str, ctx: &str) -> EResult<&'a Vec<(String, Json)>> {
    match j {
        Json::Obj(fields) => Ok(fields),
        _ => err(code, format!("{ctx} must be an object")),
    }
}

fn req<'a>(j: &'a Json, key: &str, code: &'static str, ctx: &str) -> EResult<&'a Json> {
    match j.get(key) {
        Some(v) => Ok(v),
        None => err(code, format!("{ctx}.{key} is required")),
    }
}

fn opt<'a>(j: &'a Json, key: &str) -> Option<&'a Json> {
    match j.get(key) {
        None | Some(Json::Null) => None,
        Some(v) => Some(v),
    }
}

fn req_str(j: &Json, key: &str, code: &'static str, ctx: &str) -> EResult<String> {
    match req(j, key, code, ctx)? {
        Json::Str(s) if !s.is_empty() => Ok(s.clone()),
        _ => err(code, format!("{ctx}.{key} must be a non-empty string")),
    }
}

fn opt_str(j: &Json, key: &str, code: &'static str, ctx: &str) -> EResult<Option<String>> {
    match opt(j, key) {
        None => Ok(None),
        Some(Json::Str(s)) => Ok(Some(s.clone())),
        _ => err(code, format!("{ctx}.{key} must be a string or null")),
    }
}

fn req_num(j: &Json, key: &str, code: &'static str, ctx: &str) -> EResult<f64> {
    match req(j, key, code, ctx)? {
        Json::Num(v) if v.is_finite() => Ok(*v),
        _ => err(code, format!("{ctx}.{key} must be a finite number")),
    }
}

fn req_str_list(j: &Json, key: &str, code: &'static str, ctx: &str) -> EResult<Vec<String>> {
    let value = req(j, key, code, ctx)?;
    let items = match value {
        Json::Arr(items) => items,
        _ => return err(code, format!("{ctx}.{key} must be an array")),
    };
    let mut out = Vec::with_capacity(items.len());
    for (i, item) in items.iter().enumerate() {
        match item {
            Json::Str(s) => out.push(s.clone()),
            _ => return err(code, format!("{ctx}.{key}[{i}] must be a string")),
        }
    }
    Ok(out)
}

fn opt_str_list(j: &Json, key: &str, code: &'static str, ctx: &str) -> EResult<Vec<String>> {
    match opt(j, key) {
        None => Ok(Vec::new()),
        Some(_) => req_str_list(j, key, code, ctx),
    }
}

fn unit(code: &'static str, ctx: &str, v: f64) -> EResult<f64> {
    if v.is_finite() && (0.0..=1.0).contains(&v) {
        Ok(v)
    } else {
        err(code, format!("{ctx} must be within [0, 1], got {v}"))
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Axes {
    pub s: Option<f64>,
    pub u: Option<f64>,
    pub f: Option<f64>,
    pub i: Option<f64>,
}

impl Axes {
    pub fn axis(&self, c: char) -> Option<f64> {
        match c {
            'S' => self.s,
            'U' => self.u,
            'F' => self.f,
            'I' => self.i,
            _ => None,
        }
    }

    pub fn set(&mut self, c: char, v: Option<f64>) {
        match c {
            'S' => self.s = v,
            'U' => self.u = v,
            'F' => self.f = v,
            'I' => self.i = v,
            _ => {}
        }
    }

    pub fn complete(&self) -> bool {
        self.s.is_some() && self.u.is_some() && self.f.is_some() && self.i.is_some()
    }

    pub fn to_json(&self) -> Json {
        Json::obj(vec![
            ("S", Json::opt_num(self.s)),
            ("U", Json::opt_num(self.u)),
            ("F", Json::opt_num(self.f)),
            ("I", Json::opt_num(self.i)),
        ])
    }

    pub fn from_json(j: &Json, code: &'static str, ctx: &str) -> EResult<Axes> {
        obj(j, code, ctx)?;
        let mut axes = Axes::default();
        for (axis, key) in [('S', "S"), ('U', "U"), ('F', "F"), ('I', "I")] {
            if let Some(v) = opt(j, key) {
                let n = match v {
                    Json::Num(n) => unit(code, &format!("{ctx}.{key}"), *n)?,
                    _ => return err(code, format!("{ctx}.{key} must be a number or null")),
                };
                axes.set(axis, Some(n));
            }
        }
        Ok(axes)
    }

    pub fn strict_from_json(j: &Json, code: &'static str, ctx: &str) -> EResult<Axes> {
        obj(j, code, ctx)?;
        let mut axes = Axes::default();
        for (axis, key) in [('S', "S"), ('U', "U"), ('F', "F"), ('I', "I")] {
            let v = req(j, key, code, ctx)?;
            match v {
                Json::Null => axes.set(axis, None),
                Json::Num(n) => axes.set(axis, Some(unit(code, &format!("{ctx}.{key}"), *n)?)),
                _ => return err(code, format!("{ctx}.{key} must be a number or null")),
            }
        }
        Ok(axes)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Uncertainty {
    pub axis: char,
    pub lo: f64,
    pub hi: f64,
}

impl Uncertainty {
    fn from_json(j: &Json, code: &'static str, ctx: &str) -> EResult<Uncertainty> {
        let axis_text = req_str(j, "axis", code, ctx)?;
        let mut chars = axis_text.chars();
        let axis = match (chars.next(), chars.next()) {
            (Some(c @ ('S' | 'U' | 'F' | 'I')), None) => c,
            _ => return err(code, format!("{ctx}.axis must be S, U, F or I")),
        };
        let lo = unit(code, &format!("{ctx}.lo"), req_num(j, "lo", code, ctx)?)?;
        let hi = unit(code, &format!("{ctx}.hi"), req_num(j, "hi", code, ctx)?)?;
        if lo > hi {
            return err(code, format!("{ctx}.lo must be <= {ctx}.hi"));
        }
        Ok(Uncertainty { axis, lo, hi })
    }
}

#[derive(Debug, Clone, Default)]
pub struct AxesOverride {
    pub s: Option<Option<f64>>,
    pub u: Option<Option<f64>>,
    pub f: Option<Option<f64>>,
    pub i: Option<Option<f64>>,
}

impl AxesOverride {
    fn set(&mut self, c: char, v: Option<f64>) {
        match c {
            'S' => self.s = Some(v),
            'U' => self.u = Some(v),
            'F' => self.f = Some(v),
            'I' => self.i = Some(v),
            _ => {}
        }
    }

    fn get(&self, c: char) -> Option<Option<f64>> {
        match c {
            'S' => self.s,
            'U' => self.u,
            'F' => self.f,
            'I' => self.i,
            _ => None,
        }
    }

    pub fn apply(&self, base: Axes) -> Axes {
        let mut out = base;
        for c in ['S', 'U', 'F', 'I'] {
            if let Some(v) = self.get(c) {
                out.set(c, v);
            }
        }
        out
    }
}

#[derive(Debug, Clone, Default)]
pub struct Judgment {
    pub p0: Option<String>,
    pub axes: AxesOverride,
    pub uncertainty: Option<Uncertainty>,
}

#[derive(Debug, Clone)]
pub struct Capability {
    pub id: String,
    pub title: String,
    pub tags: Vec<String>,
    pub legacy: Vec<String>,
    pub disposition: String,
    pub authority_ceiling: String,
    pub side_effects: Vec<String>,
    pub cost_class: String,
    pub cost_tokens: f64,
    pub cost_minutes: f64,
    pub requires_tools: Vec<String>,
    pub requires_capabilities: Vec<String>,
    pub redundancy_key: String,
    pub p0_prior: String,
    pub prior: Axes,
    pub verification_gate: String,
}

#[derive(Debug, Clone)]
pub struct LegacyEntry {
    pub legacy: String,
    pub capability: String,
    pub disposition: String,
}

#[derive(Debug, Clone)]
pub struct Adapter {
    pub id: String,
    pub capability: String,
    pub kind: String,
    pub purpose: String,
    pub command: String,
}

#[derive(Debug, Clone)]
pub struct Defaults {
    pub p0_if_missing: String,
    pub stale_after_days: f64,
    pub max_composition_size: u32,
    pub regret_low: f64,
    pub regret_med: f64,
}

#[derive(Debug, Clone)]
pub struct Registry {
    pub registry_id: String,
    pub legacy_skill_count: usize,
    pub capability_count: usize,
    pub authority_rank: Vec<(String, i64)>,
    pub side_effect_order: Vec<String>,
    pub defaults: Defaults,
    pub capabilities: Vec<Capability>,
    pub legacy: Vec<LegacyEntry>,
    pub adapters: Vec<Adapter>,
}

impl Registry {
    pub fn cap(&self, id: &str) -> Option<&Capability> {
        self.capabilities.iter().find(|c| c.id == id)
    }

    pub fn authority_rank_of(&self, name: &str) -> Option<i64> {
        self.authority_rank.iter().find(|(k, _)| k == name).map(|(_, v)| *v)
    }

    pub fn side_effect_known(&self, name: &str) -> bool {
        self.side_effect_order.iter().any(|s| s == name)
    }
}

fn parse_capability(j: &Json, idx: usize) -> EResult<Capability> {
    let code = "invalid_registry";
    let ctx = format!("capabilities[{idx}]");
    obj(j, code, &ctx)?;
    let id = req_str(j, "id", code, &ctx)?;
    let tags = req_str_list(j, "tags", code, &ctx)?;
    if tags.is_empty() {
        return err(code, format!("{ctx}.tags must not be empty"));
    }
    let legacy = req_str_list(j, "legacy", code, &ctx)?;
    if legacy.is_empty() {
        return err(code, format!("{ctx}.legacy must not be empty"));
    }
    let disposition = req_str(j, "disposition", code, &ctx)?;
    if !matches!(disposition.as_str(), "preserved" | "merged" | "split" | "absorbed") {
        return err(code, format!("{ctx}.disposition is invalid: {disposition}"));
    }
    let authority_ceiling = req_str(j, "authority_ceiling", code, &ctx)?;
    let side_effects = req_str_list(j, "side_effects", code, &ctx)?;
    let cost = req(j, "cost", code, &ctx)?;
    let cost_class = req_str(cost, "cls", code, &format!("{ctx}.cost"))?;
    let cost_tokens = req_num(cost, "tokens", code, &format!("{ctx}.cost"))?;
    let cost_minutes = req_num(cost, "minutes", code, &format!("{ctx}.cost"))?;
    if cost_tokens < 0.0 || cost_minutes < 0.0 {
        return err(code, format!("{ctx}.cost must be non-negative"));
    }
    let requires_tools = opt_str_list(j, "requires_tools", code, &ctx)?;
    let requires_capabilities = opt_str_list(j, "requires_capabilities", code, &ctx)?;
    let redundancy_key = req_str(j, "redundancy_key", code, &ctx)?;
    let prior_json = req(j, "prior", code, &ctx)?;
    let p0_prior = req_str(prior_json, "p0", code, &format!("{ctx}.prior"))?;
    if !matches!(p0_prior.as_str(), "PASS" | "CHECK" | "BLOCK") {
        return err(code, format!("{ctx}.prior.p0 is invalid: {p0_prior}"));
    }
    let prior = Axes::strict_from_json(prior_json, code, &format!("{ctx}.prior"))?;
    let contract = req(j, "contract", code, &ctx)?;
    let verification_gate = req_str(contract, "verification_gate", code, &format!("{ctx}.contract"))?;
    req_str(contract, "falsifier", code, &format!("{ctx}.contract"))?;
    Ok(Capability {
        id,
        title: req_str(j, "title", code, &ctx)?,
        tags,
        legacy,
        disposition,
        authority_ceiling,
        side_effects,
        cost_class,
        cost_tokens,
        cost_minutes,
        requires_tools,
        requires_capabilities,
        redundancy_key,
        p0_prior,
        prior,
        verification_gate,
    })
}

pub fn parse_registry(j: &Json) -> EResult<Registry> {
    let code = "invalid_registry";
    let ctx = "registry";
    obj(j, code, ctx)?;
    let registry_id = req_str(j, "registry_id", code, ctx)?;
    let legacy_skill_count = req_num(j, "legacy_skill_count", code, ctx)? as usize;
    let capability_count = req_num(j, "capability_count", code, ctx)? as usize;
    let rank_json = req(j, "authority_rank", code, ctx)?;
    obj(rank_json, code, "registry.authority_rank")?;
    let mut authority_rank = Vec::new();
    for (k, v) in rank_json.as_obj().unwrap() {
        let r = v.as_f64().ok_or_else(|| EngineError::new(code, "authority_rank values must be numbers"))?;
        authority_rank.push((k.clone(), r as i64));
    }
    let side_effect_order = req_str_list(j, "side_effect_order", code, ctx)?;
    let defaults_json = req(j, "defaults", code, ctx)?;
    let defaults = Defaults {
        p0_if_missing: req_str(defaults_json, "p0_if_missing", code, "registry.defaults")?,
        stale_after_days: req_num(defaults_json, "stale_after_days", code, "registry.defaults")?,
        max_composition_size: req_num(defaults_json, "max_composition_size", code, "registry.defaults")? as u32,
        regret_low: req_num(defaults_json, "regret_low", code, "registry.defaults")?,
        regret_med: req_num(defaults_json, "regret_med", code, "registry.defaults")?,
    };
    if defaults.regret_low <= 0.0 || defaults.regret_med <= defaults.regret_low {
        return err(code, "registry.defaults regret thresholds are invalid");
    }
    let cap_json = req(j, "capabilities", code, ctx)?;
    let cap_items = cap_json.as_arr().ok_or_else(|| EngineError::new(code, "capabilities must be an array"))?;
    let mut capabilities = Vec::new();
    for (i, item) in cap_items.iter().enumerate() {
        capabilities.push(parse_capability(item, i)?);
    }
    let lineage_json = req(j, "legacy_lineage", code, ctx)?;
    let lineage_items = lineage_json.as_arr().ok_or_else(|| EngineError::new(code, "legacy_lineage must be an array"))?;
    let mut legacy = Vec::new();
    for (i, item) in lineage_items.iter().enumerate() {
        let c = format!("legacy_lineage[{i}]");
        legacy.push(LegacyEntry {
            legacy: req_str(item, "legacy", code, &c)?,
            capability: req_str(item, "capability", code, &c)?,
            disposition: req_str(item, "disposition", code, &c)?,
        });
    }
    let adapters_json = opt(j, "adapters");
    let mut adapters = Vec::new();
    if let Some(value) = adapters_json {
        let items = value.as_arr().ok_or_else(|| EngineError::new(code, "adapters must be an array"))?;
        for (i, item) in items.iter().enumerate() {
            let c = format!("adapters[{i}]");
            adapters.push(Adapter {
                id: req_str(item, "id", code, &c)?,
                capability: req_str(item, "capability", code, &c)?,
                kind: req_str(item, "kind", code, &c)?,
                purpose: req_str(item, "purpose", code, &c)?,
                command: req_str(item, "command", code, &c)?,
            });
        }
    }
    let registry = Registry {
        registry_id,
        legacy_skill_count,
        capability_count,
        authority_rank,
        side_effect_order,
        defaults,
        capabilities,
        legacy,
        adapters,
    };
    validate_registry(&registry)?;
    Ok(registry)
}

fn validate_registry(reg: &Registry) -> EResult<()> {
    let code = "invalid_registry";
    if reg.capability_count != reg.capabilities.len() {
        return err(code, format!("capability_count {} != {} capabilities", reg.capability_count, reg.capabilities.len()));
    }
    if reg.legacy_skill_count != reg.legacy.len() {
        return err(code, format!("legacy_skill_count {} != {} lineage entries", reg.legacy_skill_count, reg.legacy.len()));
    }
    let mut ids = Vec::new();
    for c in &reg.capabilities {
        if ids.contains(&c.id) {
            return err(code, format!("duplicate capability id: {}", c.id));
        }
        ids.push(c.id.clone());
        if reg.authority_rank_of(&c.authority_ceiling).is_none() {
            return err(code, format!("unknown authority_ceiling on {}: {}", c.id, c.authority_ceiling));
        }
        for effect in &c.side_effects {
            if !reg.side_effect_known(effect) {
                return err(code, format!("unknown side effect on {}: {effect}", c.id));
            }
        }
        for req_cap in &c.requires_capabilities {
            if !reg.capabilities.iter().any(|x| &x.id == req_cap) {
                return err(code, format!("capability {} requires unknown capability {req_cap}", c.id));
            }
        }
    }
    for entry in &reg.legacy {
        if !reg.capabilities.iter().any(|c| c.id == entry.capability) {
            return err(code, format!("legacy {} maps to unknown capability {}", entry.legacy, entry.capability));
        }
    }
    for adapter in &reg.adapters {
        if !reg.capabilities.iter().any(|c| c.id == adapter.capability) {
            return err(code, format!("adapter {} targets unknown capability {}", adapter.id, adapter.capability));
        }
    }
    crate::graph::validate_acyclic(reg)?;
    Ok(())
}

#[derive(Debug, Clone)]
pub struct Bottleneck {
    pub id: String,
    pub title: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct LoopItem {
    pub id: String,
    pub title: String,
    pub p0: String,
    pub axes: Axes,
    pub uncertainty: Option<Uncertainty>,
    pub blocked_on: Option<String>,
    pub age_days: f64,
    pub tags: Vec<String>,
    pub dedupe_key: Option<String>,
}

#[derive(Debug, Clone)]
pub struct Permissions {
    pub allowed_side_effects: Vec<String>,
    pub allowed_authority: String,
}

#[derive(Debug, Clone)]
pub struct Budget {
    pub tokens: f64,
    pub minutes: f64,
}

#[derive(Debug, Clone)]
pub struct Roles {
    pub designer: Option<String>,
    pub skeptical: Option<String>,
    pub auditor: Option<String>,
}

impl Roles {
    pub fn check(&self) -> RoleCheck {
        let mut present = Vec::new();
        let mut missing = Vec::new();
        let mut violations = Vec::new();
        let fields = [("designer", &self.designer), ("skeptical", &self.skeptical), ("auditor", &self.auditor)];
        for (name, value) in fields {
            match value {
                Some(text) if !text.trim().is_empty() => present.push(name.to_string()),
                _ => missing.push(name.to_string()),
            }
        }
        let texts: Vec<&str> = fields.iter().filter_map(|(_, v)| v.as_deref()).map(str::trim).filter(|t| !t.is_empty()).collect();
        for i in 0..texts.len() {
            for j in (i + 1)..texts.len() {
                if texts[i] == texts[j] {
                    violations.push("merged_or_duplicate_role_text".to_string());
                }
            }
        }
        RoleCheck {
            complete: missing.is_empty() && violations.is_empty(),
            present,
            missing,
            violations,
        }
    }
}

#[derive(Debug, Clone)]
pub struct RoleCheck {
    pub complete: bool,
    pub present: Vec<String>,
    pub missing: Vec<String>,
    pub violations: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct FeedbackState {
    pub round: u32,
    pub weights: BTreeMap<String, f64>,
    pub max_composition_size: u32,
    pub budget_scale: f64,
    pub regret_low: f64,
    pub regret_med: f64,
    pub history: Vec<Json>,
}

impl FeedbackState {
    pub fn fresh(defaults: &Defaults) -> Self {
        FeedbackState {
            round: 0,
            weights: BTreeMap::new(),
            max_composition_size: defaults.max_composition_size,
            budget_scale: 1.0,
            regret_low: defaults.regret_low,
            regret_med: defaults.regret_med,
            history: Vec::new(),
        }
    }

    pub fn weight(&self, id: &str) -> f64 {
        *self.weights.get(id).unwrap_or(&1.0)
    }
}

#[derive(Debug, Clone)]
pub struct Delta {
    pub capability_id: Option<String>,
    pub outcome: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone)]
pub struct Request {
    pub request_id: String,
    pub goal: String,
    pub bottleneck: Bottleneck,
    pub open_loops: Vec<LoopItem>,
    pub judgments: BTreeMap<String, Judgment>,
    pub available_tools: Vec<String>,
    pub permissions: Permissions,
    pub budget: Budget,
    pub roles: Option<Roles>,
    pub feedback_state: Option<FeedbackState>,
    pub feedback_deltas: Vec<Delta>,
}

fn parse_loop(j: &Json, idx: usize, defaults: &Defaults) -> EResult<LoopItem> {
    let code = "invalid_request";
    let ctx = format!("open_loops[{idx}]");
    obj(j, code, &ctx)?;
    let id = req_str(j, "id", code, &ctx)?;
    let title = opt_str(j, "title", code, &ctx)?.unwrap_or_else(|| id.clone());
    let p0 = match opt(j, "p0") {
        None => defaults.p0_if_missing.clone(),
        Some(_) => req_str(j, "p0", code, &ctx)?,
    };
    if !matches!(p0.as_str(), "PASS" | "CHECK" | "BLOCK") {
        return err(code, format!("{ctx}.p0 must be PASS, CHECK or BLOCK"));
    }
    let axes = match opt(j, "axes") {
        None => Axes::default(),
        Some(v) => Axes::from_json(v, code, &format!("{ctx}.axes"))?,
    };
    let uncertainty = match opt(j, "uncertainty") {
        None => None,
        Some(v) => Some(Uncertainty::from_json(v, code, &format!("{ctx}.uncertainty"))?),
    };
    let blocked_on = opt_str(j, "blocked_on", code, &ctx)?;
    let age_days = match opt(j, "age_days") {
        None => 0.0,
        Some(v) => match v {
            Json::Num(n) if *n >= 0.0 => *n,
            _ => return err(code, format!("{ctx}.age_days must be a non-negative number")),
        },
    };
    let tags = opt_str_list(j, "tags", code, &ctx)?;
    let dedupe_key = opt_str(j, "dedupe_key", code, &ctx)?;
    Ok(LoopItem { id, title, p0, axes, uncertainty, blocked_on, age_days, tags, dedupe_key })
}

fn parse_feedback_state(j: &Json) -> EResult<FeedbackState> {
    let code = "invalid_request";
    let ctx = "feedback_state";
    obj(j, code, ctx)?;
    let round = req_num(j, "round", code, ctx)? as u32;
    let mut weights = BTreeMap::new();
    if let Some(w) = opt(j, "weights") {
        obj(w, code, "feedback_state.weights")?;
        for (k, v) in w.as_obj().unwrap() {
            let n = v.as_f64().ok_or_else(|| EngineError::new(code, "feedback_state.weights values must be numbers"))?;
            if !(0.0..=1.0).contains(&n) {
                return err(code, format!("feedback_state.weights.{k} must be within [0, 1]"));
            }
            weights.insert(k.clone(), n);
        }
    }
    let size = req_num(j, "max_composition_size", code, ctx)?;
    if !(1.0..=3.0).contains(&size) {
        return err(code, "feedback_state.max_composition_size must be within [1, 3]");
    }
    let budget_scale = req_num(j, "budget_scale", code, ctx)?;
    if !(0.5..=1.0).contains(&budget_scale) {
        return err(code, "feedback_state.budget_scale must be within [0.5, 1]");
    }
    let regret_low = req_num(j, "regret_low", code, ctx)?;
    let regret_med = req_num(j, "regret_med", code, ctx)?;
    if regret_low <= 0.0 || regret_med <= regret_low {
        return err(code, "feedback_state regret thresholds are invalid");
    }
    let history = match opt(j, "history") {
        None => Vec::new(),
        Some(Json::Arr(items)) => items.clone(),
        _ => return err(code, "feedback_state.history must be an array"),
    };
    Ok(FeedbackState {
        round,
        weights,
        max_composition_size: size as u32,
        budget_scale,
        regret_low,
        regret_med,
        history,
    })
}

fn parse_delta(j: &Json, idx: usize) -> EResult<Delta> {
    let code = "invalid_request";
    let ctx = format!("feedback_deltas[{idx}]");
    obj(j, code, &ctx)?;
    let outcome = req_str(j, "outcome", code, &ctx)?;
    if !matches!(outcome.as_str(), "success" | "failure" | "rework" | "over_composition" | "budget_overrun" | "audit_miss") {
        return err(code, format!("{ctx}.outcome is unknown: {outcome}"));
    }
    let capability_id = opt_str(j, "capability_id", code, &ctx)?;
    if matches!(outcome.as_str(), "success" | "failure" | "rework") && capability_id.is_none() {
        return err(code, format!("{ctx}.capability_id is required for outcome {outcome}"));
    }
    Ok(Delta { capability_id, outcome, note: opt_str(j, "note", code, &ctx)? })
}

pub fn parse_request(j: &Json, reg: &Registry) -> EResult<Request> {
    let code = "invalid_request";
    let ctx = "request";
    obj(j, code, ctx)?;
    let request_id = req_str(j, "request_id", code, ctx)?;
    let goal = req_str(j, "goal", code, ctx)?;
    let bn_json = req(j, "bottleneck", code, ctx)?;
    obj(bn_json, code, "request.bottleneck")?;
    let bottleneck = Bottleneck {
        id: req_str(bn_json, "id", code, "request.bottleneck")?,
        title: opt_str(bn_json, "title", code, "request.bottleneck")?.unwrap_or_default(),
        tags: req_str_list(bn_json, "tags", code, "request.bottleneck")?,
    };
    if bottleneck.tags.is_empty() {
        return err(code, "request.bottleneck.tags must not be empty");
    }
    let loops_json = opt(j, "open_loops");
    let mut open_loops = Vec::new();
    if let Some(value) = loops_json {
        let items = value.as_arr().ok_or_else(|| EngineError::new(code, "request.open_loops must be an array"))?;
        for (i, item) in items.iter().enumerate() {
            open_loops.push(parse_loop(item, i, &reg.defaults)?);
        }
    }
    let mut judgments = BTreeMap::new();
    if let Some(value) = opt(j, "capability_judgments") {
        obj(value, code, "request.capability_judgments")?;
        for (cap_id, jv) in value.as_obj().unwrap() {
            if reg.cap(&cap_id).is_none() {
                return err(code, format!("request.capability_judgments references unknown capability {cap_id}"));
            }
            let cctx = format!("request.capability_judgments.{cap_id}");
            obj(jv, code, &cctx)?;
            let p0 = opt_str(jv, "p0", code, &cctx)?;
            if let Some(p) = &p0 {
                if !matches!(p.as_str(), "PASS" | "CHECK" | "BLOCK") {
                    return err(code, format!("{cctx}.p0 must be PASS, CHECK or BLOCK"));
                }
            }
            let mut axes = AxesOverride::default();
            if let Some(av) = opt(jv, "axes") {
                obj(av, code, &format!("{cctx}.axes"))?;
                for (axis, key) in [('S', "S"), ('U', "U"), ('F', "F"), ('I', "I")] {
                    if let Some(x) = av.get(key) {
                        match x {
                            Json::Null => axes.set(axis, None),
                            Json::Num(n) => axes.set(axis, Some(unit(code, &format!("{cctx}.axes.{key}"), *n)?)),
                            _ => return err(code, format!("{cctx}.axes.{key} must be a number or null")),
                        }
                    }
                }
            }
            let uncertainty = match opt(jv, "uncertainty") {
                None => None,
                Some(v) => Some(Uncertainty::from_json(v, code, &format!("{cctx}.uncertainty"))?),
            };
            judgments.insert(cap_id.clone(), Judgment { p0, axes, uncertainty });
        }
    }
    let available_tools = opt_str_list(j, "available_tools", code, ctx)?;
    let perm_json = req(j, "permissions", code, ctx)?;
    obj(perm_json, code, "request.permissions")?;
    let allowed_side_effects = req_str_list(perm_json, "allowed_side_effects", code, "request.permissions")?;
    for effect in &allowed_side_effects {
        if !reg.side_effect_known(effect) {
            return err(code, format!("request.permissions.allowed_side_effects has unknown value {effect}"));
        }
    }
    let allowed_authority = req_str(perm_json, "allowed_authority", code, "request.permissions")?;
    if reg.authority_rank_of(&allowed_authority).is_none() {
        return err(code, format!("request.permissions.allowed_authority is unknown: {allowed_authority}"));
    }
    let budget_json = req(j, "budget", code, ctx)?;
    obj(budget_json, code, "request.budget")?;
    let tokens = req_num(budget_json, "tokens", code, "request.budget")?;
    let minutes = req_num(budget_json, "minutes", code, "request.budget")?;
    if tokens < 0.0 || minutes < 0.0 {
        return err(code, "request.budget must be non-negative");
    }
    let roles = match opt(j, "roles") {
        None => None,
        Some(r) => {
            obj(r, code, "request.roles")?;
            Some(Roles {
                designer: opt_str(r, "designer", code, "request.roles")?,
                skeptical: opt_str(r, "skeptical", code, "request.roles")?,
                auditor: opt_str(r, "auditor", code, "request.roles")?,
            })
        }
    };
    let feedback_state = match opt(j, "feedback_state") {
        None => None,
        Some(v) => Some(parse_feedback_state(v)?),
    };
    let mut feedback_deltas = Vec::new();
    if let Some(value) = opt(j, "feedback_deltas") {
        let items = value.as_arr().ok_or_else(|| EngineError::new(code, "request.feedback_deltas must be an array"))?;
        for (i, item) in items.iter().enumerate() {
            feedback_deltas.push(parse_delta(item, i)?);
        }
    }
    Ok(Request {
        request_id,
        goal,
        bottleneck,
        open_loops,
        judgments,
        available_tools,
        permissions: Permissions { allowed_side_effects, allowed_authority },
        budget: Budget { tokens, minutes },
        roles,
        feedback_state,
        feedback_deltas,
    })
}
