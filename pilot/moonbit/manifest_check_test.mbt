///|
/// A valid manifest slice: one real skill entry and one real module/test pair
/// copied from packaging/candidate-manifest.json (hashes included).
let valid_manifest : String =
  #|{
  #|  "format": "skill-workshop-candidate-bundle-v1",
  #|  "status": "EXPERIMENTAL_NOT_RELEASE",
  #|  "sourceCommit": "d7af3994af08690903c0d7f134b2403004b6bfd4",
  #|  "files": [
  #|    {
  #|      "path": "candidates/atlas/SKILL.md",
  #|      "gitBlob": "f07238adcb6484dce1d041a5be344f4a67469928",
  #|      "kind": "skill"
  #|    },
  #|    {
  #|      "path": "experiments/bounded-control/capability-resolver.mjs",
  #|      "gitBlob": "42cc43e92f6d3ac6e594cb0443c1a9a6aa38f888",
  #|      "kind": "module"
  #|    },
  #|    {
  #|      "path": "experiments/bounded-control/capability-resolver.test.mjs",
  #|      "gitBlob": "a9334b9c7672f78cec6eeaf759d55cbec3f2c684",
  #|      "kind": "test"
  #|    }
  #|  ]
  #|}

///|
test "real manifest slice is valid" {
  assert_eq(@pilot.validate_manifest(valid_manifest), ([] : Array[String]))
}

///|
test "non-JSON text is reported, not thrown" {
  assert_eq(@pilot.validate_manifest("{ not json"), ["invalid_json"])
}

///|
test "wrong format and status are reported" {
  let text = valid_manifest
    .replace(old="skill-workshop-candidate-bundle-v1", new="wrong")
    .replace(old="EXPERIMENTAL_NOT_RELEASE", new="RELEASE")
  assert_eq(@pilot.validate_manifest(text), ["invalid_format", "invalid_status"])
}

///|
test "source commit must be 40 lowercase hex characters" {
  let text = valid_manifest.replace(
    old="d7af3994af08690903c0d7f134b2403004b6bfd4",
    new="D7AF3994AF08690903C0D7F134B2403004B6BFD4",
  )
  assert_eq(@pilot.validate_manifest(text), ["invalid_source_commit"])
}

///|
test "duplicate member path is rejected" {
  let text =
    #|{
    #|  "format": "skill-workshop-candidate-bundle-v1",
    #|  "status": "EXPERIMENTAL_NOT_RELEASE",
    #|  "sourceCommit": "d7af3994af08690903c0d7f134b2403004b6bfd4",
    #|  "files": [
    #|    { "path": "candidates/atlas/SKILL.md", "gitBlob": "f07238adcb6484dce1d041a5be344f4a67469928", "kind": "skill" },
    #|    { "path": "candidates/atlas/SKILL.md", "gitBlob": "f07238adcb6484dce1d041a5be344f4a67469928", "kind": "skill" }
    #|  ]
    #|}
  assert_eq(@pilot.validate_manifest(text), [
    "duplicate_member:candidates/atlas/SKILL.md",
  ])
}

///|
test "kind and path must agree" {
  let text =
    #|{
    #|  "format": "skill-workshop-candidate-bundle-v1",
    #|  "status": "EXPERIMENTAL_NOT_RELEASE",
    #|  "sourceCommit": "d7af3994af08690903c0d7f134b2403004b6bfd4",
    #|  "files": [
    #|    { "path": "candidates/Atlas/SKILL.md", "gitBlob": "f07238adcb6484dce1d041a5be344f4a67469928", "kind": "skill" },
    #|    { "path": "experiments/bounded-control/capability-resolver.test.mjs", "gitBlob": "42cc43e92f6d3ac6e594cb0443c1a9a6aa38f888", "kind": "module" },
    #|    { "path": "candidates/atlas/SKILL.md", "gitBlob": "not-a-sha", "kind": "skill" }
    #|  ]
    #|}
  assert_eq(@pilot.validate_manifest(text), [
    "invalid_member:candidates/Atlas/SKILL.md", "invalid_member:experiments/bounded-control/capability-resolver.test.mjs",
    "invalid_member:candidates/atlas/SKILL.md", "empty_skill_bundle",
  ])
}

///|
test "a bundle without any skill is rejected" {
  let text =
    #|{
    #|  "format": "skill-workshop-candidate-bundle-v1",
    #|  "status": "EXPERIMENTAL_NOT_RELEASE",
    #|  "sourceCommit": "d7af3994af08690903c0d7f134b2403004b6bfd4",
    #|  "files": [
    #|    { "path": "experiments/bounded-control/capability-resolver.mjs", "gitBlob": "42cc43e92f6d3ac6e594cb0443c1a9a6aa38f888", "kind": "module" }
    #|  ]
    #|}
  assert_eq(@pilot.validate_manifest(text), ["empty_skill_bundle"])
}
