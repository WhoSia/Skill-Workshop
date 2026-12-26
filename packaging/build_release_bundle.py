#!/usr/bin/env python3
"""Build the deterministic Skill-Workshop release bundle from a Git commit; never installs or publishes."""
import argparse
import gzip
import hashlib
import io
import json
import re
import subprocess
import tarfile
import zipfile
from pathlib import Path

BUNDLE_ROOT = "skill-workshop"
REPO_SLUG = "WhoSia/Skill-Workshop"
RELEASE_TAG = "latest"
ZIP_NAME = "skill-workshop-bundle.zip"
TAR_NAME = "skill-workshop-bundle.tar.gz"
MANIFEST_NAME = "manifest.json"
SUMS_NAME = "SHA256SUMS.txt"
NOTES_NAME = "RELEASE_NOTES.md"
EXCLUDED_PREFIXES = (".github/",)
VERSION_PATH = "composition/runtime-ts/package.json"
MAX_PATH_BYTES = 200


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])


def resolve_commit(repo, commit):
    try:
        resolved = subprocess.check_output(
            ["git", "-C", str(repo), "rev-parse", "--verify", str(commit) + "^{commit}"],
            stderr=subprocess.DEVNULL,
        ).decode().strip()
    except subprocess.CalledProcessError:
        raise ValueError("commit does not resolve to a Git commit: " + str(commit)) from None
    if not re.fullmatch(r"[0-9a-f]{40}", resolved):
        raise ValueError("commit must resolve to a full 40-character Git SHA")
    return resolved


def read_tree(repo, commit):
    """Return sorted (path, mode, bytes) for every tracked file at commit, excluding CI-only paths."""
    files = []
    listing = git(repo, "ls-tree", "-r", "-z", "--full-tree", commit)
    for entry in listing.split(b"\0"):
        if not entry:
            continue
        meta, raw_path = entry.split(b"\t", 1)
        mode, kind, blob = meta.decode().split(" ")
        path = raw_path.decode("utf-8")
        if any(path.startswith(prefix) for prefix in EXCLUDED_PREFIXES):
            continue
        if kind != "blob" or mode not in ("100644", "100755"):
            raise ValueError("unsupported tree entry (symlink or submodule): " + path)
        if path.startswith("/") or "\\" in path or ".." in path.split("/") or "\n" in path or "\0" in path:
            raise ValueError("unsafe path: " + path)
        if len(path.encode("utf-8")) > MAX_PATH_BYTES:
            raise ValueError("path too long for a portable archive: " + path)
        data = git(repo, "cat-file", "blob", blob)
        files.append((path, 0o755 if mode == "100755" else 0o644, data))
    if not any(path == VERSION_PATH for path, _, _ in files):
        raise ValueError("missing " + VERSION_PATH + " at commit " + commit)
    files.sort(key=lambda item: item[0])
    return files


def read_version(files):
    raw = next(data for path, _, data in files if path == VERSION_PATH)
    version = json.loads(raw.decode("utf-8")).get("version")
    if not isinstance(version, str) or not re.fullmatch(r"\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?", version):
        raise ValueError("invalid version in " + VERSION_PATH)
    return version


def build_zip(files):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED) as archive:
        for path, mode, data in files:
            info = zipfile.ZipInfo(BUNDLE_ROOT + "/" + path, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (0o100000 | mode) << 16
            info.compress_type = zipfile.ZIP_STORED
            archive.writestr(info, data)
    return buffer.getvalue()


def build_tar_gz(files):
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w", format=tarfile.USTAR_FORMAT) as archive:
        for path, mode, data in files:
            info = tarfile.TarInfo(BUNDLE_ROOT + "/" + path)
            info.size = len(data)
            info.mtime = 0
            info.mode = mode
            info.uid = info.gid = 0
            info.uname = info.gname = ""
            info.type = tarfile.REGTYPE
            archive.addfile(info, io.BytesIO(data))
    out = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=out, mtime=0, compresslevel=9) as gz:
        gz.write(raw.getvalue())
    return out.getvalue()


