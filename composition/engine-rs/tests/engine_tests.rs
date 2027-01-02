//! Deterministic kernel tests for sw-core. Synthetic fixtures only; these are
//! functional checks of the rules, not model-level effectiveness results.

use sw_core::compose::compose;
use sw_core::feedback::apply_deltas;
use sw_core::graph::closure;
use sw_core::jev::{evaluate_entry, Entry};
use sw_core::json::{parse, Json};
use sw_core::model::{parse_registry, Axes, Delta, FeedbackState};

const REGISTRY: &str = include_str!("../../capability_registry.json");

fn plan(request: &str) -> Json {
    let reg = parse(REGISTRY).unwrap();
    let req = parse(request).unwrap();
    compose(&reg, &req).unwrap()
}

fn roles() -> &'static str {
    r#""roles":{"designer":"Design the minimal plan and expected decision change.","skeptical":"Attack selection bias and claim one admissible counterexample.","auditor":"Match commit SHA, test count and reproduction command."}"#
}

fn base_request(extra: &str) -> String {
    let role_text = roles();
    format!(
        r#"{{"request_id":"req-test","goal":"test goal","bottleneck":{{"id":"b","title":"t","tags":["formula","counterexample"]}},"available_tools":["python3","node"],"permissions":{{"allowed_side_effects":["none","local_readonly","local_write"],"allowed_authority":"CLAIM_SCOPED"}},"budget":{{"tokens":8000,"minutes":30}},{role_text}{extra}}}"#
    )
}

#[test]
fn p0_block_drops_highest_scoring_candidate() {
    let req = r#"{
      "request_id":"req-p0","goal":"p0 gate",
      "bottleneck":{"id":"b","title":"t","tags":["formula"]},
      "available_tools":["python3"],"permissions":{"allowed_side_effects":["none"],"allowed_authority":"CLAIM_SCOPED"},
      "budget":{"tokens":8000,"minutes":30},
      "capability_judgments":{"formal_analysis":{"p0":"BLOCK","axes":{"S":1.0,"U":1.0,"F":1.0,"I":1.0}}},
      "roles":{"designer":"d","skeptical":"s","auditor":"a"}
    }"#;
    let p = plan(req);
    let comp = p.get("composition").unwrap();
    assert_eq!(comp.get("status").unwrap().as_str(), Some("HOLD"));
    assert_eq!(comp.get("reason").unwrap().as_str(), Some("no_admissible_capability"));
    let rejected = comp.get("rejected").unwrap().as_arr().unwrap();
    assert!(rejected.iter().any(|r| r.get("capability").unwrap().as_str() == Some("formal_analysis")
        && r.get("reason").unwrap().as_str().unwrap().contains("p0_block")));
}

#[test]
fn null_axis_is_never_zero() {
    let req = r#"{
      "request_id":"req-null","goal":"null axis",
      "bottleneck":{"id":"b","title":"t","tags":["formula"]},
      "available_tools":["python3"],"permissions":{"allowed_side_effects":["none"],"allowed_authority":"CLAIM_SCOPED"},
      "budget":{"tokens":8000,"minutes":30},
      "capability_judgments":{"formal_analysis":{"axes":{"S":null}}},
      "roles":{"designer":"d","skeptical":"s","auditor":"a"}
    }"#;
    let p = plan(req);
    let comp = p.get("composition").unwrap();
    assert_eq!(comp.get("status").unwrap().as_str(), Some("HOLD"));
    assert_eq!(comp.get("reason").unwrap().as_str(), Some("awaiting_review"));
    let tags = comp.get("tag_evaluations").unwrap().as_arr().unwrap();
    let cand = tags[0].get("candidates").unwrap().as_arr().unwrap()[0].clone();
    assert_eq!(cand.get("verdict").unwrap().as_str(), Some("REVIEW"));
    assert_eq!(cand.get("reason").unwrap().as_str(), Some("axis_unmeasured"));
    assert_eq!(cand.get("regret").unwrap().as_str(), None);
    assert!(cand.get("regret").unwrap().is_null());
    assert!(cand.get("axes").unwrap().get("S").unwrap().is_null());
}

