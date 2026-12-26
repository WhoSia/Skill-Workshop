# Legacy 21 skills and their capability lineage

Read on 2026-12-26. Sources were read-only; nothing was copied out of private research records.

## What was actually inspected

- Drive shared drive `RESEARCH_OS_CHAT_ARCHIVE — Lab Conversation Continuity` (`0AFNTkKLDglWlUk9PVA`).
- Folder `Skill-Workshop` (`1RDEYTJZ48be5HATaY8c7INtIqFesJFdF`) → `01_SOURCE_ACCRUAL_RAW` (`1QGCguCVhBY8ieFAlXPlcII1slNN2kYtn`) → `2.4.4` (`1hQQZ4mrlKNVY9oudiF6t_ksrqxJfRv5e`) → `Skill-Workshop-2.4.4-INTEGRATED.zip` (`1JMhp5UdgK4vy4_Ou85Uc3Mhs1XbwEsCE`, 442,576 B) and the Web-Plugin individual-skill bundle (`1473iaeqmXgb8m2DG6XB9R0pOA9aM5KRV`, 69,317 B).
- Chat archive folder `Skill-Workshop` (`1uCY8tdfjZmx4RYCd8aE2tuOEFIyFrrNZ`, 39 documents). Opened: `Skill-Workshop.md` (`1htIDzLzAaUNPgUGjZ7bbr13RyaaDNVfm`), `Skill Workshop 2.0 Build.md` (`1A08FDKbBhbkxDADu3COk457IgvwaS5ae`), `Skill-Workshop 2.X 개발.md` (`1t-RPGe7kbrzp0lyEJAKW3mF_A0dUusMW`), `범용 연구 감사 체계 구축.md` (`13o7PIDxIgtNIazkuW-lWRFlHZKvgaQTN`).
- 2.4.4 INTEGRATED `Semantic-Core` zip: `runtime/PIPELINE.md`, `runtime/CAPABILITY_ROUTING.md`, `runtime/AUTHORITY_MAP.json`.
- Local review guide `JEV_REVIEW_STANDALONE.md` (2026-12-26.1) for LIRA/JEV, M8 and M37.

The archive documents were not exhaustively dumped: nine files above plus the 21 individual `SKILL.md` texts. A Drive full-text search for the literal phrase "유기체" returned no reliable hit, and Notion title search for "메서드" / "유기체" found no page. The organism metaphor is therefore recorded as the user's current formulation, not as a quoted archive line. The closest archive formulations are below.

## What the archive says

- 2.4.4 manifest: `skill_count: 21`, `semantic_change: false`, 21 individual skill zips; the 21 names are recorded in the table below.
- 2.4.0 retrospective (`Skill-Workshop 2.X 개발.md`, around line 5204): Skill-Workshop is described as "21개의 비교적 안정된 기관(institution) 위에서 workflow가 상황에 따라 조립되는 작은 운영체제" — small operating system where workflows are assembled by situation on top of 21 stable institutions. The same passage lists 9 workflow archetypes, 8 reusable motifs, guarded transitions and a multi-axis state model. Around line 4936 it names the four missing layers: Workflow Archetype Registry, Conditional Orchestrator, Unified State Semantics, Cross-Workflow Learning.
- 2.4.4 `CAPABILITY_ROUTING.md`: `task need -> available atomic capabilities -> connection/permission filter -> side-effect filter -> smallest sufficient composition -> execute -> verify -> receipt`; tool success never upgrades scientific authority; host names are execution coordinates.
- 2026-11-27 design proposal in this repository: the 21-skill topology is historical, not a requirement; a task-local graph is assembled from semantic capabilities; the mapping table there is a "proposed compatibility register, not evidence that replacements have passed equivalence tests".
- `docs/capability-substitution.md`: NAPKIN's default candidate is no standalone rewrite — reuse an accessible original archive record plus a source-bound seed reference (shadow consolidation).

## 21 legacy skills → 12 modern capability contracts

Disposition counts: preserved 6, merged 14, absorbed 1, retired 0. Legacy names remain resolvable aliases in `capability_registry.json`.

| Legacy | Capability | Disposition | Consumer obligation kept |
| --- | --- | --- | --- |
| ADAPTER | interface_equivalence | merged | interface delta before equivalence comparison |
| ATLAS | context_custody | merged | canonical longitudinal state and genealogy without authority upgrade |
| AXIOM | formal_analysis | preserved | declared formal structure, invariant/obstruction ledger, no empirical authority |
| CACHE | context_custody | merged | minimum fresh authoritative context; inherit only |
| COURT | admission_adjudication | merged | claim-scoped verdict against a predeclared charter and evidence roots |
| FORGE | artifact_build | preserved | reproducible artifact with tests, manifest, integrity; build success ≠ science |
| HARBOR | interface_equivalence | merged | claim-scoped environment equivalence backed by a registered test root |
| HUMANIZER | research_communication | merged | intent-bound edit preserving claims, literals and author choices |
| KWRITE | research_communication | merged | provenance-bound, blinded, position-balanced prose evaluation |
| LANTERN | adversarial_probe | preserved | bounded countermodels and falsifiers without adjudication authority |
| MOSAIC | synthesis | preserved | provenance-preserving merge; conflicts and HOLDs survive |
| NAPKIN | context_custody | absorbed | raw seed preserved before formalization as a source-bound field |
| ORBIT | research_control | merged | bounded branch topology, budgets, stops and merge contracts |
| PIVOT | representation_reframe | preserved | prospective representation change preserving the frozen explanandum |
| PRISM | admission_adjudication | merged | perspective and authority-domain separation; plurality is not replication |
| RAVEL | research_control | merged | iterative loop control, stopping and promotion/hold/reject transitions |
| RHETOR | research_communication | merged | evidence-bound rhetorical plan for a declared audience |
| SCOUT | source_discovery | preserved | canonical-first high-recall discovery with provenance and access status |
| SENTINEL | admission_adjudication | merged | permission, capability, evidence-entry and risk gate before action |
| STEWARD | continuation_ledger | merged | lawful continuation and inheritance boundary for the same run |
| TRACE | continuation_ledger | merged | execution provenance, recoverable handoff and delivery receipt |

## Contract fields carried into the registry

Each capability records: tags, authority ceiling, side effects, cost class with token/minute estimate, required tools, required capabilities (dependency DAG), redundancy key, 0–1 LIRA/JEV prior (`S`, `U`, `F`, `I`, `P0`), and a consumer contract (inputs, outputs, preconditions, verification gate, falsifier).

Prior values are design judgments, not probabilities and not measured effects. They exist so a request can be evaluated with the same rules when the caller supplies no override, and every axis stays overridable or `null`.

## Limits of this reading

- The archive was sampled, not exhaustively verified; `2.4.4-INTEGRATED` was the only release package opened in full at the SKILL.md level.
- Equivalence between a legacy skill and its capability was not tested with consumer fixtures here. The register records lineage and intended contracts only; it does not claim an equivalence proof or a release.
- `TRACE`/`STEWARD` and `ADAPTER`/`HARBOR` precedence relations are recorded as dependencies (`continuation_ledger -> interface_equivalence`) from the README proposal; no live Research OS consumer was migrated.