def build_manifest(commit, commit_date, version, files, tar_bytes, zip_bytes, tag):
    base = "https://github.com/" + REPO_SLUG + "/releases/download/" + tag + "/"
    release_url = "https://github.com/" + REPO_SLUG + "/releases/tag/" + tag
    entry_points = {
        "readme": BUNDLE_ROOT + "/README.md",
        "portableSkillInstruction": BUNDLE_ROOT + "/prototypes/portable/workshop/SKILL.md",
        "candidateSkills": BUNDLE_ROOT + "/candidates/<name>/SKILL.md",
        "compositionRegistry": BUNDLE_ROOT + "/composition/capability_registry.json",
        "compositionSpec": BUNDLE_ROOT + "/composition/SPEC.md",
        "agentGuide": BUNDLE_ROOT + "/docs/DOWNLOAD_FOR_AGENTS.md",
    }
    return {
        "format": "skill-workshop-release-bundle-v1",
        "status": "PROTOTYPE_PUBLIC_BUNDLE",
        "name": BUNDLE_ROOT,
        "version": version,
        "commit": commit,
        "commitShort": commit[:7],
        "commitDate": commit_date,
        "repository": "https://github.com/" + REPO_SLUG,
        "releaseTag": tag,
        "releaseUrl": release_url,
        "downloadBaseUrl": base,
        "bundleRoot": BUNDLE_ROOT,
        "excludedPrefixes": list(EXCLUDED_PREFIXES),
        "fileCount": len(files),
        "uncompressedBytes": sum(len(data) for _, _, data in files),
        "assets": [
            {
                "name": TAR_NAME,
                "contentType": "application/gzip",
                "bytes": len(tar_bytes),
                "sha256": hashlib.sha256(tar_bytes).hexdigest(),
                "url": base + TAR_NAME,
            },
            {
                "name": ZIP_NAME,
                "contentType": "application/zip",
                "bytes": len(zip_bytes),
                "sha256": hashlib.sha256(zip_bytes).hexdigest(),
                "url": base + ZIP_NAME,
            },
        ],
        "checksumManifest": {
            "name": SUMS_NAME,
            "url": base + SUMS_NAME,
            "algorithm": "sha256",
            "covers": sorted([MANIFEST_NAME, TAR_NAME, ZIP_NAME]),
        },
        "verify": (
            "curl -fsSL -O " + base + SUMS_NAME + " && curl -fsSL -O " + base + MANIFEST_NAME
            + " && curl -fsSL -O " + base + ZIP_NAME + " && curl -fsSL -O " + base + TAR_NAME
            + " && sha256sum -c " + SUMS_NAME
        ),
        "entryPoints": entry_points,
        "usage": {
            "chatgpt": (
                "In a chat with file/Python access, upload " + ZIP_NAME + " or ask the agent to fetch "
                + base + ZIP_NAME + ", check it against " + SUMS_NAME + ", extract it, and read "
                "skill-workshop/prototypes/portable/workshop/SKILL.md. ChatGPT has no repository skill installer; "
                "treat the extracted SKILL.md and its references as instruction text and read them selectively."
            ),
            "claude": (
                "Download and verify the bundle, extract it, then use the skill-workshop/prototypes/portable/workshop/ "
                "folder (SKILL.md, references, scripts) where Claude reads skills (for Claude Code: copy it to "
                "~/.claude/skills/workshop/, or upload the files as a project skill). This bundle is not a signed "
                "Claude plugin archive and was not host-certified."
            ),
            "muse": (
                "Give Muse " + release_url + " or the bundle archive; it can download the tarball, verify SHA-256 "
                "against " + SUMS_NAME + ", extract it to its workspace, and load "
                "skill-workshop/prototypes/portable/workshop/SKILL.md with its references read only when relevant."
            ),
            "pickle": (
                "A Pickle agent with shell/file access can run: base=" + base + "; "
                "curl -fsSL -O \"$base/" + SUMS_NAME + "\" -O \"$base/" + MANIFEST_NAME + "\" -O \"$base/" + TAR_NAME
                + "\" && grep ' " + TAR_NAME + "$' " + SUMS_NAME + " | sha256sum -c - && tar -xzf " + TAR_NAME
                + " && read skill-workshop/prototypes/portable/workshop/SKILL.md. The composition runtime "
                "additionally needs Rust (cargo) and Node >= 22.6 and is source-only in this bundle."
            ),
        },
        "limits": [
            "Prototype bundle: not a production release, not a host-verified plugin, and not a replacement for Skill-Workshop 2.4.4.",
            "Composition tests use synthetic fixtures and rule checks; no model-level benefit or live host acceptance is measured.",
            "Downloading the bundle installs and executes nothing; hosts decide how to load SKILL.md.",
            "latest is a rolling tag re-uploaded by each green main build; pin the commit and SHA-256 from manifest.json when reproducibility matters.",
        ],
    }