#[test]
fn pareto_dominance_and_regret_pick_the_minimal_composition() {
    let p = plan(&base_request(""));
    let comp = p.get("composition").unwrap();
    assert_eq!(comp.get("status").unwrap().as_str(), Some("COMPOSED"));
    let selected: Vec<&str> = comp
        .get("selected")
        .unwrap()
        .as_arr()
        .unwrap()
        .iter()
        .map(|s| s.get("id").unwrap().as_str().unwrap())
        .collect();
    assert!(selected.contains(&"formal_analysis"));
    assert!(selected.contains(&"adversarial_probe"));
    assert!(!selected.contains(&"representation_reframe"), "dominated candidate must be pruned");
    let rejected = comp.get("rejected").unwrap().as_arr().unwrap();
    assert!(rejected.iter().any(|r| r.get("capability").unwrap().as_str() == Some("representation_reframe")
        && r.get("reason").unwrap().as_str().unwrap().contains("pareto_dominated_by:adversarial_probe")));
    let cost = comp.get("cost").unwrap();
    assert_eq!(cost.get("tokens").unwrap().as_f64(), Some(1900.0));
}

#[test]
fn dependency_closure_and_prerequisite_ordering() {
    let reg = parse(REGISTRY).unwrap();
    let registry = parse_registry(&reg).unwrap();
    assert_eq!(
        closure(&registry, "continuation_ledger").unwrap(),
        vec!["interface_equivalence".to_string(), "continuation_ledger".to_string()]
    );
    assert_eq!(
        closure(&registry, "admission_adjudication").unwrap(),
        vec!["context_custody".to_string(), "admission_adjudication".to_string()]
    );
}

#[test]
fn cycle_in_dependency_graph_is_rejected() {
    let mut reg = parse(REGISTRY).unwrap();
    let caps = reg.get_mut("capabilities").unwrap().as_arr_mut().unwrap();
    for cap in caps.iter_mut() {
        if cap.get("id").and_then(Json::as_str) == Some("interface_equivalence") {
            if let Json::Obj(fields) = cap {
                for (k, v) in fields.iter_mut() {
                    if k == "requires_capabilities" {
                        *v = Json::Arr(vec![Json::s("continuation_ledger")]);
                    }
                }
            }
        }
    }
    let err = parse_registry(&reg).unwrap_err();
    assert_eq!(err.code, "registry_cycle");
    assert!(err.message.contains("dependency cycle detected"));
}

#[test]
fn feedback_transition_updates_weights_thresholds_size_and_budget() {
    let reg = parse(REGISTRY).unwrap();
    let registry = parse_registry(&reg).unwrap();
    let state = FeedbackState::fresh(&registry.defaults);
    let deltas = vec![
        Delta { capability_id: Some("formal_analysis".into()), outcome: "failure".into(), note: None },
        Delta { capability_id: Some("formal_analysis".into()), outcome: "rework".into(), note: None },
        Delta { capability_id: Some("artifact_build".into()), outcome: "success".into(), note: None },
        Delta { capability_id: None, outcome: "over_composition".into(), note: None },
        Delta { capability_id: None, outcome: "budget_overrun".into(), note: None },
        Delta { capability_id: None, outcome: "audit_miss".into(), note: None },
    ];
    let out = apply_deltas(&state, &deltas, &|id| registry.cap(id).is_some()).unwrap();
    let s = out.state;
    assert_eq!(s.round, 1);
    assert_eq!(s.weight("formal_analysis"), 0.75);
    assert_eq!(s.weight("artifact_build"), 1.0, "1.0 stays at the ceiling and is omitted");
    assert!(!s.weights.contains_key("artifact_build"));
    assert_eq!(s.max_composition_size, 2);
    assert_eq!(s.budget_scale, 0.9);
    assert_eq!(s.regret_low, 0.15);
    assert_eq!(s.regret_med, 0.35);
    assert_eq!(s.history.len(), 1);
    // Floors clamp deterministically.
    let mut deep = s.clone();
    deep.round = 5;
    let many: Vec<Delta> = (0..10).map(|_| Delta { capability_id: None, outcome: "audit_miss".into(), note: None }).collect();
    let clamped = apply_deltas(&deep, &many, &|_| true).unwrap().state;
    assert_eq!(clamped.regret_low, 0.05);
    assert!(clamped.regret_med > clamped.regret_low);
    assert_eq!(clamped.regret_med, 0.10);
}

