---
name: diagram-first
description: Draw the structure of a codebase or document set before changing or diagnosing it. Build a two-layer diagram — a deterministic AST/import skeleton first, then a semantic Mermaid pass by the orchestrator — to expose structure, broken loops and oversized hubs, and keep one canonical architecture map current.
---

# DIAGRAM-FIRST — candidate architecture-map skill

Make the shape of a system visible before an edit or a diagnosis depends on it. A diagram is a representation of the code at one revision: it shows structure, cycles, orphans and hubs, and it is not evidence that the code is correct or fast.

## Draw before editing

- Use when a change spans several modules, when a loop between modules may be broken or created, when one module has accumulated many callers, or when a document claims an architecture nobody has checked. A single-file edit rarely needs a drawing.
- Fix the scope (repository root or module boundary) and the exact commit or revision the picture describes. Read the existing canonical map first — `docs/ARCHITECTURE.md` — so the new drawing replaces it instead of competing with it.
- Keep one canonical architecture document per repository or subsystem. Drafts, scratch renders and exported images belong outside it.

## Two layers, no paid diagram service

- **Layer 0 — deterministic skeleton (no model, zero token cost).** Parse imports or module references with the host's own parser or a small standard-library script and emit a Mermaid `flowchart`. Every edge is a measured import or reference. Record node, edge and size counts from the same pass.
- **Layer 1 — semantic pass (the orchestrator, not a paid API).** Read the Layer 0 graph together with a bounded set of entry points, module docstrings and project docs. Add `subgraph` boundaries by responsibility, `classDef` classes by layer or role, `click` links to source paths, and labels that name the runtime loop. Dashed edges mark inferred relations.
- An inferred edge never replaces a measured one: if the semantic pass contradicts an import edge, show the import edge and report the contradiction. Do not pay for a hosted diagram API unless the task's budget explicitly allows it; the MIT-style layout conventions (`subgraph`, `classDef`, `click`) are enough.

## Read the picture for defects

- Look for what a change would break or inherit: cycles or back-edges that should not exist, passages of control that never return, orphans nothing imports or calls, hubs with far more edges than their neighbours (candidates for splitting by responsibility), and layers that point backwards.
- Each finding names the node or edge that supports it and the revision. A hub may be intentional — a router, a registry — so say "candidate for splitting" and why, not "defect".
- Write findings beside the diagram in `docs/ARCHITECTURE.md` (current map, then a short list of known defects and planned splits). Re-draw and update the same file when the structure changes; do not leave a stale map behind.

## Boundary

- If no parser is available for the language, say so and stop at what can be read: do not draw a guessed graph.
- A clean diagram does not prove the loops are right and a messy one is not a verdict; it is a map for the next decision.
- Check repository visibility before publishing: a private repository's module names, paths and commit identifiers do not go to a public diagram service or document. Never include credentials, internal URLs or absolute local paths in the diagram.

## Result

Return the Mermaid diagram with its revision, which edges are measured (Layer 0) and which are inferred (Layer 1), the defect findings with their evidence, and the path of the canonical document that was created or updated.
