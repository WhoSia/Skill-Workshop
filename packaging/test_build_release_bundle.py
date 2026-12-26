import hashlib
import json
import subprocess
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path
from build_release_bundle import (
    BUNDLE_ROOT, MANIFEST_NAME, NOTES_NAME, SUMS_NAME, TAR_NAME, ZIP_NAME, build,
)

BASE_FILES = {
    "README.md": b"# Fixture\n",
    "docs/DOWNLOAD_FOR_AGENTS.md": b"# Agents\n",
    "composition/runtime-ts/package.json": b'{"name":"fixture","version":"0.1.0"}\n',
    "composition/capability_registry.json": b'{"capabilities":[]}\n',
    "prototypes/portable/workshop/SKILL.md": b"---\nname: workshop\ndescription: fixture\n---\n# Workshop\n",
    ".github/workflows/composition-ci.yml": b"name: excluded\n",
}
OUTPUT_NAMES = (ZIP_NAME, TAR_NAME, MANIFEST_NAME, SUMS_NAME, NOTES_NAME)


class ReleaseBundleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def git(self, repo, *args):
        return subprocess.check_output(["git", "-C", str(repo), *args], text=True)

    def make_repo(self, name, files):
        repo = self.root / name
        repo.mkdir()
        self.git(repo, "init", "-q")
        self.git(repo, "config", "user.name", "Fixture")
        self.git(repo, "config", "user.email", "fixture@example.invalid")
        for path, data in files.items():
            target = repo / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        self.git(repo, "add", ".")
        self.git(repo, "commit", "-qm", "fixture")
        return repo

    def out(self, name):
        return self.root / name

    def test_reproducible_across_output_directories(self):
        repo = self.make_repo("repo", BASE_FILES)
        first = build(repo, self.out("a"))
        second = build(repo, self.out("b"))
        self.assertEqual(first, second)
        for name in OUTPUT_NAMES:
            self.assertEqual((self.out("a") / name).read_bytes(), (self.out("b") / name).read_bytes(), name)

    def test_manifest_assets_and_checksums_are_consistent(self):
        repo = self.make_repo("repo", BASE_FILES)
        head = self.git(repo, "rev-parse", "HEAD").strip()
        summary = build(repo, self.out("dist"))
        manifest_path = self.out("dist") / MANIFEST_NAME
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(manifest["format"], "skill-workshop-release-bundle-v1")
        self.assertEqual(manifest["status"], "PROTOTYPE_PUBLIC_BUNDLE")
        self.assertEqual(manifest["commit"], head)
        self.assertEqual(manifest["commitShort"], head[:7])
        self.assertEqual(manifest["version"], "0.1.0")
        self.assertEqual(manifest["fileCount"], len(BASE_FILES) - 1)
        self.assertEqual(manifest["bundleRoot"], BUNDLE_ROOT)
        self.assertEqual(manifest["excludedPrefixes"], [".github/"])
        self.assertEqual(sorted(manifest["usage"]), ["chatgpt", "claude", "muse", "pickle"])
        base = "https://github.com/WhoSia/Skill-Workshop/releases/download/latest/"
        self.assertEqual(manifest["downloadBaseUrl"], base)
        self.assertEqual([asset["name"] for asset in manifest["assets"]], [TAR_NAME, ZIP_NAME])
        for asset in manifest["assets"]:
            data = (self.out("dist") / asset["name"]).read_bytes()
            self.assertEqual(asset["bytes"], len(data))
            self.assertEqual(asset["sha256"], hashlib.sha256(data).hexdigest())
            self.assertEqual(asset["url"], base + asset["name"])
            self.assertEqual(summary["assets"][asset["name"]]["sha256"], asset["sha256"])
        self.assertEqual(manifest["checksumManifest"]["covers"], sorted([MANIFEST_NAME, TAR_NAME, ZIP_NAME]))
        self.assertIn("sha256sum -c " + SUMS_NAME, manifest["verify"])
        lines = (self.out("dist") / SUMS_NAME).read_text(encoding="utf-8").splitlines()
        self.assertEqual([line.split("  ", 1)[1] for line in lines], sorted([MANIFEST_NAME, TAR_NAME, ZIP_NAME]))
        for line in lines:
            digest, name = line.split("  ", 1)
            self.assertEqual(digest, hashlib.sha256((self.out("dist") / name).read_bytes()).hexdigest(), name)
        notes = (self.out("dist") / NOTES_NAME).read_text(encoding="utf-8")
        self.assertIn(head, notes)
        self.assertIn(base + ZIP_NAME, notes)

    def test_zip_and_tar_carry_the_same_pinned_bytes(self):
        repo = self.make_repo("repo", BASE_FILES)
        build(repo, self.out("dist"))
        expected = {name: data for name, data in BASE_FILES.items() if not name.startswith(".github/")}
        with zipfile.ZipFile(self.out("dist") / ZIP_NAME) as archive:
            self.assertIsNone(archive.testzip())
            infos = archive.infolist()
            self.assertEqual([info.filename for info in infos], sorted(BUNDLE_ROOT + "/" + name for name in expected))
            for info in infos:
                self.assertEqual(info.date_time, (1980, 1, 1, 0, 0, 0))
                self.assertEqual(info.external_attr >> 16, 0o100644)
                self.assertEqual(archive.read(info.filename), expected[info.filename[len(BUNDLE_ROOT) + 1:]])
        with tarfile.open(self.out("dist") / TAR_NAME, "r:gz") as archive:
            members = archive.getmembers()
            self.assertEqual([member.name for member in members], sorted(BUNDLE_ROOT + "/" + name for name in expected))
            for member in members:
                self.assertTrue(member.isfile())
                self.assertEqual((member.mtime, member.uid, member.gid, member.uname, member.gname), (0, 0, 0, "", ""))
                self.assertEqual(member.mode, 0o644)
                stream = archive.extractfile(member)
                self.assertEqual(stream.read(), expected[member.name[len(BUNDLE_ROOT) + 1:]])
        self.assertFalse(any("SKILL.md" in name and ".github" in name for name in expected))

    def test_dirty_worktree_and_later_commits_do_not_change_pinned_build(self):
        repo = self.make_repo("repo", BASE_FILES)
        pinned = self.git(repo, "rev-parse", "HEAD").strip()
        first = build(repo, self.out("a"))
        (repo / "README.md").write_bytes(b"dirty worktree\n")
        self.assertEqual(first, build(repo, self.out("b"), commit=pinned))
        (repo / "extra.txt").write_bytes(b"later commit\n")
        self.git(repo, "add", "extra.txt")
        self.git(repo, "commit", "-qm", "later")
        after = build(repo, self.out("c"), commit=pinned)
        self.assertEqual(first, after)
        self.assertEqual(after["commit"], pinned)
        self.assertNotEqual(self.git(repo, "rev-parse", "HEAD").strip(), pinned)

    def test_refuses_to_overwrite_existing_outputs(self):
        repo = self.make_repo("repo", BASE_FILES)
        build(repo, self.out("dist"))
        original = (self.out("dist") / ZIP_NAME).read_bytes()
        with self.assertRaises(FileExistsError):
            build(repo, self.out("dist"))
        self.assertEqual((self.out("dist") / ZIP_NAME).read_bytes(), original)

    def test_invalid_commit_version_or_tag_is_rejected(self):
        repo = self.make_repo("repo", BASE_FILES)
        with self.assertRaisesRegex(ValueError, "commit does not resolve"):
            build(repo, self.out("a"), commit="0" * 40)
        with self.assertRaises(ValueError):
            build(repo, self.out("b"), tag="../evil")
        self.assertFalse(self.out("a").exists())
        self.assertFalse(self.out("b").exists())

    def test_missing_or_malformed_version_is_rejected(self):
        files = dict(BASE_FILES)
        del files["composition/runtime-ts/package.json"]
        repo = self.make_repo("no-version", files)
        with self.assertRaisesRegex(ValueError, "missing composition/runtime-ts/package.json"):
            build(repo, self.out("a"))
        bad = dict(BASE_FILES)
        bad["composition/runtime-ts/package.json"] = b'{"version":"not a version"}\n'
        repo = self.make_repo("bad-version", bad)
        with self.assertRaisesRegex(ValueError, "invalid version"):
            build(repo, self.out("b"))
        self.assertFalse(self.out("a").exists())
        self.assertFalse(self.out("b").exists())


if __name__ == "__main__":
    unittest.main()
