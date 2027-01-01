---
name: micro-commit-audit
description: Audit a Git revision range, read-only and deterministically, against a micro-commit policy: files per commit, added and changed lines, author/committer identity, AI attribution trailers, and leaked secrets or absolute local paths. Use before pushing or when a commit series is claimed to be clean.
---

# MICRO-COMMIT-AUDIT — candidate commit-policy audit skill

Find out what a commit series actually did against a declared commit policy without loading the diff into context. The audit is read-only: it runs Git queries, never rewrites history, pushes or checks out, and it decides policy compliance only — not code quality, review approval or scientific authority.

## Run the audit

- Fix the inputs before looking at any result: the range `BASE..HEAD` (a linear chain with the base an ancestor of head), the expected identity as one `Name <email>` string applied to both author and committer, and the numeric limits (default one changed file, 100 added lines, 100 changed lines).
- Run the deterministic helper when the host exposes Node and Git: `node experiments/bounded-control/micro-commit-audit.mjs --repo <dir> --range <BASE..HEAD> --author "Name <email>"`, with optional `--max-files`, `--max-added`, `--max-changed`. Optional helper module: `experiments/bounded-control/micro-commit-audit.mjs`. Read its JSON receipt instead of re-deriving counts by eye. Exit codes: 0 PASS, 1 violations, 2 bad input.
- Read each `violations[].rule` by its exact meaning: `max-files` (changed paths in the commit, listed), `max-added` (added lines), `max-changed` (added plus deleted), `identity` (author and committer must both equal the expected string; with none given they must at least match each other), `ai-trailer` (a co-author or generator attributing line in the message), `leak` (a private-key block, token-shaped string or absolute local path in an added line; the matched text is redacted in the receipt), and the range-level `fastForward` (false for a merge commit in range or a base that is not an ancestor).
- Treat an empty commit list as an empty range, not a pass over unknown work. Something the helper cannot see — an untracked file, a value outside the range, a secret no pattern names — is unverified, not compliant.

## Act on the result

- Report the receipt as the finding: commit, rule, measured number or redacted line, limit. Never paste a secret value into a report or chat.
- On a violation in unpublished history, the author may fix the commit or rewrite the local branch before it is pushed. Once history is public, do not amend, rebase or force-push to satisfy the audit; record the violation and apply the rule to new commits.
- A PASS is evidence about one range under one ruleset at one commit and expires when either changes. Re-run after an amend, a rebase or a new commit instead of reusing an earlier verdict.
- If Git or Node is unavailable, state the blocked check; do not estimate counts or invent a receipt. The pattern scan is heuristic and is not a complete secret scanner; its clean result is not a certificate.

## Result

Return the range and endpoint commits, the rules used, `status`, per-commit violations with the exact rule and evidence, and which checks could not run. Do not claim compliance for commits outside the audited range.
