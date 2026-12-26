//! sw-core: deterministic pruning-first composer core for Skill-Workshop
//! Adaptive Research Composition (prototype, not a release).

pub mod compose;
pub mod feedback;
pub mod graph;
pub mod jev;
pub mod json;
pub mod model;
pub mod prune;

use model::EngineError;

/// Convenience entry point used by tests: registry JSON text + request JSON
/// text -> compact plan JSON text.
pub fn compose_text(registry_text: &str, request_text: &str) -> Result<String, EngineError> {
    let reg = json::parse(registry_text).map_err(|e| EngineError::new("invalid_json", format!("registry JSON: {e}")))?;
    let req = json::parse(request_text).map_err(|e| EngineError::new("invalid_json", format!("request JSON: {e}")))?;
    let plan = compose::compose(&reg, &req)?;
    Ok(plan.to_json())
}