def render_notes(manifest):
    lines = [
        "# Skill-Workshop bundle — " + manifest["releaseTag"],
        "",
        "- Version: `" + manifest["version"] + "`",
        "- Commit: `" + manifest["commit"] + "`",
        "- Commit date: " + manifest["commitDate"],
        "- Files: " + str(manifest["fileCount"]) + " (" + str(manifest["uncompressedBytes"]) + " bytes uncompressed)",
        "",
        "Rolling bundle of the Skill-Workshop source tree, re-published by CI after every green push to `main`.",
        "This is a prototype: it is not a production release and not a host-certified plugin.",
        "",
        "## Assets",
        "",
        "| Asset | Bytes | SHA-256 |",
        "| --- | ---: | --- |",
    ]
    for asset in manifest["assets"]:
        lines.append("| [" + asset["name"] + "](" + asset["url"] + ") | " + str(asset["bytes"]) + " | `" + asset["sha256"] + "` |")
    lines += [
        "| [" + MANIFEST_NAME + "](" + manifest["downloadBaseUrl"] + MANIFEST_NAME + ") | — | listed in " + SUMS_NAME + " |",
        "| [" + SUMS_NAME + "](" + manifest["downloadBaseUrl"] + SUMS_NAME + ") | — | lists manifest and archives |",
        "",
        "## Verify",
        "",
        "```bash",
        "base=" + manifest["downloadBaseUrl"],
        "curl -fsSL -O \"$base\"/" + SUMS_NAME + " -O \"$base\"/" + MANIFEST_NAME + " -O \"$base\"/" + ZIP_NAME + " -O \"$base\"/" + TAR_NAME,
        "sha256sum -c " + SUMS_NAME,
        "```",
        "",
        "## Start here",
        "",
        "- Portable skill instruction: `" + manifest["entryPoints"]["portableSkillInstruction"] + "`",
        "- Agent guide for ChatGPT / Claude / Muse / Pickle: `" + manifest["entryPoints"]["agentGuide"] + "`",
        "- Composition prototype: `" + manifest["entryPoints"]["compositionRegistry"] + "` and `" + manifest["entryPoints"]["compositionSpec"] + "`",
        "",
        "`latest` is a rolling tag: each green `main` build replaces these assets in place, so check the commit and SHA-256 in `" + MANIFEST_NAME + "`.",
        "",
    ]
    return "\n".join(lines)


def build(repo, output_dir, commit="HEAD", tag=RELEASE_TAG):
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]*", tag):
        raise ValueError("invalid release tag")
    repo = Path(repo)
    resolved = resolve_commit(repo, commit)
    files = read_tree(repo, resolved)
    version = read_version(files)
    commit_date = git(repo, "show", "-s", "--format=%cI", resolved).decode().strip()
    zip_bytes = build_zip(files)
    tar_bytes = build_tar_gz(files)
    manifest = build_manifest(resolved, commit_date, version, files, tar_bytes, zip_bytes, tag)
    manifest_bytes = (json.dumps(manifest, sort_keys=True, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    sums_inputs = {
        MANIFEST_NAME: hashlib.sha256(manifest_bytes).hexdigest(),
        TAR_NAME: hashlib.sha256(tar_bytes).hexdigest(),
        ZIP_NAME: hashlib.sha256(zip_bytes).hexdigest(),
    }
    sums_bytes = "".join(digest + "  " + name + "\n" for name, digest in sorted(sums_inputs.items())).encode("utf-8")
    notes_bytes = render_notes(manifest).encode("utf-8")
    outputs = {
        ZIP_NAME: zip_bytes,
        TAR_NAME: tar_bytes,
        MANIFEST_NAME: manifest_bytes,
        SUMS_NAME: sums_bytes,
        NOTES_NAME: notes_bytes,
    }
    output_dir = Path(output_dir)
    existing = [name for name in outputs if (output_dir / name).exists()]
    if existing:
        raise FileExistsError("refusing to overwrite existing bundle outputs: " + ", ".join(sorted(existing)))
    output_dir.mkdir(parents=True, exist_ok=True)
    for name, data in outputs.items():
        (output_dir / name).write_bytes(data)
    return {
        "commit": resolved,
        "version": version,
        "fileCount": manifest["fileCount"],
        "uncompressedBytes": manifest["uncompressedBytes"],
        "assets": {asset["name"]: {"bytes": asset["bytes"], "sha256": asset["sha256"]} for asset in manifest["assets"]},
        "manifestSha256": sums_inputs[MANIFEST_NAME],
        "checksumsSha256": hashlib.sha256(sums_bytes).hexdigest(),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--repo", type=Path, default=Path("."))
    parser.add_argument("--commit", default="HEAD")
    parser.add_argument("--tag", default=RELEASE_TAG)
    args = parser.parse_args()
    print(json.dumps(build(args.repo, args.output_dir, args.commit, args.tag), sort_keys=True))
