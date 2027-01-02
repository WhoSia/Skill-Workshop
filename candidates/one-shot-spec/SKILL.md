---
name: one-shot-spec
description: Write or execute a one-shot task brief in four boxes — goal, pass line with counterexamples, environment and prohibitions, and what must be delivered — so a delegated task can close in one round, with method and search left free inside those boundaries.
---

# ONE-SHOT-SPEC — candidate task-brief skill

Turn a request into a frame a single delegated round can finish without a second conversation. The frame fixes four things only; how the executor searches, chooses tools and orders experiments stays theirs.

## The four boxes

- `[Goal]` — one line naming the outcome that should exist afterwards, not the activity. "The audit says which pages are stale", not "review the pages".
- `[Pass line / counterexamples]` — two or three conditions that mean fail. Write them against measured output, not status flags: a sample actually read, counts reconciled with the source, a checksum or round trip verified. Add the failure that already happened — a proxy count that passed while the output was wrong, a "flexible" limit that silently truncated the options — so it cannot repeat.
- `[Environment / prohibitions]` — the real path, OS and shell, the interpreter or virtual environment to use, what must not be touched (frozen files, other work in progress), the spending limit (zero cost first), and whether committing and pushing are allowed.
- `[What you get back]` — the exact return: changed files and revision, real numbers from the run, one command the caller can paste, and a separate list of what was not verified or remains open.

## Leave the inside free

- Fix the four boxes only. Search strategy, algorithm, tool choice, number and order of experiments belong to the executor; a step-by-step script over-specifies and wastes the round.
- Explore-First, Verify-Once: explore and try freely inside the boundaries, then run the agreed acceptance check once at the end and report its actual output. Do not repeat an identical check to feel sure, and do not ask again for a decision the brief already settled.
- Verify against real output rather than a self-reported "ok", log line or exit code.
- If the pass line turns out to be unreachable, contradictory or ambiguous, stop and report the conflict; do not quietly substitute new criteria.
- When executing such a brief, do not widen its scope: anything outside the four boxes that looks worth doing is a note in the return, not an extra change.

## Result

Return the four filled boxes — `[Goal]`, `[Pass line / counterexamples]`, `[Environment / prohibitions]`, `[What you get back]` — for a brief being written, or the same headings with outcome and evidence for a brief being executed.
