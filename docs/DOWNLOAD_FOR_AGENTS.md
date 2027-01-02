# Download Skill-Workshop — guide for agents (ChatGPT, Claude, Muse, Pickle)

Every green push to `main` publishes a rolling GitHub Release tagged [`latest`](https://github.com/WhoSia/Skill-Workshop/releases/tag/latest). Each build attaches the same four assets:

| Asset | One-click download |
| --- | --- |
| ZIP bundle | <https://github.com/WhoSia/Skill-Workshop/releases/download/latest/skill-workshop-bundle.zip> |
| tar.gz bundle | <https://github.com/WhoSia/Skill-Workshop/releases/download/latest/skill-workshop-bundle.tar.gz> |
| Manifest (commit, version, sizes, SHA-256, usage) | <https://github.com/WhoSia/Skill-Workshop/releases/download/latest/manifest.json> |
| SHA-256 checksums | <https://github.com/WhoSia/Skill-Workshop/releases/download/latest/SHA256SUMS.txt> |

## Verify first

```bash
base=https://github.com/WhoSia/Skill-Workshop/releases/download/latest
mkdir -p skill-workshop-download && cd skill-workshop-download
curl -fsSL -O "$base/SHA256SUMS.txt" -O "$base/manifest.json" \
  -O "$base/skill-workshop-bundle.tar.gz" -O "$base/skill-workshop-bundle.zip"
sha256sum -c SHA256SUMS.txt
```

- `manifest.json` records the source commit SHA, the version, each archive's byte size and SHA-256, the entry points, and usage snippets for each host.
- `SHA256SUMS.txt` covers `manifest.json` and both archives in standard `sha256sum -c` format.
- `latest` is a rolling tag: every green `main` build replaces the assets in place. Compare `manifest.json`'s `commit` with the commit you meant to use, and record `commit` plus the archive SHA-256s when reproducibility matters.

## Extract and choose an entry point

```bash
tar -xzf skill-workshop-bundle.tar.gz     # or: unzip skill-workshop-bundle.zip
```

Everything extracts under `skill-workshop/`:

| Path | Use |
| --- | --- |
| `skill-workshop/prototypes/portable/workshop/SKILL.md` | Compact portable skill instruction (no runtime, service or helper required) with `references/` read selectively and optional `scripts/` (Node >= 22.6). |
| `skill-workshop/candidates/<name>/SKILL.md` | 19 standalone candidate instructions. |
| `skill-workshop/experiments/bounded-control/*.mjs` | Deterministic helper modules and regression scripts (`node experiments/bounded-control/<name>.test.mjs` from the bundle root). |
| `skill-workshop/composition/` | Adaptive Research Composition prototype: 21 legacy skills and 4 candidate skills mapped to 16 capability contracts, Rust `sw-core`, strict TypeScript runtime and CLI, schemas, fixtures and `SPEC.md`. |

## Per-host quick notes

### ChatGPT

- Upload `skill-workshop-bundle.zip` in a chat with file access (Code Interpreter / Python), or paste the release URL and ask the agent to fetch the archive and verify it against `SHA256SUMS.txt`.
- ChatGPT has no repository skill installer. Ask it to extract the archive and read `skill-workshop/prototypes/portable/workshop/SKILL.md`, loading a reference only when the task needs it.
- Nothing is installed into ChatGPT by this bundle.

### Claude

- Claude Code: extract the bundle, copy `skill-workshop/prototypes/portable/workshop/` to `~/.claude/skills/workshop/` (or a project `.claude/skills/workshop/`), start a session and confirm the skill is listed before relying on it.
- Claude surfaces that accept skill uploads: upload the same `workshop/` folder or its files as a skill.
- This bundle is not a signed Claude plugin archive, and no host acceptance run is claimed here.

### Muse

- Give Muse the release URL or the archive. It can download `skill-workshop-bundle.tar.gz`, verify it against `SHA256SUMS.txt`, extract it into its workspace, and use `skill-workshop/prototypes/portable/workshop/SKILL.md` as its instruction with references read on demand.

### Pickle

- A Pickle agent with shell and file access can run the whole flow in one block:

```bash
base=https://github.com/WhoSia/Skill-Workshop/releases/download/latest
dir="$PWD/skill-workshop-download"
mkdir -p "$dir" && cd "$dir"
curl -fsSL -O "$base/SHA256SUMS.txt" -O "$base/manifest.json" -O "$base/skill-workshop-bundle.tar.gz"
grep ' skill-workshop-bundle.tar.gz$' SHA256SUMS.txt | sha256sum -c -
tar -xzf skill-workshop-bundle.tar.gz
```

- Then read `skill-workshop/prototypes/portable/workshop/SKILL.md`. Keep the extracted folder if the composition prototype will be run.

## Running the composition prototype (optional)

```bash
cd skill-workshop/composition/engine-rs && cargo test --locked && cargo build --release --locked
cd ../runtime-ts && npm install && npm run typecheck
SW_CORE_BIN=../engine-rs/target/release/sw-core npm test
node --experimental-strip-types src/cli.ts compose --request fixtures/scenario_paper.json
```

Needs Rust (std only, no crates) and Node >= 22.6 with type stripping; TypeScript 5.9 is the only dev dependency for the typecheck. No model API, network service or database is used.

## What this bundle is not

- Not a production release and not a replacement for Skill-Workshop 2.4.4.
- Not a host-certified plugin, and no model-level benefit is claimed: the composition tests use synthetic fixtures and check the rules.
- It installs and executes nothing on download; each host decides how to load the instruction file.
