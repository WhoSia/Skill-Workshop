//! Capability dependency closure. Returned order is prerequisites first, the
//! requested capability last. Cycles and missing prerequisites are hard errors.

use crate::model::{EngineError, EResult, Registry};
use std::collections::HashMap;

pub fn validate_acyclic(reg: &Registry) -> EResult<()> {
    for cap in &reg.capabilities {
        closure(reg, &cap.id)?;
    }
    Ok(())
}

pub fn closure(reg: &Registry, start: &str) -> EResult<Vec<String>> {
    let mut state: HashMap<String, u8> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    let mut stack: Vec<String> = Vec::new();
    visit(reg, start, &mut state, &mut order, &mut stack)?;
    Ok(order)
}

fn visit(
    reg: &Registry,
    id: &str,
    state: &mut HashMap<String, u8>,
    order: &mut Vec<String>,
    stack: &mut Vec<String>,
) -> EResult<()> {
    match state.get(id).copied() {
        Some(2) => return Ok(()),
        Some(1) => {
            let pos = stack.iter().position(|x| x == id).unwrap_or(0);
            let mut path: Vec<String> = stack[pos..].to_vec();
            path.push(id.to_string());
            return Err(EngineError::new(
                "registry_cycle",
                format!("dependency cycle detected: {}", path.join(" -> ")),
            ));
        }
        _ => {}
    }
    let cap = match reg.cap(id) {
        Some(c) => c,
        None => return Err(EngineError::new("missing_prerequisite", format!("unknown capability: {id}"))),
    };
    state.insert(id.to_string(), 1);
    stack.push(id.to_string());
    for dep in &cap.requires_capabilities {
        visit(reg, dep, state, order, stack)?;
    }
    stack.pop();
    state.insert(id.to_string(), 2);
    order.push(id.to_string());
    Ok(())
}
