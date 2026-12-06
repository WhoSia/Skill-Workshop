# Study-first R&D — expected-cost inquiry, unreleased candidate

Baseline deployed: 0.1.9, pinned source ea4fe92c70c5f7965d77d03c702bc02231b102cf, verified public archive SHA-256 8270732acf0f9d68078c12a9f6d6b5106cea3cf082b3e5eac44c51e37fc22970. No new plugin release. Current working source has new study-first guidance and the experimental algorithm; do not mistake main for the deployed package.

## Learn, reuse, apply

The current research process distinguishes original custody, deep paper study, harvest/application and knowledge dispatch. Reuse relevant existing study notes and dispatches before new literature discovery, keep one canonical note per original, distinguish actual reading and independent understanding from storage and citation, and connect useful results to existing project workflows. No live push, automatic model training or claim of independent review. The generic portable instructions now express this without private workspace locators or mandatory research overhead for routine tasks.

The existing study of Hellerstein, Kletenik, Liu and Witter (2022), *Adaptivity Gaps for the Stochastic Boolean Function Evaluation Problem*, arXiv:2208.03810v1, was reused; the held original's introduction and related-work definitions were reread from extracted text, and its file metadata checksum matched the study record. No new full-page visual reading or new full-paper study claimed. The existing note was augmented in place with an independent mathematical derivation and concrete implementation, not duplicated. No direct Workshop dispatch was present in the inspected inbox. The paper's independent-bit Boolean model and class lower bounds are not claims about arbitrary research decisions.

## New executable method

Existing Workshop compares a fixed set paid in full with minimax adaptive observation. The paper's comparison is different: one nonadaptive permutation with early termination versus an adaptive decision tree, both minimizing expected evaluation cost. This matters even when minimax is optimal.

For finite enumerated states with positive integer weights, let U(M) be the total weight in target-ambiguous equivalence classes after observing channel subset M. A fixed order must perform its next observation on precisely those unresolved states, so the exact weighted-cost recurrence is F(M)=min_j[c_j U(M)+F(M union {j})], with F=0 when U=0. Subset DP avoids n! enumeration, although constructing partitions has its own cost. The adaptive recurrence for an unresolved subset S is A(S)=min_j[c_j mass(S)+sum_b A(S_jb)], considering splitting channels only. Previously observed channels are constant on S, so S alone is sufficient for the memo key. Full-signature conflicts give an impossibility witness before solving. Divide weighted numerators by the total weight. Neither objective allows an incorrect target or an unsupported early stop.

Implementation: experiments/bounded-control/expected-inquiry.mjs, commit 6272b5da1075b47242e6116497a1e6d9ce9c2b0d. Positive integer costs and weights <= 1e6, <= 512 states, <= 8 channels; worst weighted sum <= 4.096e15, below JS safe integer bound. Supports declared finite joint weights and categorical observations, but categorical optimization coverage is not yet separately established. Input has no implicit real-world prior, admission authority, budget cap or initial free observation field: those would need a separate contract before shipping. The existing minimax API is unchanged.

## Actual experiment

Node 22.16.0 local execution, eight finite synthetic models (152 rows), exhaustive replay of 834 fixed permutations to confirm optimal fixed order; replay of returned adaptive trees verifies target and weighted path cost. Constant-target zero cost and full-signature conflict checks also pass. Three small uniform models agree with the existing study note's independent exact calculations. Adaptive optimality is justified by recurrence; full independent exhaustive adaptive policy comparison is not performed.

| Case | Fixed-order expected | Adaptive expected | Gap |
| --- | ---: | ---: | ---: |
| OR4 | 1.875 | 1.875 | 1 |
| AND4 | 1.875 | 1.875 | 1 |
| parity4 | 4 | 4 | 1 |
| address1 | 2.5 | 2 | 1.25 |
| address2 | 4.5 | 3 | 1.5 |
| two AND terms OR | 3.125 | 2.625 | 25/21 |
| weighted address1 | 3.5 | 3.25 | 14/13 |
| correlated address1 | 2.5 | 2 | 1.25 |

Additional actual replay using exact deployed 0.1.9 minimax oracle: OR3 with independent probabilities (.1,.9,.5), unit costs. Existing minimax policy first reads a and has worst cost 3, expected cost 1.99; expected-optimal policy first reads b, worst cost 3, expected cost 1.15. Optimal fixed-order expected cost also 1.15. This is not evidence that adaptivity or the new solver is universally superior; it exposes objective and tie-order dependence. The original minimax solver remains correct for its objective.

## Independent 0–1 decision axes

Anchored engineering judgments: 0 absent, .25 weak, .50 partial, .75 strong, 1 satisfied in stated scope. No weighted aggregate. Expected usefulness is prospective, not measured model efficacy.

| Candidate | Utility | Existing behavior preservation | Resource efficiency | Feasibility | Evidence | Decision |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Expected-cost comparison before learning | .80 | ? | .60 | .80 | .25 | investigate |
| Expected-cost finite prototype after experiment | .90 | .95 | .75 | .90 | .75 | retain experimental |
| Substitute expected cost for minimax | .50 | .20 | ? | .90 | .25 | reject objective drift |
| Study-first routing in existing references | .95 | .80 | .70 | .95 | .75 | retain source candidate |
| Universal extra paper retrieval each turn | .40 | .55 | .20 | .90 | .25 | reject avoidable work |
| Prior obstruction fallback | .90 | .90 | .75 | .95 | .75 | still candidate, not promoted |
| Independent matched-model quality | .95 | ? | ? | .25 | .00 | unresolved surface |

Entry grows 225 -> 245 whitespace-delimited words, justified by the new research-resumption trigger, with detail only in existing Discovery/Continuity. This is a static context-cost change, not a latency measurement. No new reference file or mandatory retrieval for ordinary tasks. Representation distinguishes comparison objectives without advertising an unbundled helper.

Next: generalize conditional free initial observations and a declared budget/admitted-channel contract only if a concrete use warrants it; assess actual model use and loading before further compression or promoting a package. Keep the separate diagnostic-fallback candidate. Existing official 2.4.4 and account 0.1.9 unchanged. No Actions; no source privacy exposure.
