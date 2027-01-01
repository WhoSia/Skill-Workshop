---
name: link-audit
description: Audit a Markdown knowledge base, read-only and deterministically, for broken wiki links and relative Markdown links, ambiguous wiki targets, orphan pages, one-way backlinks and pages over a word limit. Use when the links, backlinks or size of a note set are claimed to be tidy.
---

# LINK-AUDIT — candidate knowledge-base link audit skill

Turn "the links are clean" into a checked list about a directory of Markdown notes. It reports structural findings only: a broken link, an unreferenced page, a missing return link and an oversized page are facts about the files, not a judgment of their content or authority.

## Run the audit

- Fix the root directory, the length limit in whitespace-delimited words, and whether warnings should fail the run (`--strict`) before looking at the result.
- Run the deterministic helper when the host exposes Node: `node experiments/bounded-control/link-audit.mjs --root <dir> --max-words <n> [--strict]`. Optional helper module: `experiments/bounded-control/link-audit.mjs`. It reads only files under the root, skips dot-directories and `node_modules`, makes no network access and prints one JSON receipt. Exit codes: 0 PASS, 1 FAIL, 2 bad input.
- Know how each link is read. Wiki links `[[Target]]`, `[[Target|alias]]`, `[[Target#heading]]` and embeds `![[Target]]` resolve by exact relative path or exact file basename (`Target` or `Target.md`). Relative Markdown links `[text](path)` resolve against the source file's directory; scheme-qualified, protocol-relative and same-page anchor targets are skipped, and a path that escapes the root is broken. Links inside fenced blocks and inline code are ignored.
- Read the findings by kind: `broken` (no target), `ambiguous` (a wiki name matches several files; candidates are listed), `orphans` (no inbound link from another page), `oneWay` (A links B but B does not link A directly), `oversized` (word count above the limit). Broken and ambiguous findings are errors; orphans, one-way pairs and oversized pages are warnings and fail the run only under `--strict`.
- Treat an empty finding list as a statement about this root and these rules only. Case differences, anchors beyond the heading separator, URL forms outside the tested set and links produced at render time are not resolved, and a page may be linked from outside the root.

## Act on the result

- Fix broken and ambiguous links at the source, or record them as intentional debt with the reason. Resolve an ambiguous wiki name by writing the disambiguating path or renaming one file, not by picking the first candidate.
- For an orphan or a one-way link, add the return link only if it is true in the content; otherwise leave it and say why. For an oversized page, split or summarize only when the reader's task supports it; the limit is a prompt, not a verdict.
- Report findings with file, raw link, target and candidates or counts. Re-run after edits instead of trusting a remembered result.

## Result

Return root, rules, `status`, counts by link kind and the finding lists with locations. Do not claim a note set is consistent beyond the audited root and rules, and do not edit content to make an audit pass against the owner's intent.
