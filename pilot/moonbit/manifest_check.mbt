///|
/// Skill-Workshop candidate-manifest schema check — a MoonBit 1.0 RC port of
/// the pure, offline structural validation in packaging/build_candidate.py.
/// Git blob identities and file contents stay the Python builder's job.

///|
/// True when every character of `s` is 0-9 or a-f.
fn is_all_lower_hex(s : String) -> Bool {
  for c in s {
    let ok = c.is_ascii_digit() || (c >= 'a' && c <= 'f')
    if !ok {
      return false
    }
  }
  true
}

///|
/// True when `s` is exactly 40 lowercase hex characters (a Git SHA-1 hex).
fn is_hex40(s : String) -> Bool {
  s.length() == 40 && is_all_lower_hex(s)
}

///|
/// True when `s` matches [a-z0-9-]+ (candidate folder or module stem).
fn is_slug(s : String) -> Bool {
  if s.is_empty() {
    return false
  }
  for c in s {
    let ok = c.is_ascii_digit() || (c >= 'a' && c <= 'z') || c == '-'
    if !ok {
      return false
    }
  }
  true
}

///|
/// `experiments/bounded-control/<slug><suffix>`.
fn is_module_like(path : String, suffix : String) -> Bool {
  match path[:].strip_prefix("experiments/bounded-control/") {
    Some(rest) =>
      match rest.strip_suffix(suffix[:]) {
        Some(stem) => is_slug(stem.to_owned())
        None => false
      }
    None => false
  }
}

///|
/// Path rule per manifest `kind`, mirroring the three regexes in build_candidate.py.
fn member_path_ok(kind : String, path : String) -> Bool {
  match kind {
    "skill" =>
      match path[:].strip_prefix("candidates/") {
        Some(rest) =>
          match rest.strip_suffix("/SKILL.md") {
            Some(slug) => is_slug(slug.to_owned())
            None => false
          }
        None => false
      }
    "module" => is_module_like(path, ".mjs")
    "test" => is_module_like(path, ".test.mjs")
    _ => false
  }
}

///|
fn string_field(obj : Map[String, Json], key : String) -> String? {
  match obj.get(key) {
    Some(String(s)) => Some(s)
    _ => None
  }
}

///|
fn array_field(obj : Map[String, Json], key : String) -> Array[Json]? {
  match obj.get(key) {
    Some(Array(items)) => Some(items)
    _ => None
  }
}

///|
/// Validate the structure of a candidate manifest JSON text.
/// Returns one code per violation; an empty array means the manifest is valid.
pub fn validate_manifest(text : String) -> Array[String] {
  let problems : Array[String] = []
  let parsed : Json? = Some(@json.parse(text)) catch {
    (_ : @json.ParseError) => None
  }
  match parsed {
    None => problems.push("invalid_json")
    Some(json) => validate_json(json, problems)
  }
  problems
}

///|
fn validate_json(json : Json, problems : Array[String]) -> Unit {
  guard json is Object(obj) else {
    problems.push("manifest_not_object")
    return
  }
  if string_field(obj, "format") != Some("skill-workshop-candidate-bundle-v1") {
    problems.push("invalid_format")
  }
  if string_field(obj, "status") != Some("EXPERIMENTAL_NOT_RELEASE") {
    problems.push("invalid_status")
  }
  match string_field(obj, "sourceCommit") {
    Some(commit) =>
      if !is_hex40(commit) {
        problems.push("invalid_source_commit")
      }
    None => problems.push("invalid_source_commit")
  }
  match array_field(obj, "files") {
    None => problems.push("missing_files")
    Some(items) => check_members(items, problems)
  }
}

///|
fn check_members(items : Array[Json], problems : Array[String]) -> Unit {
  let seen : Map[String, Bool] = Map([])
  let mut skill_count = 0
  for item in items {
    guard item is Object(entry) else {
      problems.push("member_not_object")
      continue
    }
    let path = string_field(entry, "path")
    let blob = string_field(entry, "gitBlob")
    let kind = string_field(entry, "kind")
    match (path, blob, kind) {
      (Some(path), Some(blob), Some(kind)) =>
        if !member_path_ok(kind, path) || !is_hex40(blob) {
          problems.push("invalid_member:\{path}")
        } else if seen.contains(path) {
          problems.push("duplicate_member:\{path}")
        } else {
          seen[path] = true
          if kind == "skill" {
            skill_count += 1
          }
        }
      _ => problems.push("invalid_member_shape")
    }
  }
  if skill_count == 0 {
    problems.push("empty_skill_bundle")
  }
}