#[test]
fn voile_crossing_emits_one_question_and_does_not_execute_uncertain_candidate() {
    let req = r#"{
      "request_id":"req-voi","goal":"voi",
      "bottleneck":{"id":"b","title":"t","tags":["counterexample"]},
      "available_tools":[],"permissions":{"allowed_side_effects":["none"],"allowed_authority":"CLAIM_SCOPED"},
      "budget":{"tokens":8000,"minutes":30},
      "capability_judgments":{
        "adversarial_probe":{"axes":{"S":0.85,"U":0.80,"F":0.95,"I":0.85},"uncertainty":{"axis":"S","lo":0.65,"hi":0.95}},
        "representation_reframe":{"axes":{"S":0.90,"U":0.80,"F":0.95,"I":0.80}}
      },
      "roles":{"designer":"d","skeptical":"s","auditor":"a"}
    }"#;
    let p = plan(req);
    let comp = p.get("composition").unwrap();
    let questions = comp.get("voi_questions").unwrap().as_arr().unwrap();
    assert_eq!(questions.len(), 1);
    assert_eq!(questions[0].get("id").unwrap().as_str(), Some("adversarial_probe"));
    let selected: Vec<&str> = comp
        .get("selected")
        .unwrap()
        .as_arr()
        .unwrap()
        .iter()
        .map(|s| s.get("id").unwrap().as_str().unwrap())
        .collect();
    assert_eq!(selected, vec!["representation_reframe"]);
    let cands = comp.get("tag_evaluations").unwrap().as_arr().unwrap()[0].get("candidates").unwrap().as_arr().unwrap().clone();
    let adv = cands.iter().find(|c| c.get("capability").unwrap().as_str() == Some("adversarial_probe")).unwrap();
    assert_eq!(adv.get("verdict").unwrap().as_str(), Some("REVIEW"));
    assert!(adv.get("voi_question").unwrap().as_str().unwrap().contains("between"));
}

#[test]
fn loop_triage_prunes_drops_holds_and_archives_first() {
    let role_text = roles();
    let req = format!(
        r#"{{"request_id":"req-loops","goal":"loops","bottleneck":{{"id":"b","title":"t","tags":["formula"]}},"available_tools":["python3"],"permissions":{{"allowed_side_effects":["none"],"allowed_authority":"CLAIM_SCOPED"}},"budget":{{"tokens":8000,"minutes":30}},{role_text},
        "open_loops":[
          {{"id":"L1","title":"active formula loop","tags":["formula"],"p0":"PASS","axes":{{"S":0.92,"U":0.85,"F":0.88,"I":0.75}},"age_days":1}},
          {{"id":"L2","title":"duplicate of active","tags":["formula"],"p0":"PASS","axes":{{"S":0.80,"U":0.70,"F":0.70,"I":0.60}},"dedupe_key":"active formula loop"}},
          {{"id":"L3","title":"waits for approval","tags":["formula"],"p0":"PASS","blocked_on":"human_approval","axes":{{"S":0.99,"U":0.99,"F":0.99,"I":0.99}}}},
          {{"id":"L4","title":"off bottleneck low info","tags":["style"],"p0":"PASS","axes":{{"S":0.7,"U":0.6,"F":0.8,"I":0.2}}}},
          {{"id":"L5","title":"off bottleneck unmeasured","tags":["style"],"p0":"PASS","axes":{{"S":0.7,"U":0.6,"F":0.8,"I":null}}}},
          {{"id":"L6","title":"old low info","tags":["formula"],"p0":"PASS","axes":{{"S":0.7,"U":0.6,"F":0.8,"I":0.1}},"age_days":40}},
          {{"id":"L7","title":"p0 violation","tags":["formula"],"p0":"BLOCK","axes":{{"S":1.0,"U":1.0,"F":1.0,"I":1.0}}}},
          {{"id":"L8","title":"unmeasured active loop","tags":["formula"],"p0":"PASS","axes":{{"S":0.9,"U":0.8,"F":null,"I":0.7}}}}
        ]}}"#,
    );
    let p = plan(&req);
    let loops = p.get("pruning").unwrap().get("loops").unwrap().as_arr().unwrap().clone();
    let by_id = |id: &str| loops.iter().find(|l| l.get("id").unwrap().as_str() == Some(id)).unwrap().clone();
    assert_eq!(by_id("L1").get("disposition").unwrap().as_str(), Some("KEEP"));
    assert_eq!(by_id("L2").get("disposition").unwrap().as_str(), Some("DROP"));
    assert!(by_id("L2").get("reason").unwrap().as_str().unwrap().starts_with("duplicate_"));
    assert_eq!(by_id("L3").get("disposition").unwrap().as_str(), Some("HOLD"));
    assert_eq!(by_id("L3").get("reason").unwrap().as_str(), Some("blocked_on:human_approval"));
    assert_eq!(by_id("L4").get("disposition").unwrap().as_str(), Some("ARCHIVE"));
    assert_eq!(by_id("L5").get("disposition").unwrap().as_str(), Some("HOLD"));
    assert_eq!(by_id("L5").get("reason").unwrap().as_str(), Some("off_bottleneck_unmeasured"));
    assert_eq!(by_id("L6").get("disposition").unwrap().as_str(), Some("ARCHIVE"));
    assert_eq!(by_id("L7").get("disposition").unwrap().as_str(), Some("DROP"));
    assert_eq!(by_id("L7").get("reason").unwrap().as_str(), Some("p0_block"));
    // L8 has an unmeasured axis: it stays out of dominance, R is null, verdict REVIEW -> HOLD.
    assert_eq!(by_id("L8").get("disposition").unwrap().as_str(), Some("HOLD"));
    assert_eq!(by_id("L8").get("reason").unwrap().as_str(), Some("axis_unmeasured"));
    assert!(by_id("L8").get("max_regret").unwrap().is_null());
    let summary = p.get("pruning").unwrap().get("summary").unwrap();
    assert_eq!(summary.get("keep").unwrap().as_f64(), Some(1.0));
    assert_eq!(summary.get("drop").unwrap().as_f64(), Some(2.0));
    assert_eq!(summary.get("hold").unwrap().as_f64(), Some(3.0));
    assert_eq!(summary.get("archive").unwrap().as_f64(), Some(2.0));
}

