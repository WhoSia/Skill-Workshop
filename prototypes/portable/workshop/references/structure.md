# Structure — formalization and counterexamples

**Formalize selectively (AXIOM).** Specify objects, domain, target, observations and admissible transformations. Locate the load-bearing assumptions; seek invariants, equivalences, obstructions and minimal examples. Distinguish proof, finite exhaustive verification, sampled consistency and conjecture. Use known theorems or structure before brute force.

**Generate alternatives.** Derive a candidate from the failure mechanism: relax one assumption, strengthen a necessary condition, change the construction, or factor the problem into a tractable subproblem. Compare a direct solution and one structurally different candidate when the choice matters. Give the cheapest calculation, proof step or prototype that could distinguish them; carry out that step when feasible. Avoid merely renaming the same idea.

**Isolate reproducible failures.** Preserve the original case. Define a precise reproduction predicate; remove chunks of inputs or operations only when the failure survives, then try single deletions. Invalid or unresolved executions are not reproductions. A deletion-minimal case need not be globally smallest or identify the unique cause. Repair the mechanism and replay the original case as well as the reduced witness. Skip minimization when direct diagnosis is cheaper.

**Attack what matters (LANTERN).** Fix the exact claim and construct an admissible counterexample, observationally equivalent rival, stronger baseline or negative control. A witness outside the domain does not refute the claim. Repeated attacks on the same mechanism have diminishing value; seek a different discriminating test. A failed search is not proof.

Return the useful result or obstruction, scope, assumptions, and next decisive observation or computation. Do not invoke every method or add a new claim of novelty.