#[test]
fn compose_is_byte_deterministic() {
    let req = base_request("");
    let a = plan(&req).to_json();
    let b = plan(&req).to_json();
    assert_eq!(a, b);
}

#[test]
fn missing_tool_rejects_capability_without_compensating_score() {
    let req = r#"{
      "request_id":"req-tool","goal":"tool gate",
      "bottleneck":{"id":"b","title":"t","tags":["formula"]},
      "available_tools":[],"permissions":{"allowed_side_effects":["none"],"allowed_authority":"CLAIM_SCOPED"},
      "budget":{"tokens":8000,"minutes":30},
      "capability_judgments":{"formal_analysis":{"axes":{"S":1.0,"U":1.0,"F":1.0,"I":1.0}}},
      "roles":{"designer":"d","skeptical":"s","auditor":"a"}
    }"#;
    let p = plan(req);
    let comp = p.get("composition").unwrap();
    assert_eq!(comp.get("status").unwrap().as_str(), Some("HOLD"));
    let rejected = comp.get("rejected").unwrap().as_arr().unwrap();
    assert!(rejected.iter().any(|r| r.get("capability").unwrap().as_str() == Some("formal_analysis")
        && r.get("reason").unwrap().as_str() == Some("missing_tool:python3")));
}

#[test]
fn evaluate_entry_returns_dominated_drop_without_regret() {
    let entries = vec![
        Entry { id: "a".into(), axes: Axes { s: Some(0.9), u: Some(0.9), f: Some(0.9), i: Some(0.9) }, p0: "PASS".into(), uncertainty: None, weight: 1.0 },
        Entry { id: "b".into(), axes: Axes { s: Some(0.5), u: Some(0.5), f: Some(0.5), i: Some(0.5) }, p0: "PASS".into(), uncertainty: None, weight: 1.0 },
    ];
    let ev = evaluate_entry(&entries, 1, true, 0.2, 0.4);
    assert_eq!(ev.verdict, "DROP");
    assert_eq!(ev.dominated_by.as_deref(), Some("a"));
    assert!(ev.regret.is_none());
}

#[test]
fn candidate_capabilities_register_contracts_lineage_and_dependencies() {
    let reg = parse(REGISTRY).unwrap();
    let registry = parse_registry(&reg).unwrap();
    assert_eq!(registry.capabilities.len(), 16);
    assert_eq!(registry.legacy.len(), 25);
    for id in ["diagram_first", "one_shot_spec", "virtual_brain", "closed_loop_calibration"] {
        assert!(registry.cap(id).is_some(), "missing capability {id}");
    }
    for name in ["DIAGRAM-FIRST", "ONE-SHOT-SPEC", "VIRTUAL-BRAIN", "CLOSED-LOOP-CALIBRATION"] {
        assert!(registry.legacy.iter().any(|l| l.legacy == name), "missing lineage {name}");
    }
    assert_eq!(
        closure(&registry, "virtual_brain").unwrap(),
        vec!["context_custody".to_string(), "virtual_brain".to_string()]
    );
    assert_eq!(
        closure(&registry, "closed_loop_calibration").unwrap(),
        vec!["formal_analysis".to_string(), "closed_loop_calibration".to_string()]
    );
}
